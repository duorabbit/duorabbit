// Package migrations holds the schemas of SQLite and DuckDB as numbered SQL files and brings a database up to
// its schema.
package migrations

import (
	"context"
	"database/sql"
	"embed"
	"fmt"

	"github.com/pressly/goose/v3"
)

//go:embed *.sql
var sqliteFiles embed.FS

// Apply runs the migrations that db, a SQLite, does not have yet, each in a transaction of its own.
func Apply(ctx context.Context, db *sql.DB) error {
	provider, err := goose.NewProvider(goose.DialectSQLite3, db, sqliteFiles)
	if err != nil {
		return fmt.Errorf("read the migrations: %w", err)
	}
	return up(ctx, provider)
}

func up(ctx context.Context, provider *goose.Provider) error {
	current, known, err := provider.GetVersions(ctx)
	if err != nil {
		return fmt.Errorf("read the version of the schema: %w", err)
	}
	if current > known { // goose itself says nothing and leaves such a database as it is
		return fmt.Errorf("the schema has version %d, and this program knows only versions up to %d", current, known)
	}
	if _, err = provider.Up(ctx); err != nil {
		return fmt.Errorf("migrate: %w", err)
	}
	return nil
}
