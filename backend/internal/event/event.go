// Package event takes the views of pages that sites send, writes them to DuckDB in batches and counts them by day.
package event

import (
	"cmp"
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"log/slog"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/duckdb/duckdb-go/v2"

	"github.com/duorabbit/duorabbit/backend/internal/project"
)

const (
	batchSize  = 500         // events that are written at once
	batchDelay = time.Second // after the first event in the buffer, for the others to join it
	maxPeriod  = 366         // days in the statistics
	maxAddress = 2000        // bytes in the address of a page or of where the visitor came from
)

var (
	ErrInvalidEvent     = errors.New("the event has no project or no address of a page")
	ErrDomainNotAllowed = errors.New("the page is not on a domain of the project")
	ErrInvalidPeriod    = errors.New("the period ends before it begins or is too long")
)

// Service keeps the events in a buffer and then in DuckDB.
type Service struct {
	duckdb   *sql.DB
	projects *project.Service
	logger   *slog.Logger

	mu      sync.Mutex
	buffer  []pageview
	waiting chan struct{} // the buffer has got its first event
	full    chan struct{} // the buffer has a batch
}

type pageview struct {
	project  string
	time     time.Time
	hostname string
	path     string
}

// New needs DuckDB with the schema of the package migrations. Write has to run for the events to reach it.
func New(duckdb *sql.DB, projects *project.Service, logger *slog.Logger) *Service {
	return &Service{
		duckdb:   duckdb,
		projects: projects,
		logger:   logger,
		mu:       sync.Mutex{},
		buffer:   nil,
		waiting:  make(chan struct{}, 1),
		full:     make(chan struct{}, 1),
	}
}

// Accept takes a view of the page at pageURL in the project, seen at now, after a visit to referrer. It fails with
// ErrInvalidEvent, then with project.ErrNotFound also when the project waits for its erase, and then with
// ErrDomainNotAllowed.
func (s *Service) Accept(ctx context.Context, projectID, pageURL, referrer string, now time.Time) error {
	page, err := url.Parse(pageURL) // the scheme comes in small letters
	if projectID == "" || err != nil || (page.Scheme != "http" && page.Scheme != "https") || page.Hostname() == "" ||
		len(pageURL) > maxAddress || len(referrer) > maxAddress {
		return ErrInvalidEvent
	}
	found, err := s.projects.Find(ctx, projectID)
	if err != nil {
		return fmt.Errorf("find the project: %w", err)
	}
	if found.DeleteAt != nil {
		return project.ErrNotFound
	}
	host := strings.ToLower(page.Hostname())
	if len(found.AllowedDomains) > 0 && !slices.ContainsFunc(found.AllowedDomains, func(domain string) bool {
		return host == domain || strings.HasSuffix(host, "."+domain)
	}) {
		return ErrDomainNotAllowed
	}
	viewed := pageview{
		project:  projectID,
		time:     now,
		hostname: validUTF8(host),
		path:     validUTF8(cmp.Or(page.Path, "/")), // as a browser has it in location.pathname, but decoded
	}
	s.mu.Lock()
	s.buffer = append(s.buffer, viewed)
	size := len(s.buffer)
	s.mu.Unlock()
	switch size {
	case 1:
		notify(s.waiting)
	case batchSize:
		notify(s.full)
	}
	return nil
}

// validUTF8 replaces what DuckDB would refuse. A decoded address can have it, such as %FF from anyone or /caf%E9 of an
// old site.
func validUTF8(decoded string) string {
	return strings.ToValidUTF8(decoded, "\uFFFD")
}

// notify leaves a signal unless one waits already.
func notify(signal chan<- struct{}) {
	select {
	case signal <- struct{}{}:
	default:
	}
}

// Write puts the buffer into DuckDB a second after its first event, or at once when it has a batch, until ctx is
// done, and then the last time.
func (s *Service) Write(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			s.write(ctx)
			return
		case <-s.waiting:
		}
		delay := time.NewTimer(batchDelay)
		select {
		case <-ctx.Done():
		case <-s.full:
		case <-delay.C:
		}
		delay.Stop()
		s.write(ctx)
	}
}

func (s *Service) write(ctx context.Context) {
	s.mu.Lock()
	batch := s.buffer
	s.buffer = nil
	s.mu.Unlock()
	if len(batch) == 0 {
		return
	}
	// A canceled context can leave the connection of an Appender broken.
	if err := s.append(context.WithoutCancel(ctx), batch); err != nil {
		// The text of an error of DuckDB can quote a row.
		s.logger.ErrorContext(ctx, "lost the events that DuckDB did not take", "count", len(batch))
	}
}

