package account

import (
	"context"
	"fmt"
	"time"

	"github.com/duorabbit/duorabbit/backend/internal/account/queries"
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
	if err := s.queries.DeleteEndedCounters(ctx, now.Add(-attemptsWindow).UnixMilli()); err != nil {
		return fmt.Errorf("delete ended counters: %w", err)
	}
	counter, err := s.queries.CountAttempt(ctx, queries.CountAttemptParams{Email: address, Now: now.UnixMilli()})
	if err != nil {
		return fmt.Errorf("count the attempt: %w", err)
	}
	if counter.FailedAttempts > maxAttempts {
		return TooManyAttemptsError{RetryAfter: time.UnixMilli(counter.WindowStartedAt).Add(attemptsWindow).Sub(now)}
	}
	return nil
}
