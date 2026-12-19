package server

import (
	"cmp"
	"context"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"regexp"
	"runtime"
	"strings"
	"time"

	"github.com/duorabbit/duorabbit/backend/internal/server/contract"
)

// Supervise makes httpServer log a line for every request and go on after one that panics. The log gets
// nothing that a client sent and no address of a client. Call it when httpServer has its handler.
func Supervise(httpServer *http.Server, logger *slog.Logger) {
	httpServer.Handler = logRequests(httpServer.Handler, logger)
	httpServer.DisableGeneralOptionsHandler = true // it answers "OPTIONS *" past the log
	httpServer.ErrorLog = slog.NewLogLogger(serverMessages{logger.Handler()}, slog.LevelError)
	httpServer.ConnContext = func(ctx context.Context, conn net.Conn) context.Context {
		return context.WithValue(ctx, connectionKey{}, conn)
	}
}

type connectionKey struct{}

// serverMessages takes the lines that net/http writes by itself. Some name the address of the client or
// quote a header, so a text stays only if it is known to do neither. The stack shows where it comes from.
type serverMessages struct{ slog.Handler }

func (m serverMessages) Handle(ctx context.Context, message slog.Record) error {
	harmless := false
	for _, start := range []string{
		"http: Accept error: ", "http: superfluous response.WriteHeader ", "http: response.Write",
	} {
		harmless = harmless || strings.HasPrefix(message.Message, start)
	}
	if !harmless {
		message.Message = "http: text withheld, it can name the client"
	}
	message.AddAttrs(slog.String("stack", stack()))
	return m.Handler.Handle(ctx, message) //nolint:wrapcheck // passes on the result of what it wraps
}

func logRequests(next http.Handler, logger *slog.Logger) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		start := time.Now() //nolint:forbidigo // the line is about the real time
		sent := &answer{ResponseWriter: w, status: 0}
		aborted := true // stays true when a panic skips the last line
		defer func() {
			fields := []any{"method", method(r), "route", route(r)}
			level := slog.LevelInfo
			if aborted {
				fields = append(fields, "status", sent.status, "aborted", true)
			} else {
				status := cmp.Or(sent.status, http.StatusOK) // net/http sends it if the handler sent none
				fields = append(fields, "status", status)
				if route(r) == "/livez" && status == http.StatusOK {
					level = slog.LevelDebug // a monitor asks all the time
				}
			}
			took := time.Since(start) //nolint:forbidigo // the line is about the real time
			logger.Log(ctx, level, "request", append(fields, "duration_ms", took.Milliseconds())...)
		}()
		serveSafely(next, sent, r, logger)
		aborted = false
	})
}

// serveSafely answers a request that ended in a panic. The text of the panic stays out of the log,
// because it can quote the request, unless it comes from Go itself.
func serveSafely(next http.Handler, w *answer, r *http.Request, logger *slog.Logger) {
	ctx := r.Context()
	defer func() {
		cause := recover()
		switch cause {
		case nil:
			return
		case http.ErrAbortHandler:
			panic(cause)
		}

		fields := []any{"type", typeOf(cause), "stack", stack()}
		if err, ok := cause.(runtime.Error); ok {
			// An index out of range can be a number from the request.
			fields = append(fields, "error", regexp.MustCompile(`\b\d+\b`).ReplaceAllString(err.Error(), "N"))
		}
		logger.ErrorContext(ctx, "request failed", fields...)

		if w.status == 0 {
			clear(w.Header()) // they describe the answer that never came
			writeError(w, http.StatusInternalServerError, contract.InternalError)
			return
		}
		// In HTTP/1.0 an answer can end with the connection, so closing it would make a part look whole.
		// Without lingering the client gets a reset instead.
		if conn, ok := ctx.Value(connectionKey{}).(*net.TCPConn); ok {
			_ = conn.SetLinger(0) //nolint:errcheck // fails only on a connection that is broken already
		}
		panic(http.ErrAbortHandler) // closes the connection
	}()
	next.ServeHTTP(w, r)
}

// answer remembers the status that the client gets.
type answer struct {
	http.ResponseWriter

	status int // 0 until the answer begins
}

func (a *answer) WriteHeader(status int) {
	a.ResponseWriter.WriteHeader(status)          // panics if there is no such status
	if a.status == 0 && status >= http.StatusOK { // those below come before the answer
		a.status = status
	}
}

func (a *answer) Write(content []byte) (int, error) {
	a.status = cmp.Or(a.status, http.StatusOK)
	return a.ResponseWriter.Write(content) //nolint:wrapcheck // passes on the result of what it wraps
}

// Unwrap gives http.ResponseController the rest of what the server can do with an answer.
func (a *answer) Unwrap() http.ResponseWriter { return a.ResponseWriter }

// FlushError is for http.ResponseController too: flushing begins the answer.
func (a *answer) FlushError() error {
	a.status = cmp.Or(a.status, http.StatusOK)
	return http.NewResponseController(a.ResponseWriter).Flush() //nolint:wrapcheck // passes on the result of what it wraps
}

// Flush is for http.Flusher, which the generated code of a streamed answer asks for.
func (a *answer) Flush() {
	_ = a.FlushError() //nolint:errcheck // http.Flusher has no place for it
}

// method replaces what is not a method of HTTP: a client can send any word.
func method(r *http.Request) string {
	switch r.Method {
	case http.MethodGet, http.MethodHead, http.MethodPost, http.MethodPut, http.MethodPatch,
		http.MethodDelete, http.MethodConnect, http.MethodOptions, http.MethodTrace:
		return r.Method
	default:
		return "OTHER"
	}
}

// route is the path in the pattern that the router found and left in r.
func route(r *http.Request) string {
	_, path, matched := strings.Cut(r.Pattern, "/")
	// For CONNECT the router can leave the path that the client sent instead.
	if !matched || r.Method == http.MethodConnect {
		return "unmatched"
	}
	return "/" + path
}

// typeOf also names the types of the errors inside cause: the outer one alone tells little.
func typeOf(cause any) string {
	types := []string{fmt.Sprintf("%T", cause)}
	switch err := cause.(type) {
	case interface{ Unwrap() error }:
		if inside := err.Unwrap(); inside != nil {
			types = append(types, typeOf(inside))
		}
	case interface{ Unwrap() []error }:
		for _, inside := range err.Unwrap() {
			types = append(types, typeOf(inside))
		}
	}
	return strings.Join(types, ": ")
}

// stack lists the calls without their arguments. runtime/debug prints those too, and a number from the
// request or the address of the client can be read there.
func stack() string {
	callers := make([]uintptr, 64)
	frames := runtime.CallersFrames(callers[:runtime.Callers(2, callers)])
	var list strings.Builder
	for {
		frame, more := frames.Next()
		fmt.Fprintf(&list, "%s\n\t%s:%d\n", frame.Function, frame.File, frame.Line)
		if !more {
			return list.String()
		}
	}
}
