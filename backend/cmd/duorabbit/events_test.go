package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"testing/synctest"
	"time"

	"github.com/duckdb/duckdb-go/v2"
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
		withReferrer(longest + "a"), // counted without where the visitor came from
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
		pageview(id, "https://./"),
		pageview(id, "https://example.com/%zz"),
		pageview(id, longest+"a"),
		pageview("", page),
		`{"url":"` + page + `"}`,
		pageview("unknown", "ftp://example.com/"), // the rules come before the project
	} {
		wantEventReply(t, call(t, "POST", p.url+"/api/event", refused, asScript()), http.StatusBadRequest,
			`{"code":"invalid_event"}`)
	}
}

func TestEventComesFromADomainOfTheProject(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	create := func(domains string) (id string) {
		t.Helper()
		shop := aShop()
		shop.domains = domains
		return idOf(t, call(t, "POST", p.url+"/api/projects", shop.json(""), session))
	}
	send := func(id, page string, header http.Header) reply {
		t.Helper()
		return call(t, "POST", p.url+"/api/event", pageview(id, page), header)
	}
	const notAllowed = `{"code":"domain_not_allowed"}`
	shop, local, anywhere := create(`["example.com"]`), create(`["example.com","localhost"]`), create(`[]`)

	for _, page := range []string{
		"https://example.com/", "https://shop.example.com/", "https://WWW.Example.COM/", "https://example.com:8443/",
	} {
		wantAccepted(t, send(shop, page, asScript()))
	}
	for _, page := range []string{
		"https://notexample.com/", "https://example.com.example.org/", "https://example.org/", "http://localhost:3000/",
	} {
		wantEventReply(t, send(shop, page, asScript()), http.StatusForbidden, notAllowed)
	}
	wantAccepted(t, send(local, "http://localhost:3000/", asScript()))
	wantAccepted(t, send(anywhere, "https://notexample.com/", asScript()))
	wantAccepted(t, send(anywhere, "http://localhost:3000/", asScript()))

	// The page in the body counts, not the one that sent the request.
	wantAccepted(t, send(shop, "https://example.com/", http.Header{"Origin": {"https://example.org"}}))
	wantEventReply(t, send(shop, "https://example.org/", http.Header{"Origin": {"https://example.com"}}),
		http.StatusForbidden, notAllowed)

	call(t, "DELETE", p.url+"/api/projects/"+shop, "", session)
	wantEventReply(t, send(shop, "https://example.org/", asScript()), http.StatusNotFound, unknownProject)
}