func (s *Service) append(ctx context.Context, batch []pageview) (err error) {
	conn, err := s.duckdb.Conn(ctx)
	if err != nil {
		return fmt.Errorf("connect to DuckDB: %w", err)
	}
	defer func() { err = errors.Join(err, conn.Close()) }()
	return conn.Raw(func(raw any) error { //nolint:wrapcheck // returns what the function returns
		connection, ok := raw.(driver.Conn)
		if !ok {
			return fmt.Errorf("the connection is a %T", raw)
		}
		appender, err := duckdb.NewAppenderFromConn(connection, "", "events")
		if err != nil {
			return fmt.Errorf("begin to append events: %w", err)
		}
		for _, e := range batch {
			// The visitor is not counted yet, and the rest of the columns is unknown.
			err = appender.AppendRow(e.project, e.time, uint64(0), e.hostname, e.path,
				nil, nil, nil, nil, nil, nil, nil, nil, nil)
			if err != nil {
				return errors.Join(fmt.Errorf("append an event: %w", err), appender.Close())
			}
		}
		if err = appender.CloseWithCancel(ctx); err != nil {
			return fmt.Errorf("write the events: %w", err)
		}
		return nil
	})
}

// EraseProject erases the project and then its events, so that a project restored meanwhile keeps them. It fails like
// project.Service.Erase. A failure of DuckDB only goes to the log: the project is gone, and the hourly cleanup erases
// its events later.
func (s *Service) EraseProject(ctx context.Context, projectID string) error {
	if err := s.projects.Erase(ctx, projectID); err != nil {
		return fmt.Errorf("erase the project: %w", err)
	}
	if _, err := s.duckdb.ExecContext(ctx, "DELETE FROM events WHERE project_id = ?", projectID); err != nil {
		// The text of an error of DuckDB can quote a row.
		s.logger.ErrorContext(ctx, "could not erase the events of an erased project")
	}
	return nil
}

// EraseLost erases the events of the projects that SQLite does not have, and returns how many. The projects that wait
// for their erase keep them. Only events before now go, and now must not be later than the call: a project created
// after the list is read keeps its first events.
func (s *Service) EraseLost(ctx context.Context, now time.Time) (int64, error) {
	projects, err := s.projects.List(ctx)
	if err != nil {
		return 0, fmt.Errorf("list the projects: %w", err)
	}
	kept := make([]string, len(projects))
	for i, p := range projects {
		kept[i] = p.ID
	}
	erased, err := s.duckdb.ExecContext(ctx,
		"DELETE FROM events WHERE time < ? AND NOT list_contains(?::VARCHAR[], project_id)", now, kept)
	if err != nil {
		return 0, fmt.Errorf("erase the events: %w", err)
	}
	count, err := erased.RowsAffected()
	if err != nil {
		return 0, fmt.Errorf("count the erased events: %w", err)
	}
	return count, nil
}

// Day has the count of one day.
type Day struct {
	Date      time.Time // midnight in UTC
	Pageviews int
}

// Stats counts the views on each day from the date of from to that of to, in the time zone of the project. It fails
// with ErrInvalidPeriod, and then like project.Service.Find.
func (s *Service) Stats(ctx context.Context, projectID string, from, to time.Time) ([]Day, error) {
	first, last := date(from), date(to)
	if last.Before(first) || last.Sub(first) >= maxPeriod*24*time.Hour {
		return nil, ErrInvalidPeriod
	}
	found, err := s.projects.Find(ctx, projectID)
	if err != nil {
		return nil, fmt.Errorf("find the project: %w", err)
	}
	zone, err := time.LoadLocation(found.TimeZone)
	if err != nil {
		return nil, fmt.Errorf("load the time zone: %w", err)
	}
	counts, err := s.countByDay(ctx, found, startOfDay(first, zone), startOfDay(last.AddDate(0, 0, 1), zone))
	if err != nil {
		return nil, err
	}
	var days []Day
	// Dates in UTC follow each other by 24 hours, unlike the days of a zone.
	for day := first; !day.After(last); day = day.AddDate(0, 0, 1) {
		days = append(days, Day{Date: day, Pageviews: counts[day.Format(time.DateOnly)]})
	}
	return days, nil
}

// countByDay takes the day of an event in the current zone of the project.
func (s *Service) countByDay(
	ctx context.Context, counted project.Project, start, end time.Time,
) (counts map[string]int, err error) {
	rows, err := s.duckdb.QueryContext(ctx, `SELECT CAST(timezone(?, time) AS DATE) AS day, count(*) FROM events
		WHERE project_id = ? AND time >= ? AND time < ? GROUP BY day`, counted.TimeZone, counted.ID, start, end)
	if err != nil {
		return nil, fmt.Errorf("count the events: %w", err)
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	counts = make(map[string]int)
	for rows.Next() {
		var day time.Time
		var pageviews int
		if err = rows.Scan(&day, &pageviews); err != nil {
			return nil, fmt.Errorf("count the events: %w", err)
		}
		counts[day.Format(time.DateOnly)] = pageviews
	}
	if err = rows.Err(); err != nil {
		return nil, fmt.Errorf("count the events: %w", err)
	}
	return counts, nil
}

func date(t time.Time) time.Time {
	year, month, day := t.Date()
	return time.Date(year, month, day, 0, 0, 0, 0, time.UTC)
}

// startOfDay is the first moment in zone whose date is that of day: midnight, unless the clock skips it. Then
// time.Date gives a moment of the day before, and the day begins where the zone of that moment ends.
func startOfDay(day time.Time, zone *time.Location) time.Time {
	year, month, date := day.Date()
	start := time.Date(year, month, date, 0, 0, 0, 0, zone)
	if start.Day() != date {
		_, start = start.ZoneBounds()
	}
	return start
}
