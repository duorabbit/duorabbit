package main

import (
	"bytes"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"net/http"
	"os"
	"strings"
	"testing"
	"testing/fstest"
	"testing/synctest"
	"time"
)

const (
	firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0"
	safari  = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) " +
		"Version/26.0 Safari/605.1.15"
)

// visit is what a visitor is made of. The test connects from 127.0.0.1, which a proxy on the same machine has, so
// the address comes in X-Forwarded-For.
type visit struct{ page, address, userAgent string }

func (v visit) header() http.Header {
	header := asScript()
	maps.Copy(header, http.Header{"X-Forwarded-For": {v.address}, "User-Agent": {v.userAgent}})
	return header
}

func TestVisitorIsOneAddressAndBrowserOnOneSite(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	same := visit{"https://example.com/", "203.0.113.7", firefox}
	inIPv6 := visit{same.page, "2001:db8:1:2::7", firefox}
	tests := []struct {
		name          string
		first, second visit
		visitors      int
	}{
		{"the same address and browser", same, same, 1},
		{"another address", same, visit{same.page, "203.0.113.8", firefox}, 2},
		{"another browser", same, visit{same.page, same.address, safari}, 2},
		{"IPv4 inside IPv6", same, visit{same.page, "::ffff:203.0.113.7", firefox}, 1},
		{"IPv6 in the same /64", inIPv6, visit{same.page, "2001:db8:1:2:ffff:ffff:ffff:ffff", firefox}, 1},
		{"IPv6 in another /64", inIPv6, visit{same.page, "2001:db8:1:3::7", firefox}, 2},
		{
			"another subdomain of the site",
			visit{"https://www.example.com/", same.address, firefox},
			visit{"https://app.example.com/", same.address, firefox},
			1,
		},
		{"another site", same, visit{"https://example.org/", same.address, firefox}, 2},
	}
	projects := make([]string, len(tests))
	for i, test := range tests {
		projects[i] = createShop(t, p.url, session)
		for _, v := range []visit{test.first, test.second} {
			wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(projects[i], v.page), v.header()))
		}
	}
	other := createShop(t, p.url, session) // the same visitor in another project counts there too
	wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(other, same.page), same.header()))

	for i, test := range tests {
		if got := waitForToday(t, p.url, session, projects[i], 2); got != test.visitors {
			t.Errorf("%s: %d visitors, want %d", test.name, got, test.visitors)
		}
	}
	if got := waitForToday(t, p.url, session, other, 1); got != 1 {
		t.Errorf("the other project has %d visitors, want 1", got)
	}

	p.stop()
	wantNoneInFiles(t, dir, "203.0.113.7", "203.0.113.8", "2001:db8:1:2::7", "2001:db8:1:2:ffff:ffff:ffff:ffff",
		"2001:db8:1:3::7", firefox, safari)
}

// wantNoneInFiles looks for secrets in the files of both databases.
func wantNoneInFiles(t *testing.T, dir string, secrets ...string) {
	t.Helper()
	files := os.DirFS(dir)
	entries, err := fs.ReadDir(files, ".")
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		if entry.IsDir() { // duorabbit.duckdb.tmp
			continue
		}
		name := entry.Name()
		content, err := fs.ReadFile(files, name)
		if err != nil {
			t.Fatal(err)
		}
		for _, secret := range secrets {
			if bytes.Contains(content, []byte(secret)) {
				t.Errorf("%s has %s", name, secret)
			}
		}
	}
}

func TestClientIsTheFirstAddressFromTheRightThatIsNotATrustedProxy(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	tests := []struct {
		name          string
		first, second []string // the headers X-Forwarded-For
		visitors      int
	}{
		{
			"a made-up address, the client and a proxy",
			[]string{"198.51.100.1, 203.0.113.7,10.0.0.2"},
			[]string{"203.0.113.7"},
			1,
		},
		{"the same in two headers", []string{"198.51.100.1, 203.0.113.7", "10.0.0.2"}, []string{"203.0.113.7"}, 1},
		{"what is not an address", []string{"203.0.113.7, unknown, 10.0.0.2"}, []string{"10.0.0.2"}, 1},
		{"an address with a port", []string{"203.0.113.7:51234, 10.0.0.2"}, []string{"203.0.113.7"}, 1},
		{"an IPv6 address with a port", []string{"[2001:db8::7]:443, 10.0.0.2"}, []string{"2001:db8::7"}, 1},
		{"only proxies, the leftmost differs", []string{"10.0.0.3, ::1, 10.0.0.2"}, []string{"10.0.0.4, 10.0.0.2"}, 2},
	}
	projects := make([]string, len(tests))
	for i, test := range tests {
		projects[i] = createShop(t, p.url, session)
		for _, chain := range [][]string{test.first, test.second} {
			header := visit{"https://example.com/", "", firefox}.header()
			header["X-Forwarded-For"] = chain
			wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(projects[i], "https://example.com/"), header))
		}
	}
	for i, test := range tests {
		if got := waitForToday(t, p.url, session, projects[i], 2); got != test.visitors {
			t.Errorf("%s: %d visitors, want %d", test.name, got, test.visitors)
		}
	}
}

