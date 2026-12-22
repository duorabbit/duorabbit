package event

import (
	"strconv"
	"testing"
	"time"
)

// Only the room that the cleanup makes shows that it forgets, and to use it all up takes 100 000 events: a minute over
// HTTP.
func TestForgetFullLimitsForgetsTheOldIDs(t *testing.T) {
	t.Parallel()
	s := New(nil, nil, nil, 1, 1, nil)
	start := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)
	for i := range 100_000 {
		s.takenIDs.Allow(strconv.Itoa(i), start)
	}
	// It looks for old ids by itself too, but once a minute: here for the last time before the cleanup, and too early.
	s.takenIDs.Allow("new", start.Add(10*time.Minute-time.Second))

	after := start.Add(10 * time.Minute)
	s.ForgetFullLimits(after)
	if !s.takenIDs.Allow("new", after) {
		t.Error("a new id is a duplicate")
	}
	if s.takenIDs.Allow("new", after) {
		t.Error("an id is not remembered: there is still no room for it")
	}
}
