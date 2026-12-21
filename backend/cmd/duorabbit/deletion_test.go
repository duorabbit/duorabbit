package main

import (
	"bytes"
	"database/sql"
	"errors"
	"io"
	"net"
	"net/http"
	"regexp"
	"strings"
	"testing"
	"testing/fstest"
	"testing/synctest"
	"time"
)

const erasedOne = `level=INFO msg="erased the projects that were due" count=1` + "\n"

func TestDeletedProjectWorksUntilItIsRestored(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		other := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		id := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		address := "/api/projects/" + id
		wantNoContent(t, request("PUT", address+"/picture", png, session))
		want := func(project string) {
			t.Helper()
			wantReply(t, request("GET", address, "", session), http.StatusOK, project)
			list := "[" + aShop().json(other) + "," + project + "]"
			wantReply(t, request("GET", "/api/projects", "", session), http.StatusOK, list)
		}

		waiting := deletedAtOnce(withPicture(aShop().json(id)))
		wantReply(t, request("DELETE", address, "", session), http.StatusOK, waiting)
		want(waiting)
		changed := testProject{
			name: `"Our shop"`, description: `"Shoes"`, timeZone: `"Europe/Kyiv"`, domains: `["example.com"]`,
		}
		waiting = deletedAtOnce(withPicture(changed.json(id)))
		wantReply(t, request("PUT", address, changed.json(""), session), http.StatusOK, waiting)
		wantPicture(t, request("GET", address+"/picture", "", session), png, "image/png")
		wantNoContent(t, request("PUT", address+"/picture", jpeg, session))
		want(waiting)

		for range 2 { // the second time there is nothing to restore
			wantReply(t, request("POST", address+"/restore", "", session), http.StatusOK, withPicture(changed.json(id)))
			want(withPicture(changed.json(id)))
			wantPicture(t, request("GET", address+"/picture", "", session), jpeg, "image/jpeg")
		}
	})
}

func TestDeletedProjectIsGoneAfter7DaysUnlessItIsRestored(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		create := func() (id, address string) {
			id = idOf(t, request("POST", "/api/projects", aShop().json(""), session))
			return id, "/api/projects/" + id
		}
		never, _ := create()
		restored, restoredAddress := create()
		wantNoContent(t, request("PUT", restoredAddress+"/picture", png, session))
		gone, goneAddress := create()
		late, lateAddress := create()
		request("DELETE", restoredAddress, "", session)
		request("DELETE", goneAddress, "", session)
		list := func(projects ...string) {
			t.Helper()
			all := "[" + strings.Join(projects, ",") + "]"
			wantReply(t, request("GET", "/api/projects", "", session), http.StatusOK, all)
		}

		time.Sleep(24 * time.Hour)
		wantReply(t, request("DELETE", goneAddress, "", session), http.StatusOK, deletedAtOnce(aShop().json(gone)))
		time.Sleep(6*24*time.Hour - time.Millisecond)
		list(aShop().json(never), deletedAtOnce(withPicture(aShop().json(restored))),
			deletedAtOnce(aShop().json(gone)), aShop().json(late))
		wantReply(t, request("POST", restoredAddress+"/restore", "", session), http.StatusOK,
			withPicture(aShop().json(restored)))

		time.Sleep(time.Hour)
		wantReply(t, request("POST", goneAddress+"/restore", "", session), http.StatusNotFound, unknownProject)
		list(aShop().json(never), withPicture(aShop().json(restored)), aShop().json(late))

		// The server looks once an hour, and until then even a project whose time is over can be restored.
		time.Sleep(30 * time.Minute)
		request("DELETE", lateAddress, "", session)
		time.Sleep(7*24*time.Hour + 20*time.Minute)
		wantReply(t, request("POST", lateAddress+"/restore", "", session), http.StatusOK, aShop().json(late))

		time.Sleep(24 * time.Hour)
		list(aShop().json(never), withPicture(aShop().json(restored)), aShop().json(late))
		wantPicture(t, request("GET", restoredAddress+"/picture", "", session), png, "image/png")
	})
}

