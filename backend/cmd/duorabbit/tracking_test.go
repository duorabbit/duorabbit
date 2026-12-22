package main

import (
	"bytes"
	"net/http"
	"strings"
	"testing"
	"testing/fstest"
	"testing/synctest"
	"time"
)

func TestTrackingStatusOnlyShowsStoredPageviews(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, 1, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		path := "/api/projects/" + id + "/tracking-status"
		time.Sleep(123456 * time.Microsecond)
		wantAccepted(t, request("POST", "/api/event", pageview(id, "https://192.0.2.1:8080/secret"), asScript()))
		wantReply(t, request("GET", path, "", session), http.StatusOK,
			`{"has_pageviews":false,"server_time":"2000-01-01T00:00:00.123456Z"}`)
		waitForTheWrite()
		wantReply(t, request("GET", path, "", session), http.StatusOK,
			`{"has_pageviews":true,"last_pageview":{"host":"192.0.2.1","time":"2000-01-01T00:00:00.123456Z"},"server_time":"2000-01-01T00:00:01.123456Z"}`)
	})
}

func TestTrackingStatusSinceReceipt(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log bytes.Buffer
		request, _ := startWithStorage(t, &log, 1, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		other := createInMemory(t, request, session, "UTC")
		time.Sleep(123456 * time.Microsecond)
		poll := "/api/projects/" + id + "/tracking-status?since=2000-01-01T00:00:00.123456Z"
		send := func(id, host string) {
			t.Helper()
			wantAccepted(t, request("POST", "/api/event", pageview(id, "https://"+host+"/secret"), asScript()))
		}
		send(id, "earlier.test")
		time.Sleep(time.Microsecond)
		send(other, "other.test")
		bot := asScript()
		bot.Set("User-Agent", "HeadlessChrome/143.0.0.0")
		wantAccepted(t, request("POST", "/api/event", pageview(id, "https://bot.test/"), bot))
		waitForTheWrite()
		send(id, "z.test")
		send(id, "a.test")
		wantReply(t, request("GET", poll, "", session), http.StatusOK, `{"server_time":"2000-01-01T00:00:01.123457Z"}`)
		waitForTheWrite()
		wantReply(t, request("GET", poll, "", session), http.StatusOK,
			`{"last_pageview":{"host":"a.test","time":"2000-01-01T00:00:01.123457Z"},"server_time":"2000-01-01T00:00:02.123457Z"}`)
		wantNone(t, log.String(), id, other, "a.test", "secret", "123456Z")
	})
}

func TestTrackingStatusAccess(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	path := p.url + "/api/projects/" + createShop(t, p.url, session) + "/tracking-status"
	wantReply(t, call(t, "GET", path, "", nil), http.StatusUnauthorized, unauthenticated)
	for _, since := range []string{"", "bad", "2026-12-02T12:00:00Z", "2026-12-02T12:00:00,123456Z", "2026-02-31T00:00:00.000000Z"} {
		wantReply(t, call(t, "GET", path+"?since="+since, "", session), http.StatusBadRequest, `{"code":"invalid_request"}`)
	}
	for _, id := range []string{"missing", deletedProject(t, p.url, session).id} {
		wantReply(t, call(t, "GET", p.url+"/api/projects/"+id+"/tracking-status", "", session), http.StatusNotFound, unknownProject)
	}
}

func TestTrackingHistorySurvivesRetentionInTrash(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, 1, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "Asia/Kolkata")
		path := "/api/projects/" + id
		sendFrom(t, request, id, "203.0.113.7")
		time.Sleep(42*time.Hour + 30*time.Minute)
		wantReply(t, request("GET", path+"/tracking-status", "", session), http.StatusOK,
			`{"has_pageviews":true,"server_time":"2000-01-02T18:30:00.000000Z"}`)
		wantReply(t, request("GET", path+"/tracking-status?since=1999-12-31T23:59:59.999999Z", "", session), http.StatusOK,
			`{"server_time":"2000-01-02T18:30:00.000000Z"}`)
		request("DELETE", path, "", session)
		time.Sleep(time.Hour)
		synctest.Wait()
		request("POST", path+"/restore", "", session)
		wantReply(t, request("GET", path+"/tracking-status", "", session), http.StatusOK,
			`{"has_pageviews":true,"server_time":"2000-01-02T19:30:00.000000Z"}`)
	})
}

func TestTrackingHistoryForALateBatch(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log bytes.Buffer
		request, _ := startWithStorage(t, &log, 0, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		path := "/api/projects/" + id + "/tracking-status"
		time.Sleep(24*time.Hour - time.Millisecond)
		sendFrom(t, request, id, "203.0.113.7")
		time.Sleep(time.Millisecond)
		synctest.Wait()
		wantReply(t, request("GET", path, "", session), http.StatusOK,
			`{"has_pageviews":false,"server_time":"2000-01-02T00:00:00.000000Z"}`)
		time.Sleep(time.Hour)
		synctest.Wait()
		wantReply(t, request("GET", path, "", session), http.StatusOK,
			`{"has_pageviews":true,"server_time":"2000-01-02T01:00:00.000000Z"}`)
		if got := withoutRequests(log.String()); got != erasedOldOne {
			t.Errorf("cleanup log = %q, want %q", got, erasedOldOne)
		}
	})
}

