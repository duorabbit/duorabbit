package account

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// ErrInvalidCredentials does not tell whether a user has the address.
var ErrInvalidCredentials = errors.New("no user with this address and this password")

// LogIn signs the user in and returns the token for the cookie. It fails with ErrInvalidCredentials or a
// TooManyAttemptsError.
func (s *Service) LogIn(ctx context.Context, email, password string, now time.Time) (User, string, error) {
	address, ok := parseEmail(email)
	if !ok { // nobody can have it
		return User{}, "", ErrInvalidCredentials
	}
	user, passwordHash, err := s.checkPassword(ctx, address, password, now)
	if err != nil {
		return User{}, "", err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return User{}, "", fmt.Errorf("begin the login: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck // after a commit there is nothing to undo

	// The password could change during the hash. Nobody changes it before the end of the transaction.
	var unchanged bool
	err = tx.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM users WHERE id = ? AND password_hash = ?)",
		user.ID, passwordHash).Scan(&unchanged)
	if err != nil {
		return User{}, "", fmt.Errorf("look for a new password: %w", err)
	}
	if !unchanged {
		return User{}, "", ErrInvalidCredentials
	}
	if err = resetAttempts(ctx, tx, address); err != nil {
		return User{}, "", err
	}
	_, err = tx.ExecContext(ctx, "DELETE FROM auth_sessions WHERE user_id = ? AND (last_seen_at <= ? OR created_at <= ?)",
		user.ID, now.Add(-sessionIdleTimeout).UnixMilli(), now.Add(-SessionMaxAge).UnixMilli())
	if err != nil {
		return User{}, "", fmt.Errorf("delete ended sessions: %w", err)
	}
	token, err := createSession(ctx, tx, user.ID, now)
	if err != nil {
		return User{}, "", err
	}
	if err = tx.Commit(); err != nil {
		return User{}, "", fmt.Errorf("finish the login: %w", err)
	}
	return user, token, nil
}

// checkPassword returns the user who has the address and the password, with the hash of the password. It uses up
// an attempt and fails with ErrInvalidCredentials or a TooManyAttemptsError.
func (s *Service) checkPassword(ctx context.Context, address, password string, now time.Time) (User, string, error) {
	if !validPassword(password) { // nobody can have it, so it costs no attempt
		return User{}, "", ErrInvalidCredentials
	}
	if err := s.countAttempt(ctx, address, now); err != nil {
		return User{}, "", err
	}
	user := User{ID: 0, Email: address}
	var passwordHash sql.NullString
	err := s.db.QueryRowContext(ctx, "SELECT id, password_hash FROM users WHERE email = ?", address).
		Scan(&user.ID, &passwordHash)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return User{}, "", fmt.Errorf("find the user: %w", err)
	}
	// No password matches the dummy, but the answer takes as long as for a wrong one.
	matches, err := s.hasher.verify(ctx, cmp.Or(passwordHash.String, dummyPHC()), password)
	if err != nil {
		return User{}, "", err
	}
	if !matches {
		return User{}, "", ErrInvalidCredentials
	}
	return user, passwordHash.String, nil
}