func TestHostWithADotAtTheEndIsTheSameHost(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	shop := aShop()
	shop.domains = `["example.com"]`
	id := idOf(t, call(t, "POST", p.url+"/api/projects", shop.json(""), session))
	for _, page := range []string{"https://example.com./", "https://WWW.Example.COM.:8443/"} {
		sent := fmt.Sprintf(`{"project":%q,"url":%q,"referrer":"https://example.com./shoes"}`, id, page)
		wantAccepted(t, call(t, "POST", p.url+"/api/event", sent, asScript()))
	}
	p.stop()

	kept := queryDuckDB(t, dir, `SELECT string_agg(concat_ws(' ', hostname, coalesce(referrer, 'none')), chr(10)
		ORDER BY hostname) FROM events`)
	if want := "example.com none\nwww.example.com example.com/shoes"; kept != want {
		t.Errorf("DuckDB has the events\n%s\nwant\n%s", kept, want)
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
	waitForToday(t, p.url, session, id, 3)
}

func TestEventKeepsTheHostAndThePathThatTheVisitorCameFrom(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	const elsewhere = "https://example.org/"
	longest := elsewhere + strings.Repeat("a", 2000-len(elsewhere))
	referrers := []string{
		"https://News.Example.ORG:8443/Caf%C3%A9/%FF%20story?id=7#top",
		"http://example.org",
		"https://www.example.com/",
		"",
		"https://example.com/shoes?size=42",
		"https://EXAMPLE.com:8443/",
		"android-app://com.example.mail/",
		"ftp://example.org/",
		"news.example.org/story",
		"https:///story",
		"https://example.org/%zz",
		longest,
		longest + "a",
	}
	for i, referrer := range referrers {
		sent := fmt.Sprintf(`{"project":%q,"url":"https://example.com/%02d","referrer":%q}`, id, i, referrer)
		wantAccepted(t, call(t, "POST", p.url+"/api/event", sent, asScript()))
	}
	waitForToday(t, p.url, session, id, len(referrers))
	p.stop()

	kept := queryDuckDB(t, dir, `SELECT string_agg(concat_ws(' ', path, coalesce(referrer, 'none')), chr(10)
		ORDER BY path) FROM events`)
	want := "/00 news.example.org/Café/\uFFFD story\n/01 example.org/\n/02 www.example.com/\n/03 none\n" +
		"/04 none\n/05 none\n/06 none\n/07 none\n/08 none\n/09 none\n/10 none\n" +
		"/11 " + strings.TrimPrefix(longest, "https://") + "\n/12 none"
	if kept != want {
		t.Errorf("DuckDB has the events\n%s\nwant\n%s", kept, want)
	}
}

func TestEventKeepsTheTagsOfACampaignAndNoOtherParameters(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	pages := []string{
		"https://example.com/1?email=me%40example.org&utm_source=News%20Letter&utm_medium=e-mail&" +
			"utm_campaign=Winter+Sale&utm_content=Top%2FBanner&utm_term=red%20shoes&utm_source=Repeated-Source&gclid=Click-7#top",
		"https://example.com/2%FF?utm_source=%FF&utm_medium&utm_campaign=&UTM_TERM=shoes",
		"https://example.com/3",
	}
	for _, page := range pages {
		wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, page), asScript()))
	}
	waitForToday(t, p.url, session, id, len(pages))
	p.stop()

	kept := queryDuckDB(t, dir, `SELECT string_agg(concat_ws('|', path, coalesce(utm_source, 'none'),
		coalesce(utm_medium, 'none'), coalesce(utm_campaign, 'none'), coalesce(utm_content, 'none'),
		coalesce(utm_term, 'none')), chr(10) ORDER BY path) FROM events`)
	want := "/1|News Letter|e-mail|Winter Sale|Top/Banner|red shoes\n/2\uFFFD|\uFFFD|none|none|none|none\n" +
		"/3|none|none|none|none|none"
	if kept != want {
		t.Errorf("DuckDB has the events\n%s\nwant\n%s", kept, want)
	}
	wantNoneInFiles(t, dir, "me@example.org", "gclid", "Click-7", "Repeated-Source")
}

func TestEventKeepsTheNamesOfTheBrowserAndTheSystemAndTheTypeOfTheDevice(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	const (
		windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) " +
			"Chrome/143.0.0.0 Safari/537.36"
		ownToken = windows + " MyCorpApp/user-123"
		unknown  = "MyReader/2.1 (rare device)"
	)
	userAgents := []string{
		firefox,
		safari,
		"Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) " +
			"Version/26.1 Mobile/15E148 Safari/604.1",
		"Mozilla/5.0 (iPad; CPU OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) " +
			"Version/26.1 Mobile/15E148 Safari/604.1",
		"Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) " +
			"Chrome/143.0.0.0 Mobile Safari/537.36",
		windows + " Edg/143.0.0.0",
		ownToken,
		unknown,
	}
	for i, userAgent := range userAgents {
		header := asScript()
		header.Set("User-Agent", userAgent)
		wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, fmt.Sprintf("https://example.com/%d", i)),
			header))
	}
	waitForToday(t, p.url, session, id, len(userAgents))
	p.stop()

	kept := queryDuckDB(t, dir, `SELECT string_agg(concat_ws('|', path, coalesce(browser, 'none'), coalesce(os, 'none'),
		coalesce(device, 'none')), chr(10) ORDER BY path) FROM events`)
	want := "/0|Firefox|Linux|desktop\n/1|Safari|macOS|desktop\n/2|Safari|iOS|mobile\n" +
		"/3|Safari|iOS|tablet\n/4|Chrome|Android|mobile\n/5|Edge|Windows|desktop\n/6|none|Windows|desktop\n" +
		"/7|none|none|none"
	if kept != want {
		t.Errorf("DuckDB has the events\n%s\nwant\n%s", kept, want)
	}
	wantNoneInFiles(t, dir, append(userAgents, "MyCorpApp", "user-123", "MyReader")...)
}

