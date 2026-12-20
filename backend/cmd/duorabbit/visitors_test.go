package main

import (
	"bytes"
	"io/fs"
	"maps"
	"net/http"
	"os"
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
		request := startInMemory(t)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := idOf(t, request("POST", "/api/projects", `{"name":"Shop","time_zone":"Europe/Kyiv"}`, session))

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
		request, data := startWithStorage(t, &log)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		// Midnight there comes between two cleanups.
		id := idOf(t, request("POST", "/api/projects", `{"name":"Shop","time_zone":"Asia/Kolkata"}`, session))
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
