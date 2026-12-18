// Command duorabbit runs the duorabbit server.
package main

import (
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
	"syscall"
	"time"

	"github.com/caarlos0/env/v11"

	"github.com/duorabbit/duorabbit/backend/internal/server"
	"github.com/duorabbit/duorabbit/backend/internal/ui"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	err := run(ctx, os.Args[1:], env.ToMap(os.Environ()), streams{out: os.Stdout, err: os.Stderr}, ui.Files)
	stop()
	if err != nil {
		os.Exit(1)
	}
}

type streams struct {
	out, err io.Writer
}

func run(ctx context.Context, args []string, environ map[string]string, std streams, files fs.FS) error {
	cfg, err := readConfig(args, environ)
	if err != nil {
		_, printErr := fmt.Fprintln(std.err, "duorabbit:", err)
		return errors.Join(err, printErr)
	}
	logger := slog.New(slog.NewTextHandler(std.out, nil))
	if err = serve(ctx, cfg, files, logger); err != nil {
		logger.ErrorContext(ctx, "stopped", "error", err)
	}
	return err
}

func serve(ctx context.Context, cfg config, files fs.FS, logger *slog.Logger) (err error) {
	router, err := server.NewRouter(files, logger)
	if err != nil {
		return fmt.Errorf("set up the routes: %w", err)
	}
	data, err := openStorage(ctx, cfg.DataDir)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, data.close()) }()
	return listenAndServe(ctx, cfg.HTTPAddr, router, logger)
}

func listenAndServe(ctx context.Context, addr string, handler http.Handler, logger *slog.Logger) error {
	listener, err := new(net.ListenConfig).Listen(ctx, "tcp", addr)
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	logger.InfoContext(ctx, "listening", "addr", listener.Addr().String())

	httpServer := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	failed := make(chan error, 1)
	go func() { failed <- httpServer.Serve(listener) }()
	select {
	case err = <-failed:
		return fmt.Errorf("serve: %w", err)
	case <-ctx.Done():
	}
	if err = httpServer.Close(); err != nil {
		return fmt.Errorf("stop the server: %w", err)
	}
	return nil
}