func TestEventOfABotIsAcceptedButNotCounted(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	for _, bot := range []string{ // as the bots send them, with example.com in place of their sites
		"Mozilla/5.0 (compatible; Googlebot/2.1; +http://example.com/bot.html)",
		"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://example.com/bingbot.htm) " +
			"Chrome/116.0.1938.76 Safari/537.36",
		"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/143.0.0.0 Safari/537.36",
		"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.3; +https://example.com/gptbot)",
		// Tools that load the page in a browser: Lighthouse, also behind PageSpeed Insights, WebPageTest, PhantomJS.
		"Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) " +
			"Chrome/140.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 " +
			"Safari/537.36 PTST/250101.000000",
		"Mozilla/5.0 (Unknown; Linux x86_64) AppleWebKit/538.1 (KHTML, like Gecko) PhantomJS/2.1.1 Safari/538.1",
		"", // the client then sends no User-Agent, and every browser sends one
	} {
		header := asScript()
		header.Set("User-Agent", bot)
		wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, "https://example.com/"), header))
	}
	// The buffer keeps the order, so a person after the bots is written with them or later.
	wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, "https://example.com/"), asScript()))
	waitForToday(t, p.url, session, id, 1)
}

func TestEventsAreWrittenASecondAfterTheFirstOrAtOnceWhenThereAre500(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		send := func() {
			t.Helper()
			wantAccepted(t, request("POST", "/api/event", pageview(id, "https://example.com/"), asScript()))
		}
		counted := func(pageviews, visitors int) {
			t.Helper()
			synctest.Wait() // until the write that has begun ends
			wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-01", "", session),
				http.StatusOK, fmt.Sprintf(`[{"date":"2000-01-01","pageviews":%d,"visitors":%d}]`, pageviews, visitors))
		}

		send()
		time.Sleep(time.Second - time.Nanosecond)
		counted(0, 0)
		time.Sleep(time.Nanosecond)
		counted(1, 1)

		for range 499 {
			send()
		}
		counted(1, 1)
		send()
		counted(501, 1)
	})
}

func TestEventThatDuckDBRefusesLeavesTheRestOfTheBatch(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log bytes.Buffer
		request, data := startWithStorage(t, &log, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		// The Appender refuses a row whose value is not in an ENUM.
		if _, err := data.duckdb.ExecContext(t.Context(),
			"ALTER TABLE events ALTER hostname TYPE ENUM ('example.com')"); err != nil {
			t.Fatal(err)
		}

		for _, page := range []string{"https://example.com/", "https://refused.example/", "https://example.com/"} {
			wantAccepted(t, request("POST", "/api/event", pageview(id, page), asScript()))
		}
		waitForTheWrite()
		wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-01", "", session),
			http.StatusOK, `[{"date":"2000-01-01","pageviews":2,"visitors":1}]`)
		const refused = `level=ERROR msg="could not write every event" ` +
			`type="*fmt.wrapError: *fmt.wrapError: *fmt.wrapErrors: *errors.errorString: *fmt.wrapError: *fmt.wrapError: *errors.errorString" ` +
			"refused=1 discarded=0 waiting=0\n"
		if got := withoutRequests(log.String()); got != refused {
			t.Errorf("the log is\n%s\nwant\n%s", got, refused)
		}
	})
}

