package main

import (
	"bytes"
	"errors"
	"io"
	"mime/multipart"
	"net"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"
)

func TestEveryRequestLeavesOneLine(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{"LOG_LEVEL": "debug"}, fstest.MapFS{})
	var want strings.Builder
	for _, test := range []struct{ request, line string }{
		{"GET /livez", "level=DEBUG msg=request method=GET route=/livez status=200"},
		{"HEAD /livez", "level=DEBUG msg=request method=HEAD route=/livez status=200"},
		{"POST /livez", "level=INFO msg=request method=POST route=/ status=405"},
		{"GET //livez", "level=INFO msg=request method=GET route=/livez status=307"},
		{"GET /api/version?a=b", "level=INFO msg=request method=GET route=/api/version status=200"},
		{"DELETE /api/version", "level=INFO msg=request method=DELETE route=/api/ status=404"},
		{"GET /script.js", "level=INFO msg=request method=GET route=/script.js status=404"},
		{"GET /made/up", "level=INFO msg=request method=GET route=/ status=503"},
		{"get /livez", "level=INFO msg=request method=OTHER route=/ status=405"},
		{"MADEUP /api/", "level=INFO msg=request method=OTHER route=/api/ status=404"},
		{"OPTIONS *", "level=INFO msg=request method=OPTIONS route=unmatched status=400"},
		{"CONNECT /api", "level=INFO msg=request method=CONNECT route=unmatched status=307"},
		{"CONNECT example.com:443", "level=INFO msg=request method=CONNECT route=unmatched status=404"},
	} {
		if err := send(t, p.url, test.request+" HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n"); err != nil {
			t.Errorf("%s: %v", test.request, err)
		}
		want.WriteString(test.line + "\n")
	}

	changing := regexp.MustCompile(`(?m)^time=\S+ (.+) duration_ms=\d+$`)
	if got := changing.ReplaceAllString(p.stop(), "$1"); got != want.String() {
		t.Errorf("the log is\n%s\nwant\n%s", got, want.String())
	}
}

func TestLogSaysNothingOfTheClient(t *testing.T) {
	t.Parallel()
	const headers = "Host: secret.example\r\nUser-Agent: secret\r\nReferer: http://secret.example/secret\r\n" +
		"Cookie: secret=secret\r\nX-Forwarded-For: 203.0.113.9\r\nX-Secret: secret\r\n"
	wellFormed := []string{
		"GET /secret?secret=secret HTTP/1.1\r\n" + headers + "\r\n",
		"GET /secret HTTP/1.0\r\n" + headers + "\r\n",
		"SECRET /secret HTTP/1.1\r\n" + headers + "\r\n",
		"GET /api/secret?secret HTTP/1.1\r\n" + headers + "\r\n",
		"GET /script.js/../secret?secret HTTP/1.1\r\n" + headers + "\r\n", // redirected, as the next two
		"GET /api//version?secret HTTP/1.1\r\n" + headers + "\r\n",
		"CONNECT /api?secret HTTP/1.1\r\n" + headers + "\r\n",
		"CONNECT secret.example:443 HTTP/1.1\r\n" + headers + "\r\n",
		"GET http://secret.example/secret HTTP/1.1\r\n" + headers + "\r\n",
		"OPTIONS * HTTP/1.1\r\n" + headers + "\r\n",
		"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\nsecret",
		"POST /api/version HTTP/1.1\r\n" + headers + "Content-Length: 6\r\n\r\nsecret",
		"POST /secret HTTP/1.1\r\n" + headers + "Content-Length: 99\r\n\r\nsecret", // the rest never comes
		"POST /secret HTTP/1.1\r\n" + headers + "Transfer-Encoding: chunked\r\n\r\nsecret\r\n",
	}
	// net/http answers these itself, before any handler.
	malformed := []string{
		"secret\r\n\r\n",
		"GET /%secret HTTP/1.1\r\n" + headers + "\r\n",
		"SEC(RET /secret HTTP/1.1\r\n" + headers + "\r\n",
		"GET /secret HTTP/1.1\r\nUser-Agent: secret\r\n\r\n",
		"GET /secret HTTP/1.1\r\n" + headers + "Host: secret\r\n\r\n",
		"GET /secret HTTP/1.1\r\nHost: secret/secret\r\n\r\n",
		"GET /secret HTTP/7.5\r\n" + headers + "\r\n",
		"GET /secret secret\r\n" + headers + "\r\n",
		"GET /secret HTTP/1.1\r\n" + headers + "secret\r\n\r\n",
		"GET /secret HTTP/1.1\r\n" + headers + "secret secret: secret\r\n\r\n",
		"GET /secret HTTP/1.1\r\n" + headers + "X-Secret: secret\x00\r\n\r\n",
		"GET /secret HTTP/1.1\r\n" + headers + "Expect: secret\r\n\r\n",
		"POST /secret HTTP/1.1\r\n" + headers + "Content-Length: secret\r\n\r\n",
		"POST /secret HTTP/1.1\r\n" + headers + "Transfer-Encoding: secret\r\n\r\n",
		// Just above the limit of 1 MiB: the server does not read what is left.
		"GET /secret HTTP/1.1\r\n" + headers + "X-Secret: " + strings.Repeat("secret", 176_000) + "\r\n\r\n",
		"GET /secret HTTP/1.1\r\n" + headers, // the rest never comes
		"\x16\x03\x01\x00\x2esecret",         // how TLS begins
	}
	for _, format := range []string{"text", "json"} {
		t.Run(format, func(t *testing.T) {
			t.Parallel()
			p := startProgram(t, map[string]string{"LOG_FORMAT": format, "LOG_LEVEL": "debug"}, fstest.MapFS{})
			for _, request := range slices.Concat(wellFormed, malformed) {
				if err := send(t, p.url, request); err != nil {
					t.Errorf("%.80q: %v", request, err)
				}
			}
			log := p.stop()
			if lines := strings.Count(log, "\n"); lines != len(wellFormed) {
				t.Errorf("the log has %d lines, want one for each of the %d requests:\n%s", lines, len(wellFormed), log)
			}
			wantNone(t, log, "secret", "SECRET", "203.0.113.9", "127.0.0.1")
		})
	}
}