func TestProjectRestoredDuringAnEraseStays(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log bytes.Buffer
		request, data := startWithStorage(t, &log, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		request("DELETE", "/api/projects/"+id, "", session)

		time.Sleep(7*24*time.Hour - time.Second)
		blocking := holdWrites(t, data.sqlite)
		// By then the erase has waited for 950 ms and tries again only every 100 ms. The restoring has just begun
		// and tries again after 10 ms at most, so it is the first.
		time.Sleep(1950 * time.Millisecond)
		restored := make(chan reply)
		go func() { restored <- request("POST", "/api/projects/"+id+"/restore", "", session) }()
		time.Sleep(10 * time.Millisecond)
		if err := blocking.Rollback(); err != nil {
			t.Fatal(err)
		}
		wantReply(t, <-restored, http.StatusOK, aShop().json(id))
		time.Sleep(time.Hour)
		wantReply(t, request("GET", "/api/projects/"+id, "", session), http.StatusOK, aShop().json(id))
		synctest.Wait()
		if got := withoutRequests(log.String()); got != "" { // an erase that fails would not touch the project either
			t.Errorf("the log is\n%s\nwant only requests", got)
		}
	})
}

func TestFailedEraseIsRepeatedAfterAnHour(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log bytes.Buffer
		request, data := startWithStorage(t, &log, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		request("DELETE", "/api/projects/"+id, "", session)
		rename := func(from, to string) {
			t.Helper()
			if _, err := data.sqlite.ExecContext(t.Context(), "ALTER TABLE "+from+" RENAME TO "+to); err != nil {
				t.Fatal(err)
			}
		}

		time.Sleep(7*24*time.Hour - 30*time.Minute)
		rename("projects", "away")
		time.Sleep(time.Hour)
		rename("away", "projects")
		wantReply(t, request("GET", "/api/projects/"+id, "", session), http.StatusOK,
			deletedAtOnce(aShop().json(id)))
		time.Sleep(30 * time.Minute)
		wantReply(t, request("GET", "/api/projects/"+id, "", session), http.StatusNotFound, unknownProject)
		time.Sleep(5 * time.Hour) // nothing is due any more
		synctest.Wait()
		// The events go on without the projects, and they need the list of them too.
		const failed = `level=ERROR msg="could not erase the projects that are due" ` +
			`error="erase the due projects: SQL logic error: no such table: projects (1)"` + "\n" +
			`level=ERROR msg="could not erase the events of projects that are gone"` + "\n" +
			`level=ERROR msg="could not erase the events that outlived their retention"` + "\n"
		if got := withoutRequests(log.String()); got != failed+erasedOne {
			t.Errorf("the log is\n%s\nwant\n%s", got, failed+erasedOne)
		}
	})
}

func TestStopWaitsForAnErase(t *testing.T) {
	t.Parallel()
	// The driver tries again 1028 ms after the erase began to wait, and the stop comes after a second. The events of the
	// project that is gone and the outlived one of the project that stays wait for the next start.
	want := stoppedErase{log: erasedOne, left: "1", events: "2", took: 28*time.Millisecond + slowLine}
	for reason, fail := range map[string]bool{"signal": false, "failed server": true} {
		t.Run(reason, func(t *testing.T) {
			t.Parallel()
			synctest.Test(t, func(t *testing.T) {
				if got := stopDuringErase(t, fail); got != want {
					t.Errorf("the stop ended with %+v, want %+v", got, want)
				}
			})
		})
	}
}

// A stop right after the start meets the erase at different points.
func TestStopAtAnyPointOfAnErase(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{}).stop()
	for i := range 100 {
		changeSQLite(t, dir, "INSERT OR IGNORE INTO "+dueProject)
		p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
		time.Sleep(time.Duration(i) * 10 * time.Microsecond)
		log := withoutRequests(p.stop())
		left := querySQLite(t, dir, "SELECT count(*) FROM projects")
		if (log != "" || left != "1") && (log != erasedOne || left != "0") {
			t.Errorf("stop %d left %s projects and the log %q, want one project and no line or none and the line", i, left, log)
		}
	}
}

// dueProject is what an INSERT needs for a project whose time is over.
const dueProject = `projects (id, name, description, time_zone, allowed_domains, delete_at)
	VALUES ('due', '', '', 'UTC', '', 0)`

type stoppedErase struct {
	log    string
	left   string // how many projects
	events string // how many of their events
	took   time.Duration
}

