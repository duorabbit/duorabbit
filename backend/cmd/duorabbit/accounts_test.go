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
	"reflect"
	"regexp"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"testing/synctest"
	"time"
)

const (
	me         = `{"email":"me@example.com"}`
	setupFor   = `{"email":"me@example.com","password":"correct horse battery"}`
	wrongLogIn = `{"email":"me@example.com","password":"wrong horse battery"}`

	unauthenticated = `{"code":"unauthenticated"}`
	refusedLogIn    = `{"code":"invalid_credentials"}`
	tooManyAttempts = `{"code":"too_many_attempts"}`
	day             = 24 * time.Hour

	changePassword = `{"current_password":"correct horse battery","new_password":"staple magnet orbit"}`
	newLogIn       = `{"email":"me@example.com","password":"staple magnet orbit"}`
	refusedChange  = `{"code":"wrong_password"}`
)

func TestSetupCreatesTheFirstUserAndSignsThemIn(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":true}`)

	created := call(t, "POST", p.url+"/api/setup", `{"email":" Me@Example.COM ","password":"correct horse battery"}`, nil)
	wantReply(t, created, http.StatusCreated, me)
	wantNewSession(t, created)
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":false}`)
	wantReply(t, call(t, "GET", p.url+"/api/me", "", sessionOf(created)), http.StatusOK, me)

	p.stop()
	p = startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":false}`)
	wantReply(t, call(t, "GET", p.url+"/api/me", "", sessionOf(created)), http.StatusOK, me)
}

func TestLogInStartsOneMoreSession(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	first := call(t, "POST", p.url+"/api/setup", setupFor, nil)
	otherSpelling := strings.Replace(setupFor, "me@example.com", " Me@Example.COM ", 1)
	second := call(t, "POST", p.url+"/api/login", otherSpelling, sessionOf(first))
	wantReply(t, second, http.StatusOK, me)
	wantNewSession(t, second)

	p.stop()
	p = startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	third := call(t, "POST", p.url+"/api/login", setupFor, nil)
	wantReply(t, third, http.StatusOK, me)
	wantNewSession(t, third)
	for _, signedIn := range []reply{first, second, third} {
		wantReply(t, call(t, "GET", p.url+"/api/me", "", sessionOf(signedIn)), http.StatusOK, me)
	}
}

func TestRefusedLogInDoesNotTellWhy(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	wantReply(t, call(t, "POST", p.url+"/api/setup", setupFor, nil), http.StatusCreated, me)
	refused := func(body string) reply {
		got := call(t, "POST", p.url+"/api/login", body, nil)
		wantReply(t, got, http.StatusUnauthorized, refusedLogIn)
		got.header.Del("Date")
		return got
	}
	known := refused(wrongLogIn)
	for _, body := range []string{
		strings.Replace(setupFor, "me@", "nobody@", 1),
		strings.Replace(setupFor, "me@example.com", "me", 1), // nobody can have this address or these passwords
		`{"email":"me@example.com","password":"1234567"}`,
		`{}`,
		strings.Replace(setupFor, "correct", "Correct", 1), // a password is taken exactly as it is
		strings.Replace(setupFor, "correct", " correct", 1),
	} {
		if got := refused(body); !reflect.DeepEqual(got.header, known.header) {
			t.Errorf("%s has the headers %v, want %v", got.request, got.header, known.header)
		}
	}
}

func TestTenFailedLogInsLockTheAddress(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	wantReply(t, call(t, "POST", p.url+"/api/setup", setupFor, nil), http.StatusCreated, me)
	lock := func(rightPassword string) {
		wrong := strings.Replace(rightPassword, "correct", "wrong", 1)
		for range 5 {
			for _, body := range []string{wrong, strings.Replace(wrong, "@example.com", "@Example.COM ", 1)} {
				wantReply(t, call(t, "POST", p.url+"/api/login", body, nil), http.StatusUnauthorized, refusedLogIn)
			}
		}
		wantReply(t, call(t, "POST", p.url+"/api/login", rightPassword, nil), http.StatusTooManyRequests, tooManyAttempts)
	}
	unknown := strings.Replace(setupFor, "me@", "nobody@", 1)
	lock(unknown)
	wantReply(t, call(t, "POST", p.url+"/api/login", setupFor, nil), http.StatusOK, me) // and the other stays locked
	lock(setupFor)

	p.stop()
	p = startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	for _, rightPassword := range []string{unknown, setupFor} {
		wantReply(t, call(t, "POST", p.url+"/api/login", rightPassword, nil), http.StatusTooManyRequests, tooManyAttempts)
	}
}

