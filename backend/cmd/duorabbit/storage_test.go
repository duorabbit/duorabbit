package main

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
)

func openTestSQLite(t *testing.T, schema string) *sql.DB {
	t.Helper()
	data, err := openStorage(t.Context(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := data.close(); err != nil {
			t.Error(err)
		}
	})
	if _, err := data.sqlite.ExecContext(t.Context(), schema); err != nil {
		t.Fatal(err)
	}
	return data.sqlite
}

func TestSQLiteTransactionsWaitForEachOther(t *testing.T) {
	t.Parallel()
	db := openTestSQLite(t, "CREATE TABLE counter (n INTEGER); INSERT INTO counter VALUES (0)")
	const times = 10
	var all sync.WaitGroup
	for range times {
		all.Go(func() { readThenWrite(t, db) })
	}
	all.Wait()
	var n int
	if err := db.QueryRowContext(t.Context(), "SELECT n FROM counter").Scan(&n); err != nil || n != times {
		t.Errorf("the counter is %d, %v; want %d", n, err, times)
	}
}

func readThenWrite(t *testing.T, db *sql.DB) {
	t.Helper()
	tx, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Error(err)
		return
	}
	var n int
	if err := tx.QueryRowContext(t.Context(), "SELECT n FROM counter").Scan(&n); err != nil {
		t.Error(err)
	}
	if _, err := tx.ExecContext(t.Context(), "UPDATE counter SET n = ?", n+1); err != nil {
		t.Error(err)
	}
	if err := tx.Commit(); err != nil {
		t.Error(err)
	}
}

func TestSQLiteChecksForeignKeysOnEveryConnection(t *testing.T) {
	t.Parallel()
	db := openTestSQLite(t, `
		CREATE TABLE parent (id INTEGER PRIMARY KEY);
		CREATE TABLE child (parent_id INTEGER NOT NULL REFERENCES parent (id))`)
	for range 2 { // the first one stays busy, so the second is new
		conn, err := db.Conn(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if err := conn.Close(); err != nil {
				t.Error(err)
			}
		})
		if _, err := conn.ExecContext(t.Context(), "INSERT INTO child VALUES (1)"); err == nil ||
			!strings.Contains(err.Error(), "FOREIGN KEY constraint failed") {
			t.Errorf("a child without a parent: err = %v, want a failed foreign key", err)
		}
	}
}

func TestStartCreatesTheTablesOnce(t *testing.T) {
	t.Parallel()
	empty, old := t.TempDir(), t.TempDir()
	// The program did only this to its database before it had tables.
	changeSQLite(t, old, "PRAGMA application_id = 0; PRAGMA journal_mode = WAL")
	for _, dir := range []string{empty, old} {
		p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
		wantReply(t, call(t, "GET", p.url+"/api/setup", "", nil), http.StatusOK, `{"needed":true}`)
		p.stop()
		const want = "auth_sessions auth_sessions_by_user goose_db_version login_attempts login_attempts_by_window " +
			"project_pictures projects salts tracking_history users"
		if got := schemaOf(t, dir); got != want {
			t.Errorf("after the start the database has %q, want %q", got, want)
		}

		changeSQLite(t, dir, "INSERT INTO users (email, created_at) VALUES ('me@example.com', 0)")
		const everything = `SELECT concat_ws(char(10),
			(SELECT group_concat(sql, char(10)) FROM sqlite_schema),
			(SELECT group_concat(concat_ws(' ', id, version_id, tstamp)) FROM goose_db_version),
			(SELECT group_concat(concat_ws(' ', id, email)) FROM users))`
		before := querySQLite(t, dir, everything)
		startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{}).stop()
		if after := querySQLite(t, dir, everything); after != before {
			t.Errorf("the second start changed the database from:\n%s\nto:\n%s", before, after)
		}
	}
}

func TestDatabaseWithOnlyAccountsGetsProjects(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	wantReply(t, call(t, "POST", p.url+"/api/setup", setupFor, nil), http.StatusCreated, me)
	p.stop()
	changeSQLite(t, dir, `DROP TABLE tracking_history; DROP TABLE salts; DROP TABLE project_pictures; DROP TABLE projects;
		DELETE FROM goose_db_version WHERE version_id > 1`)

	p = startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	signedIn := call(t, "POST", p.url+"/api/login", setupFor, nil)
	wantReply(t, signedIn, http.StatusOK, me)
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", sessionOf(signedIn)), http.StatusOK, `[]`)
}

