package main

import (
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

// asScript is what the tracker sends: a browser asks nothing before a request of this type.
func asScript() http.Header {
	return http.Header{"Content-Type": {"text/plain;charset=UTF-8"}}
}

func TestEventOfAProjectThatStaysIsAccepted(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	send := func() reply {
		t.Helper()
		return call(t, "POST", p.url+"/api/event", pageview(id, "https://example.com/"), asScript())
	}

	wantAccepted(t, send())
	wantEventReply(t, call(t, "POST", p.url+"/api/event", pageview("unknown", "https://example.com/"), asScript()),
		http.StatusNotFound, unknownProject)
	call(t, "DELETE", p.url+"/api/projects/"+id, "", session)
	wantEventReply(t, send(), http.StatusNotFound, unknownProject)
	call(t, "POST", p.url+"/api/projects/"+id+"/restore", "", session)
	wantAccepted(t, send())
}

func TestEventNeedsAProjectAndAnAddressOfAPage(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	const page = "https://example.com/"
	longest := page + strings.Repeat("a", 2000-len(page))
	withReferrer := func(referrer string) string {
		return fmt.Sprintf(`{"project":%q,"url":%q,"referrer":%q}`, id, page, referrer)
	}
	for _, accepted := range []string{
		pageview(id, "http://example.com"),
		pageview(id, "HTTPS://Example.COM:8443/shoes?size=42#top"),
		pageview(id, longest),
		withReferrer(longest),
		withReferrer(""),
		`{"title":"Shoes","project":"` + id + `","url":"` + page + `"}`,
	} {
		wantAccepted(t, call(t, "POST", p.url+"/api/event", accepted, asScript()))
	}
	for _, refused := range []string{
		`{"project":"` + id + `"}`,
		pageview(id, ""),
		pageview(id, "/shoes"),
		pageview(id, "//example.com/shoes"),
		pageview(id, "example.com/shoes"),
		pageview(id, "ftp://example.com/"),
		pageview(id, "mailto:me@example.com"),
		pageview(id, "https:///shoes"),
		pageview(id, "https://example.com/%zz"),
		pageview(id, longest+"a"),
		withReferrer(longest + "a"),
		pageview("", page),
		`{"url":"` + page + `"}`,
		pageview("unknown", "ftp://example.com/"), // the rules come before the project
	} {
		wantEventReply(t, call(t, "POST", p.url+"/api/event", refused, asScript()), http.StatusBadRequest,
			`{"code":"invalid_event"}`)
	}
}

func TestEventMayComeFromAPageOfAnySite(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	sent := pageview(id, "https://example.com/")
	crossSite := http.Header{"Sec-Fetch-Site": {"cross-site"}, "Origin": {"https://example.org"}}
	for _, header := range []http.Header{
		nil,
		{"Content-Type": {"application/json"}},
		{"Content-Type": {"application/x-www-form-urlencoded"}},
		crossSite,
		{"Sec-Fetch-Site": {"cross-site"}, "Origin": {"null"}},
	} {
		wantAccepted(t, call(t, "POST", p.url+"/api/event", sent, header))
	}
	maps.Copy(crossSite, session)
	wantReply(t, call(t, "POST", p.url+"/api/projects", aShop().json(""), crossSite), http.StatusForbidden,
		`{"code":"cross_origin"}`)

	// The body is read before the operation, and the site sees these answers too.
	const limit = 64 << 10
	wantAccepted(t, call(t, "POST", p.url+"/api/event", sent+strings.Repeat(" ", limit-len(sent)), asScript()))
	wantEventReply(t, call(t, "POST", p.url+"/api/event", sent+strings.Repeat(" ", limit+1-len(sent)), asScript()),
		http.StatusRequestEntityTooLarge, `{"code":"request_too_large"}`)
	wantEventReply(t, call(t, "POST", p.url+"/api/event", `{"project":`, asScript()), http.StatusBadRequest,
		`{"code":"invalid_request"}`)
	wantEventReply(t, call(t, "POST", p.url+"/api/event", `{"project":1}`, asScript()), http.StatusBadRequest,
		`{"code":"invalid_request"}`)
}

func TestStatsNeedASession(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	id := createShop(t, p.url, sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil)))
	stats := p.url + "/api/projects/" + id + "/stats?from=2026-12-01&to=2026-12-20"
	wantReply(t, call(t, "GET", stats, "", nil), http.StatusUnauthorized, unauthenticated)
	if origin := call(t, "GET", stats, "", nil).header.Get("Access-Control-Allow-Origin"); origin != "" {
		t.Errorf("GET %s has Access-Control-Allow-Origin %q, want none", stats, origin)
	}
}

func TestEventKeepsTheHostAndThePathOfThePageAndTheTimeOfTheServer(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	before := time.Now() //nolint:forbidigo // the server takes the real time too
	for _, page := range []string{
		"HTTPS://WWW.Example.COM:8443/Caf%C3%A9/%FF%20shoes?size=42#top",
		"http://example.com",
		"https://example.com/a%2Fb/;c?d#e/f",
	} {
		sent := fmt.Sprintf(`{"time":"2000-01-01T00:00:00Z","project":%q,"url":%q}`, id, page)
		wantAccepted(t, call(t, "POST", p.url+"/api/event", sent, asScript()))
	}
	after := time.Now() //nolint:forbidigo // the server takes the real time too
	p.stop()            // at once, while the events wait in the buffer

	kept := queryDuckDB(t, dir, `SELECT string_agg(concat_ws(' ', project_id, hostname, path), chr(10) ORDER BY path)
		FROM events`)
	want := id + " example.com /\n" + id + " www.example.com /Café/\uFFFD shoes\n" + id + " example.com /a/b/;c"
	if kept != want {
		t.Errorf("DuckDB has the events\n%s\nwant\n%s", kept, want)
	}
	for _, edge := range []string{"min", "max"} {
		micros, err := strconv.ParseInt(queryDuckDB(t, dir, "SELECT "+edge+"(epoch_us(time)) FROM events"), 10, 64)
		if at := time.UnixMicro(micros); err != nil || at.Before(before.Truncate(time.Microsecond)) || at.After(after) {
			t.Errorf("the %s time of an event is %v, %v, want one from %v to %v", edge, at, err, before, after)
		}
	}

	p = startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	waitForPageviewsToday(t, p.url, session, id, 3)
}

