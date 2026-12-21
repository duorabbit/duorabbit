package main

import (
	"bytes"
	"database/sql"
	"fmt"
	"io"
	"net/http"
	"testing"
	"testing/fstest"
	"testing/synctest"
	"time"
)

const erasedOldOne = `level=INFO msg="erased the events that outlived their retention" count=1` + "\n"

// eventsIn counts the events of a project in DuckDB.
func eventsIn(t *testing.T, duckdb *sql.DB, id string, want int) {
	t.Helper()
	var got int
	err := duckdb.QueryRowContext(t.Context(), "SELECT count(*) FROM events WHERE project_id = ?", id).Scan(&got)
	if err != nil || got != want {
		t.Errorf("DuckDB has %d events of the project, %v, want %d", got, err, want)
	}
}

func TestEventGoesAtTheFirstCleanupAfterItsDayOutlivesTheRetention(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log bytes.Buffer
		request, data := startWithStorage(t, &log, 1, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		// Midnight there comes between two cleanups.
		id := createInMemory(t, request, session, "Asia/Kolkata")

		time.Sleep(18 * time.Hour) // 23:30 on 1 January in Kolkata
		sendFrom(t, request, id, "203.0.113.7")
		time.Sleep(time.Hour) // 00:30 on 2 January
		sendFrom(t, request, id, "203.0.113.7")
		waitForTheWrite()
		// 1 January is out at midnight on 3 January there, 18:30 UTC, and the cleanup comes at 19:00.
		time.Sleep(24*time.Hour - 2*time.Second)
		synctest.Wait()
		eventsIn(t, data.duckdb, id, 2)
		time.Sleep(time.Second)
		synctest.Wait()
		eventsIn(t, data.duckdb, id, 1)
		if got := withoutRequests(log.String()); got != erasedOldOne {
			t.Errorf("the log is\n%s\nwant\n%s", got, erasedOldOne)
		}
	})
}

func TestStartErasesTheEventsThatOutlivedTheRetention(t *testing.T) {
	t.Parallel()
	// The dates are far from the boundary, because in real time the day can change during the test.
	for _, test := range []struct {
		settings map[string]string
		earlier  string
	}{
		{map[string]string{}, "'2020-06-01 10:00:00Z', '2020-06-02 10:00:00Z'"}, // 730 days
		{map[string]string{"EVENT_RETENTION_DAYS": "1"}, "now() - INTERVAL 3 DAY"},
	} {
		dir := t.TempDir()
		test.settings["DATA_DIR"] = dir
		p := startProgram(t, test.settings, fstest.MapFS{})
		session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
		id := createShop(t, p.url, session)
		wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, "https://example.com/"), asScript()))
		waitForToday(t, p.url, session, id, 1)
		p.stop()
		changeDuckDB(t, dir, `INSERT INTO events (project_id, time, visitor, hostname, path)
			SELECT '`+id+`', unnest([`+test.earlier+`]), 0, 'example.com', '/'`)
		earlier := queryDuckDB(t, dir, "SELECT count(*) - 1 FROM events")

		p = startProgram(t, test.settings, fstest.MapFS{})
		for tries := 0; queryRunningDuckDB(t, dir, "SELECT count(*) FROM events") != "1"; tries++ {
			if tries == 100 {
				t.Fatalf("with %v the earlier events are still there", test.settings)
			}
			time.Sleep(50 * time.Millisecond)
		}
		erased := `level=INFO msg="erased the events that outlived their retention" count=` + earlier + "\n"
		if log := withoutRequests(p.stop()); log != erased {
			t.Errorf("with %v the log is\n%s\nwant\n%s", test.settings, log, erased)
		}
	}
}

func TestEachProjectKeepsItsEventsByTheDaysOfItsOwnZone(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, 1, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		kolkata := createInMemory(t, request, session, "Asia/Kolkata")
		newYork := createInMemory(t, request, session, "America/New_York")

		time.Sleep(12 * time.Hour) // 17:30 on 1 January in Kolkata, 07:00 in New York
		sendFrom(t, request, kolkata, "203.0.113.7")
		sendFrom(t, request, newYork, "203.0.113.7")
		waitForTheWrite()
		// 3 January begins at 18:30 UTC on 2 January in Kolkata, and the cleanup comes at 19:00.
		time.Sleep(31*time.Hour - time.Second)
		synctest.Wait()
		eventsIn(t, data.duckdb, kolkata, 0)
		eventsIn(t, data.duckdb, newYork, 1)
		time.Sleep(10*time.Hour - time.Second) // 3 January begins at 05:00 UTC in New York
		synctest.Wait()
		eventsIn(t, data.duckdb, newYork, 1)
		time.Sleep(time.Second)
		synctest.Wait()
		eventsIn(t, data.duckdb, newYork, 0)
	})
}