func TestLogInResetsTheCountOfFailedOnes(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	wantReply(t, call(t, "POST", p.url+"/api/setup", setupFor, nil), http.StatusCreated, me)
	for range 9 {
		wantReply(t, call(t, "POST", p.url+"/api/login", wrongLogIn, nil), http.StatusUnauthorized, refusedLogIn)
	}
	otherSpelling := strings.Replace(setupFor, "me@example.com", " Me@Example.COM ", 1)
	wantReply(t, call(t, "POST", p.url+"/api/login", otherSpelling, nil), http.StatusOK, me)
	wantReply(t, call(t, "POST", p.url+"/api/login", wrongLogIn, nil), http.StatusUnauthorized, refusedLogIn)
}

func TestManyLogInsAtOnceDoNotPassTheLimit(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	wantReply(t, call(t, "POST", p.url+"/api/setup", setupFor, nil), http.StatusCreated, me)
	replies := make([]reply, 20)
	var all sync.WaitGroup
	for i := range replies {
		all.Go(func() { replies[i] = call(t, "POST", p.url+"/api/login", wrongLogIn, nil) })
	}
	all.Wait()
	checked := 0
	for _, got := range replies {
		if got.status == http.StatusUnauthorized {
			checked++
			continue
		}
		wantReply(t, got, http.StatusTooManyRequests, tooManyAttempts)
	}
	if checked != 10 {
		t.Errorf("%d passwords were checked, want 10", checked)
	}
}

func TestImpossibleLogInsDoNotCount(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	wantReply(t, call(t, "POST", p.url+"/api/setup", setupFor, nil), http.StatusCreated, me)
	for _, body := range []string{
		`{"email":"me@example.com","password":"1234567"}`,
		strings.Replace(setupFor, "me@example.com", "me", 1),
	} {
		for range 11 {
			wantReply(t, call(t, "POST", p.url+"/api/login", body, nil), http.StatusUnauthorized, refusedLogIn)
		}
	}
	wantReply(t, call(t, "POST", p.url+"/api/login", setupFor, nil), http.StatusOK, me)
}

func TestLockEnds15MinutesAfterTheFirstFailedLogIn(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		wantReply(t, request("POST", "/api/setup", setupFor, nil), http.StatusCreated, me)
		for range 10 {
			wantReply(t, request("POST", "/api/login", wrongLogIn, nil), http.StatusUnauthorized, refusedLogIn)
			time.Sleep(time.Minute)
		}
		for _, test := range []struct {
			pause      time.Duration
			retryAfter string
		}{
			{0, "300"},
			{5*time.Minute - 1001*time.Millisecond, "2"},
			{time.Second, "1"},
		} {
			time.Sleep(test.pause)
			locked := request("POST", "/api/login", setupFor, nil)
			wantReply(t, locked, http.StatusTooManyRequests, tooManyAttempts)
			if got := locked.header.Get("Retry-After"); got != test.retryAfter {
				t.Errorf("Retry-After is %q, want %q", got, test.retryAfter)
			}
		}
		time.Sleep(time.Millisecond)
		wantReply(t, request("POST", "/api/login", setupFor, nil), http.StatusOK, me)
	})
}

func TestLogOutEndsOnlyTheSessionOfTheCookie(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	laptop := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	phone := sessionOf(call(t, "POST", p.url+"/api/login", setupFor, nil))
	for _, header := range []http.Header{
		nil,
		{"Cookie": {"__Host-session="}},
		{"Cookie": {"__Host-session=%zz"}},
		laptop,
		laptop, // once more
	} {
		got := call(t, "POST", p.url+"/api/logout", "", header)
		if got.status != http.StatusNoContent || got.body != "" || got.header.Get("Cache-Control") != "no-store" {
			t.Errorf("%s = %d %q with the headers %v, want 204, no body and no-store",
				got.request, got.status, got.body, got.header)
		}
		const removed = "__Host-session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax"
		if cookie := got.header.Get("Set-Cookie"); cookie != removed {
			t.Errorf("%s gave the cookie %q, want %q", got.request, cookie, removed)
		}
	}
	wantReply(t, call(t, "GET", p.url+"/api/me", "", laptop), http.StatusUnauthorized, unauthenticated)
	wantReply(t, call(t, "GET", p.url+"/api/me", "", phone), http.StatusOK, me)
}