func TestChunkOfABatchThatDuckDBRefusesWaitsAlone(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		alter := func(statement string) {
			t.Helper()
			if _, err := data.duckdb.ExecContext(t.Context(), statement); err != nil {
				t.Fatal(err)
			}
		}
		counted := func(pageviews int) {
			t.Helper()
			synctest.Wait()
			wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-01", "", session),
				http.StatusOK, fmt.Sprintf(`[{"date":"2000-01-01","pageviews":%d,"visitors":1}]`, pageviews))
		}

		// The events wait while the table is away, so that one write takes more than a chunk of an Appender.
		alter("ALTER TABLE events RENAME TO away")
		cameFrom := fmt.Sprintf(`{"project":%q,"url":"https://example.com/","referrer":"https://example.org/"}`, id)
		for range duckdb.GetDataChunkCapacity() {
			wantAccepted(t, request("POST", "/api/event", cameFrom, asScript()))
		}
		wantAccepted(t, request("POST", "/api/event", pageview(id, "https://example.com/"), asScript()))
		waitForTheWrite()
		// DuckDB checks NOT NULL when it writes a chunk, and the last event has no referrer.
		alter("ALTER TABLE away ALTER referrer SET NOT NULL")
		alter("ALTER TABLE away RENAME TO events")
		waitForTheWrite()
		counted(duckdb.GetDataChunkCapacity())

		alter("ALTER TABLE events ALTER referrer DROP NOT NULL")
		waitForTheWrite()
		counted(duckdb.GetDataChunkCapacity() + 1)
	})
}

func TestEventsWaitWhileDuckDBRefusesThemUpTo10000(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log sharedLog
		request, data := startWithStorage(t, &log, defaultRetention, 20_000)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		send := func(count int) {
			t.Helper()
			for range count {
				wantAccepted(t, request("POST", "/api/event", pageview(id, "https://example.com/"), asScript()))
			}
		}
		const failed = `level=ERROR msg="could not write every event" type="*errors.joinError: *fmt.wrapError: ` +
			`*fmt.wrapError: *fmt.wrapErrors: *errors.errorString: *duckdb.Error" refused=0 `
		wantLog := func(want string) {
			t.Helper()
			synctest.Wait()
			if got := withoutRequests(log.String()); got != want {
				t.Errorf("the log is\n%s\nwant\n%s", got, want)
			}
		}

		renameTable(t, data.duckdb, "events", "away")
		send(1)
		waitForTheWrite()
		first := failed + "discarded=0 waiting=1\n"
		wantLog(first)
		send(9_999) // a batch and more
		for range 5 {
			wantEventReply(t, request("POST", "/api/event", pageview(id, "https://example.com/"), asScript()),
				http.StatusServiceUnavailable, overloaded)
		}
		wantLog(first)
		time.Sleep(time.Second - time.Nanosecond)
		wantLog(first)
		time.Sleep(time.Nanosecond)
		second := first + failed + "discarded=5 waiting=10000\n"
		wantLog(second)

		renameTable(t, data.duckdb, "away", "events")
		waitForTheWrite()
		wantLog(second)
		wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-01", "", session),
			http.StatusOK, `[{"date":"2000-01-01","pageviews":10000,"visitors":1}]`)
		if strings.Contains(log.String(), "route=/api/event ") {
			t.Error("the log has requests with events, want none at the level info")
		}
	})
}

func TestFullBufferAnswersEveryoneAlike(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, 5000)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		shop := aShop()
		shop.domains = `["example.com"]`
		id := idOf(t, request("POST", "/api/projects", shop.json(""), session))
		flooded, other := createInMemory(t, request, session, "UTC"), createInMemory(t, request, session, "UTC")
		renameTable(t, data.duckdb, "events", "away")
		for range 300 {
			sendFrom(t, request, id, "203.0.113.7")
		}
		for range 5000 {
			sendFrom(t, request, flooded, "127.0.0.1") // a proxy has no limit of its own
		}
		for range 4700 {
			sendFrom(t, request, other, "127.0.0.1")
		}

		const page = "https://example.com/"
		for _, tt := range []struct {
			name, project string
			sent          visit
			status        int
			body          string
		}{
			{"a person", id, visit{page, "203.0.113.8", firefox}, http.StatusServiceUnavailable, overloaded},
			{
				"a bot", id,
				visit{page, "203.0.113.8", "Mozilla/5.0 (compatible; Googlebot/2.1)"},
				http.StatusServiceUnavailable, overloaded,
			},
			{"an address over its limit", id, visit{page, "203.0.113.7", firefox}, http.StatusServiceUnavailable, overloaded},
			{"a project over its limit", flooded, visit{page, "203.0.113.8", firefox}, http.StatusServiceUnavailable, overloaded},
			{
				"another domain", id,
				visit{"https://example.org/", "203.0.113.8", firefox},
				http.StatusForbidden, `{"code":"domain_not_allowed"}`,
			},
			{"an unknown project", "unknown", visit{page, "203.0.113.8", firefox}, http.StatusNotFound, unknownProject},
		} {
			t.Log(tt.name)
			got := request("POST", "/api/event", pageview(tt.project, tt.sent.page), tt.sent.header())
			wantEventReply(t, got, tt.status, tt.body)
			if after, sent := got.header["Retry-After"]; sent {
				t.Errorf("%s has Retry-After %q, want none", got.request, after)
			}
		}
	})
}

