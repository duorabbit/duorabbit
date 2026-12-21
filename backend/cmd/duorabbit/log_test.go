package main

import (
	"bytes"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net"
	"net/http"
	"net/netip"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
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
		if _, err := send(t, p.url, test.request+" HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n"); err != nil {
			t.Errorf("%s: %v", test.request, err)
		}
		want.WriteString(test.line)
		want.WriteString("\n")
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
				if _, err := send(t, p.url, request); err != nil {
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

func TestLogSaysNothingOfAnAccount(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir, "LOG_LEVEL": "debug"}, fstest.MapFS{})
	const setup = `{"email":"secret@example.com","password":"secret horse battery"}`
	setUp := func(body string, header http.Header) reply {
		return call(t, "POST", p.url+"/api/setup", body, header)
	}
	for _, refused := range []string{
		strings.TrimSuffix(setup, `"}`),
		`{"email":"secret@example.com","password":{"secret":"secret horse"}}`,
		"secret",
		`{"email":"secret","password":"secret horse"}`,
		`{"email":"secret@example.com","password":"secret"}`,
		`{"email":"secret@example.com","password":"secret@example.com"}`,
	} {
		if got := setUp(refused, nil); got.status != http.StatusBadRequest {
			t.Errorf("%s = %d, want 400", got.request, got.status)
		}
	}
	setUp(setup, http.Header{"Origin": {"http://secret.example"}})
	created := setUp(setup, nil)
	wantReply(t, created, http.StatusCreated, `{"email":"secret@example.com"}`)
	setUp(setup, nil)
	call(t, "GET", p.url+"/api/me", "", sessionOf(created))
	call(t, "GET", p.url+"/api/me", "", http.Header{"Cookie": {"__Host-session=secret"}})
	logIn := func(body string) reply { return call(t, "POST", p.url+"/api/login", body, nil) }
	for body, want := range map[string]int{
		strings.TrimSuffix(setup, `"}`):                          http.StatusBadRequest,
		strings.Replace(setup, "secret@", "other.secret@", 1):    http.StatusUnauthorized,
		`{"email":"secret@example.com","password":"secret cow"}`: http.StatusUnauthorized,
	} {
		if got := logIn(body); got.status != want {
			t.Errorf("%s = %d, want %d", got.request, got.status, want)
		}
	}
	another := logIn(setup)
	for _, header := range []http.Header{sessionOf(another), {"Cookie": {"__Host-session=secret"}}} {
		call(t, "POST", p.url+"/api/logout", "", header)
	}
	change := func(body string) reply { return call(t, "POST", p.url+"/api/password", body, sessionOf(created)) }
	const right = `{"current_password":"secret horse battery","new_password":"secret magnet orbit"}`
	for body, want := range map[string]int{
		strings.TrimSuffix(right, `"}`): http.StatusBadRequest,
		`{"current_password":"secret horse battery","new_password":{"secret":"secret"}}`:    http.StatusBadRequest,
		`{"current_password":"secret horse battery","new_password":"secret"}`:               http.StatusBadRequest,
		`{"current_password":"secret horse battery","new_password":"secret horse battery"}`: http.StatusBadRequest,
		`{"current_password":"secret horse battery","new_password":"secret@example.com"}`:   http.StatusBadRequest,
		strings.Replace(right, "secret horse", "secret cow", 1):                             http.StatusForbidden,
	} {
		if got := change(body); got.status != want {
			t.Errorf("%s = %d, want %d", got.request, got.status, want)
		}
	}
	changed := change(right)

	// The errors of a broken database are the ones that nobody expects.
	changeSQLite(t, dir, "DROP TABLE auth_sessions; DROP TABLE users")
	const failed = `{"code":"internal_error"}`
	wantReply(t, call(t, "GET", p.url+"/api/me", "", sessionOf(created)), http.StatusInternalServerError, failed)
	wantReply(t, setUp(setup, nil), http.StatusInternalServerError, failed)
	wantReply(t, logIn(setup), http.StatusInternalServerError, failed)
	wantReply(t, call(t, "POST", p.url+"/api/logout", "", sessionOf(created)), http.StatusInternalServerError, failed)

	log := p.stop()
	wantAll(t, log, `level=ERROR msg="request failed" type="*fmt.wrapError: `, "*sqlite.Error",
		"route=/api/me status=401", "route=/api/me status=500",
		"route=/api/login status=200", "route=/api/login status=401", "route=/api/logout status=204",
		"route=/api/password status=400", "route=/api/password status=403", "route=/api/password status=204")
	wantNone(t, log, "secret", "no such table", "127.0.0.1")
	for _, signedIn := range []reply{created, another, changed} {
		wantNone(t, log, strings.TrimPrefix(sessionOf(signedIn).Get("Cookie"), "__Host-session="))
	}
}

