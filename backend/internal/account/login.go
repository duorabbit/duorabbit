package account

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/duorabbit/duorabbit/backend/internal/account/queries"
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
	user, err := s.checkPassword(ctx, address, password, now)
	if err != nil {
		return User{}, "", err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return User{}, "", fmt.Errorf("begin the login: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck // after a commit there is nothing to undo

	inTx := s.queries.WithTx(tx)
	// The password could change during the hash. Nobody changes it before the end of the transaction.
	unchanged, err := inTx.HasPassword(ctx, queries.HasPasswordParams(user))
	if err != nil {
		return User{}, "", fmt.Errorf("look for a new password: %w", err)
	}
	if !unchanged {
		return User{}, "", ErrInvalidCredentials
	}
	if err = inTx.DeleteCounter(ctx, address); err != nil {
		return User{}, "", fmt.Errorf("reset the attempts: %w", err)
	}
	err = inTx.DeleteEndedSessions(ctx, queries.DeleteEndedSessionsParams{
		UserID:       user.ID,
		SeenUntil:    now.Add(-sessionIdleTimeout).UnixMilli(),
		CreatedUntil: now.Add(-SessionMaxAge).UnixMilli(),
	})
	if err != nil {
		return User{}, "", fmt.Errorf("delete ended sessions: %w", err)
	}
	token, err := createSession(ctx, inTx, user.ID, now)
	if err != nil {
		return User{}, "", err
	}
	if err = tx.Commit(); err != nil {
		return User{}, "", fmt.Errorf("finish the login: %w", err)
	}
	return User{ID: user.ID, Email: address}, token, nil
}

// checkPassword returns the user who has the address and the password, with the hash of the password. It uses up
// an attempt and fails with ErrInvalidCredentials or a TooManyAttemptsError.
func (s *Service) checkPassword(
	ctx context.Context, address, password string, now time.Time,
) (queries.FindUserRow, error) {
	var none queries.FindUserRow
	if !validPassword(password) { // nobody can have it, so it costs no attempt
		return none, ErrInvalidCredentials
	}
	if err := s.countAttempt(ctx, address, now); err != nil {
		return none, err
	}
	user, err := s.queries.FindUser(ctx, address)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return none, fmt.Errorf("find the user: %w", err)
	}
	// No password matches the dummy, but the answer takes as long as for a wrong one.
	matches, err := s.hasher.verify(ctx, cmp.Or(user.PasswordHash.String, dummyPHC()), password)
	if err != nil {
		return none, err
	}
	if !matches {
		return none, ErrInvalidCredentials
	}
	return user, nil
}
