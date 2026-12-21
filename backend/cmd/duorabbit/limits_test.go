package main

import (
	"fmt"
	"io"
	"net/http"
	"testing"
	"testing/fstest"
	"testing/synctest"
	"time"
)

func TestProjectTakesItsLimitOfEventsAtOnceAndTheSameNumberOverAnHour(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, 100)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		counted := func(want int) {
			t.Helper()
			wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-01", "", session),
				http.StatusOK, fmt.Sprintf(`[{"date":"2000-01-01","pageviews":%d,"visitors":%d}]`, want, want))
		}

		for i := range 101 {
			sendFrom(t, request, id, fmt.Sprintf("203.0.113.%d", i))
		}
		waitForTheWrite()
		counted(100)

		time.Sleep(35 * time.Second) // with the second of the write, an hour divided by 100
		for i := range 5 {
			sendFrom(t, request, id, fmt.Sprintf("198.51.100.%d", i))
		}
		waitForTheWrite()
		counted(101)
	})
}

func TestProjectOverItsLimitLeavesTheOthersTheirs(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, 100)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		flooded, other := createInMemory(t, request, session, "UTC"), createInMemory(t, request, session, "UTC")
		for i := range 101 {
			sendFrom(t, request, flooded, fmt.Sprintf("203.0.113.%d", i))
		}
		sendFrom(t, request, other, "203.0.113.7")
		waitForTheWrite()
		eventsIn(t, data.duckdb, flooded, 100)
		eventsIn(t, data.duckdb, other, 1)
	})
}

func TestBotsAndPagesOfOtherDomainsLeaveTheLimitOfTheProjectAlone(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, 100)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		shop := aShop()
		shop.domains = `["example.com"]`
		id := idOf(t, request("POST", "/api/projects", shop.json(""), session))

		bot := visit{"https://example.com/", "203.0.113.7", "Mozilla/5.0 (compatible; Googlebot/2.1)"}
		wantAccepted(t, request("POST", "/api/event", pageview(id, bot.page), bot.header()))
		wantEventReply(t, request("POST", "/api/event", pageview(id, "https://example.org/"), asScript()),
			http.StatusForbidden, `{"code":"domain_not_allowed"}`)
		for i := range 100 {
			sendFrom(t, request, id, fmt.Sprintf("203.0.113.%d", i))
		}
		waitForTheWrite()
		eventsIn(t, data.duckdb, id, 100)
	})
}

func TestProgramTakesTheLimitOfAProjectFromItsSetting(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir, "EVENT_LIMIT_PER_HOUR": "100"}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	for i := range 101 {
		sent := visit{"https://example.com/", fmt.Sprintf("203.0.113.%d", i), firefox}
		wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, sent.page), sent.header()))
	}
	p.stop() // the statistics could show 100 while the last event still waits
	if written := queryDuckDB(t, dir, "SELECT count(*) FROM events"); written != "100" {
		t.Errorf("DuckDB has %s events, want 100", written)
	}
}