// stopDuringErase stops the server, or lets it fail, while the erase of its due project waits for another
// transaction. Another project stays with an event that outlived the retention. Call it inside synctest.Test.
func stopDuringErase(t *testing.T, fail bool) stoppedErase {
	t.Helper()
	dir := t.TempDir()
	data, err := openStorage(t.Context(), dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = data.sqlite.ExecContext(t.Context(), "INSERT INTO "+dueProject+`;
		INSERT INTO projects (id, name, description, time_zone, allowed_domains) VALUES ('kept', '', '', 'UTC', '')`,
	); err != nil {
		t.Fatal(err)
	}
	if _, err = data.duckdb.ExecContext(t.Context(), `INSERT INTO events (project_id, time, visitor, hostname, path)
		VALUES ('due', '1999-12-31 00:00:00Z', 0, 'example.com', '/'), ('kept', '1990-01-01 00:00:00Z', 0, 'example.com', '/')`,
	); err != nil {
		t.Fatal(err)
	}
	blocking := holdWrites(t, data.sqlite)
	log := slowLog{t: t, data: data, lines: ""}
	s := serveInMemory(t, data, &log, http.NotFound, defaultRetention, defaultEventLimit)

	time.Sleep(time.Second)             // the erase waits for 5 seconds at most
	signaled := time.Now()              //nolint:forbidigo // the test is about the time of the stop
	time.AfterFunc(time.Minute, s.stop) // a server that goes on fails the test instead of hanging
	if fail {
		err = s.listener.Close()
	} else {
		s.stop()
	}
	synctest.Wait() // until the erase has noticed it
	if err = errors.Join(err, blocking.Rollback()); err != nil {
		t.Error(err)
	}
	if err = <-s.stopped; errors.Is(err, net.ErrClosed) != fail || (err != nil) != fail {
		t.Errorf("the server ended with %v, want an error: %t", err, fail)
	}
	took := time.Since(signaled) //nolint:forbidigo // the test is about the time of the stop
	left := querySQLite(t, dir, "SELECT count(*) FROM projects")
	events := queryDuckDB(t, dir, "SELECT count(*) FROM events")
	return stoppedErase{log: withoutRequests(log.lines), left: left, events: events, took: took}
}

const slowLine = time.Second

// slowLog takes its time for a line, so whoever writes one ends later. The databases have to be open until then.
type slowLog struct {
	t     *testing.T
	data  storage
	lines string
}

func (l *slowLog) Write(line []byte) (int, error) {
	time.Sleep(slowLine)
	if err := ping(l.t.Context(), l.data); err != nil {
		l.t.Errorf("the databases were closed before the erase ended: %v", err)
	}
	l.lines += string(line)
	return len(line), nil
}

func TestEraseDoesNotDelayTheStart(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		data, err := openStorage(t.Context(), t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		blocking := holdWrites(t, data.sqlite)
		s := serveInMemory(t, data, io.Discard, http.NotFound, defaultRetention, defaultEventLimit)
		asked := time.Now() //nolint:forbidigo // the test is about the time of the start
		status, _, err := fetch(t.Context(), s.client, "http://duorabbit/livez")
		if status != http.StatusOK || err != nil {
			t.Errorf("GET /livez = %d, error %v, want 200", status, err)
		}
		if took := time.Since(asked); took != 0 { //nolint:forbidigo // the test is about the time of the start
			t.Errorf("the first answer came after %v, want it while the erase waits", took)
		}
		s.stop()
		if err = errors.Join(blocking.Rollback(), <-s.stopped); err != nil {
			t.Error(err)
		}
	})
}

