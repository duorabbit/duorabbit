package account

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// ErrAlreadySetUp means that the first user exists.
var ErrAlreadySetUp = errors.New("the server is set up already")

// NeedsSetup tells whether the first user still has to be created.
func (s *Service) NeedsSetup(ctx context.Context) (bool, error) {
	var needed bool
	err := s.db.QueryRowContext(ctx, "SELECT NOT EXISTS (SELECT 1 FROM users)").Scan(&needed)
	if err != nil {
		return false, fmt.Errorf("look for users: %w", err)
	}
	return needed, nil
}

// SetUp creates the first user, signs them in and returns the token for the cookie. It fails with
// ErrAlreadySetUp, ErrInvalidEmail, ErrInvalidPassword or ErrWeakPassword. The strength and the hash are
// expensive, so they come after the other checks.
func (s *Service) SetUp(ctx context.Context, email, password string, now time.Time) (User, string, error) {
	needed, err := s.NeedsSetup(ctx)
	if err != nil {
		return User{}, "", err
	}
	if !needed {
		return User{}, "", ErrAlreadySetUp
	}
	address, ok := parseEmail(email)
	if !ok {
		return User{}, "", ErrInvalidEmail
	}
	if !validPassword(password) {
		return User{}, "", ErrInvalidPassword
	}
	if err = s.hasher.checkStrength(ctx, password, address); err != nil {
		return User{}, "", err
	}
	passwordHash, err := s.hasher.hash(ctx, password)
	if err != nil {
		return User{}, "", err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return User{}, "", fmt.Errorf("begin the setup: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck // after a commit there is nothing to undo

	user := User{ID: 0, Email: address}
	// Another setup could finish during the hash.
	err = tx.QueryRowContext(ctx, `
		INSERT INTO users (email, password_hash, created_at)
		SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM users)
		RETURNING id`,
		address, passwordHash, now.UnixMilli(),
	).Scan(&user.ID)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, "", ErrAlreadySetUp
	}
	if err != nil {
		return User{}, "", fmt.Errorf("create the first user: %w", err)
	}
	token, err := createSession(ctx, tx, user.ID, now)
	if err != nil {
		return User{}, "", err
	}
	if err = tx.Commit(); err != nil {
		return User{}, "", fmt.Errorf("finish the setup: %w", err)
	}
	return user, token, nil
}
