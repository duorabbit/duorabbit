package main

import (
	"fmt"
	"io"
	"net/http"
	"sync"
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

func TestAddressSends300EventsAtOnceAndThenOneASecond(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		counted := func(want int) {
			t.Helper()
			wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-01", "", session),
				http.StatusOK, fmt.Sprintf(`[{"date":"2000-01-01","pageviews":%d,"visitors":1}]`, want))
		}

		for range 301 {
			sendFrom(t, request, id, "203.0.113.7")
		}
		waitForTheWrite()
		counted(300)

		time.Sleep(9 * time.Second) // with the second of the write, 10
		for range 20 {
			sendFrom(t, request, id, "203.0.113.7")
		}
		waitForTheWrite()
		counted(310)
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

func TestBotsAndPagesOfOtherDomainsLeaveBothLimitsAlone(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, 100)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		shop := aShop()
		shop.domains = `["example.com"]`
		id := idOf(t, request("POST", "/api/projects", shop.json(""), session))

		bot := visit{"https://example.com/", "203.0.113.7", "Mozilla/5.0 (compatible; Googlebot/2.1)"}
		elsewhere := visit{"https://example.org/", "203.0.113.7", firefox}
		for range 300 {
			wantAccepted(t, request("POST", "/api/event", pageview(id, bot.page), bot.header()))
			wantEventReply(t, request("POST", "/api/event", pageview(id, elsewhere.page), elsewhere.header()),
				http.StatusForbidden, `{"code":"domain_not_allowed"}`)
		}
		for range 100 {
			sendFrom(t, request, id, "203.0.113.7")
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

func TestTrustedProxyThatHidesItsClientsHasNoLimitAsAnAddress(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, 1000)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		unnamed, inside := createInMemory(t, request, session, "UTC"), createInMemory(t, request, session, "UTC")
		for range 500 {
			wantAccepted(t, request("POST", "/api/event", pageview(unnamed, "https://example.com/"), asScript()))
			sendFrom(t, request, inside, "10.0.0.3")
		}
		waitForTheWrite()
		eventsIn(t, data.duckdb, unnamed, 500)
		eventsIn(t, data.duckdb, inside, 500)

		for range 501 { // the limit of the project holds
			sendFrom(t, request, inside, "10.0.0.3")
		}
		waitForTheWrite()
		eventsIn(t, data.duckdb, inside, 1000)
	})
}

func TestLimitOfAnAddressIsForItsIPv6NetworkInEachProject(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id, other := createInMemory(t, request, session, "UTC"), createInMemory(t, request, session, "UTC")
		for range 200 {
			sendFrom(t, request, id, "2001:db8:1:2::7")
			sendFrom(t, request, id, "2001:db8:1:2:ffff:ffff:ffff:ffff")
		}
		waitForTheWrite()
		eventsIn(t, data.duckdb, id, 300)

		for range 300 {
			sendFrom(t, request, id, "2001:db8:1:3::7")
			sendFrom(t, request, other, "2001:db8:1:3::7")
		}
		waitForTheWrite()
		eventsIn(t, data.duckdb, id, 600)
		eventsIn(t, data.duckdb, other, 300)
	})
}

func TestAnotherUserAgentIsNoWayAroundTheLimitOfAnAddress(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		for i := range 400 {
			sent := visit{"https://example.com/", "203.0.113.7", fmt.Sprintf("%s.%d", firefox, i)}
			wantAccepted(t, request("POST", "/api/event", pageview(id, sent.page), sent.header()))
		}
		waitForTheWrite()
		eventsIn(t, data.duckdb, id, 300)
	})
}

func TestEventsOfAnAddressAtOnceKeepToItsLimit(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		sendFrom(t, request, id, "203.0.113.8") // creates the salt: to wait for each other there takes time
		var sending sync.WaitGroup
		for range 400 {
			sending.Go(func() { sendFrom(t, request, id, "203.0.113.7") })
		}
		sending.Wait()
		waitForTheWrite()
		eventsIn(t, data.duckdb, id, 1+300)
	})
}

func TestEventsOverTheLimitOfAnAddressLeaveTheLimitOfTheProjectAlone(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, 400)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		for range 500 {
			sendFrom(t, request, id, "203.0.113.7")
		}
		for i := range 101 {
			sendFrom(t, request, id, fmt.Sprintf("198.51.100.%d", i))
		}
		waitForTheWrite()
		eventsIn(t, data.duckdb, id, 400)
	})
}