func TestEventsThatFindTheBufferFullLeaveBothLimitsAlone(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, 10_300)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		renameTable(t, data.duckdb, "events", "away")
		for range 10_000 {
			sendFrom(t, request, id, "127.0.0.1") // a proxy has no limit of its own
		}
		refused := visit{"https://example.com/", "203.0.113.7", firefox}
		for range 400 {
			wantEventReply(t, request("POST", "/api/event", pageview(id, refused.page), refused.header()),
				http.StatusServiceUnavailable, overloaded)
		}

		renameTable(t, data.duckdb, "away", "events")
		waitForTheWrite()
		for range 300 {
			sendFrom(t, request, id, refused.address)
		}
		waitForTheWrite()
		wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-01", "", session),
			http.StatusOK, `[{"date":"2000-01-01","pageviews":10300,"visitors":2}]`)
	})
}

func TestEventThatLosesTheLastPlaceInTheBufferToAnotherIsRefusedAndCountsLater(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, 20_000)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id, slow := createInMemory(t, request, session, "UTC"), createInMemory(t, request, session, "UTC")
		renameTable(t, data.duckdb, "events", "away")
		for range 9_999 {
			sendFrom(t, request, id, "127.0.0.1") // a proxy has no limit of its own
		}

		// The first event of a project creates its salt, and here it waits for that with one place left.
		writing := holdWrites(t, data.sqlite)
		answered := make(chan reply)
		go func() { answered <- request("POST", "/api/event", attempt(slow, "0.1"), asScript()) }()
		synctest.Wait()
		sendFrom(t, request, id, "127.0.0.1")
		if err := writing.Rollback(); err != nil {
			t.Fatal(err)
		}
		wantEventReply(t, <-answered, http.StatusServiceUnavailable, overloaded)
		wantEventReply(t, request("POST", "/api/event", attempt(slow, "0.2"), asScript()),
			http.StatusServiceUnavailable, overloaded)

		renameTable(t, data.duckdb, "away", "events")
		waitForTheWrite()
		eventsIn(t, data.duckdb, id, 10_000)
		eventsIn(t, data.duckdb, slow, 0)

		for range 2 { // the server took neither id, so each counts now, but once
			wantAccepted(t, request("POST", "/api/event", attempt(slow, "0.1"), asScript()))
			wantAccepted(t, request("POST", "/api/event", attempt(slow, "0.2"), asScript()))
		}
		waitForTheWrite()
		eventsIn(t, data.duckdb, slow, 2)
	})
}

func renameTable(t *testing.T, duckdb *sql.DB, from, to string) {
	t.Helper()
	if _, err := duckdb.ExecContext(t.Context(), "ALTER TABLE "+from+" RENAME TO "+to); err != nil {
		t.Fatal(err)
	}
}

// sharedLog is a log that the test reads while the server can still write to it.
type sharedLog struct {
	mu    sync.Mutex
	lines bytes.Buffer
}

func (l *sharedLog) Write(line []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.lines.Write(line) //nolint:wrapcheck // passes on the result of what it wraps
}

func (l *sharedLog) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.lines.String()
}