func TestLogSaysNothingOfAProject(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir, "LOG_LEVEL": "debug"}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	request := func(method, path, body string, want int) reply {
		got := call(t, method, p.url+"/api/projects"+path, body, session)
		if got.status != want {
			t.Errorf("%s = %d %s, want %d", got.request, got.status, got.body, want)
		}
		return got
	}
	const settings = `{"name":"secret","description":"secret","time_zone":"UTC","allowed_domains":["secret.example.com"]}`
	id := idOf(t, request("POST", "", settings, http.StatusCreated))
	request("GET", "", "", http.StatusOK)
	request("GET", "/"+id, "", http.StatusOK)
	request("PUT", "/"+id, settings, http.StatusOK)
	request("GET", "/secret", "", http.StatusNotFound)
	request("PUT", "/secret", settings, http.StatusNotFound)
	request("GET", "/"+id+"/picture", "", http.StatusNotFound)
	request("PUT", "/"+id+"/picture", png+"secret", http.StatusNoContent)
	request("PUT", "/"+id+"/picture", "secret", http.StatusBadRequest)
	request("PUT", "/secret/picture", png+"secret", http.StatusNotFound)
	request("DELETE", "/"+id, "", http.StatusOK)
	request("POST", "/"+id+"/restore", "", http.StatusOK)
	request("DELETE", "/secret", "", http.StatusNotFound)
	request("POST", "/secret/restore", "", http.StatusNotFound)
	request("POST", "/secret/erase", "", http.StatusNotFound)
	request("POST", "/"+idOf(t, request("POST", "", settings, http.StatusCreated))+"/erase", "", http.StatusNoContent)
	for _, refused := range []string{
		strings.TrimSuffix(settings, "}"),
		strings.Replace(settings, `"name":"secret"`, `"name":{"secret":"secret"}`, 1),
		strings.Replace(settings, `"name":"secret"`, `"name":"secret\n"`, 1),
		strings.Replace(settings, `"description":"secret"`, `"description":"secret\r"`, 1),
		strings.Replace(settings, "UTC", "secret", 1),
		strings.Replace(settings, "secret.example.com", "https://secret.example.com", 1),
	} {
		request("POST", "", refused, http.StatusBadRequest)
		request("PUT", "/"+id, refused, http.StatusBadRequest)
	}
	changeSQLite(t, dir, "DROP TABLE project_pictures; DROP TABLE projects")
	request("GET", "", "", http.StatusInternalServerError)
	request("POST", "", settings, http.StatusInternalServerError)
	request("GET", "/"+id, "", http.StatusInternalServerError)
	request("PUT", "/"+id, settings, http.StatusInternalServerError)
	request("GET", "/"+id+"/picture", "", http.StatusInternalServerError)
	request("PUT", "/"+id+"/picture", png+"secret", http.StatusInternalServerError)
	request("DELETE", "/"+id+"/picture", "", http.StatusInternalServerError)
	request("DELETE", "/"+id, "", http.StatusInternalServerError)
	request("POST", "/"+id+"/restore", "", http.StatusInternalServerError)
	request("POST", "/"+id+"/erase", "", http.StatusInternalServerError)

	log := p.stop()
	wantAll(t, log, "route=/api/projects status=201", "route=/api/projects/{id} status=404",
		"route=/api/projects/{id} status=500", "route=/api/projects/{id}/picture status=500", "*sqlite.Error")
	wantNone(t, log, "secret", id)
}

