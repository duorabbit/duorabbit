package account

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestSetUpStoresTheHashOfThePassword(t *testing.T) {
	t.Parallel()
	s := newEmptyService(t)
	user, _, err := s.SetUp(t.Context(), "me@example.com", "correct horse battery", signInTime())
	if err != nil {
		t.Fatal(err)
	}
	var phc string
	err = s.db.QueryRowContext(t.Context(), "SELECT password_hash FROM users WHERE id = ?", user.ID).Scan(&phc)
	if err != nil {
		t.Fatal(err)
	}
	if !phcMatches(t, phc, "correct horse battery") {
		t.Error("the stored hash is not the one of the password")
	}
}

func TestRefusedSetUpNeitherScoresNorHashes(t *testing.T) {
	t.Parallel()
	for name, test := range map[string]struct {
		s               *Service
		email, password string
		want            error
	}{
		"set up already": {newTestService(t), "new@example.com", "correct horse battery", ErrAlreadySetUp},
		"bad address":    {newEmptyService(t), "me", "correct horse battery", ErrInvalidEmail},
		"bad password":   {newEmptyService(t), "me@example.com", "1234567", ErrInvalidPassword},
	} {
		for range maxHashes { // a score or a hash would wait for one of these until the time is out
			if err := test.s.hasher.acquire(t.Context()); err != nil {
				t.Fatal(err)
			}
		}
		ctx, cancel := context.WithTimeout(t.Context(), time.Second)
		if _, _, err := test.s.SetUp(ctx, test.email, test.password, signInTime()); !errors.Is(err, test.want) {
			t.Errorf("%s: err = %v, want %v", name, err, test.want)
		}
		cancel()
	}
}