func TestStatsHaveEveryDayOfThePeriod(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	waiting := deletedProject(t, p.url, session).id
	stats := func(project, from, to string) reply {
		t.Helper()
		return call(t, "GET", p.url+"/api/projects/"+project+"/stats?from="+from+"&to="+to, "", session)
	}
	const days = `[{"date":"2100-02-27","pageviews":0},{"date":"2100-02-28","pageviews":0},{"date":"2100-03-01","pageviews":0}]`
	wantReply(t, stats(id, "2100-02-27", "2100-03-01"), http.StatusOK, days)
	wantReply(t, stats(waiting, "2100-02-27", "2100-03-01"), http.StatusOK, days)
	wantReply(t, stats(id, "2100-03-01", "2100-03-01"), http.StatusOK, `[{"date":"2100-03-01","pageviews":0}]`)
	if year := stats(id, "2027-01-01", "2028-01-01"); year.status != http.StatusOK ||
		strings.Count(year.body, `"pageviews":0}`) != 366 {
		t.Errorf("%s = %d %.80s…, want 200 and 366 days", year.request, year.status, year.body)
	}

	const invalidPeriod = `{"code":"invalid_period"}`
	wantReply(t, stats(id, "2027-01-01", "2028-01-02"), http.StatusBadRequest, invalidPeriod)
	wantReply(t, stats(id, "2100-03-01", "2100-02-28"), http.StatusBadRequest, invalidPeriod)
	// The period comes before the project.
	wantReply(t, stats("unknown", "2027-01-01", "2028-01-02"), http.StatusBadRequest, invalidPeriod)
	wantReply(t, stats("unknown", "2100-03-01", "2100-02-28"), http.StatusBadRequest, invalidPeriod)
	wantReply(t, stats("unknown", "2100-02-27", "2100-03-01"), http.StatusNotFound, unknownProject)

	const invalidRequest = `{"code":"invalid_request"}`
	for _, query := range []string{"from=2100-02-27", "to=2100-03-01", "from=2100-02-30&to=2100-03-01",
		"from=27.02.2100&to=2100-03-01", "from=2100-02-27T00:00:00Z&to=2100-03-01"} {
		got := call(t, "GET", p.url+"/api/projects/"+id+"/stats?"+query, "", session)
		wantReply(t, got, http.StatusBadRequest, invalidRequest)
	}
}

func TestStatsCountTheViewsOfEachDay(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	for range 2 {
		wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, "https://example.com/"), asScript()))
	}
	waitForPageviewsToday(t, p.url, session, id, 2)
}

func pageview(project, url string) string {
	return fmt.Sprintf(`{"project":%q,"url":%q}`, project, url)
}

// wantAccepted checks the answer to an event that the server took.
func wantAccepted(t *testing.T, got reply) {
	t.Helper()
	if got.status != http.StatusAccepted || got.body != "" || got.header.Get("Access-Control-Allow-Origin") != "*" {
		t.Errorf("%s = %d %q with Access-Control-Allow-Origin %q, want 202, no body and *",
			got.request, got.status, got.body, got.header.Get("Access-Control-Allow-Origin"))
	}
}

// wantEventReply is wantReply for an event: a site sees every answer, so that its owner learns why.
func wantEventReply(t *testing.T, got reply, status int, body string) {
	t.Helper()
	wantReply(t, got, status, body)
	if origin := got.header.Get("Access-Control-Allow-Origin"); origin != "*" {
		t.Errorf("%s has Access-Control-Allow-Origin %q, want *", got.request, origin)
	}
}

type statsDay struct {
	Date      string `json:"date"`
	Pageviews int    `json:"pageviews"`
}

// waitForPageviewsToday waits until the server has written the events. Today begins with yesterday, because in UTC
// the day can change during the test.
func waitForPageviewsToday(t *testing.T, url string, session http.Header, id string, want int) {
	t.Helper()
	today := time.Now().UTC() //nolint:forbidigo // the server takes the real time too
	from, to := today.AddDate(0, 0, -1).Format(time.DateOnly), today.Format(time.DateOnly)
	got := 0
	for range 100 {
		stats := call(t, "GET", url+"/api/projects/"+id+"/stats?from="+from+"&to="+to, "", session)
		var days []statsDay
		if err := json.Unmarshal([]byte(stats.body), &days); err != nil || stats.status != http.StatusOK ||
			len(days) != 2 || days[0].Date != from || days[1].Date != to {
			t.Fatalf("%s = %d %s, want 200 and the days %s and %s", stats.request, stats.status, stats.body, from, to)
		}
		if got = days[0].Pageviews + days[1].Pageviews; got == want {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Errorf("the project has %d views today, want %d", got, want)
}