func TestLogSaysNothingOfAnEventAndBelow500OnlyInDebug(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir, "LOG_LEVEL": "debug"}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	const page = "https://secret.example.com/secret?utm_source=secret&utm_medium=secret&utm_campaign=secret&" +
		"utm_content=secret&utm_term=secret#secret"
	header := asScript()
	header["X-Forwarded-For"] = []string{"203.0.113.77"}
	header["User-Agent"] = []string{"Mozilla/5.0 (secret)"}
	send := func(body string, want int) {
		t.Helper()
		if got := call(t, "POST", p.url+"/api/event", body, header); got.status != want {
			t.Errorf("%s = %d %s, want %d", got.request, got.status, got.body, want)
		}
	}
	send(pageview(id, page), http.StatusAccepted)
	send(fmt.Sprintf(`{"project":%q,"url":%q,"referrer":"https://secret.example.org/secret"}`, id, page),
		http.StatusAccepted)
	send(pageview("secret", page), http.StatusNotFound)
	send(pageview(id, "ftp://secret.example.com/secret"), http.StatusBadRequest)
	send(`{"project":"secret"`, http.StatusBadRequest)
	send(pageview(id, page)+strings.Repeat(" ", 64<<10), http.StatusRequestEntityTooLarge)
	waitForToday(t, p.url, session, id, 2)
	changeSQLite(t, dir, "DROP TABLE project_pictures; DROP TABLE projects")
	send(pageview(id, page), http.StatusInternalServerError)

	log := p.stop()
	lines := regexp.MustCompile(`(?m)^.* route=/api/event .*$`).FindAllString(log, -1)
	if len(lines) != 7 {
		t.Errorf("the log has %d lines of events, want 7:\n%s", len(lines), log)
	}
	for _, line := range lines {
		if strings.Contains(line, "status=500") != strings.Contains(line, "level=INFO") ||
			strings.Contains(line, "status=500") == strings.Contains(line, "level=DEBUG") {
			t.Errorf("the line is %s, want only a failure above debug", line)
		}
	}
	wantAll(t, log, "status=500", "*sqlite.Error")
	wantNone(t, log, "secret", id, "203.0.113.77")
	salt := querySQLite(t, dir, "SELECT salt FROM salts")
	visitor, err := strconv.ParseUint(queryDuckDB(t, dir, "SELECT any_value(visitor) FROM events"), 10, 64)
	if err != nil {
		t.Fatal(err)
	}
	wantNone(t, log, salt, strconv.Quote(salt), hex.EncodeToString([]byte(salt)), strings.ToUpper(hex.EncodeToString([]byte(salt))),
		base64.StdEncoding.EncodeToString([]byte(salt)), strconv.FormatUint(visitor, 10), fmt.Sprintf("%x", visitor),
		fmt.Sprintf("%X", visitor))
}

func TestPanicFailsOnlyItsOwnRequest(t *testing.T) {
	t.Parallel()
	for name, test := range map[string]struct {
		fail func(r *http.Request, n int)
		want string // in the line about the failure
	}{
		"text": {
			func(r *http.Request, _ int) { panic(r.RemoteAddr + " sent " + r.URL.RawQuery) },
			`"type":"string"`,
		},
		"error": {
			func(r *http.Request, _ int) {
				cause := errors.Join(new(runtime.PanicNilError), io.EOF)
				panic(fmt.Errorf("%s sent %s: %w", r.RemoteAddr, r.URL.RawQuery, cause))
			},
			`"type":"*fmt.wrapError: *errors.joinError: *runtime.PanicNilError: *errors.errorString"`,
		},
		"error of Go itself": {
			func(_ *http.Request, n int) { _ = []int64{1, 2, 3}[n] },
			`"error":"runtime error: index out of range [N] with length N"`,
		},
		// A stack from Go shows the arguments, this one as 0xffff7f000001.
		"call with the address": {
			func(r *http.Request, _ int) { failWith(netip.MustParseAddrPort(r.RemoteAddr).Addr()) },
			"duorabbit.failWith",
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			url, stop := serveTestRoute(t, func(_ http.ResponseWriter, r *http.Request) {
				n, err := strconv.Atoi(r.FormValue("n"))
				if err != nil {
					t.Error(err)
				}
				test.fail(r, n)
			})
			client := &http.Client{Transport: &http.Transport{}} // keeps the connection for the next request
			status, body, err := fetch(t.Context(), client, url+"/test?n=31337&word=secret")
			if status != http.StatusInternalServerError || body != `{"code":"internal_error"}`+"\n" || err != nil {
				t.Errorf("the failed request got %d %q, error %v, want 500 and internal_error", status, body, err)
			}
			if status, _, err = fetch(t.Context(), client, url+"/livez"); status != http.StatusOK || err != nil {
				t.Errorf("the next request got %d, error %v, want 200", status, err)
			}

			log := stop()
			failure, requests, _ := strings.Cut(log, "\n")
			wantAll(t, failure, `"level":"ERROR"`, test.want, "TestPanicFailsOnlyItsOwnRequest", "log_test.go:")
			wantAll(t, requests, `"method":"GET","route":"/test","status":500`, `"route":"/livez","status":200`)
			wantNone(t, log, "127.0.0.1", "7f000001", "31337", "secret")
		})
	}
}

//go:noinline
func failWith(addr netip.Addr) {
	panic(addr)
}

