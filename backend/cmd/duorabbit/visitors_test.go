package main

import (
	"bytes"
	"io/fs"
	"maps"
	"net/http"
	"os"
	"testing"
	"testing/fstest"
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