func TestPasswordChangeLeavesOnlyOneNewSession(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	laptop := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	phone := sessionOf(call(t, "POST", p.url+"/api/login", setupFor, nil))
	// The same hash shows that the change is about one user and not about a password.
	changeSQLite(t, dir, `INSERT INTO users (email, password_hash, created_at)
		SELECT 'colleague@example.com', password_hash, 0 FROM users`)
	const colleague = `{"email":"colleague@example.com"}`
	colleagueLogIn := strings.Replace(setupFor, "me@", "colleague@", 1)
	another := sessionOf(call(t, "POST", p.url+"/api/login", colleagueLogIn, nil))

	changed := call(t, "POST", p.url+"/api/password", changePassword, laptop)
	if changed.status != http.StatusNoContent || changed.body != "" || changed.header.Get("Cache-Control") != "no-store" {
		t.Errorf("%s = %d %q with the headers %v, want 204, no body and no-store",
			changed.request, changed.status, changed.body, changed.header)
	}
	wantNewSession(t, changed)

	wantReply(t, call(t, "GET", p.url+"/api/me", "", sessionOf(changed)), http.StatusOK, me)
	for _, ended := range []http.Header{laptop, phone} {
		wantReply(t, call(t, "GET", p.url+"/api/me", "", ended), http.StatusUnauthorized, unauthenticated)
	}
	wantReply(t, call(t, "POST", p.url+"/api/login", setupFor, nil), http.StatusUnauthorized, refusedLogIn)
	wantReply(t, call(t, "POST", p.url+"/api/login", newLogIn, nil), http.StatusOK, me)
	wantReply(t, call(t, "GET", p.url+"/api/me", "", another), http.StatusOK, colleague)
	wantReply(t, call(t, "POST", p.url+"/api/login", colleagueLogIn, nil), http.StatusOK, colleague)
}

func TestRefusedPasswordChangeCostsNoAttempt(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	laptop := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	phone := sessionOf(call(t, "POST", p.url+"/api/login", setupFor, nil))
	const right, good = "correct horse battery", "staple magnet orbit"
	for _, test := range []struct {
		currentPassword, newPassword string
		status                       int
		code                         string
	}{
		{right, "", http.StatusBadRequest, "invalid_password"},
		{right, "1234567", http.StatusBadRequest, "invalid_password"},
		{right, strings.Repeat("a", 129), http.StatusBadRequest, "invalid_password"},
		{right, "правильний кінь", http.StatusBadRequest, "invalid_password"},
		{right, right, http.StatusBadRequest, "same_password"},
		{right, "Password1", http.StatusBadRequest, "weak_password"},
		{right, "me@example.com", http.StatusBadRequest, "weak_password"},
		{"", good, http.StatusForbidden, "wrong_password"}, // nobody can have these
		{"1234567", good, http.StatusForbidden, "wrong_password"},
		{"", "", http.StatusBadRequest, "invalid_password"}, // the new password comes first
		{"Password1", "Password1", http.StatusBadRequest, "same_password"},
		{"wrong horse battery", "Password1", http.StatusBadRequest, "weak_password"},
	} {
		body := fmt.Sprintf(`{"current_password":%q,"new_password":%q}`, test.currentPassword, test.newPassword)
		for range 11 {
			refused := call(t, "POST", p.url+"/api/password", body, laptop)
			wantReply(t, refused, test.status, fmt.Sprintf(`{"code":%q}`, test.code))
			if cookie := refused.header.Get("Set-Cookie"); cookie != "" {
				t.Errorf("%s gave the cookie %q", refused.request, cookie)
			}
		}
	}
	for _, session := range []http.Header{laptop, phone} {
		wantReply(t, call(t, "GET", p.url+"/api/me", "", session), http.StatusOK, me)
	}
	wantReply(t, call(t, "POST", p.url+"/api/login", setupFor, nil), http.StatusOK, me)
}

