// Package event takes the views of pages that sites send, writes them to DuckDB in batches and counts them and their
// visitors by day.
package event

import (
	"cmp"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"database/sql/driver"
	"encoding/binary"
	"errors"
	"fmt"
	"log/slog"
	"net/netip"
	"net/url"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/duckdb/duckdb-go/v2"
	"github.com/mileusna/useragent"
	"golang.org/x/net/publicsuffix"

	"github.com/duorabbit/duorabbit/backend/internal/errtype"
	"github.com/duorabbit/duorabbit/backend/internal/event/queries"
	"github.com/duorabbit/duorabbit/backend/internal/limit"
	"github.com/duorabbit/duorabbit/backend/internal/project"
)

const (
	batchSize  = 500         // events that are written at once
	batchDelay = time.Second // after the first event in the buffer, for the others to join it, and after a failed write
	maxBuffer  = 10_000      // events that wait for DuckDB: up to 40 MB with the longest addresses
	maxPeriod  = 366         // days in the statistics
	maxAddress = 2000        // bytes in the address of a page or of where the visitor came from

	clientBurst = 300 // events that a project takes from one client at once, and then one a second

	// For which an event with the id of one that was taken is a duplicate: longer than the 5 minutes in which the
	// tracker sends a view again.
	idMemory = 10 * time.Minute
)

var (
	ErrInvalidEvent     = errors.New("the event has no project or no address of a page")
	ErrDomainNotAllowed = errors.New("the page is not on a domain of the project")
	ErrOverloaded       = errors.New("the buffer of events is full")
	ErrInvalidPeriod    = errors.New("the period ends before it begins or is too long")
)

// Service keeps the events in a buffer and then in DuckDB, and the salts of their visitors in SQLite.
type Service struct {
	duckdb        *sql.DB
	sqlite        *queries.Queries
	projects      *project.Service
	retentionDays int // whole days before today whose events stay
	clientLimit   *limit.Limiter
	projectLimit  *limit.Limiter
	takenIDs      *limit.Limiter // allows each id of a project once in idMemory
	logger        *slog.Logger

	overClientLimit, overProjectLimit atomic.Int64 // events that were dropped since the last line in the log

	mu        sync.Mutex
	buffer    []pageview
	writing   int           // events taken from the buffer that still count for its limit
	discarded int           // events that a full buffer refused, since the last line in the log
	waiting   chan struct{} // the buffer has got its first event
	full      chan struct{} // the buffer has a batch
}

type pageview struct {
	project  string
	time     time.Time
	visitor  uint64
	hostname string
	path     string
	referrer string // empty when absent, like the other fields below

	utmSource, utmMedium, utmCampaign, utmContent, utmTerm string

	browser, os, device string
}

// New needs DuckDB and SQLite with the schemas of the package migrations. Write has to run for the events to reach
// DuckDB. EraseOutlived keeps the events of today and of retentionDays whole days before it. Accept takes eventLimit
// events of a project at once and as many again over each hour.
func New(duckdb, sqlite *sql.DB, projects *project.Service, retentionDays, eventLimit int, logger *slog.Logger) *Service {
	return &Service{
		duckdb:        duckdb,
		sqlite:        queries.New(sqlite),
		projects:      projects,
		retentionDays: retentionDays,
		clientLimit:   limit.New(clientBurst, clientBurst*time.Second),
		projectLimit:  limit.New(eventLimit, time.Hour),
		takenIDs:      limit.New(1, idMemory),
		logger:        logger,

		overClientLimit:  atomic.Int64{},
		overProjectLimit: atomic.Int64{},

		mu:        sync.Mutex{},
		buffer:    nil,
		writing:   0,
		discarded: 0,
		waiting:   make(chan struct{}, 1),
		full:      make(chan struct{}, 1),
	}
}

