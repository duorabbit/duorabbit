// Package project knows the projects: the places that events will go to, one for each site.
package project

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/duorabbit/duorabbit/backend/internal/project/queries"
)

const (
	idLen        = 12                 // 60 random bits
	deletionWait = 7 * 24 * time.Hour // what a deleted project has left
)

// ErrNotFound means that no project has the identifier.
var ErrNotFound = errors.New("no such project")

// Service keeps the projects in SQLite.
type Service struct {
	db      *sql.DB // for what sqlc does not take
	queries *queries.Queries
}

// New needs a database with the schema of the package migrations.
func New(db *sql.DB) *Service {
	return &Service{db: db, queries: queries.New(db)}
}

type Project struct {
	ID string
	Settings
	HasPicture bool
	DeleteAt   *time.Time // nil: the project stays
}

// List returns all projects in the order of their creation.
func (s *Service) List(ctx context.Context) ([]Project, error) {
	rows, err := s.queries.ListProjects(ctx)
	if err != nil {
		return nil, fmt.Errorf("list the projects: %w", err)
	}
	projects := make([]Project, len(rows))
	for i, row := range rows {
		projects[i] = fromRow(queries.FindProjectRow(row))
	}
	return projects, nil
}

// Find returns the project with the identifier, or ErrNotFound.
func (s *Service) Find(ctx context.Context, id string) (Project, error) {
	row, err := s.queries.FindProject(ctx, id)
	if errors.Is(err, sql.ErrNoRows) {
		return Project{}, ErrNotFound
	}
	if err != nil {
		return Project{}, fmt.Errorf("find the project: %w", err)
	}
	return fromRow(row), nil
}

// Create gives the new project its identifier. It fails with ErrInvalidName, ErrInvalidDescription,
// ErrInvalidTimeZone, ErrInvalidDomain or ErrTooManyDomains.
func (s *Service) Create(ctx context.Context, settings Settings) (Project, error) {
	settings, err := settings.clean()
	if err != nil {
		return Project{}, err
	}
	id := strings.ToLower(rand.Text()[:idLen])
	err = s.queries.CreateProject(ctx, queries.CreateProjectParams{
		ID:             id,
		Name:           settings.Name,
		Description:    settings.Description,
		TimeZone:       settings.TimeZone,
		AllowedDomains: strings.Join(settings.AllowedDomains, " "),
	})
	if err != nil {
		return Project{}, fmt.Errorf("create the project: %w", err)
	}
	return s.Find(ctx, id)
}

// Change replaces all settings of the project. It fails like Create and, when the settings are good, like Find.
func (s *Service) Change(ctx context.Context, id string, settings Settings) (Project, error) {
	settings, err := settings.clean()
	if err != nil {
		return Project{}, err
	}
	err = s.queries.ChangeProject(ctx, queries.ChangeProjectParams{
		Name:           settings.Name,
		Description:    settings.Description,
		TimeZone:       settings.TimeZone,
		AllowedDomains: strings.Join(settings.AllowedDomains, " "),
		ID:             id,
	})
	if err != nil {
		return Project{}, fmt.Errorf("change the project: %w", err)
	}
	return s.Find(ctx, id)
}

// Delete gives the project 7 days from now, after which EraseDue erases it. One that has been deleted before keeps
// its time. It fails like Find.
func (s *Service) Delete(ctx context.Context, id string, now time.Time) (Project, error) {
	deleteAt := sql.NullInt64{Int64: now.Add(deletionWait).UnixMilli(), Valid: true}
	if err := s.queries.DeleteProject(ctx, queries.DeleteProjectParams{DeleteAt: deleteAt, ID: id}); err != nil {
		return Project{}, fmt.Errorf("delete the project: %w", err)
	}
	return s.Find(ctx, id)
}

// Restore keeps a deleted project. It succeeds too if the project was not deleted, and fails like Find.
func (s *Service) Restore(ctx context.Context, id string) (Project, error) {
	if err := s.queries.RestoreProject(ctx, id); err != nil {
		return Project{}, fmt.Errorf("restore the project: %w", err)
	}
	return s.Find(ctx, id)
}

// Erase takes the project and its picture away for good, also from the disk. If the database is busy, they stay
// there until the next EraseDue. It fails with ErrNotFound. With any other error the project can be gone and wait for
// the next EraseDue too.
func (s *Service) Erase(ctx context.Context, id string) error {
	// An erase goes on to its end without its client. The driver can report a DELETE as canceled after it has
	// committed it, and then the project would stay on the disk.
	ctx = context.WithoutCancel(ctx)
	erased, err := s.queries.EraseProject(ctx, id)
	if err != nil {
		return fmt.Errorf("erase the project: %w", err)
	}
	if erased == 0 {
		return ErrNotFound
	}
	return s.finishErase(ctx)
}

// EraseDue erases, like Erase, the projects whose DeleteAt has come, and returns how many. They are gone even if it
// also returns an error. It cleans the disk in any case: an erase before it could have been busy, failed or cut off.
func (s *Service) EraseDue(ctx context.Context, now time.Time) (int64, error) {
	// A single statement, so whoever restores a project at this moment either keeps it or learns that it is gone.
	// It goes on when ctx is done, for the same reason as in Erase: the caller has to learn that they are gone.
	erased, err := s.queries.EraseDueProjects(context.WithoutCancel(ctx), sql.NullInt64{Int64: now.UnixMilli(), Valid: true})
	if err != nil {
		return 0, fmt.Errorf("erase the due projects: %w", err)
	}
	return erased, s.finishErase(ctx)
}

// finishErase takes off the disk what was erased. SQLite leaves copies of rows in the pages that it moves them from,
// and even secure_delete does not wipe those, so VACUUM writes the whole file anew. The journal still has all that was
// written until it is emptied. If it is busy, it stays as it is without an error.
func (s *Service) finishErase(ctx context.Context) error {
	if _, err := s.db.ExecContext(ctx, "VACUUM; PRAGMA wal_checkpoint(TRUNCATE)"); err != nil {
		return fmt.Errorf("finish the erase: %w", err)
	}
	return nil
}

func fromRow(row queries.FindProjectRow) Project {
	var deleteAt *time.Time
	if row.DeleteAt.Valid {
		deleteAt = new(time.UnixMilli(row.DeleteAt.Int64).UTC())
	}
	return Project{
		ID:             row.ID,
		Name:           row.Name,
		Description:    row.Description,
		TimeZone:       row.TimeZone,
		AllowedDomains: strings.Fields(row.AllowedDomains),
		HasPicture:     row.HasPicture,
		DeleteAt:       deleteAt,
	}
}
