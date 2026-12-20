package account

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/duorabbit/duorabbit/backend/internal/account/queries"
)

var (
	ErrSamePassword  = errors.New("the new password is the current one")
	ErrWrongPassword = errors.New("the current password is another one")
)

// ChangePassword ends every session of the user, starts a new one and returns the token for its cookie. It fails
// with ErrInvalidPassword, ErrSamePassword, ErrWeakPassword, ErrWrongPassword or a TooManyAttemptsError. The new
// password comes first, so that a bad choice uses up no attempt.
func (s *Service) ChangePassword(
	ctx context.Context, user User, currentPassword, newPassword string, now time.Time,
) (string, error) {
	if !validPassword(newPassword) {
		return "", ErrInvalidPassword
	}
	if newPassword == currentPassword {
		return "", ErrSamePassword
	}
	if err := s.hasher.checkStrength(ctx, newPassword, user.Email); err != nil {
		return "", err
	}
	current, err := s.checkPassword(ctx, user.Email, currentPassword, now)
	if errors.Is(err, ErrInvalidCredentials) {
		return "", ErrWrongPassword
	}
	if err != nil {
		return "", err
	}
	newHash, err := s.hasher.hash(ctx, newPassword)
	if err != nil {
		return "", err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", fmt.Errorf("begin the password change: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck // after a commit there is nothing to undo

	inTx := s.queries.WithTx(tx)
	// Another change could finish during the hashes. Whoever knows only the old password must not undo it.
	replaced, err := inTx.ReplacePassword(ctx, queries.ReplacePasswordParams{
		NewHash: sql.NullString{String: newHash, Valid: true}, ID: user.ID, CurrentHash: current.PasswordHash,
	})
	if err != nil {
		return "", fmt.Errorf("write the new password: %w", err)
	}
	if replaced == 0 {
		return "", ErrWrongPassword
	}
	if err = inTx.DeleteCounter(ctx, user.Email); err != nil {
		return "", fmt.Errorf("reset the attempts: %w", err)
	}
	if err = inTx.DeleteSessionsOfUser(ctx, user.ID); err != nil {
		return "", fmt.Errorf("delete the sessions: %w", err)
	}
	token, err := createSession(ctx, inTx, user.ID, now)
	if err != nil {
		return "", err
	}
	if err = tx.Commit(); err != nil {
		return "", fmt.Errorf("finish the password change: %w", err)
	}
	return token, nil
}