func TestStartErasesTheProjectThatIsDue(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	var ids []string
	for range 3 {
		id := createShop(t, p.url, session)
		wantNoContent(t, call(t, "PUT", p.url+"/api/projects/"+id+"/picture", png, session))
		ids = append(ids, id)
	}
	call(t, "DELETE", p.url+"/api/projects/"+ids[0], "", session)
	waiting := call(t, "DELETE", p.url+"/api/projects/"+ids[1], "", session)
	p.stop()
	changeSQLite(t, dir, "UPDATE projects SET delete_at = 1 WHERE id = '"+ids[0]+"'")

	p = startProgram(t, map[string]string{"DATA_DIR": dir, "LOG_LEVEL": "debug"}, fstest.MapFS{})
	for tries := 0; call(t, "GET", p.url+"/api/projects/"+ids[0], "", session).status == http.StatusOK; tries++ {
		if tries == 100 {
			t.Fatal("the project is still there")
		}
		time.Sleep(50 * time.Millisecond)
	}
	others := "[" + strings.TrimSpace(waiting.body) + "," + withPicture(aShop().json(ids[2])) + "]"
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", session), http.StatusOK, others)
	if log := withoutRequests(p.stop()); log != erasedOne {
		t.Errorf("the log is\n%s\nwant\n%s", log, erasedOne)
	}
	if pictures := querySQLite(t, dir, "SELECT count(*) FROM project_pictures"); pictures != "2" {
		t.Errorf("there are %s pictures, want 2", pictures)
	}
}

func TestErasedProjectTakesItsEventsAndTheOthersStay(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	erased, other := createShop(t, p.url, session), createShop(t, p.url, session)
	for _, id := range []string{erased, other} {
		wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, "https://example.com/"), asScript()))
		waitForToday(t, p.url, session, id, 1)
	}

	wantNoContent(t, call(t, "POST", p.url+"/api/projects/"+erased+"/erase", "", session))
	p.stop()
	if left := queryDuckDB(t, dir, "SELECT string_agg(project_id, ' ') FROM events"); left != other {
		t.Errorf("DuckDB has the events of %q, want only %q", left, other)
	}
	for id, want := range map[string]string{erased: "0", other: "1"} {
		if salts := querySQLite(t, dir, "SELECT count(*) FROM salts WHERE project_id = '"+id+"'"); salts != want {
			t.Errorf("project %s has %s salts, want %s", id, salts, want)
		}
	}
}

func TestEventsLeftByAnEraseGoWithinAnHour(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		var log bytes.Buffer
		request, data := startWithStorage(t, &log, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		wantAccepted(t, request("POST", "/api/event", pageview(id, "https://example.com/"), asScript()))
		waitForTheWrite()
		changeEvents := func(statement string) {
			t.Helper()
			if _, err := data.duckdb.ExecContext(t.Context(), statement); err != nil {
				t.Fatal(err)
			}
		}
		events := func(want int) {
			t.Helper()
			var got int
			if err := data.duckdb.QueryRowContext(t.Context(), "SELECT count(*) FROM events").Scan(&got); err != nil ||
				got != want {
				t.Errorf("DuckDB has %d events, %v, want %d", got, err, want)
			}
		}

		changeEvents("ALTER TABLE events RENAME TO away")
		wantNoContent(t, request("POST", "/api/projects/"+id+"/erase", "", session))
		changeEvents("ALTER TABLE away RENAME TO events")
		events(1)
		time.Sleep(time.Hour)
		synctest.Wait()
		events(0)
		const want = `level=ERROR msg="could not erase the events of an erased project"` + "\n" +
			`level=INFO msg="erased the events of projects that are gone" count=1` + "\n"
		if got := withoutRequests(log.String()); got != want {
			t.Errorf("the log is\n%s\nwant\n%s", got, want)
		}
	})
}

func TestRestoredProjectHasItsEarlierEvents(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request := startInMemory(t, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		id := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		wantAccepted(t, request("POST", "/api/event", pageview(id, "https://example.com/"), asScript()))
		waitForTheWrite()

		request("DELETE", "/api/projects/"+id, "", session)
		time.Sleep(time.Hour) // the cleanup runs
		wantReply(t, request("POST", "/api/projects/"+id+"/restore", "", session), http.StatusOK, aShop().json(id))
		wantReply(t, request("GET", "/api/projects/"+id+"/stats?from=2000-01-01&to=2000-01-01", "", session),
			http.StatusOK, `[{"date":"2000-01-01","pageviews":1,"visitors":1}]`)
	})
}

