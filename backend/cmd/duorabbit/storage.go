package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	_ "github.com/duckdb/duckdb-go/v2"
	_ "modernc.org/sqlite"
)

type storage struct {
	duckdb, sqlite *sql.DB
}

func openStorage(ctx context.Context, dir string) (storage, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return storage{}, fmt.Errorf("create the data directory: %w", err)
	}
	// DuckDB goes first: it locks its file, so a second copy of the program stops before it touches SQLite.
	duckdb, err := openDatabase(ctx, "duckdb", filepath.Join(dir, "duorabbit.duckdb"))
	if err != nil {
		return storage{}, err
	}
	sqlite, err := openDatabase(ctx, "sqlite", filepath.Join(dir, "duorabbit.sqlite")+"?_pragma=journal_mode(WAL)")
	if err != nil {
		return storage{}, errors.Join(err, duckdb.Close())
	}
	return storage{duckdb: duckdb, sqlite: sqlite}, nil
}

func (s storage) close() error {
	return errors.Join(s.sqlite.Close(), s.duckdb.Close())
}

func openDatabase(ctx context.Context, driver, source string) (*sql.DB, error) {
	db, err := sql.Open(driver, source)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", source, err)
	}
	if err = db.PingContext(ctx); err != nil { // sql.Open alone does not touch the file
		return nil, errors.Join(fmt.Errorf("open %s: %w", source, err), db.Close())
	}
	return db, nil
}
