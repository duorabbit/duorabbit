package main

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
)

const (
	me       = `{"email":"me@example.com"}`
	setupFor = `{"email":"me@example.com","password":"correct horse"}`
)

func TestSetupCreatesTheFirstUserAndSignsThemIn(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":true}`)

	created := call(t, "POST", p.url+"/api/setup", `{"email":" Me@Example.COM ","password":"correct horse"}`, nil)
	wantReply(t, created, http.StatusCreated, me)
	cookie := created.header.Get("Set-Cookie")
	attributes := regexp.MustCompile(
		`^__Host-session=[\w-]{43}; Path=/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax$`)
	if !attributes.MatchString(cookie) {
		t.Errorf("the cookie is %q, want %s", cookie, attributes)
	}
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":false}`)
	wantReply(t, call(t, "GET", p.url+"/api/me", "", sessionOf(created)), http.StatusOK, me)

	p.stop()
	p = startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":false}`)
	wantReply(t, call(t, "GET", p.url+"/api/me", "", sessionOf(created)), http.StatusOK, me)
}

func TestSetupWorksOnce(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	first := call(t, "POST", p.url+"/api/setup", setupFor, nil)
	wantReply(t, first, http.StatusCreated, me)
	for _, body := range []string{
		setupFor,
		`{"email":"other@example.com","password":"battery staple"}`,
		`{}`, // the rules for the address and the password no longer matter
	} {
		again := call(t, "POST", p.url+"/api/setup", body, nil)
		wantReply(t, again, http.StatusConflict, `{"code":"already_set_up"}`)
		if cookie := again.header.Get("Set-Cookie"); cookie != "" {
			t.Errorf("the refused setup gave the cookie %q", cookie)
		}
	}
	wantReply(t, call(t, "GET", p.url+"/api/me", "", sessionOf(first)), http.StatusOK, me)
}

func TestOneOfManySetupsAtOnceWins(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	replies := make([]reply, 8)
	var all sync.WaitGroup
	for i := range replies {
		all.Go(func() {
			body := fmt.Sprintf(`{"email":"me%d@example.com","password":"correct horse"}`, i)
			replies[i] = call(t, "POST", p.url+"/api/setup", body, nil)
		})
	}
	all.Wait()
	winners := 0
	for i, got := range replies {
		if got.status == http.StatusCreated {
			winners++
			wantReply(t, call(t, "GET", p.url+"/api/me", "", sessionOf(got)), http.StatusOK,
				fmt.Sprintf(`{"email":"me%d@example.com"}`, i))
			continue
		}
		wantReply(t, got, http.StatusConflict, `{"code":"already_set_up"}`)
	}
	if winners != 1 {
		t.Errorf("%d setups succeeded, want 1", winners)
	}
}

func TestRefusedSetupStaysOpen(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	setUp := func(email, password string) reply {
		return call(t, "POST", p.url+"/api/setup", fmt.Sprintf(`{"email":%q,"password":%q}`, email, password), nil)
	}
	for _, email := range []string{"", "me", "me@localhost", "пошта@example.com"} {
		wantReply(t, setUp(email, "correct horse"), http.StatusBadRequest, `{"code":"invalid_email"}`)
	}
	for _, password := range []string{"", "1234567", strings.Repeat("a", 129), "правильний кінь"} {
		wantReply(t, setUp("me@example.com", password), http.StatusBadRequest, `{"code":"invalid_password"}`)
	}
	wantReply(t, call(t, "POST", p.url+"/api/setup", `{}`, nil), http.StatusBadRequest, `{"code":"invalid_email"}`)
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":true}`)
	wantReply(t, setUp("me@example.com", "12345678"), http.StatusCreated, me)

	p = startProgram(t, map[string]string{}, fstest.MapFS{})
	wantReply(t, setUp("me@example.com", strings.Repeat("a", 128)), http.StatusCreated, me)
}

func TestClosedOperationNeedsALiveSession(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	signedIn := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	token := strings.TrimPrefix(signedIn.Get("Cookie"), "__Host-session=")
	for _, header := range []http.Header{
		nil,
		{"Cookie": {"__Host-session="}},
		{"Cookie": {"__Host-session=" + strings.Repeat("a", 43)}},
		{"Cookie": {"session=" + token}},
	} {
		wantReply(t, call(t, "GET", p.url+"/api/me", "", header), http.StatusUnauthorized, `{"code":"unauthenticated"}`)
	}
	wantReply(t, call(t, "GET", p.url+"/api/me", "", signedIn), http.StatusOK, me)
}

