// Package project knows the projects: the places that events will go to, one for each site.
package project

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/duorabbit/duorabbit/backend/internal/project/queries"
)

const idLen = 12 // 60 random bits

// ErrNotFound means that no project has the identifier.
var ErrNotFound = errors.New("no such project")

// Service keeps the projects in SQLite.
type Service struct {
	queries *queries.Queries
}

// New needs a database with the schema of the package migrations.
func New(db *sql.DB) *Service {
	return &Service{queries: queries.New(db)}
}

type Project struct {
	ID string
	Settings
	HasPicture bool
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

func fromRow(row queries.FindProjectRow) Project {
	return Project{
		ID:             row.ID,
		Name:           row.Name,
		Description:    row.Description,
		TimeZone:       row.TimeZone,
		AllowedDomains: strings.Fields(row.AllowedDomains),
		HasPicture:     row.HasPicture,
	}
}