func TestDeletedProjectTakesItsEventsAfter7Days(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		request, data := startWithStorage(t, io.Discard, defaultRetention, defaultEventLimit)
		session := sessionOf(request("POST", "/api/setup", setupFor, nil))
		gone := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		other := idOf(t, request("POST", "/api/projects", aShop().json(""), session))
		for _, id := range []string{gone, other} {
			wantAccepted(t, request("POST", "/api/event", pageview(id, "https://example.com/"), asScript()))
		}
		waitForTheWrite()

		request("DELETE", "/api/projects/"+gone, "", session)
		time.Sleep(7*24*time.Hour + time.Hour)
		synctest.Wait()
		wantReply(t, request("GET", "/api/projects/"+gone, "", session), http.StatusNotFound, unknownProject)
		var left string
		err := data.duckdb.QueryRowContext(t.Context(), "SELECT string_agg(project_id, ' ') FROM events").Scan(&left)
		if err != nil || left != other {
			t.Errorf("DuckDB has the events of %q, %v, want only %q", left, err, other)
		}
		var salts int
		err = data.sqlite.QueryRowContext(t.Context(), "SELECT count(*) FROM salts WHERE project_id = ?", gone).Scan(&salts)
		if err != nil || salts != 0 {
			t.Errorf("the project has %d salts, %v, want none", salts, err)
		}
	})
}

func TestStartErasesTheEarlierEventsOfProjectsThatAreGone(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	session := sessionOf(call(t, "POST", p.url+"/api/setup", setupFor, nil))
	id := createShop(t, p.url, session)
	wantAccepted(t, call(t, "POST", p.url+"/api/event", pageview(id, "https://example.com/"), asScript()))
	waitForToday(t, p.url, session, id, 1)
	p.stop()
	changeDuckDB(t, dir, `INSERT INTO events (project_id, time, visitor, hostname, path) VALUES
		('gone', '2026-01-01 10:00:00Z', 0, 'example.com', '/'), ('gone', '2026-01-02 10:00:00Z', 0, 'example.com', '/'),
		('gone', '2100-01-01 10:00:00Z', 0, 'example.com', '/')`)

	p = startProgram(t, map[string]string{"DATA_DIR": dir, "LOG_LEVEL": "debug"}, fstest.MapFS{})
	for tries := 0; queryRunningDuckDB(t, dir, "SELECT count(*) FROM events") != "2"; tries++ {
		if tries == 100 {
			t.Fatal("the events are still there")
		}
		time.Sleep(50 * time.Millisecond)
	}
	const erased = `level=INFO msg="erased the events of projects that are gone" count=2` + "\n"
	if log := withoutRequests(p.stop()); log != erased {
		t.Errorf("the log is\n%s\nwant\n%s", log, erased)
	}
	// A project may be created after the list was read, and its first events stay.
	if left := queryDuckDB(t, dir, "SELECT string_agg(project_id, ' ' ORDER BY time) FROM events"); left != id+" gone" {
		t.Errorf("DuckDB has the events of %q, want %q", left, id+" gone")
	}
}

// holdWrites lets nobody write until the transaction ends. Whoever writes next waits on a connection that is ready for
// fake time. On Linux SQLite sleeps where synctest does not see it, so the next one would wait 5 real seconds and fail.
// The driver replaces that sleep at the first call with a context that can be canceled, and the erase of what is due has none.
func holdWrites(t *testing.T, db *sql.DB) *sql.Tx {
	t.Helper()
	writing, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = db.PingContext(t.Context()); err != nil {
		t.Fatal(err)
	}
	return writing
}

// withoutRequests leaves the other lines of the log, without their time.
func withoutRequests(log string) string {
	return regexp.MustCompile(`(?m)^.* msg=request .*\n|^time=\S+ `).ReplaceAllString(log, "")
}

type waitingProject struct{ id, body string }

// deletedProject makes a project that has 7 days left.
func deletedProject(t *testing.T, url string, session http.Header) waitingProject {
	t.Helper()
	id := createShop(t, url, session)
	deleted := call(t, "DELETE", url+"/api/projects/"+id, "", session)
	wantAll(t, deleted.body, `"delete_at":"`)
	return waitingProject{id: id, body: strings.TrimSpace(deleted.body)}
}

// deletedAtOnce turns the JSON of a project into that of one that was deleted when the fake time began, on 1 January 2000.
func deletedAtOnce(project string) string {
	return strings.Replace(project, `"description"`, `"delete_at":"2000-01-08T00:00:00Z","description"`, 1)
}
