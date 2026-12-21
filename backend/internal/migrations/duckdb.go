package migrations

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io/fs"

	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/database"
)

// sqlc reads every SQL file next to this one as the schema of SQLite, so those of DuckDB are in a directory
// of their own, which the embed of SQLite does not reach either.
//
//go:embed duckdb/*.sql
var duckdbFiles embed.FS

// ApplyDuckDB runs the migrations that db, a DuckDB, does not have yet. They have numbers of their own.
func ApplyDuckDB(ctx context.Context, db *sql.DB) error {
	files, err := fs.Sub(duckdbFiles, "duckdb")
	if err != nil {
		return fmt.Errorf("read the migrations: %w", err)
	}
	provider, err := goose.NewProvider(goose.DialectCustom, db, files, goose.WithStore(duckdbVersions{}))
	if err != nil {
		return fmt.Errorf("read the migrations: %w", err)
	}
	return up(ctx, provider)
}

// duckdbVersions keeps the applied migrations in a table like the one goose makes in SQLite: goose has no
// dialect for DuckDB.
type duckdbVersions struct{}

func (duckdbVersions) Tablename() string { return "goose_db_version" }

func (duckdbVersions) CreateVersionTable(ctx context.Context, db database.DBTxConn) error {
	if _, err := db.ExecContext(ctx, `CREATE TABLE goose_db_version (
		version_id BIGINT      NOT NULL,
		is_applied BOOLEAN     NOT NULL,
		tstamp     TIMESTAMPTZ NOT NULL DEFAULT now()
	)`); err != nil {
		return fmt.Errorf("create the table of versions: %w", err)
	}
	return nil
}

func (duckdbVersions) Insert(ctx context.Context, db database.DBTxConn, req database.InsertRequest) error {
	if _, err := db.ExecContext(ctx,
		"INSERT INTO goose_db_version (version_id, is_applied) VALUES (?, true)", req.Version); err != nil {
		return fmt.Errorf("record the version %d: %w", req.Version, err)
	}
	return nil
}

// Delete serves only a migration down, and there are none.
func (duckdbVersions) Delete(context.Context, database.DBTxConn, int64) error {
	return database.ErrNotImplemented
}

func (duckdbVersions) GetMigration(
	ctx context.Context, db database.DBTxConn, version int64,
) (*database.GetMigrationResult, error) {
	var result database.GetMigrationResult
	err := db.QueryRowContext(ctx, "SELECT tstamp, is_applied FROM goose_db_version WHERE version_id = ?", version).
		Scan(&result.Timestamp, &result.IsApplied)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, database.ErrVersionNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("read the version %d: %w", version, err)
	}
	return &result, nil
}

func (duckdbVersions) GetLatestVersion(ctx context.Context, db database.DBTxConn) (int64, error) {
	var latest sql.NullInt64
	if err := db.QueryRowContext(ctx, "SELECT max(version_id) FROM goose_db_version").Scan(&latest); err != nil {
		return 0, fmt.Errorf("read the newest version: %w", err)
	}
	if !latest.Valid {
		return 0, database.ErrVersionNotFound
	}
	return latest.Int64, nil
}

// ListMigrations orders by version, which is also the order of application: goose refuses a migration with a
// number below one that is applied.
func (duckdbVersions) ListMigrations(
	ctx context.Context, db database.DBTxConn,
) (all []*database.ListMigrationsResult, err error) {
	rows, err := db.QueryContext(ctx, "SELECT version_id, is_applied FROM goose_db_version ORDER BY version_id DESC")
	if err != nil {
		return nil, fmt.Errorf("list the versions: %w", err)
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	for rows.Next() {
		var migration database.ListMigrationsResult
		if err := rows.Scan(&migration.Version, &migration.IsApplied); err != nil {
			return nil, fmt.Errorf("list the versions: %w", err)
		}
		all = append(all, &migration)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list the versions: %w", err)
	}
	return all, nil
}