func TestWrongPasswordsInLogInAndInChangeCountTogether(t *testing.T) {
	t.Parallel()
	for name, test := range map[string]struct{ logIns, changes int }{
		"only changes": {0, 10},
		"only logins":  {10, 0},
		"both":         {5, 5},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			p := startProgram(t, map[string]string{}, fstest.MapFS{})
			session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
			for range test.logIns {
				wantReply(t, call(t, "POST", p.url+"/api/login", wrongLogIn, nil), http.StatusUnauthorized, refusedLogIn)
			}
			wrongChange := strings.Replace(changePassword, "correct", "wrong", 1)
			for range test.changes {
				wantReply(t, call(t, "POST", p.url+"/api/password", wrongChange, session), http.StatusForbidden, refusedChange)
			}
			for _, locked := range []reply{
				call(t, "POST", p.url+"/api/login", setupFor, nil),
				call(t, "POST", p.url+"/api/password", changePassword, session),
			} {
				wantReply(t, locked, http.StatusTooManyRequests, tooManyAttempts)
				if locked.header.Get("Retry-After") == "" {
					t.Errorf("%s has no Retry-After", locked.request)
				}
			}
			wantReply(t, call(t, "GET", p.url+"/api/me", "", session), http.StatusOK, me)
		})
	}
}

func TestPasswordChangeResetsTheCountOfWrongPasswords(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	for range 9 {
		wantReply(t, call(t, "POST", p.url+"/api/login", wrongLogIn, nil), http.StatusUnauthorized, refusedLogIn)
	}
	changed := call(t, "POST", p.url+"/api/password", changePassword, session)
	if changed.status != http.StatusNoContent {
		t.Errorf("%s = %d, want 204", changed.request, changed.status)
	}
	wantReply(t, call(t, "POST", p.url+"/api/login", wrongLogIn, nil), http.StatusUnauthorized, refusedLogIn)
}

func TestSessionEndsAfter30DaysWithoutUse(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		idle := sessionOf(request("POST", "/api/setup", setupFor, nil))
		used := sessionOf(request("POST", "/api/login", setupFor, nil))

		time.Sleep(30*day - time.Millisecond)
		wantReply(t, request("GET", "/api/me", "", used), http.StatusOK, me)
		time.Sleep(time.Millisecond)
		wantReply(t, request("GET", "/api/me", "", idle), http.StatusUnauthorized, unauthenticated)
		wantReply(t, request("GET", "/api/me", "", used), http.StatusOK, me)
	})
}

func TestUseOfASessionCountsOnceADay(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		early := sessionOf(request("POST", "/api/setup", setupFor, nil))
		late := sessionOf(request("POST", "/api/login", setupFor, nil))

		time.Sleep(day - time.Millisecond)
		wantReply(t, request("GET", "/api/me", "", early), http.StatusOK, me)
		time.Sleep(time.Millisecond)
		wantReply(t, request("GET", "/api/me", "", late), http.StatusOK, me)

		time.Sleep(29 * day) // only the use a whole day after the login has made its session longer
		wantReply(t, request("GET", "/api/me", "", early), http.StatusUnauthorized, unauthenticated)
		wantReply(t, request("GET", "/api/me", "", late), http.StatusOK, me)
	})
}

func TestSessionEndsAfter90DaysHoweverActive(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		for _, pause := range []time.Duration{29 * day, 29 * day, 29 * day, 3*day - time.Millisecond} {
			time.Sleep(pause)
			wantReply(t, request("GET", "/api/me", "", session), http.StatusOK, me)
		}
		time.Sleep(time.Millisecond)
		wantReply(t, request("GET", "/api/me", "", session), http.StatusUnauthorized, unauthenticated)
	})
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
			body := fmt.Sprintf(`{"email":"me%d@example.com","password":"correct horse battery"}`, i)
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
		wantReply(t, setUp(email, "correct horse battery"), http.StatusBadRequest, `{"code":"invalid_email"}`)
	}
	for _, password := range []string{"", "1234567", strings.Repeat("a", 129), "правильний кінь"} {
		wantReply(t, setUp("me@example.com", password), http.StatusBadRequest, `{"code":"invalid_password"}`)
	}
	for _, weak := range []struct{ email, password string }{
		{"me@example.com", "Password1"},
		{"me@example.com", "me@example.com"},
		{"me@zelenyhai.io", "zelenyhai2026"},
		{"me@example.com", strings.Repeat("a", 40) + "k7#Vq9!xTz2&"},
	} {
		wantReply(t, setUp(weak.email, weak.password), http.StatusBadRequest, `{"code":"weak_password"}`)
	}
	wantReply(t, call(t, "POST", p.url+"/api/setup", `{}`, nil), http.StatusBadRequest, `{"code":"invalid_email"}`)
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":true}`)
	wantReply(t, setUp("me@example.com", "kq7#Vm2x"), http.StatusCreated, me)

	p = startProgram(t, map[string]string{}, fstest.MapFS{})
	wantReply(t, setUp("me@example.com", strings.Repeat("correct horse battery ", 6)[:128]), http.StatusCreated, me)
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
		wantReply(t, call(t, "GET", p.url+"/api/me", "", header), http.StatusUnauthorized, unauthenticated)
		wantReply(t, call(t, "POST", p.url+"/api/password", changePassword, header), http.StatusUnauthorized, unauthenticated)
		// The body is read before the session is checked.
		wantReply(t, call(t, "POST", p.url+"/api/password", "not JSON", header), http.StatusBadRequest, `{"code":"invalid_request"}`)
	}
	wantReply(t, call(t, "GET", p.url+"/api/me", "", signedIn), http.StatusOK, me)
	wantReply(t, call(t, "POST", p.url+"/api/login", setupFor, nil), http.StatusOK, me)
}

