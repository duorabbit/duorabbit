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
