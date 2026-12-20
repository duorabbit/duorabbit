package account

import (
	"errors"
	"testing"
	"testing/synctest"
)

const newTestPassword = "staple magnet orbit"

// letOneThrough lets whoever waits for a slot have one and returns when they have given it back. Every slot must
// be taken: then the one who has waited longest gets a free one.
func letOneThrough(t *testing.T, s *Service) {
	t.Helper()
	s.hasher.release()
	if err := s.hasher.acquire(t.Context()); err != nil {
		t.Fatal(err)
	}
}

func TestPasswordChangeFailsWhenThePasswordChangesMeanwhile(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		s, _ := newServiceWithUser(t)
		user := User{ID: 1, Email: "me@example.com"}
		takeEverySlot(t, s)
		late := make(chan error, 1)
		go func() {
			_, err := s.ChangePassword(t.Context(), user, testPassword, "candle river tunnel", signInTime())
			late <- err
		}()
		synctest.Wait()
		letOneThrough(t, s) // the strength of the new password
		synctest.Wait()
		letOneThrough(t, s) // the check of the current one
		synctest.Wait()     // until it waits to hash the new one

		other := New(s.db) // has slots of its own
		token, err := other.ChangePassword(t.Context(), user, testPassword, newTestPassword, signInTime())
		if err != nil {
			t.Fatal(err)
		}
		s.hasher.release()
		if err = <-late; !errors.Is(err, ErrWrongPassword) {
			t.Errorf("the late ChangePassword: err = %v, want ErrWrongPassword", err)
		}
		assertLive(t, s, token, signInTime(), "after a late change that failed")
		if _, _, err = other.LogIn(t.Context(), user.Email, newTestPassword, signInTime()); err != nil {
			t.Errorf("LogIn with the password of the first change: err = %v, want nil", err)
		}
	})
}

func TestPasswordChangeScoresAndHashesOnlyWhatItMust(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		s, _ := newServiceWithUser(t)
		execute(t, s, `INSERT INTO users (id, email, created_at)
			VALUES (2, 'no-password@example.com', 0), (3, 'locked@example.com', 0)`)
		execute(t, s, "INSERT INTO login_attempts (email, failed_attempts, window_started_at) VALUES (?, 10, ?)",
			"locked@example.com", signInTime().UnixMilli())
		user, locked := User{ID: 1, Email: "me@example.com"}, User{ID: 3, Email: "locked@example.com"}
		takeEverySlot(t, s)
		for _, test := range []struct {
			name                         string
			user                         User
			currentPassword, newPassword string
			want                         error
			slots                        int // one for the score and one for each hash
		}{
			{"impossible new password", user, testPassword, "1234567", ErrInvalidPassword, 0},
			{"same password", user, testPassword, testPassword, ErrSamePassword, 0},
			{"weak password", user, testPassword, "Password1", ErrWeakPassword, 1},
			{"impossible current password", user, "1234567", newTestPassword, ErrWrongPassword, 1},
			{"locked address", locked, testPassword, newTestPassword, TooManyAttemptsError{RetryAfter: attemptsWindow}, 1},
			{"wrong password", user, "wrong horse battery", newTestPassword, ErrWrongPassword, 2},
			{"user without a password", User{ID: 2, Email: "no-password@example.com"}, testPassword, newTestPassword, ErrWrongPassword, 2},
			{"right password", user, testPassword, newTestPassword, nil, 3},
		} {
			result := make(chan error, 1)
			go func() {
				_, err := s.ChangePassword(t.Context(), test.user, test.currentPassword, test.newPassword, signInTime())
				result <- err
			}()
			slots := 0
			for synctest.Wait(); len(result) == 0; synctest.Wait() {
				letOneThrough(t, s)
				slots++
			}
			if err := <-result; !errors.Is(err, test.want) || slots != test.slots {
				t.Errorf("%s: err = %v after %d slots, want %v after %d", test.name, err, slots, test.want, test.slots)
			}
		}
	})
}
