package account

import (
	"database/sql"
	"errors"
	"path/filepath"
	"testing"
	"time"

	_ "modernc.org/sqlite"

	"github.com/duorabbit/duorabbit/backend/internal/migrations"
)

const day = 24 * time.Hour

func newEmptyService(t *testing.T) *Service {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "test.sqlite")+"?_pragma=foreign_keys(1)")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Error(err)
		}
	})
	if err := migrations.Apply(t.Context(), db); err != nil {
		t.Fatal(err)
	}
	return New(db)
}

func newTestService(t *testing.T) *Service {
	t.Helper()
	s := newEmptyService(t)
	if _, err := s.db.ExecContext(t.Context(), `INSERT INTO users (id, email, created_at)
		VALUES (1, 'me@example.com', 0), (2, 'colleague@example.com', 0)`); err != nil {
		t.Fatal(err)
	}
	return s
}

func signIn(t *testing.T, s *Service, userID int64, now time.Time) string {
	t.Helper()
	tx, err := s.db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	token, err := createSession(t.Context(), tx, userID, now)
	if err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	return token
}

func signInTime() time.Time { return time.Date(2026, time.January, 1, 12, 0, 0, 0, time.UTC) }

func assertLive(t *testing.T, s *Service, token string, now time.Time, when string) {
	t.Helper()
	if _, err := s.FindSession(t.Context(), token, now); err != nil {
		t.Fatalf("FindSession %s: err = %v, want nil", when, err)
	}
}

func assertEnded(t *testing.T, s *Service, token string, now time.Time, when string) {
	t.Helper()
	if user, err := s.FindSession(t.Context(), token, now); !errors.Is(err, ErrNoSession) {
		t.Fatalf("FindSession %s = %+v, %v; want ErrNoSession", when, user, err)
	}
}

func TestSessionBelongsToItsUser(t *testing.T) {
	t.Parallel()
	s, start := newTestService(t), signInTime()
	for _, want := range []User{{ID: 1, Email: "me@example.com"}, {ID: 2, Email: "colleague@example.com"}} {
		token := signIn(t, s, want.ID, start)
		if got, err := s.FindSession(t.Context(), token, start); err != nil || got != want {
			t.Errorf("FindSession = %+v, %v; want %+v, nil", got, err, want)
		}
	}
	assertEnded(t, s, "no such token", start, "with an unknown token")
	assertEnded(t, s, "", start, "with an empty token")
}

func TestSessionEndsAfter30IdleDays(t *testing.T) {
	t.Parallel()
	s, start := newTestService(t), signInTime()
	live, idle := signIn(t, s, 1, start), signIn(t, s, 1, start)

	assertLive(t, s, live, start.Add(30*day-time.Millisecond), "30 days less 1 ms after sign-in")
	assertEnded(t, s, idle, start.Add(30*day), "after 30 idle days")
}

func TestSessionUseIsWrittenAtMostOncePer24Hours(t *testing.T) {
	t.Parallel()
	s, start := newTestService(t), signInTime()
	early, late := signIn(t, s, 1, start), signIn(t, s, 1, start)

	assertLive(t, s, early, start.Add(day-time.Millisecond), "24 hours less 1 ms after sign-in")
	assertLive(t, s, late, start.Add(day), "24 hours after sign-in")

	// The use of late was written and extends it. The one of early came too soon after sign-in.
	assertEnded(t, s, early, start.Add(30*day), "30 days after sign-in, used only within the first day")
	assertLive(t, s, late, start.Add(30*day), "30 days after sign-in, used after the first day")
}

func TestSessionEndsAfter90DaysHoweverActive(t *testing.T) {
	t.Parallel()
	s, start := newTestService(t), signInTime()
	token := signIn(t, s, 1, start)
	for _, age := range []time.Duration{29 * day, 58 * day, 87 * day} {
		assertLive(t, s, token, start.Add(age), "within 90 days of sign-in, used every 29 days")
	}

	assertLive(t, s, token, start.Add(90*day-time.Millisecond), "90 days less 1 ms after sign-in")
	assertEnded(t, s, token, start.Add(90*day), "90 days after sign-in")
}

func TestDeleteSessionEndsOnlyThatSession(t *testing.T) {
	t.Parallel()
	s, start := newTestService(t), signInTime()
	laptop, phone := signIn(t, s, 1, start), signIn(t, s, 1, start)

	for _, token := range []string{laptop, laptop, "no such token", ""} { // signing out twice is fine too
		if err := s.DeleteSession(t.Context(), token); err != nil {
			t.Errorf("DeleteSession: %v", err)
		}
	}

	assertEnded(t, s, laptop, start, "after it was deleted")
	assertLive(t, s, phone, start, "after another session was deleted")
}
