package account

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

const (
	maxAttempts    = 10
	attemptsWindow = 15 * time.Minute // it begins with the first attempt
)

// TooManyAttemptsError means that the password was not even checked.
type TooManyAttemptsError struct {
	RetryAfter time.Duration
}

func (TooManyAttemptsError) Error() string { return "too many attempts for this address" }

// countAttempt fails with a TooManyAttemptsError if the address has no attempts left. Call it before the password
// is checked: requests at the same time would pass the limit if only a failure counted.
func (s *Service) countAttempt(ctx context.Context, address string, now time.Time) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM login_attempts WHERE window_started_at <= ?",
		now.Add(-attemptsWindow).UnixMilli())
	if err != nil {
		return fmt.Errorf("delete ended counters: %w", err)
	}
	var attempts int
	var windowStartedAt int64
	err = s.db.QueryRowContext(ctx, `
		INSERT INTO login_attempts (email, failed_attempts, window_started_at) VALUES (?, 1, ?)
		ON CONFLICT (email) DO UPDATE SET failed_attempts = failed_attempts + 1
		RETURNING failed_attempts, window_started_at`,
		address, now.UnixMilli(),
	).Scan(&attempts, &windowStartedAt)
	if err != nil {
		return fmt.Errorf("count the attempt: %w", err)
	}
	if attempts > maxAttempts {
		return TooManyAttemptsError{RetryAfter: time.UnixMilli(windowStartedAt).Add(attemptsWindow).Sub(now)}
	}
	return nil
}

// resetAttempts is a part of the change that a right password allows, so the caller owns the transaction.
func resetAttempts(ctx context.Context, tx *sql.Tx, address string) error {
	if _, err := tx.ExecContext(ctx, "DELETE FROM login_attempts WHERE email = ?", address); err != nil {
		return fmt.Errorf("reset the attempts: %w", err)
	}
	return nil
}
