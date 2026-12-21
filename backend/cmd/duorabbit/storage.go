package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"

	_ "github.com/duckdb/duckdb-go/v2"
	_ "modernc.org/sqlite"

	"github.com/duorabbit/duorabbit/backend/internal/migrations"
)

// By default a query can download an extension of DuckDB from the network, and DuckDB takes most of the
// memory and a thread for every core, each of which needs 125 MB. The limits are those it was measured with.
// What does not fit goes to duorabbit.duckdb.tmp next to the file, the default of temp_directory.
const duckdbParams = "?autoinstall_known_extensions=false&autoload_known_extensions=false" +
	"&memory_limit=512MB&threads=2"

type storage struct {
	duckdb, sqlite *sql.DB
}

func openStorage(ctx context.Context, dir string) (storage, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return storage{}, fmt.Errorf("create the data directory: %w", err)
	}
	// DuckDB goes first: it locks its file, so a second copy of the program stops before it touches SQLite.
	duckdbFile := filepath.Join(dir, "duorabbit.duckdb")
	duckdb, err := sql.Open("duckdb", duckdbFile+duckdbParams)
	if err != nil {
		return storage{}, fmt.Errorf("open %s: %w", duckdbFile, err)
	}
	if err = migrations.ApplyDuckDB(ctx, duckdb); err != nil {
		return storage{}, errors.Join(fmt.Errorf("open %s: %w", duckdbFile, err), closeNamed("DuckDB", duckdb))
	}
	sqlite, err := openSQLite(ctx, filepath.Join(dir, "duorabbit.sqlite"))
	if err != nil {
		return storage{}, errors.Join(err, closeNamed("DuckDB", duckdb))
	}
	return storage{duckdb: duckdb, sqlite: sqlite}, nil
}

func (s storage) close() error {
	return errors.Join(closeNamed("SQLite", s.sqlite), closeNamed("DuckDB", s.duckdb))
}

func closeNamed(name string, resource io.Closer) error {
	if err := resource.Close(); err != nil {
		return fmt.Errorf("close %s: %w", name, err)
	}
	return nil
}

func openSQLite(ctx context.Context, file string) (*sql.DB, error) {
	// In the address they apply to every connection. With _txlock a transaction locks the file when it begins:
	// one that first reads and then writes would fail at once if another wrote in between, without any waiting.
	// secure_delete wipes most of what is deleted. The driver has no short name for it and is silent about
	// _secure_delete.
	const params = "?_busy_timeout=5000&_foreign_keys=on&_txlock=immediate&_pragma=secure_delete(1)"
	db, err := sql.Open("sqlite", file+params)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", file, err)
	}
	// Only a write shows that the file is read-only, and 0 is what application_id of a new file is anyway.
	// The write comes before any read, even a ping: a read would leave read-only -wal and -shm files,
	// and they would stop the program after the file itself is writable again.
	if _, err = db.ExecContext(ctx, "PRAGMA application_id = 0; PRAGMA journal_mode = WAL"); err != nil {
		return nil, errors.Join(fmt.Errorf("open %s: %w", file, err), closeNamed("SQLite", db))
	}
	if err = migrations.Apply(ctx, db); err != nil {
		return nil, errors.Join(fmt.Errorf("open %s: %w", file, err), closeNamed("SQLite", db))
	}
	return db, nil
}