func TestStopLogsTheEventsThatDuckDBDidNotTake(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		data, err := openStorage(t.Context(), t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		if _, err = data.sqlite.ExecContext(t.Context(), `INSERT INTO projects
			(id, name, description, time_zone, allowed_domains) VALUES ('shop', 'Shop', '', 'UTC', '')`); err != nil {
			t.Fatal(err)
		}
		var log bytes.Buffer
		s := serveInMemory(t, data, &log, http.NotFound, defaultRetention, defaultEventLimit)
		synctest.Wait() // until the cleanup at the start is over
		if _, err = data.duckdb.ExecContext(t.Context(), "ALTER TABLE events RENAME TO away"); err != nil {
			t.Fatal(err)
		}
		for range 2 {
			wantAccepted(t, callWith(t, s.client, "POST", "http://duorabbit/api/event",
				pageview("shop", "https://example.com/"), asScript()))
		}

		s.stop()
		if err = <-s.stopped; err != nil {
			t.Error(err)
		}
		const lost = `level=ERROR msg="lost the events that DuckDB did not take" type="*errors.joinError: ` +
			`*fmt.wrapError: *fmt.wrapError: *fmt.wrapErrors: *errors.errorString: *duckdb.Error" count=2 discarded=0` + "\n"
		if got := withoutRequests(log.String()); got != lost {
			t.Errorf("the log is\n%s\nwant\n%s", got, lost)
		}
	})
}

func TestStopCountsTheRefusedEventsApartFromTheLostOnes(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		const lost = `level=ERROR msg="lost the events that DuckDB did not take" type="*errors.joinError: ` +
			`*fmt.wrapError: *fmt.wrapError: *fmt.wrapErrors: *errors.errorString: *duckdb.Error" count=10000 discarded=3` + "\n"
		if got := lastLogOfAFullBuffer(t, func(*sql.DB) {}); got != lost {
			t.Errorf("the log ends with\n%s\nwant\n%s", got, lost)
		}
	})
}

func TestStopThatLosesNoEventStillLogsTheRefusedOnes(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		const refused = `level=ERROR msg="could not write every event" refused=0 discarded=3 waiting=0` + "\n"
		got := lastLogOfAFullBuffer(t, func(duckdb *sql.DB) { renameTable(t, duckdb, "away", "events") })
		if got != refused {
			t.Errorf("the log ends with\n%s\nwant\n%s", got, refused)
		}
	})
}

// lastLogOfAFullBuffer returns what the log gets from the moment when 3 events find the buffer full, because DuckDB
// refuses the events, until the server has stopped. beforeStop can let DuckDB take them again.
func lastLogOfAFullBuffer(t *testing.T, beforeStop func(duckdb *sql.DB)) string {
	t.Helper()
	data := storageWithShop(t)
	var log sharedLog
	s := serveInMemory(t, data, &log, http.NotFound, defaultRetention, 20_000)
	synctest.Wait() // until the cleanup at the start is over
	renameTable(t, data.duckdb, "events", "away")
	send := func() reply {
		t.Helper()
		return callWith(t, s.client, "POST", "http://duorabbit/api/event",
			pageview("shop", "https://example.com/"), asScript())
	}
	for range 10_000 {
		wantAccepted(t, send())
	}
	synctest.Wait() // until the first write has failed
	before := withoutRequests(log.String())
	for range 3 {
		wantEventReply(t, send(), http.StatusServiceUnavailable, overloaded)
	}
	beforeStop(data.duckdb)

	s.stop()
	if err := <-s.stopped; err != nil {
		t.Error(err)
	}
	return strings.TrimPrefix(withoutRequests(log.String()), before)
}

