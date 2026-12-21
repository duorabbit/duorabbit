package main

import (
	"bytes"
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

func TestEachHourLogsHowManyEventsWereOverEachLimit(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log sharedLog
		request, _ := startWithStorage(t, &log, defaultRetention, 100)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		for range 301 {
			sendFrom(t, request, id, "203.0.113.7")
		}
		wantLog := func(want string) {
			t.Helper()
			synctest.Wait()
			if got := withoutRequests(log.String()); got != want {
				t.Errorf("the log is\n%s\nwant\n%s", got, want)
			}
		}

		time.Sleep(time.Hour - 2*time.Nanosecond) // the test is a nanosecond behind the cleanup
		wantLog("")
		time.Sleep(2 * time.Nanosecond)
		const dropped = `level=WARN msg="dropped the events over the limits" over_client_limit=1 over_project_limit=200` + "\n"
		wantLog(dropped)
		time.Sleep(time.Hour)
		wantLog(dropped)
	})
}

func TestStopLogsTheEventsOverTheLimitsAlsoOfTheLastRequests(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		data := storageWithShop(t)
		var log bytes.Buffer
		s := serveInMemory(t, data, &log, http.NotFound, defaultRetention, 100)
		for range 101 {
			wantAccepted(t, callWith(t, s.client, "POST", "http://duorabbit/api/event",
				pageview("shop", "https://example.com/"), asScript()))
		}
		body, sending := io.Pipe()
		answered := make(chan int)
		go func() { answered <- postSlowly(t, s.client, "http://duorabbit/api/event", body) }()
		synctest.Wait() // until the request is busy

		s.stop()
		time.Sleep(7500 * time.Millisecond) // the cleanup is over, but the server still waits for the request
		if _, err := io.WriteString(sending, pageview("shop", "https://example.com/")); err != nil {
			t.Fatal(err)
		}
		if err := sending.Close(); err != nil {
			t.Fatal(err)
		}
		if status := <-answered; status != http.StatusAccepted {
			t.Errorf("the event got %d, want 202", status)
		}
		if err := <-s.stopped; err != nil {
			t.Error(err)
		}
		const dropped = `level=WARN msg="dropped the events over the limits" over_client_limit=0 over_project_limit=2` + "\n"
		if got := withoutRequests(log.String()); got != dropped {
			t.Errorf("the log is\n%s\nwant\n%s", got, dropped)
		}
	})
}

func TestLogIsSilentWhileNoEventIsOverALimit(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log sharedLog
		s := serveInMemory(t, storageWithShop(t), &log, http.NotFound, defaultRetention, defaultEventLimit)
		time.Sleep(time.Nanosecond) // like startWithStorage
		send := func(count int) {
			t.Helper()
			sent := visit{"https://example.com/", "203.0.113.7", firefox}
			for range count {
				wantAccepted(t, callWith(t, s.client, "POST", "http://duorabbit/api/event",
					pageview("shop", sent.page), sent.header()))
			}
		}
		wantLog := func(want string) {
			t.Helper()
			if got := withoutRequests(log.String()); got != want {
				t.Errorf("the log is\n%s\nwant\n%s", got, want)
			}
		}

		send(300)
		time.Sleep(time.Hour)
		synctest.Wait()
		wantLog("")

		send(301)
		time.Sleep(time.Hour)
		synctest.Wait()
		const dropped = `level=WARN msg="dropped the events over the limits" over_client_limit=1 over_project_limit=0` + "\n"
		wantLog(dropped)

		send(300)
		s.stop()
		if err := <-s.stopped; err != nil {
			t.Error(err)
		}
		wantLog(dropped)
	})
}

// storageWithShop has the project shop, for a test that stops the server itself.
func storageWithShop(t *testing.T) storage {
	t.Helper()
	data, err := openStorage(t.Context(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = data.sqlite.ExecContext(t.Context(), `INSERT INTO projects
		(id, name, description, time_zone, allowed_domains) VALUES ('shop', 'Shop', '', 'UTC', '')`); err != nil {
		t.Fatal(err)
	}
	return data
}
