package account

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"
	"time"
)

const testPassword = "correct horse battery"

// newServiceWithUser has the user me@example.com with testPassword. The token is the one of their first session.
func newServiceWithUser(t *testing.T) (s *Service, token string) {
	t.Helper()
	s = newEmptyService(t)
	_, token, err := s.SetUp(t.Context(), "me@example.com", testPassword, signInTime())
	if err != nil {
		t.Fatal(err)
	}
	return s, token
}

func execute(t *testing.T, s *Service, statement string, args ...any) {
	t.Helper()
	if _, err := s.db.ExecContext(t.Context(), statement, args...); err != nil {
		t.Fatal(err)
	}
}

// takeEverySlot makes whoever hashes wait.
func takeEverySlot(t *testing.T, s *Service) {
	t.Helper()
	for range maxHashes {
		if err := s.hasher.acquire(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
}

func TestLogInHashesForEveryPossibleUser(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		s, _ := newServiceWithUser(t)
		execute(t, s, "INSERT INTO users (email, created_at) VALUES ('no-password@example.com', 0)")
		for _, test := range []struct {
			email, password string
			hashes          bool
		}{
			{"me@example.com", "wrong horse battery", true},
			{"nobody@example.com", testPassword, true},
			{"no-password@example.com", testPassword, true},
			{"me", testPassword, false},
			{"me@example.com", "1234567", false},
		} {
			if _, _, err := s.LogIn(t.Context(), test.email, test.password, signInTime()); !errors.Is(err, ErrInvalidCredentials) {
				t.Errorf("LogIn(%q, %q): err = %v, want ErrInvalidCredentials", test.email, test.password, err)
			}

			takeEverySlot(t, s)
			ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
			_, _, err := s.LogIn(ctx, test.email, test.password, signInTime())
			cancel()
			if waited := errors.Is(err, context.DeadlineExceeded); waited != test.hashes {
				t.Errorf("LogIn(%q, %q) without a free slot: err = %v, want it to wait for one: %t",
					test.email, test.password, err, test.hashes)
			}
			for range maxHashes {
				s.hasher.release()
			}
		}
	})
}

func TestLogInFailsWhenThePasswordChangesMeanwhile(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		s, _ := newServiceWithUser(t)
		takeEverySlot(t, s)
		result := make(chan error, 1)
		go func() {
			_, _, err := s.LogIn(t.Context(), "me@example.com", testPassword, signInTime())
			result <- err
		}()
		synctest.Wait() // until it has read the hash and waits for a slot

		execute(t, s, "UPDATE users SET password_hash = 'changed'")
		s.hasher.release()
		if err := <-result; !errors.Is(err, ErrInvalidCredentials) {
			t.Errorf("LogIn with the old password: err = %v, want ErrInvalidCredentials", err)
		}
		var sessions int
		err := s.db.QueryRowContext(t.Context(), "SELECT count(*) FROM auth_sessions").Scan(&sessions)
		if err != nil || sessions != 1 {
			t.Errorf("there are %d sessions, %v; want only the one from the setup", sessions, err)
		}
	})
}

func TestLogInDeletesTheEndedSessionsOfTheUser(t *testing.T) {
	t.Parallel()
	s, active := newServiceWithUser(t)
	execute(t, s, "INSERT INTO users (id, email, created_at) VALUES (2, 'colleague@example.com', 0)")
	start := signInTime()
	colleague := signIn(t, s, 2, start)
	for _, age := range []time.Duration{29 * day, 58 * day, 87 * day} {
		assertLive(t, s, active, start.Add(age), "used every 29 days")
	}
	idle, live := signIn(t, s, 1, start.Add(60*day)), signIn(t, s, 1, start.Add(60*day+time.Millisecond))

	now := start.Add(90 * day)
	if _, _, err := s.LogIn(t.Context(), "me@example.com", testPassword, now); err != nil {
		t.Fatal(err)
	}

	assertLive(t, s, live, now, "after another login")
	// Back when these were live, only a deleted one is not found.
	assertEnded(t, s, active, start.Add(87*day), "after it reached 90 days and a login deleted it")
	assertEnded(t, s, idle, start.Add(60*day), "after 30 idle days and a login that deleted it")
	assertLive(t, s, colleague, start, "after the login of another user")
}

func TestLogInDeletesTheEndedCountersOfEveryone(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		s, start := newEmptyService(t), signInTime()
		execute(t, s, `INSERT INTO login_attempts (email, failed_attempts, window_started_at)
			VALUES ('ended@example.com', 10, ?), ('locked@example.com', 10, ?)`,
			start.UnixMilli(), start.Add(time.Millisecond).UnixMilli())

		takeEverySlot(t, s) // whoever hashes hangs, and synctest ends the test
		_, _, err := s.LogIn(t.Context(), "locked@example.com", testPassword, start.Add(15*time.Minute))
		if _, ok := errors.AsType[TooManyAttemptsError](err); !ok {
			t.Errorf("LogIn 1 ms before the end of the lock: err = %v, want a TooManyAttemptsError", err)
		}

		var left string
		err = s.db.QueryRowContext(t.Context(), "SELECT group_concat(email) FROM login_attempts").Scan(&left)
		if err != nil || left != "locked@example.com" {
			t.Errorf("there are counters for %q, %v; want only locked@example.com", left, err)
		}
	})
}