// Accept takes a view of the page at pageURL in the project, seen at now by the client with its User-Agent, after a
// visit to referrer. It fails with ErrInvalidEvent, then with project.ErrNotFound also when the project waits for its
// erase, then with ErrDomainNotAllowed, and then with ErrOverloaded when the buffer is full. It leaves out the views of
// bots, then those over the limit of the client and then those over the limit of the project. A client that is a proxy
// has no limit: anyone can be behind it. Last it leaves out an event whose id, unless it is empty, it took for the same
// project in the last 10 minutes.
func (s *Service) Accept(
	ctx context.Context, projectID, id, pageURL, referrer string, client netip.Addr, clientIsProxy bool, userAgent string,
	now time.Time,
) error {
	page, err := url.Parse(pageURL)
	if projectID == "" || err != nil || !isWeb(page) || len(pageURL) > maxAddress {
		return ErrInvalidEvent
	}
	found, err := s.projects.Find(ctx, projectID)
	if err != nil {
		return fmt.Errorf("find the project: %w", err)
	}
	if found.DeleteAt != nil {
		return project.ErrNotFound
	}
	host := hostOf(page)
	if len(found.AllowedDomains) > 0 && !slices.ContainsFunc(found.AllowedDomains, func(domain string) bool {
		return host == domain || strings.HasSuffix(host, "."+domain)
	}) {
		return ErrDomainNotAllowed
	}
	// Before the bots and the limits, so that a refusal tells nothing about them and does not use up the limits.
	s.mu.Lock()
	full := s.refuseIfFull()
	s.mu.Unlock()
	if full {
		return ErrOverloaded
	}
	agent := useragent.Parse(userAgent)
	if agent.Bot || userAgent == "" || isTester(userAgent) { // every browser names itself
		return nil // the same answer as for a person, so that a refusal does not tell who passes for a bot
	}
	if !clientIsProxy && !s.clientLimit.Allow(projectID+"\x00"+network(client), now) {
		s.overClientLimit.Add(1)
		return nil // so that a refusal does not tell when the limit begins to work
	}
	if !s.projectLimit.Allow(projectID, now) {
		s.overProjectLimit.Add(1)
		return nil // for the same reason
	}
	visitor, err := s.visitor(ctx, found, host, client, userAgent, now)
	if err != nil {
		return err
	}
	tags := page.Query()
	viewed := pageview{
		project:     projectID,
		time:        now,
		visitor:     visitor,
		hostname:    validUTF8(host),
		path:        validUTF8(cmp.Or(page.Path, "/")), // as a browser has it in location.pathname, but decoded
		referrer:    validUTF8(cameFrom(referrer, host)),
		utmSource:   validUTF8(tags.Get("utm_source")),
		utmMedium:   validUTF8(tags.Get("utm_medium")),
		utmCampaign: validUTF8(tags.Get("utm_campaign")),
		utmContent:  validUTF8(tags.Get("utm_content")),
		utmTerm:     validUTF8(tags.Get("utm_term")),
		browser:     browserOf(agent),
		os:          systemOf(agent),
		device:      deviceOf(agent),
	}
	s.mu.Lock()
	if s.refuseIfFull() { // another event may have taken the last place meanwhile
		s.mu.Unlock()
		return ErrOverloaded
	}
	// Last, so that only an event that was taken makes its next attempt a duplicate: one that failed has to count then.
	if id != "" && !s.takenIDs.Allow(projectID+"\x00"+id, now) {
		s.mu.Unlock()
		return nil
	}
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

// refuseIfFull reports whether an event finds no room, and counts it as discarded then. Call it with mu locked.
func (s *Service) refuseIfFull() bool {
	if s.writing+len(s.buffer) < maxBuffer {
		return false
	}
	s.discarded++
	return true
}

// visitor is the same number for the same address and browser on the same site of the project, as long as its salt
// lasts.
func (s *Service) visitor(
	ctx context.Context, viewed project.Project, hostname string, client netip.Addr, userAgent string, now time.Time,
) (uint64, error) {
	salt, err := s.salt(ctx, viewed, now)
	if err != nil {
		return 0, err
	}
	hash := hmac.New(sha256.New, salt)
	hash.Write([]byte(strings.Join([]string{viewed.ID, site(hostname), network(client), userAgent}, "\x00")))
	return binary.BigEndian.Uint64(hash.Sum(nil)), nil
}

// network is the address of a client in IPv4, or its /64 in IPv6: a provider gives one to a home, and its devices
// change the rest of the address.
func network(client netip.Addr) string {
	client = client.Unmap()
	if client.Is6() {
		client = netip.PrefixFrom(client, 64).Masked().Addr()
	}
	return client.String()
}

// site is the domain that was registered: www.example.com and app.example.com are one site. A host that has none, such
// as localhost or an address, stays itself.
func site(hostname string) string {
	if _, err := netip.ParseAddr(hostname); err == nil {
		return hostname
	}
	if domain, err := publicsuffix.EffectiveTLDPlusOne(hostname); err == nil {
		return domain
	}
	return hostname
}

// salt is the one of the project that lasts beyond now. A new one lasts until the next day begins in the zone of the
// project.
func (s *Service) salt(ctx context.Context, salted project.Project, now time.Time) ([]byte, error) {
	current := queries.FindSaltParams{ProjectID: salted.ID, Now: now.UnixMilli()}
	salt, err := s.sqlite.FindSalt(ctx, current)
	if err == nil {
		return salt, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return nil, fmt.Errorf("find the salt: %w", err)
	}
	zone, err := time.LoadLocation(salted.TimeZone)
	if err != nil {
		return nil, fmt.Errorf("load the time zone: %w", err)
	}
	salt = make([]byte, 32)
	rand.Read(salt)
	err = s.sqlite.CreateSalt(ctx, queries.CreateSaltParams{
		ProjectID: salted.ID, EndsAt: startOfDay(date(now.In(zone)).AddDate(0, 0, 1), zone).UnixMilli(), Salt: salt,
	})
	if err != nil {
		return nil, fmt.Errorf("create a salt: %w", err)
	}
	// Another event may have created one first: then this one was not inserted.
	if salt, err = s.sqlite.FindSalt(ctx, current); err != nil {
		return nil, fmt.Errorf("find the new salt: %w", err)
	}
	return salt, nil
}

// DeleteEndedSalts deletes the salts that ended by now. None is used after its end, and without it nobody can tell
// whose a visitor was.
func (s *Service) DeleteEndedSalts(ctx context.Context, now time.Time) error {
	if err := s.sqlite.DeleteEndedSalts(ctx, now.UnixMilli()); err != nil {
		return fmt.Errorf("delete the ended salts: %w", err)
	}
	return nil
}

// ForgetFullLimits forgets the clients and projects whose limits are whole again at now, and the ids of events that no
// longer make a duplicate. Without it their hashes would stay in memory until the next event.
func (s *Service) ForgetFullLimits(now time.Time) {
	s.clientLimit.Sweep(now)
	s.projectLimit.Sweep(now)
	s.takenIDs.Sweep(now)
}

// LogDropped logs how many events were over each limit since its last line, if there were any.
func (s *Service) LogDropped(ctx context.Context) {
	overClient, overProject := s.overClientLimit.Swap(0), s.overProjectLimit.Swap(0)
	if overClient+overProject > 0 {
		s.logger.WarnContext(ctx, "dropped the events over the limits",
			"over_client_limit", overClient, "over_project_limit", overProject)
	}
}

// cameFrom is the host and the path of the page at referrer, unless it is on host or too long to keep.
func cameFrom(referrer, host string) string {
	previous, err := url.Parse(referrer)
	if err != nil || !isWeb(previous) || len(referrer) > maxAddress {
		return ""
	}
	if from := hostOf(previous); from != host {
		return from + cmp.Or(previous.Path, "/")
	}
	return ""
}

// hostOf is the host of a parsed address in small letters, without the dot that may end it: example.com. is example.com.
func hostOf(address *url.URL) string {
	return strings.TrimSuffix(strings.ToLower(address.Hostname()), ".")
}

// isWeb reports whether a parsed address is http or https and has a host. url.Parse gives the scheme in small letters.
func isWeb(address *url.URL) bool {
	return (address.Scheme == "http" || address.Scheme == "https") && hostOf(address) != ""
}

// browserOf is one of the names that the parser of User-Agent has for browsers. For a browser that it does not know it
// gives the whole User-Agent, or a token of it, such as MyCorpApp from MyCorpApp/user-123, and none of those may be kept.
func browserOf(agent useragent.UserAgent) string {
	switch agent.Name {
	case useragent.Chrome, useragent.Firefox, useragent.Safari, useragent.MobileSafari, useragent.Edge, useragent.Opera,
		useragent.OperaMini, useragent.OperaTouch, useragent.Vivaldi, useragent.SamsungBrowser,
		useragent.InternetExplorer, useragent.FacebookApp, useragent.InstagramApp, useragent.TiktokApp:
		return agent.Name
	default:
		return ""
	}
}

// systemOf is one of the names that the parser of User-Agent has for systems.
func systemOf(agent useragent.UserAgent) string {
	switch agent.OS {
	case useragent.Windows, useragent.WindowsPhone, useragent.Android, useragent.MacOS, useragent.IOS, useragent.Linux,
		useragent.FreeBSD, useragent.ChromeOS, useragent.BlackBerry, useragent.Harmony:
		return agent.OS
	default:
		return ""
	}
}

func deviceOf(agent useragent.UserAgent) string {
	switch {
	case agent.Tablet:
		return "tablet"
	case agent.Mobile:
		return "mobile"
	case agent.Desktop:
		return "desktop"
	default:
		return ""
	}
}

// isTester tells a tool that loads a page in a browser, which useragent takes for a person: Lighthouse, also behind
// PageSpeed Insights, WebPageTest or PhantomJS.
func isTester(userAgent string) bool {
	return strings.Contains(userAgent, "Chrome-Lighthouse") || strings.Contains(userAgent, "PTST/") ||
		strings.Contains(userAgent, "PhantomJS")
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
// done, and then the last time. After a failed write it tries again a second later, however many events wait.
func (s *Service) Write(ctx context.Context) {
	failed := false
	for {
		full := s.full
		if failed {
			full = nil
		} else {
			select {
			case <-ctx.Done():
			case <-s.waiting:
			}
		}
		delay := time.NewTimer(batchDelay)
		select {
		case <-ctx.Done():
		case <-full:
		case <-delay.C:
		}
		delay.Stop()
		if ctx.Err() != nil {
			s.write(ctx, true)
			return
		}
		failed = s.write(ctx, false)
	}
}

// write tries to put the buffer into DuckDB and reports whether it failed. Then the events wait in the buffer, except
// those that DuckDB refused, unless the write is the last one.
func (s *Service) write(ctx context.Context, last bool) (failed bool) {
	s.mu.Lock()
	batch := s.buffer
	s.buffer = nil
	s.writing = len(batch)
	s.mu.Unlock()
	var unwritten []pageview
	var refused int
	var refusal, err error
	if len(batch) > 0 {
		// A canceled context can leave the connection of an Appender broken.
		unwritten, refused, refusal, err = s.append(context.WithoutCancel(ctx), batch)
	}
	s.mu.Lock()
	waiting := 0
	if err != nil {
		s.buffer = append(unwritten, s.buffer...)
		waiting = len(unwritten)
	}
	if last {
		waiting = len(s.buffer) // also what a request that has not ended added during the write
	}
	s.writing = 0
	discarded := s.discarded
	s.discarded = 0
	s.mu.Unlock()

	if err == nil && refused+discarded+waiting == 0 {
		return false
	}
	var fields []any
	if cause := cmp.Or(err, refusal); cause != nil {
		// The text of an error of DuckDB can quote a row.
		fields = []any{"type", errtype.Of(cause)}
	}
	if lost := refused + waiting; last && lost > 0 {
		s.logger.ErrorContext(ctx, "lost the events that DuckDB did not take",
			append(fields, "count", lost, "discarded", discarded)...)
	} else {
		s.logger.ErrorContext(ctx, "could not write every event",
			append(fields, "refused", refused, "discarded", discarded, "waiting", waiting)...)
	}
	return err != nil
}

// append writes the events of batch that DuckDB takes. It returns those that DuckDB would take but did not write, with
// the error, and how many it refused, with the error of the first of them.
func (s *Service) append(ctx context.Context, batch []pageview) (
	unwritten []pageview, refused int, refusal, err error,
) {
	unwritten = batch
	conn, err := s.duckdb.Conn(ctx)
	if err != nil {
		return unwritten, 0, nil, fmt.Errorf("connect to DuckDB: %w", err)
	}
	defer func() { err = errors.Join(err, conn.Close()) }()
	err = conn.Raw(func(raw any) error {
		connection, ok := raw.(driver.Conn)
		if !ok {
			return fmt.Errorf("the connection is a %T", raw)
		}
		// An Appender hands DuckDB a full chunk when it gets the next row, and if that fails, the chunk is lost and
		// the error comes with the row. With one Appender for each chunk, a failure leaves out only its own rows.
		for len(unwritten) > 0 {
			chunk := unwritten[:min(len(unwritten), duckdb.GetDataChunkCapacity())]
			kept, chunkRefusal, chunkErr := appendChunk(ctx, connection, chunk)
			refused += len(chunk) - len(kept)
			refusal = cmp.Or(refusal, chunkRefusal)
			if chunkErr != nil {
				unwritten = append(kept, unwritten[len(chunk):]...)
				return chunkErr
			}
			unwritten = unwritten[len(chunk):]
		}
		return nil
	})
	return unwritten, refused, refusal, err //nolint:wrapcheck // the function given to Raw wraps its errors
}

// appendChunk writes events that fit into one chunk of an Appender and returns those that DuckDB takes, also when it
// fails to write them, with the error of the first one that it refused.
func appendChunk(ctx context.Context, connection driver.Conn, chunk []pageview) (kept []pageview, refusal, err error) {
	appender, err := duckdb.NewAppenderFromConn(connection, "", "events")
	if err != nil {
		return chunk, nil, fmt.Errorf("begin to append events: %w", err)
	}
	kept = make([]pageview, 0, len(chunk))
	for _, e := range chunk {
		rowErr := appender.AppendRow(e.project, e.time, e.visitor, e.hostname, e.path,
			nullIfEmpty(e.referrer), nullIfEmpty(e.utmSource), nullIfEmpty(e.utmMedium), nullIfEmpty(e.utmCampaign),
			nullIfEmpty(e.utmContent), nullIfEmpty(e.utmTerm), nullIfEmpty(e.browser), nullIfEmpty(e.os),
			nullIfEmpty(e.device))
		if rowErr != nil {
			// The Appender leaves out only this row and goes on.
			if refusal == nil {
				refusal = fmt.Errorf("append an event: %w", rowErr)
			}
			continue
		}
		kept = append(kept, e)
	}
	if err := appender.CloseWithCancel(ctx); err != nil {
		return kept, refusal, fmt.Errorf("write the events: %w", err)
	}
	return kept, refusal, nil
}

// nullIfEmpty is NULL for an empty value.
func nullIfEmpty(value string) driver.Value {
	if value == "" {
		return nil
	}
	return value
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

// EraseOutlived erases the events that came before the retention of their project began at now, and returns how many.
// The retention begins with the day that is retentionDays before today in the current zone of the project, also of one
// that waits for its erase. A project whose zone does not load or whose events fail to go is left for the next time,
// and the others go on.
func (s *Service) EraseOutlived(ctx context.Context, now time.Time) (int64, error) {
	projects, err := s.projects.List(ctx)
	if err != nil {
		return 0, fmt.Errorf("list the projects: %w", err)
	}
	var erased int64
	var failures []error
	for _, p := range projects {
		zone, zoneErr := time.LoadLocation(p.TimeZone)
		if zoneErr != nil {
			failures = append(failures, fmt.Errorf("load the time zone: %w", zoneErr))
			continue
		}
		begins := s.retentionBegins(now, zone)
		erase, historyErr := s.prepareRetention(ctx, p.ID, begins)
		if historyErr != nil {
			failures = append(failures, historyErr)
			continue
		}
		if !erase {
			continue
		}
		// One statement for each project: with constants DuckDB skips the blocks of later events by their minimum.
		result, execErr := s.duckdb.ExecContext(ctx, "DELETE FROM events WHERE project_id = ? AND time < ?", p.ID, begins)
		if execErr != nil {
			failures = append(failures, fmt.Errorf("erase the events: %w", execErr))
			continue
		}
		count, countErr := result.RowsAffected()
		if countErr != nil {
			failures = append(failures, fmt.Errorf("count the erased events: %w", countErr))
			continue
		}
		erased += count
	}
	return erased, errors.Join(failures...)
}

// retentionBegins is the start of the day that is retentionDays before the date of now in zone: the events before it go.
func (s *Service) retentionBegins(now time.Time, zone *time.Location) time.Time {
	return startOfDay(date(now.In(zone)).AddDate(0, 0, -s.retentionDays), zone)
}

// Day has the counts of one day.
type Day struct {
	Date      time.Time // midnight in UTC
	Pageviews int
	Visitors  int
}

// Stats counts the views and the visitors on each day from the date of from to that of to, in the time zone of the
// project. The days before the retention began at now have zeros, also while the cleanup has not erased their events
// yet. It fails with ErrInvalidPeriod, and then like project.Service.Find.
func (s *Service) Stats(ctx context.Context, projectID string, from, to, now time.Time) ([]Day, error) {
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
	start := startOfDay(first, zone)
	if begins := s.retentionBegins(now, zone); begins.After(start) {
		start = begins
	}
	counts, err := s.countByDay(ctx, found, start, startOfDay(last.AddDate(0, 0, 1), zone))
	if err != nil {
		return nil, err
	}
	var days []Day
	// Dates in UTC follow each other by 24 hours, unlike the days of a zone.
	for day := first; !day.After(last); day = day.AddDate(0, 0, 1) {
		counted := counts[day.Format(time.DateOnly)]
		counted.Date = day
		days = append(days, counted)
	}
	return days, nil
}

// countByDay takes the day of an event in the current zone of the project.
func (s *Service) countByDay(
	ctx context.Context, counted project.Project, start, end time.Time,
) (counts map[string]Day, err error) {
	rows, err := s.duckdb.QueryContext(ctx, `SELECT CAST(timezone(?, time) AS DATE) AS day, count(*),
		count(DISTINCT visitor) FROM events WHERE project_id = ? AND time >= ? AND time < ? GROUP BY day`,
		counted.TimeZone, counted.ID, start, end)
	if err != nil {
		return nil, fmt.Errorf("count the events: %w", err)
	}
	defer func() { err = errors.Join(err, rows.Close()) }()
	counts = make(map[string]Day)
	for rows.Next() {
		var day Day
		if err = rows.Scan(&day.Date, &day.Pageviews, &day.Visitors); err != nil {
			return nil, fmt.Errorf("count the events: %w", err)
		}
		counts[day.Date.Format(time.DateOnly)] = day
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