func TestPageOfAnotherOriginCannotSetUp(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	for _, header := range []http.Header{
		{"Sec-Fetch-Site": {"cross-site"}},
		{"Sec-Fetch-Site": {"same-site"}},
		{"Origin": {"https://evil.example"}},
		{"Origin": {"null"}},
	} {
		for _, body := range []string{setupFor, "not JSON"} {
			wantReply(t, call(t, "POST", p.url+"/api/setup", body, header), http.StatusForbidden, `{"code":"cross_origin"}`)
		}
	}
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":true}`)

	own := http.Header{"Sec-Fetch-Site": {"same-origin"}, "Origin": {p.url}}
	wantReply(t, call(t, "POST", p.url+"/api/setup", setupFor, own), http.StatusCreated, me)
}

func TestOnlyReadableJSONReachesAnOperation(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	const invalid, tooLarge = `{"code":"invalid_request"}`, `{"code":"request_too_large"}`
	const limit = 64 << 10
	// The password fills the JSON up to the given size.
	sized := func(size int) string {
		const start, end = `{"email":"me@example.com","password":"`, `"}`
		return start + strings.Repeat("a", size-len(start)-len(end)) + end
	}
	for _, test := range []struct {
		body   string
		status int
		want   string
	}{
		{"", http.StatusBadRequest, invalid},
		{`email=me@example.com`, http.StatusBadRequest, invalid},
		{`{"email":"me@example.com",`, http.StatusBadRequest, invalid},
		{`{"email":"me@example.com","password":12345678}`, http.StatusBadRequest, invalid},
		{`[]`, http.StatusBadRequest, invalid},
		{sized(limit), http.StatusBadRequest, `{"code":"invalid_password"}`},
		{sized(limit + 1), http.StatusRequestEntityTooLarge, tooLarge},
		{sized(1 << 20), http.StatusRequestEntityTooLarge, tooLarge},
	} {
		wantReply(t, call(t, "POST", p.url+"/api/setup", test.body, nil), test.status, test.want)
	}
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":true}`)

	more := `{"unknown":[1],"email":"me@example.com","password":"correct horse"}` + strings.Repeat(" }", limit)
	wantReply(t, call(t, "POST", p.url+"/api/setup", more, nil), http.StatusCreated, me)
}

func TestStolenDatabaseGivesNeitherThePasswordNorASession(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	created := call(t, "POST", p.url+"/api/setup", setupFor, nil)
	wantReply(t, created, http.StatusCreated, me)
	p.stop()

	token := strings.TrimPrefix(sessionOf(created).Get("Cookie"), "__Host-session=")
	raw, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil {
		t.Fatal(err)
	}
	content, err := fs.ReadFile(os.DirFS(dir), "duorabbit.sqlite")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(content, []byte("me@example.com")) {
		t.Error("the address is not in the file, so the test looks in a wrong place")
	}
	for name, secret := range map[string][]byte{
		"password": []byte("correct horse"), "token": []byte(token), "decoded token": raw,
	} {
		if bytes.Contains(content, secret) {
			t.Errorf("the %s is in the file", name)
		}
	}
}

type reply struct {
	request string
	status  int
	body    string
	header  http.Header
}

// call sends only the headers that it is given, and none of those that a browser adds. It may run in a
// goroutine of the test.
func call(t *testing.T, method, url, body string, header http.Header) (got reply) {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), method, url, strings.NewReader(body))
	if err != nil {
		t.Error(err)
		return got
	}
	maps.Copy(req.Header, header)
	client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
	resp, err := client.Do(req)
	if err != nil {
		t.Error(err)
		return got
	}
	defer func() {
		if err = resp.Body.Close(); err != nil {
			t.Error(err)
		}
	}()
	content, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Error(err)
	}
	request := fmt.Sprintf("%s %s %.60q %v", method, req.URL.Path, body, header)
	return reply{request, resp.StatusCode, string(content), resp.Header}
}

func wantReply(t *testing.T, got reply, status int, body string) {
	t.Helper()
	if got.status != status || got.body != body+"\n" || got.header.Get("Cache-Control") != "no-store" {
		t.Errorf("%s = %d %s with Cache-Control %q, want %d %s and no-store",
			got.request, got.status, got.body, got.header.Get("Cache-Control"), status, body)
	}
}

// sessionOf sends the cookie back as a header: the client of Go keeps a Secure cookie away from HTTP.
func sessionOf(signedIn reply) http.Header {
	cookie, _, _ := strings.Cut(signedIn.header.Get("Set-Cookie"), ";")
	return http.Header{"Cookie": {cookie}}
}