func TestRetentionFollowsTheNewZoneOfTheProject(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, 1, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")

		time.Sleep(12 * time.Hour)
		sendFrom(t, request, id, "203.0.113.7")
		waitForTheWrite()
		time.Sleep(20 * time.Hour) // 08:00 on 2 January
		changed := request("PUT", "/api/projects/"+id, fmt.Sprintf(`{"name":"Shop","time_zone":%q,"allowed_domains":[]}`, "Asia/Tokyo"),
			session)
		if changed.status != http.StatusOK {
			t.Fatalf("%s = %d %s, want 200", changed.request, changed.status, changed.body)
		}
		// 3 January begins at 15:00 UTC in Tokyo, 9 hours before it does in UTC.
		time.Sleep(7*time.Hour - 2*time.Second)
		synctest.Wait()
		eventsIn(t, data.duckdb, id, 1)
		time.Sleep(time.Second)
		synctest.Wait()
		eventsIn(t, data.duckdb, id, 0)
	})
}

func TestRetentionHoldsForADeletedProject(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, 1, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")

		sendFrom(t, request, id, "203.0.113.7")
		time.Sleep(24 * time.Hour)
		sendFrom(t, request, id, "203.0.113.7")
		waitForTheWrite()
		request("DELETE", "/api/projects/"+id, "", session)
		time.Sleep(24 * time.Hour) // the cleanup at midnight on 3 January
		synctest.Wait()
		// The stats would show the zeros without the cleanup too.
		eventsIn(t, data.duckdb, id, 1)
		restored := request("POST", "/api/projects/"+id+"/restore", "", session)
		if restored.status != http.StatusOK {
			t.Fatalf("%s = %d %s, want 200", restored.request, restored.status, restored.body)
		}
		wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-02", "", session),
			http.StatusOK,
			`[{"date":"2000-01-01","pageviews":0,"visitors":0},{"date":"2000-01-02","pageviews":1,"visitors":1}]`)
	})
}

func TestFailedEraseOfOutlivedEventsLeavesTheOtherStepsAndIsRepeatedAfterAnHour(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log bytes.Buffer
		request, data := startWithStorage(t, &log, 1, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		rename := func(from, to string) {
			t.Helper()
			if _, err := data.duckdb.ExecContext(t.Context(), "ALTER TABLE "+from+" RENAME TO "+to); err != nil {
				t.Fatal(err)
			}
		}

		sendFrom(t, request, id, "203.0.113.7")
		time.Sleep(24 * time.Hour)
		sendFrom(t, request, id, "203.0.113.7") // with a salt that ends at midnight on 3 January
		waitForTheWrite()
		time.Sleep(23*time.Hour + 30*time.Minute)
		rename("events", "away") // no event comes meanwhile, so the buffer does not fail
		time.Sleep(time.Hour)
		synctest.Wait()
		const failed = `level=ERROR msg="could not erase the events of projects that are gone"` + "\n" +
			`level=ERROR msg="could not erase the events that outlived their retention"` + "\n"
		if got := withoutRequests(log.String()); got != failed {
			t.Errorf("the log is\n%s\nwant\n%s", got, failed)
		}
		var salts int
		if err := data.sqlite.QueryRowContext(t.Context(), "SELECT count(*) FROM salts").Scan(&salts); err != nil ||
			salts != 0 {
			t.Errorf("SQLite has %d salts, %v, want none", salts, err)
		}

		rename("away", "events")
		time.Sleep(time.Hour)
		synctest.Wait()
		eventsIn(t, data.duckdb, id, 1)
		if got := withoutRequests(log.String()); got != failed+erasedOldOne {
			t.Errorf("the log is\n%s\nwant\n%s", got, failed+erasedOldOne)
		}
	})
}

func TestStatsHaveZerosForADayBeyondTheRetentionBeforeTheCleanup(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, 1, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "Asia/Kolkata")

		time.Sleep(18 * time.Hour) // 23:30 on 1 January in Kolkata
		sendFrom(t, request, id, "203.0.113.7")
		time.Sleep(time.Hour) // 00:30 on 2 January
		sendFrom(t, request, id, "203.0.113.7")
		waitForTheWrite()
		// 1 January is out at midnight on 3 January there, 18:30 UTC, and the cleanup comes at 19:00.
		time.Sleep(23*time.Hour + 45*time.Minute - time.Second)
		wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-02", "", session),
			http.StatusOK,
			`[{"date":"2000-01-01","pageviews":0,"visitors":0},{"date":"2000-01-02","pageviews":1,"visitors":1}]`)
		eventsIn(t, data.duckdb, id, 2)
	})
}

func TestRetentionBeginsWhereTheStatsDayBeginsWhenTheClockSkipsMidnight(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, 1, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "Atlantic/Azores")

		// The Azores went from 00:00 to 01:00 on 26 March 2000, the first skipped midnight after the fake time begins:
		// 26 March began at 01:00 UTC.
		time.Sleep(time.Date(2000, 3, 26, 0, 59, 59, 0, time.UTC).Sub(time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)))
		sendFrom(t, request, id, "203.0.113.7") // the last moment of 25 March
		time.Sleep(time.Second)
		sendFrom(t, request, id, "203.0.113.7") // the first moment of 26 March
		waitForTheWrite()
		time.Sleep(24 * time.Hour)                                        // 27 March, so 26 March is the oldest kept day
		session = sessionOf(request("POST", "/api/login", setupFor, nil)) // the first one is over
		wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-03-25&to=2000-03-26", "", session),
			http.StatusOK,
			`[{"date":"2000-03-25","pageviews":0,"visitors":0},{"date":"2000-03-26","pageviews":1,"visitors":1}]`)
	})
}
