// Command duorabbit runs the duoRabbit server.
package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"
	_ "time/tzdata" // for a system without time zones of its own

	"github.com/caarlos0/env/v11"

	"github.com/duorabbit/duorabbit/backend/internal/account"
	"github.com/duorabbit/duorabbit/backend/internal/event"
	"github.com/duorabbit/duorabbit/backend/internal/project"
	"github.com/duorabbit/duorabbit/backend/internal/server"
	"github.com/duorabbit/duorabbit/backend/internal/ui"
)

// The container is killed 10 seconds after the signal. What these two leave is for closing the databases.
const (
	finishLimit = 8 * time.Second // for the running requests
	cutOffLimit = time.Second     // for those that did not finish, to notice that nobody waits for them
)

// version is set by the build: -ldflags "-X main.version=…".
var version string

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	context.AfterFunc(ctx, stop) // gives the second Ctrl+C its usual effect: the process ends at once
	std := streams{out: os.Stdout, err: os.Stderr}
	err := run(ctx, cmp.Or(version, "dev"), os.Args[1:], env.ToMap(os.Environ()), std, ui.Files)
	stop()
	if err != nil {
		os.Exit(1) //nolint:forbidigo // the only way to set the exit code, and no defer is left to skip
	}
}

type streams struct {
	out, err io.Writer
}

func run(
	ctx context.Context, version string, args []string, environ map[string]string, std streams, files fs.FS,
) error {
	cfg, err := readConfig(args, environ)
	if err != nil {
		_, printErr := fmt.Fprintln(std.err, "duorabbit:", err)
		return errors.Join(err, printErr)
	}
	logger := newLogger(cfg, std.out)
	if err = start(ctx, version, cfg, files, logger); err != nil {
		logger.ErrorContext(ctx, "stopped", "error", err)
	}
	return err
}

func start(ctx context.Context, version string, cfg config, files fs.FS, logger *slog.Logger) error {
	// A stop signal during the start is not a failure: serve sees it at once.
	starting := context.WithoutCancel(ctx)
	data, err := openStorage(starting, cfg.DataDir)
	if err != nil {
		return err
	}
	projects := project.New(data.sqlite)
	events := event.New(data.duckdb, data.sqlite, projects, cfg.RetentionDays, cfg.EventLimit, logger)
	router, err := server.NewRouter(
		version, cfg.TrustedProxies, account.New(data.sqlite), projects, events, files, logger)
	if err != nil {
		return errors.Join(fmt.Errorf("set up the routes: %w", err), data.close())
	}
	listener, err := new(net.ListenConfig).Listen(starting, "tcp", cfg.HTTPAddr)
	if err != nil {
		return errors.Join(fmt.Errorf("listen on HTTP_ADDR: %w", err), data.close())
	}
	logger.InfoContext(ctx, "listening", "addr", listener.Addr().String())
	return serve(ctx, listener, router, data, events, logger)
}