func TestTrackingHistoryFailureSparesOnlyTheAffectedProject(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log bytes.Buffer
		request, data := startWithStorage(t, &log, 1, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := createInMemory(t, request, session, "UTC")
		other := createInMemory(t, request, session, "UTC")
		if _, err := data.sqlite.ExecContext(t.Context(), `CREATE TRIGGER fail BEFORE INSERT ON tracking_history
            WHEN new.project_id = (SELECT id FROM projects WHERE number = 1)
            BEGIN SELECT raise(ABORT, 'private'); END`); err != nil {
			t.Fatal(err)
		}
		sendFrom(t, request, id, "203.0.113.7")
		sendFrom(t, request, other, "203.0.113.7")
		time.Sleep(48 * time.Hour)
		synctest.Wait()
		wantReply(t, request("GET", "/api/projects/"+id+"/tracking-status", "", session), http.StatusOK,
			`{"has_pageviews":true,"server_time":"2000-01-03T00:00:00.000000Z"}`)
		if _, err := data.sqlite.ExecContext(t.Context(), "DROP TRIGGER fail"); err != nil {
			t.Fatal(err)
		}
		time.Sleep(time.Hour)
		synctest.Wait()
		const failed = `level=ERROR msg="could not erase the events that outlived their retention"` + "\n"
		if got := withoutRequests(log.String()); got != failed+erasedOldOne+erasedOldOne {
			t.Errorf("unexpected cleanup log %q", got)
		}
	})
}

func TestTrackingHistoryOnUpgradeAndInterruptedCleanup(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	settings := map[string]string{"DATA_DIR": dir, "EVENT_RETENTION_DAYS": "1"}
	p := startProgram(t, settings, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	p.stop()
	// An older installation has no marker. A view lets cleanup see the row but refuses DELETE.
	// The next cleanup step removes this expired salt, so stopping cannot interrupt the failed DELETE.
	changeSQLite(t, dir, `DROP TABLE tracking_history; DELETE FROM goose_db_version WHERE version_id = 4;
        INSERT INTO salts (project_id,ends_at,salt) SELECT id,0,zeroblob(32) FROM projects`)
	changeDuckDB(t, dir, `INSERT INTO events (project_id,time,visitor,hostname,path)
        VALUES ('`+id+`','2020-01-01 00:00:00Z',0,'old.example.com','/');
        ALTER TABLE events RENAME TO stored; CREATE VIEW events AS SELECT * FROM stored`)
	p = startProgram(t, settings, fstest.MapFS{})
	wait := func(count func() string, want string) {
		t.Helper()
		for tries := 0; count() != want; tries++ {
			if tries >= 100 {
				t.Fatalf("cleanup did not reach %s rows", want)
			}
			time.Sleep(20 * time.Millisecond)
		}
	}
	wait(func() string { return querySQLite(t, dir, "SELECT count(*) FROM salts") }, "0")
	wantAll(t, p.stop(), "could not erase the events that outlived their retention")
	// The retry must use the committed marker.
	changeSQLite(t, dir, `CREATE TRIGGER fail BEFORE INSERT ON tracking_history BEGIN SELECT raise(ABORT, 'already recorded'); END`)
	changeDuckDB(t, dir, "DROP VIEW events; ALTER TABLE stored RENAME TO events")
	p = startProgram(t, settings, fstest.MapFS{})
	wait(func() string { return queryRunningDuckDB(t, dir, "SELECT count(*) FROM events") }, "0")
	wantAll(t, p.stop(), erasedOldOne)
	p = startProgram(t, settings, fstest.MapFS{})
	path := p.url + "/api/projects/" + id
	status := call(t, "GET", path+"/tracking-status", "", session)
	if status.status != http.StatusOK || !strings.HasPrefix(status.body, `{"has_pageviews":true,"server_time":"`) {
		t.Fatalf("status after restart = %d %s", status.status, status.body)
	}
	wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, "https://example.com/"), asScript()))
	wantNoContent(t, call(t, "POST", path+"/erase", "", session))
	p.stop()
	if rows := querySQLite(t, dir, "SELECT count(*) FROM tracking_history"); rows != "0" {
		t.Errorf("erase left %s markers", rows)
	}
	p = startProgram(t, settings, fstest.MapFS{})
	wantReply(t, call(t, "GET", p.url+"/api/projects/"+id+"/tracking-status", "", session), http.StatusNotFound, unknownProject)
}
