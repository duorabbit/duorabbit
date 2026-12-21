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

// attempt is one of the times that a view with an id is sent.
func attempt(project, id string) string {
	return fmt.Sprintf(`{"project":%q,"url":"https://example.com/","id":%q}`, project, id)
}

func TestEventWithTheSameIDCountsOnceInItsProject(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		create := func() string { return createInMemory(t, request, session, "UTC") }
		twice, atOnce, first, second := create(), create(), create(), create()
		different, without, empty := create(), create(), create()
		send := func(body string) {
			t.Helper()
			wantAccepted(t, request("POST", "/api/event", body, asScript()))
		}

		send(attempt(twice, "0.1"))
		send(attempt(twice, "0.1"))
		send(attempt(atOnce, "0.0")) // creates the salt: to wait for each other there takes time
		var sending sync.WaitGroup
		for range 10 {
			sending.Go(func() { send(attempt(atOnce, "0.1")) })
		}
		sending.Wait()
		send(attempt(first, "0.2"))
		send(attempt(second, "0.2"))
		send(attempt(different, "0.3"))
		send(attempt(different, "0.4"))
		for range 2 {
			send(pageview(without, "https://example.com/"))
			send(attempt(empty, ""))
		}

		waitForTheWrite()
		for _, tt := range []struct {
			name, project string
			pageviews     int
		}{
			{"the same id twice", twice, 1},
			{"the same id 10 times at once, and another", atOnce, 2},
			{"an id that another project has too", first, 1},
			{"an id that another project had before", second, 1},
			{"two ids on one page", different, 2},
			{"two events without an id", without, 2},
			{"two events with an empty id", empty, 2},
		} {
			t.Log(tt.name)
			wantReply(t, request("GET", "/api/projects/"+tt.project+"/stats?from=2000-01-01&to=2000-01-01", "", session),
				http.StatusOK, fmt.Sprintf(`[{"date":"2000-01-01","pageviews":%d,"visitors":1}]`, tt.pageviews))
		}
	})
}

func TestIDIsRememberedFor10Minutes(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		send := func() {
			t.Helper()
			wantAccepted(t, request("POST", "/api/event", attempt(id, "0.1"), asScript()))
		}

		send()
		time.Sleep(10*time.Minute - time.Nanosecond)
		send()
		waitForTheWrite() // the second of it ends the 10 minutes
		eventsIn(t, data.duckdb, id, 1)
		send()
		waitForTheWrite()
		eventsIn(t, data.duckdb, id, 2)
	})
}

func TestIDIsAStringOrNull(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		send := func(value string) reply {
			t.Helper()
			return request("POST", "/api/event",
				fmt.Sprintf(`{"project":%q,"url":"https://example.com/","id":%s}`, id, value), asScript())
		}

		for _, refused := range []string{"0.1", "{}", "[]", "true"} {
			wantEventReply(t, send(refused), http.StatusBadRequest, `{"code":"invalid_request"}`)
		}
		for range 2 {
			wantAccepted(t, send("null"))
		}
		waitForTheWrite()
		eventsIn(t, data.duckdb, id, 2)
	})
}

func TestEventThatFailedCountsWhenItIsSentAgain(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		rename := func(from, to string) {
			t.Helper()
			if _, err := data.sqlite.ExecContext(t.Context(), "ALTER TABLE "+from+" RENAME TO "+to); err != nil {
				t.Fatal(err)
			}
		}

		rename("salts", "away")
		wantReply(t, request("POST", "/api/event", attempt(id, "0.1"), asScript()),
			http.StatusInternalServerError, `{"code":"internal_error"}`)
		rename("away", "salts")
		for range 2 {
			wantAccepted(t, request("POST", "/api/event", attempt(id, "0.1"), asScript()))
		}
		waitForTheWrite()
		eventsIn(t, data.duckdb, id, 1)
	})
}

func TestEventOverALimitCountsWhenItIsSentAgain(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, 100)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		for range 100 {
			sendFrom(t, request, id, "203.0.113.7")
		}
		send := func(want int) {
			t.Helper()
			wantAccepted(t, request("POST", "/api/event", attempt(id, "0.1"), asScript()))
			waitForTheWrite()
			eventsIn(t, data.duckdb, id, want)
		}

		send(100)
		time.Sleep(time.Minute) // the project takes an event again every 36 seconds
		send(101)
		time.Sleep(time.Minute)
		send(101)
	})
}

func TestIDIsNeitherInTheLogNorInTheDatabases(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir, "LOG_LEVEL": "debug"}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	const viewID = "0.recognizable"
	send := func(body string, want int) {
		t.Helper()
		if got := call(t, "POST", p.url+"/api/event", body, asScript()); got.status != want {
			t.Errorf("%s = %d %s, want %d", got.request, got.status, got.body, want)
		}
	}
	send(attempt(id, viewID), http.StatusAccepted)
	send(attempt(id, viewID), http.StatusAccepted)
	send(attempt("unknown", viewID), http.StatusNotFound)
	send(attempt("", viewID), http.StatusBadRequest)
	waitForToday(t, p.url, session, id, 1)
	changeSQLite(t, dir, "DROP TABLE salts")
	send(attempt(id, viewID), http.StatusInternalServerError)

	wantNone(t, p.stop(), "recognizable")
	wantNoneInFiles(t, dir, "recognizable")
}