func TestStopWritesTheLastEventsAlsoWhenARequestDoesNotEnd(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		data, err := openStorage(t.Context(), t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		if _, err = data.sqlite.ExecContext(t.Context(), `INSERT INTO projects
			(id, name, description, time_zone, allowed_domains) VALUES ('shop', 'Shop', '', 'UTC', '')`); err != nil {
			t.Fatal(err)
		}
		ended := make(chan struct{})
		s := serveInMemory(t, data, io.Discard, func(http.ResponseWriter, *http.Request) {
			defer close(ended)
			time.Sleep(time.Hour)
		}, defaultRetention, defaultEventLimit)
		t.Cleanup(func() { // whatever still runs or is open at the end of synctest.Test is a panic
			<-ended
			if closeErr := data.close(); closeErr != nil {
				t.Error(closeErr)
			}
		})
		cutOff := make(chan error)
		go func() {
			_, _, fetchErr := fetch(t.Context(), s.client, "http://duorabbit/test")
			cutOff <- fetchErr
		}()
		// The event comes shortly before the server stops waiting, so only the last write can take it.
		body, sending := io.Pipe()
		answered := make(chan int)
		go func() { answered <- postSlowly(t, s.client, "http://duorabbit/api/event", body) }()
		synctest.Wait() // until both requests are busy

		s.stop()
		time.Sleep(7500 * time.Millisecond)
		if _, err = io.WriteString(sending, pageview("shop", "https://example.com/")); err != nil {
			t.Fatal(err)
		}
		if err = sending.Close(); err != nil {
			t.Fatal(err)
		}
		if status := <-answered; status != http.StatusAccepted {
			t.Errorf("the event got %d, want 202", status)
		}
		if err = <-s.stopped; err == nil {
			t.Error("the server stopped without an error, want one about the request that does not end")
		}
		if fetchErr := <-cutOff; fetchErr == nil {
			t.Error("the request that does not end got an answer")
		}
		var written int
		if err = data.duckdb.QueryRowContext(t.Context(), "SELECT count(*) FROM events").Scan(&written); err != nil ||
			written != 1 {
			t.Errorf("DuckDB has %d events, %v, want 1", written, err)
		}
	})
}

// postSlowly sends what comes from body and returns the status of the answer.
func postSlowly(t *testing.T, client *http.Client, url string, body io.Reader) (status int) {
	t.Helper()
	request, err := http.NewRequestWithContext(t.Context(), http.MethodPost, url, body)
	if err != nil {
		t.Error(err)
		return 0
	}
	response, err := client.Do(request)
	if err != nil {
		t.Error(err)
		return 0
	}
	if err = response.Body.Close(); err != nil {
		t.Error(err)
	}
	return response.StatusCode
}

func TestEventCountsOnItsDayInTheCurrentZoneOfTheProject(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		create := func(zone string) string {
			t.Helper()
			settings := fmt.Sprintf(`{"name":"Shop","time_zone":%q,"allowed_domains":[]}`, zone)
			return idOf(t, request("POST", "/api/projects", settings, session))
		}
		utc, auckland := create("UTC"), create("Pacific/Auckland")
		sendBoth := func() {
			t.Helper()
			for _, id := range []string{utc, auckland} {
				wantAccepted(t, request("POST", "/api/event", pageview(id, "https://example.com/"), asScript()))
			}
		}
		days := func(id, want string) {
			t.Helper()
			got := request("GET", "/api/projects/"+id+"/stats?from=1999-12-31&to=2000-01-02", "", session)
			wantReply(t, got, http.StatusOK, want)
		}

		sendBoth()                 // 13:00 on 1 January in Auckland
		time.Sleep(12 * time.Hour) // 01:00 on 2 January there
		sendBoth()
		waitForTheWrite()
		days(utc, `[{"date":"1999-12-31","pageviews":0,"visitors":0},{"date":"2000-01-01","pageviews":2,"visitors":1},{"date":"2000-01-02","pageviews":0,"visitors":0}]`)
		days(auckland, `[{"date":"1999-12-31","pageviews":0,"visitors":0},{"date":"2000-01-01","pageviews":1,"visitors":1},{"date":"2000-01-02","pageviews":1,"visitors":1}]`)

		wantReply(t, request("PUT", "/api/projects/"+utc, `{"name":"Shop","time_zone":"Pacific/Auckland","allowed_domains":[]}`, session),
			http.StatusOK, testProject{`"Shop"`, `""`, `"Pacific/Auckland"`, `[]`}.json(utc))
		days(utc, `[{"date":"1999-12-31","pageviews":0,"visitors":0},{"date":"2000-01-01","pageviews":1,"visitors":1},{"date":"2000-01-02","pageviews":1,"visitors":1}]`)
	})
}