func TestDuckDBWithoutTablesGetsThemAndTheAccountsStay(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	p := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	wantReply(t, call(t, "POST", p.url+"/api/setup", setupFor, nil), http.StatusCreated, me)
	p.stop()
	// The program had no tables in DuckDB before it collected events.
	changeDuckDB(t, dir, "DROP TABLE events; DROP TABLE goose_db_version")

	p = startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	signedIn := call(t, "POST", p.url+"/api/login", setupFor, nil)
	wantReply(t, signedIn, http.StatusOK, me)
	wantReply(t, call(t, "GET", p.url+"/api/projects", "", sessionOf(signedIn)), http.StatusOK, `[]`)
	p.stop()
	const tables = "SELECT string_agg(table_name, ' ' ORDER BY table_name) FROM duckdb_tables()"
	if got, want := queryDuckDB(t, dir, tables), "events goose_db_version"; got != want {
		t.Errorf("after the start DuckDB has %q, want %q", got, want)
	}
}

func TestProgramDoesNotStartOnANewerDatabase(t *testing.T) {
	t.Parallel()
	for file, database := range map[string]struct {
		query  func(t *testing.T, dir, query string) string
		change func(t *testing.T, dir, statements string)
	}{
		"duorabbit.sqlite": {querySQLite, changeSQLite},
		"duorabbit.duckdb": {queryDuckDB, changeDuckDB},
	} {
		t.Run(file, func(t *testing.T) {
			t.Parallel()
			dir := t.TempDir()
			startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{}).stop()
			const version = "SELECT max(version_id) FROM goose_db_version"
			known := database.query(t, dir, version)
			database.change(t, dir, "INSERT INTO goose_db_version (version_id, is_applied) VALUES (("+version+") + 1, true)")
			newer := database.query(t, dir, version)

			stdout, _ := failToStart(t, nil, map[string]string{"HTTP_ADDR": "127.0.0.1:0", "DATA_DIR": dir})
			want := fmt.Sprintf("open %s: the schema has version %s, and this program knows only versions up to %s",
				filepath.Join(dir, file), newer, known)
			if !strings.Contains(stdout, want) {
				t.Errorf("the log does not say: %s\n%s", want, stdout)
			}
		})
	}
}

func TestFailedMigrationLeavesNothingBehind(t *testing.T) {
	t.Parallel()
	// The migration makes users first and login_attempts last, when the other tables are there already.
	for _, foreign := range []string{"users", "login_attempts"} {
		dir := t.TempDir()
		changeSQLite(t, dir, "CREATE TABLE "+foreign+" (name TEXT)")
		stdout, _ := failToStart(t, nil, map[string]string{"HTTP_ADDR": "127.0.0.1:0", "DATA_DIR": dir})
		for _, want := range []string{
			"open " + filepath.Join(dir, "duorabbit.sqlite") + ": ", "table " + foreign + " already exists",
		} {
			if !strings.Contains(stdout, want) {
				t.Errorf("the log does not say: %s\n%s", want, stdout)
			}
		}
		if got, want := schemaOf(t, dir), "goose_db_version "+foreign; got != want {
			t.Errorf("the failed migration left %q, want %q", got, want)
		}
	}
}

// changeSQLite runs statements on the SQLite file in dir and creates it if there is none.
func changeSQLite(t *testing.T, dir, statements string) {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(dir, "duorabbit.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.ExecContext(t.Context(), statements)
	if err = errors.Join(err, db.Close()); err != nil {
		t.Fatal(err)
	}
}

// schemaOf lists the tables and indexes, but not those that SQLite makes for itself.
func schemaOf(t *testing.T, dir string) string {
	t.Helper()
	return querySQLite(t, dir, `SELECT group_concat(name, ' ' ORDER BY name) FROM sqlite_schema
		WHERE type IN ('table', 'index') AND name NOT LIKE 'sqlite_%'`)
}

func querySQLite(t *testing.T, dir, query string) string {
	t.Helper()
	return queryString(t, "sqlite", "file:"+filepath.Join(dir, "duorabbit.sqlite")+"?mode=ro", query)
}

// changeDuckDB runs statements on the DuckDB file in dir while no program uses it.
func changeDuckDB(t *testing.T, dir, statements string) {
	t.Helper()
	db, err := sql.Open("duckdb", filepath.Join(dir, "duorabbit.duckdb"))
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.ExecContext(t.Context(), statements)
	if err = errors.Join(err, db.Close()); err != nil {
		t.Fatal(err)
	}
}

// queryDuckDB reads the DuckDB file in dir while no program uses it.
func queryDuckDB(t *testing.T, dir, query string) string {
	t.Helper()
	return queryString(t, "duckdb", filepath.Join(dir, "duorabbit.duckdb")+"?access_mode=read_only", query)
}