func TestFailedRequestGetsNoHeadersOfTheAnswerThatNeverCame(t *testing.T) {
	t.Parallel()
	url, _ := serveTestRoute(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Length", "1")
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		panic("broken")
	})
	answer, err := send(t, url, "GET /test HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n")
	answer = regexp.MustCompile(`Date: .+\r\n`).ReplaceAllString(answer, "")
	want := "HTTP/1.1 500 Internal Server Error\r\nCache-Control: no-store\r\nContent-Type: application/json\r\n" +
		"Content-Length: 26\r\nConnection: close\r\n\r\n" + `{"code":"internal_error"}` + "\n"
	if answer != want || err != nil {
		t.Errorf("the answer is, with the error %v,\n%s\nwant\n%s", err, answer, want)
	}
}

func TestPanicAfterTheAnswerBeganBreaksTheConnection(t *testing.T) {
	t.Parallel()
	half := strings.Repeat("h", 8<<10) // more than the buffers of net/http hold, so the client gets a part
	url, stop := serveTestRoute(t, func(w http.ResponseWriter, r *http.Request) {
		if _, err := io.WriteString(w, half); err != nil {
			t.Error(err)
		}
		panic(r.RemoteAddr + " sent " + r.URL.RawQuery)
	})
	client := &http.Client{Transport: &http.Transport{}} // asks to keep the connection
	if status, body, err := fetch(t.Context(), client, url+"/test?secret"); err == nil || body == "" {
		t.Errorf("the client got %d, %d bytes and the error %v, want a part and an error", status, len(body), err)
	}
	// In HTTP/1.0 an answer can end with the connection, so the end alone is no sign of a failure.
	if answer, err := send(t, url, "GET /test?secret HTTP/1.0\r\n\r\n"); err == nil || answer == "" {
		t.Errorf("the client of HTTP/1.0 got %d bytes and the error %v, want a part and an error", len(answer), err)
	}

	log := stop()
	cutOff := `"level":"INFO","msg":"request","method":"GET","route":"/test","status":200,"aborted":true`
	if strings.Count(log, cutOff) != 2 || strings.Count(log, `"level":"ERROR"`) != 2 {
		t.Errorf("want two failures and two requests that were cut off in the log:\n%s", log)
	}
	wantNone(t, log, "127.0.0.1", "secret")
}

func TestRequestOfAClientThatLeftIsNotAFailure(t *testing.T) {
	t.Parallel()
	url, stop := serveTestRoute(t, func(http.ResponseWriter, *http.Request) { panic(http.ErrAbortHandler) })
	if answer, err := send(t, url, "GET /test HTTP/1.1\r\nHost: example.com\r\n\r\n"); answer != "" {
		t.Errorf("the answer is %q, error %v, want none", answer, err)
	}
	log := stop()
	wantAll(t, log, `"route":"/test","status":0,"aborted":true`)
	wantNone(t, log, "ERROR")
}

func TestClientThatLeavesAnOperationIsNotAFailure(t *testing.T) {
	t.Parallel()
	length := func(body string) string { return fmt.Sprintf("Content-Length: %d\r\n\r\n%s", len(body), body) }
	for name, body := range map[string]string{
		"only JSON":       length(setupFor),
		"more after JSON": length(setupFor + strings.Repeat(" ", 8000)),
		"chunks":          fmt.Sprintf("Transfer-Encoding: chunked\r\n\r\n%x\r\n%s\r\n0\r\n\r\n", len(setupFor), setupFor),
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			dir := t.TempDir()
			p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
			// The setup cannot end while this transaction lasts.
			db, err := openSQLite(t.Context(), filepath.Join(dir, "duorabbit.sqlite"))
			if err != nil {
				t.Fatal(err)
			}
			blocking, err := db.BeginTx(t.Context(), nil)
			if err != nil {
				t.Fatal(err)
			}
			answer, err := send(t, p.url, "POST /api/setup HTTP/1.1\r\nHost: example.com\r\n"+body) // closes its side at once
			if answer != "" {
				t.Errorf("the answer is %q, error %v, want none", answer, err)
			}
			if err = errors.Join(blocking.Rollback(), db.Close()); err != nil {
				t.Error(err)
			}
			wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":true}`)
			log := p.stop()
			wantAll(t, log, "method=POST route=/api/setup status=0 aborted=true")
			wantNone(t, log, "ERROR")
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
			if _, err := send(t, url, "GET /test HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n"); err != nil {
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
	logger := newLogger(config{
		HTTPAddr: "", DataDir: "", LogFormat: "json", LogLevel: "debug",
		RetentionText: "", RetentionDays: 0, EventLimitText: "", EventLimit: 0, TrustedProxies: nil,
	}, &log)
	cancel, stopped := startWithTestRoute(t, listener, logger, data, route, defaultRetention, defaultEventLimit)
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
func send(t *testing.T, url, request string) (answer string, err error) {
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
	content, readErr := io.ReadAll(conn)
	return string(content), errors.Join(writeErr, shutErr, readErr, conn.Close())
}