func TestDayBeginsWhenTheClockSkipsMidnight(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		create := func(zone string) string {
			t.Helper()
			settings := fmt.Sprintf(`{"name":"Shop","time_zone":%q,"allowed_domains":[]}`, zone)
			return idOf(t, request("POST", "/api/projects", settings, session))
		}
		days := func(id, from, to, want string) {
			t.Helper()
			got := request("GET", "/api/projects/"+id+"/stats?from="+from+"&to="+to, "", session)
			wantReply(t, got, http.StatusOK, want)
		}
		// Santiago skips the midnight of 6 September 2026, Kyiv the 3 o'clock of 29 March and has 3 o'clock twice
		// on 25 October.
		days(create("America/Santiago"), "2026-09-05", "2026-09-07",
			`[{"date":"2026-09-05","pageviews":0,"visitors":0},{"date":"2026-09-06","pageviews":0,"visitors":0},{"date":"2026-09-07","pageviews":0,"visitors":0}]`)
		kyiv := create("Europe/Kyiv")
		days(kyiv, "2026-03-28", "2026-03-30",
			`[{"date":"2026-03-28","pageviews":0,"visitors":0},{"date":"2026-03-29","pageviews":0,"visitors":0},{"date":"2026-03-30","pageviews":0,"visitors":0}]`)
		days(kyiv, "2026-10-24", "2026-10-26",
			`[{"date":"2026-10-24","pageviews":0,"visitors":0},{"date":"2026-10-25","pageviews":0,"visitors":0},{"date":"2026-10-26","pageviews":0,"visitors":0}]`)

		// The Azores went from 00:00 to 01:00 on 26 March 2000, the first skipped midnight after the fake time begins.
		azores := create("Atlantic/Azores")
		time.Sleep(time.Date(2000, 3, 26, 0, 30, 0, 0, time.UTC).Sub(time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)))
		wantAccepted(t, request("POST", "/api/event", pageview(azores, "https://example.com/"), asScript())) // 23:30 there
		waitForTheWrite()
		session = sessionOf(request("POST", "/api/login", setupFor, nil)) // the first one is over
		days(azores, "2000-03-25", "2000-03-25", `[{"date":"2000-03-25","pageviews":1,"visitors":1}]`)
		days(azores, "2000-03-26", "2000-03-26", `[{"date":"2000-03-26","pageviews":0,"visitors":0}]`)
	})
}

// waitForTheWrite lets the buffer go to DuckDB. Call it inside synctest.Test: the writer wakes at the same fake moment
// as the test and may not be done yet.
func waitForTheWrite() {
	time.Sleep(time.Second)
	synctest.Wait()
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
	const days = `[{"date":"2100-02-27","pageviews":0,"visitors":0},{"date":"2100-02-28","pageviews":0,"visitors":0},{"date":"2100-03-01","pageviews":0,"visitors":0}]`
	wantReply(t, stats(id, "2100-02-27", "2100-03-01"), http.StatusOK, days)
	wantReply(t, stats(waiting, "2100-02-27", "2100-03-01"), http.StatusOK, days)
	wantReply(t, stats(id, "2100-03-01", "2100-03-01"), http.StatusOK, `[{"date":"2100-03-01","pageviews":0,"visitors":0}]`)
	if year := stats(id, "2027-01-01", "2028-01-01"); year.status != http.StatusOK ||
		strings.Count(year.body, `"pageviews":0,"visitors":0}`) != 366 {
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
	for _, query := range []string{
		"from=2100-02-27", "to=2100-03-01", "from=2100-02-30&to=2100-03-01",
		"from=27.02.2100&to=2100-03-01", "from=2100-02-27T00:00:00Z&to=2100-03-01",
	} {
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
	waitForToday(t, p.url, session, id, 2)
}

func pageview(project, url string) string {
	return fmt.Sprintf(`{"project":%q,"url":%q}`, project, url)
}

// overloaded is the answer to an event that finds the buffer full.
const overloaded = `{"code":"events_overloaded"}`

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
	Visitors  int    `json:"visitors"`
}

// waitForToday waits until the server has written the views and returns the visitors. Today begins with yesterday,
// because in UTC the day can change during the test.
func waitForToday(t *testing.T, url string, session http.Header, id string, pageviews int) (visitors int) {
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
		if got = days[0].Pageviews + days[1].Pageviews; got == pageviews {
			return days[0].Visitors + days[1].Visitors
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Errorf("the project has %d views today, want %d", got, pageviews)
	return 0
}