func TestOnlyTrustedProxiesNameTheClient(t *testing.T) {
	t.Parallel()
	for proxies, visitors := range map[string]int{
		"10.0.0.0/8, ::1":                        1,
		"":                                       1,
		" 10.0.0.0/8 ,127.0.0.1 , 2001:db8::/32": 2,
	} {
		p := startProgram(t, map[string]string{"TRUSTED_PROXIES": proxies}, fstest.MapFS{})
		session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
		id := createShop(t, p.url, session)
		for _, address := range []string{"203.0.113.7", "203.0.113.8"} {
			sent := visit{"https://example.com/", address, firefox}
			wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, sent.page), sent.header()))
		}
		if got := waitForToday(t, p.url, session, id, 2); got != visitors {
			t.Errorf("TRUSTED_PROXIES=%q: %d visitors, want %d", proxies, got, visitors)
		}
	}
}

func TestEventOfATrustedProxyWithoutXForwardedForIsWarnedOfOnce(t *testing.T) {
	t.Parallel()
	const warning = `level=WARN msg="an event came from a trusted proxy without X-Forwarded-For`
	for proxies, warnings := range map[string]int{"127.0.0.1": 1, "": 0} {
		p := startProgram(t, map[string]string{"TRUSTED_PROXIES": proxies}, fstest.MapFS{})
		session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
		id := createShop(t, p.url, session)
		for _, header := range []http.Header{asScript(), asScript(), visit{"", "203.0.113.7", firefox}.header()} {
			wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, "https://example.com/"), header))
		}
		if log := p.startLog + p.stop(); strings.Count(log, warning) != warnings {
			t.Errorf("TRUSTED_PROXIES=%q: want the warning %d times, the log is\n%s", proxies, warnings, log)
		}
	}
}

func TestSaltOutlivesARestart(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	sent := visit{"https://example.com/", "203.0.113.7", firefox}
	wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, sent.page), sent.header()))
	p.stop()

	p = startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, sent.page), sent.header()))
	if got := waitForToday(t, p.url, session, id, 2); got != 1 {
		t.Errorf("%d visitors, want 1", got)
	}
}

func TestEventsAtOnceShareOneSalt(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		blocking := holdWrites(t, data.sqlite)
		answers := make(chan reply)
		for range 2 {
			go func() {
				sent := visit{"https://example.com/", "203.0.113.7", firefox}
				answers <- request("POST", "/api/event", pageview(id, sent.page), sent.header())
			}()
		}
		synctest.Wait() // until both have found no salt and wait to create one
		if err := blocking.Rollback(); err != nil {
			t.Fatal(err)
		}
		for range 2 {
			wantAccepted(t, <-answers)
		}
		waitForTheWrite()
		wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-01", "", session),
			http.StatusOK, `[{"date":"2000-01-01","pageviews":2,"visitors":1}]`)
	})
}

// sendFrom sends a view through what startInMemory returns, from the client at address.
func sendFrom(
	t *testing.T, request func(method, path, body string, header http.Header) reply, id, address string,
) {
	t.Helper()
	sent := visit{"https://example.com/", address, firefox}
	wantAccepted(t, request("POST", "/api/event", pageview(id, sent.page), sent.header()))
}

func TestVisitAroundMidnightCountsOnBothDays(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "Europe/Kyiv")

		time.Sleep(21*time.Hour + 30*time.Minute) // 23:30 in Kyiv
		sendFrom(t, request, id, "203.0.113.7")
		time.Sleep(time.Hour)
		sendFrom(t, request, id, "203.0.113.7")
		sendFrom(t, request, id, "203.0.113.8")
		waitForTheWrite()
		wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-02", "", session),
			http.StatusOK,
			`[{"date":"2000-01-01","pageviews":1,"visitors":1},{"date":"2000-01-02","pageviews":2,"visitors":2}]`)
	})
}