func TestFlushedPartArrivesBeforeTheEndOfTheAnswer(t *testing.T) {
	t.Parallel()
	for name, flush := range map[string]func(http.ResponseWriter) error{
		"http.ResponseController": flush,
		"http.Flusher": func(w http.ResponseWriter) error {
			flusher, ok := w.(http.Flusher)
			if !ok {
				return http.ErrNotSupported
			}
			flusher.Flush()
			return nil
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			arrived := make(chan struct{})
			url, _ := serveTestRoute(t, func(w http.ResponseWriter, _ *http.Request) {
				if err := flush(w); err != nil {
					t.Error(err)
				}
				select {
				case <-arrived:
				case <-time.After(3 * time.Second):
					t.Error("the client got nothing while the answer was on its way")
				}
			})
			req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, url+"/test", http.NoBody)
			if err != nil {
				t.Fatal(err)
			}
			resp, err := (&http.Client{Transport: &http.Transport{}}).Do(req)
			if err != nil {
				t.Fatal(err)
			}
			close(arrived)
			if err = resp.Body.Close(); err != nil {
				t.Error(err)
			}
		})
	}
}

func TestMessagesOfNetHTTPGoToTheSameLog(t *testing.T) {
	t.Parallel()
	for name, test := range map[string]struct {
		route http.HandlerFunc
		want  []string
	}{
		"about the code": {
			func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusOK)
				w.WriteHeader(http.StatusOK)
			},
			[]string{
				`"level":"ERROR","msg":"http: superfluous response.WriteHeader call from `,
				"TestMessagesOfNetHTTPGoToTheSameLog", // in the stack, because the text names only the wrapper
			},
		},
		"with the address of the client": {
			// net/http fails over this form after the route has ended, and writes whom it was serving.
			func(_ http.ResponseWriter, r *http.Request) {
				r.MultipartForm = &multipart.Form{Value: nil, File: map[string][]*multipart.FileHeader{"": {nil}}}
			},
			[]string{`"level":"ERROR","msg":"http: text withheld, it can name the client"`, "multipart.(*Form).RemoveAll"},
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			url, stop := serveTestRoute(t, test.route)
			if err := send(t, url, "GET /test HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n"); err != nil {
				t.Error(err)
			}
			log := stop()
			wantAll(t, log, test.want...)
			wantNone(t, log, "127.0.0.1")
		})
	}
}

// serveTestRoute is startWithTestRoute on the real network, where a client has an IP address, and with
// a log at the level debug.
func serveTestRoute(t *testing.T, route http.HandlerFunc) (url string, stop func() (log string)) {
	t.Helper()
	listener, err := new(net.ListenConfig).Listen(t.Context(), "tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	data, err := openStorage(t.Context(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	var log bytes.Buffer
	logger := newLogger(config{HTTPAddr: "", DataDir: "", LogFormat: "json", LogLevel: "debug"}, &log)
	cancel, stopped := startWithTestRoute(t, listener, logger, data, route)
	stop = sync.OnceValue(func() string {
		cancel()
		if err := <-stopped; err != nil {
			t.Error(err)
		}
		return log.String()
	})
	t.Cleanup(func() { stop() })
	return "http://" + listener.Addr().String(), stop
}

func flush(w http.ResponseWriter) error {
	return http.NewResponseController(w).Flush() //nolint:wrapcheck // the test reports it
}

func wantAll(t *testing.T, log string, parts ...string) {
	t.Helper()
	for _, part := range parts {
		if !strings.Contains(log, part) {
			t.Errorf("there is no %s in\n%s", part, log)
		}
	}
}

func wantNone(t *testing.T, log string, parts ...string) {
	t.Helper()
	for _, part := range parts {
		if strings.Contains(log, part) {
			t.Errorf("there is %s in\n%s", part, log)
		}
	}
}

// send writes to a connection exactly what it is given, also what no HTTP client would send, and reads
// until the server closes the connection. The error is the one of a connection that was broken.
func send(t *testing.T, url, request string) (broken error) {
	t.Helper()
	addr, err := net.ResolveTCPAddr("tcp", strings.TrimPrefix(url, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	conn, err := net.DialTCP("tcp", nil, addr)
	if err != nil {
		t.Fatal(err)
	}
	_, writeErr := io.WriteString(conn, request)
	shutErr := conn.CloseWrite()
	_, readErr := io.ReadAll(conn)
	return errors.Join(writeErr, shutErr, readErr, conn.Close())
}