// serve answers requests, writes their events and cleans up until ctx is done, lets the running requests finish,
// writes the last events and then closes data.
func serve(
	ctx context.Context, listener net.Listener, handler http.Handler, data storage, events *event.Service,
	logger *slog.Logger,
) error {
	var connections sync.WaitGroup
	httpServer := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       2 * time.Minute,
		ConnState: func(_ net.Conn, state http.ConnState) {
			if state == http.StateNew {
				connections.Add(1)
			}
			if state == http.StateClosed { // the request on it, if any, has ended too
				connections.Done()
			}
		},
	}
	server.Supervise(httpServer, logger)
	erasing, stopErasing := context.WithCancel(ctx)
	var eraser sync.WaitGroup
	eraser.Go(func() { cleanUp(erasing, project.New(data.sqlite), events, logger) })
	writing, stopWriting := context.WithCancel(context.WithoutCancel(ctx))
	var writer sync.WaitGroup
	writer.Go(func() { events.Write(writing) })
	failed := make(chan error, 1)
	go func() { failed <- httpServer.Serve(listener) }()
	var err error
	select {
	case err = <-failed:
		err = fmt.Errorf("serve: %w", err)
	case <-ctx.Done():
	}
	stopErasing() // a server that failed by itself leaves ctx as it is

	// ctx can be done already, and Shutdown would give up at once with it.
	limited, cancel := context.WithTimeout(context.WithoutCancel(ctx), finishLimit)
	defer cancel()
	unfinished := httpServer.Shutdown(limited) // checks only every 500 ms
	if errors.Is(unfinished, context.DeadlineExceeded) {
		unfinished = httpServer.Shutdown(limited) // out of time it checks once and does not wait
	}
	if unfinished != nil {
		unfinished = fmt.Errorf("finish the running requests: %w", unfinished)
		err = errors.Join(err, unfinished, closeNamed("the HTTP server", httpServer))
	}
	stopWriting() // a request that has not ended can still add an event, and it is lost
	writer.Wait()
	eraser.Wait()
	events.LogDropped(ctx) // not at the end of the cleanup: the requests that were running then count too
	ended := make(chan struct{})
	go func() {
		connections.Wait()
		close(ended)
	}()
	select {
	case <-ended:
		return errors.Join(err, data.close())
	case <-time.After(cutOffLimit):
		// The request may still write. The databases recover from an end of the process without closing.
		return errors.Join(err, errors.New("a request does not end, so the databases are not closed"))
	}
}

// cleanUp erases what is left to erase, forgets the limits that are whole again and logs the events over them, at once
// and then every hour, until ctx is done. Each step runs whatever happened to the one before.
func cleanUp(ctx context.Context, projects *project.Service, events *event.Service, logger *slog.Logger) {
	next := time.NewTimer(0)
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-next.C:
			next.Reset(time.Hour)
			eraseDueProjects(ctx, projects, now, logger)
			eraseLostEvents(ctx, events, now, logger)
			eraseOutlivedEvents(ctx, events, now, logger)
			deleteEndedSalts(ctx, events, now, logger)
			events.ForgetFullLimits(now)
			events.LogDropped(ctx)
		}
	}
}

// eraseDueProjects goes on when ctx is done.
func eraseDueProjects(ctx context.Context, projects *project.Service, now time.Time, logger *slog.Logger) {
	erased, err := projects.EraseDue(ctx, now)
	if err != nil {
		logger.ErrorContext(ctx, "could not erase the projects that are due", "error", err)
	}
	if erased > 0 {
		logger.InfoContext(ctx, "erased the projects that were due", "count", erased)
	}
}

// eraseLostEvents stops when ctx is done: on a small server a scan of all events can outlast the wait of the container
// for the stop, and the last write of the buffer would die with it. The next hour tries again.
func eraseLostEvents(ctx context.Context, events *event.Service, now time.Time, logger *slog.Logger) {
	erased, err := events.EraseLost(ctx, now)
	if err != nil && ctx.Err() == nil { // a step that the stop canceled is no failure
		// The text of an error of DuckDB can quote a row.
		logger.ErrorContext(ctx, "could not erase the events of projects that are gone")
	}
	if erased > 0 {
		logger.InfoContext(ctx, "erased the events of projects that are gone", "count", erased)
	}
}

// eraseOutlivedEvents stops when ctx is done, like eraseLostEvents.
func eraseOutlivedEvents(ctx context.Context, events *event.Service, now time.Time, logger *slog.Logger) {
	erased, err := events.EraseOutlived(ctx, now)
	if err != nil && ctx.Err() == nil {
		// The text of an error of DuckDB can quote a row.
		logger.ErrorContext(ctx, "could not erase the events that outlived their retention")
	}
	if erased > 0 {
		logger.InfoContext(ctx, "erased the events that outlived their retention", "count", erased)
	}
}

// deleteEndedSalts stops when ctx is done: the next hour tries again.
func deleteEndedSalts(ctx context.Context, events *event.Service, now time.Time, logger *slog.Logger) {
	if err := events.DeleteEndedSalts(ctx, now); err != nil && ctx.Err() == nil {
		logger.ErrorContext(ctx, "could not delete the ended salts", "error", err)
	}
}
