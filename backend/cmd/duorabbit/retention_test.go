package main

import (
	"bytes"
	"database/sql"
	"testing"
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
		request, data := startWithStorage(t, &log, 1)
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
