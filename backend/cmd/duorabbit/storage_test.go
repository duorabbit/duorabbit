package main

import (
	"database/sql"
	"strings"
	"sync"
	"testing"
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