func TestEndedSaltIsGoneAnHourAfterMidnight(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log bytes.Buffer
		request, data := startWithStorage(t, &log, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		// Midnight there comes between two cleanups.
		id := createInMemory(t, request, session, "Asia/Kolkata")
		salts := func(want int) {
			t.Helper()
			var count int
			if err := data.sqlite.QueryRowContext(t.Context(), "SELECT count(*) FROM salts").Scan(&count); err != nil ||
				count != want {
				t.Errorf("SQLite has %d salts, %v, want %d", count, err, want)
			}
		}
		rename := func(from, to string) {
			t.Helper()
			if _, err := data.sqlite.ExecContext(t.Context(), "ALTER TABLE "+from+" RENAME TO "+to); err != nil {
				t.Fatal(err)
			}
		}

		time.Sleep(18 * time.Hour) // 23:30 in Kolkata
		sendFrom(t, request, id, "203.0.113.7")
		time.Sleep(45 * time.Minute)
		sendFrom(t, request, id, "203.0.113.7")
		salts(2)
		rename("projects", "away") // the erase of the projects that are due fails
		time.Sleep(15 * time.Minute)
		synctest.Wait()
		rename("away", "projects")
		salts(1)
		wantAll(t, log.String(), "could not erase the projects that are due")
	})
}

func TestSaltLastsToMidnightOfTheZoneItWasCreatedIn(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		zone := func(name string) {
			t.Helper()
			wantReply(t, request("PUT", "/api/projects/"+id, fmt.Sprintf(`{"name":"Shop","time_zone":%q,"allowed_domains":[]}`, name), session),
				http.StatusOK, testProject{`"Shop"`, `""`, fmt.Sprintf("%q", name), `[]`}.json(id))
		}
		days := func(from, to, want string) {
			t.Helper()
			wantReply(t, request("GET", "/api/projects/"+id+"/stats?from="+from+"&to="+to, "", session), http.StatusOK, want)
		}

		time.Sleep(2 * time.Hour)
		sendFrom(t, request, id, "203.0.113.7")
		time.Sleep(10 * time.Hour)
		zone("America/New_York") // at 07:00 there
		time.Sleep(11 * time.Hour)
		sendFrom(t, request, id, "203.0.113.7") // the salt of UTC lasts until midnight there
		time.Sleep(2 * time.Hour)
		sendFrom(t, request, id, "203.0.113.7") // 20:00 in New York, with a new salt
		waitForTheWrite()
		days("1999-12-31", "2000-01-01",
			`[{"date":"1999-12-31","pageviews":1,"visitors":1},{"date":"2000-01-01","pageviews":2,"visitors":2}]`)
		zone("UTC")
		days("2000-01-01", "2000-01-02",
			`[{"date":"2000-01-01","pageviews":2,"visitors":1},{"date":"2000-01-02","pageviews":1,"visitors":1}]`)
	})
}

func TestSaltEndsWhenTheDayBeginsAlsoWhenTheClockSkipsMidnight(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "America/Santiago")

		// Santiago went from 00:00 to 01:00 on 15 October 2000. The fake time begins on 1 January.
		time.Sleep(time.Date(2000, 10, 15, 3, 10, 0, 0, time.UTC).Sub(time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)))
		sendFrom(t, request, id, "203.0.113.7") // 23:10 there
		time.Sleep(40 * time.Minute)
		sendFrom(t, request, id, "203.0.113.7")
		time.Sleep(40 * time.Minute) // past a cleanup, at 01:00 on 15 October there
		sendFrom(t, request, id, "203.0.113.7")
		waitForTheWrite()
		session = sessionOf(request("POST", "/api/login", setupFor, nil)) // the first one is over
		wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-10-14&to=2000-10-15", "", session),
			http.StatusOK,
			`[{"date":"2000-10-14","pageviews":2,"visitors":1},{"date":"2000-10-15","pageviews":1,"visitors":1}]`)
		wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-10-15&to=2000-10-15", "", session),
			http.StatusOK, `[{"date":"2000-10-15","pageviews":1,"visitors":1}]`)
	})
}

func createInMemory(
	t *testing.T, request func(method, path, body string, header http.Header) reply, session http.Header, zone string,
) (id string) {
	t.Helper()
	return idOf(t, request("POST", "/api/projects", fmt.Sprintf(`{"name":"Shop","time_zone":%q,"allowed_domains":[]}`, zone), session))
}
