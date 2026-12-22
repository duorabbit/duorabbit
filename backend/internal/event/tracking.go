package event

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/duorabbit/duorabbit/backend/internal/project"
)

type RecordedPageview struct {
	Host string
	Time time.Time
}

// TrackingStatus returns the latest retained view after since. Only a read without since checks
// whether the project has ever recorded a view when no details remain.
func (s *Service) TrackingStatus(
	ctx context.Context, id string, now time.Time, since *time.Time,
) (*RecordedPageview, bool, error) {
	p, err := s.projects.Find(ctx, id)
	if err != nil {
		return nil, false, fmt.Errorf("find the project: %w", err)
	}
	if p.DeleteAt != nil {
		return nil, false, project.ErrNotFound
	}
	zone, err := time.LoadLocation(p.TimeZone)
	if err != nil {
		return nil, false, fmt.Errorf("load the time zone: %w", err)
	}
	begins := s.retentionBegins(now, zone)
	if since != nil && !since.Before(begins) {
		// Both the cursor and DuckDB timestamps have microsecond precision.
		begins = since.Add(time.Microsecond)
	}
	var latest RecordedPageview
	err = s.duckdb.QueryRowContext(ctx, `SELECT hostname, time FROM events WHERE project_id = ? AND time >= ?
        ORDER BY time DESC, hostname LIMIT 1`, id, begins).Scan(&latest.Host, &latest.Time)
	if errors.Is(err, sql.ErrNoRows) {
		if since != nil {
			return nil, false, nil
		}
		// Retention commits the marker before deleting the rows. Look in DuckDB first so we cannot miss both.
		recorded, historyErr := s.hasExpired(ctx, id, begins)
		if historyErr != nil || recorded {
			return nil, recorded, historyErr
		}
		recorded, historyErr = s.sqlite.HasTrackingHistory(ctx, id)
		if historyErr != nil {
			return nil, false, fmt.Errorf("read tracking history: %w", historyErr)
		}
		return nil, recorded, nil
	}
	if err != nil {
		return nil, false, fmt.Errorf("read the last pageview: %w", err)
	}
	return &latest, true, nil
}

func (s *Service) hasExpired(ctx context.Context, id string, begins time.Time) (bool, error) {
	var found bool
	err := s.duckdb.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM events WHERE project_id = ? AND time < ?)`, id, begins).Scan(&found)
	if err != nil {
		return false, fmt.Errorf("look for expired pageviews: %w", err)
	}
	return found, nil
}

// Without a marker or an expired row, skip the DELETE: a late batch could otherwise lose its only evidence.
func (s *Service) prepareRetention(ctx context.Context, id string, begins time.Time) (bool, error) {
	marked, err := s.sqlite.HasTrackingHistory(ctx, id)
	if err != nil {
		return false, fmt.Errorf("read tracking history: %w", err)
	}
	if marked {
		return true, nil
	}
	expired, err := s.hasExpired(ctx, id, begins)
	if err != nil || !expired {
		return false, err
	}
	if _, err = s.sqlite.RememberTracking(ctx, id); err != nil {
		return false, fmt.Errorf("remember tracking history: %w", err)
	}
	return true, nil
}