func TestPageOfAnotherOriginCannotChangeAnything(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	refuse := func(path, body string, session http.Header) {
		for _, header := range []http.Header{
			{"Sec-Fetch-Site": {"cross-site"}},
			{"Sec-Fetch-Site": {"same-site"}},
			{"Origin": {"https://evil.example"}},
			{"Origin": {"null"}},
		} {
			maps.Copy(header, session)
			got := call(t, "POST", p.url+path, body, header)
			wantReply(t, got, http.StatusForbidden, `{"code":"cross_origin"}`)
			if cookie := got.header.Get("Set-Cookie"); cookie != "" {
				t.Errorf("%s gave the cookie %q", got.request, cookie)
			}
		}
	}
	own := http.Header{"Sec-Fetch-Site": {"same-origin"}, "Origin": {p.url}}

	refuse("/api/setup", setupFor, nil)
	refuse("/api/setup", "not JSON", nil)
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":true}`)
	wantReply(t, call(t, "POST", p.url+"/api/setup", setupFor, own), http.StatusCreated, me)

	refuse("/api/login", setupFor, nil)
	signedIn := call(t, "POST", p.url+"/api/login", setupFor, own)
	wantReply(t, signedIn, http.StatusOK, me)

	refuse("/api/password", changePassword, sessionOf(signedIn)) // it would end the session
	refuse("/api/logout", "", sessionOf(signedIn))
	wantReply(t, call(t, "GET", p.url+"/api/me", "", sessionOf(signedIn)), http.StatusOK, me)
	maps.Copy(own, sessionOf(signedIn))
	call(t, "POST", p.url+"/api/logout", "", own)
	wantReply(t, call(t, "GET", p.url+"/api/me", "", sessionOf(signedIn)), http.StatusUnauthorized, unauthenticated)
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
		{setupFor + strings.Repeat(" ", limit), http.StatusRequestEntityTooLarge, tooLarge},
	} {
		wantReply(t, call(t, "POST", p.url+"/api/setup", test.body, nil), test.status, test.want)
	}
	wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":true}`)

	more := `{"unknown":[1],"email":"me@example.com","password":"correct horse battery"}` + strings.Repeat(" }", 1000)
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
		"password": []byte("correct horse battery"), "token": []byte(token), "decoded token": raw,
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
func call(t *testing.T, method, url, body string, header http.Header) reply {
	t.Helper()
	client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
	return callWith(t, client, method, url, body, header)
}

func callWith(t *testing.T, client *http.Client, method, url, body string, header http.Header) (got reply) {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), method, url, strings.NewReader(body))
	if err != nil {
		t.Error(err)
		return got
	}
	maps.Copy(req.Header, header)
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

func wantNewSession(t *testing.T, signedIn reply) {
	t.Helper()
	cookie := signedIn.header.Get("Set-Cookie")
	attributes := regexp.MustCompile(
		`^__Host-session=[\w-]{43}; Path=/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax$`)
	if !attributes.MatchString(cookie) {
		t.Errorf("%s gave the cookie %q, want %s", signedIn.request, cookie, attributes)
	}
}

// sessionOf sends the cookie back as a header: the client of Go keeps a Secure cookie away from HTTP.
func sessionOf(signedIn reply) http.Header {
	cookie, _, _ := strings.Cut(signedIn.header.Get("Set-Cookie"), ";")
	return http.Header{"Cookie": {cookie}}
}
