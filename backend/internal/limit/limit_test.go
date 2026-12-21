package limit_test

import (
	"strconv"
	"testing"
	"time"

	"github.com/duorabbit/duorabbit/backend/internal/limit"
)

func TestNewKeyPassesWithoutALimitUntilThereIsRoomForIt(t *testing.T) {
	t.Parallel()
	const fill = 40 * time.Second
	limiter := limit.New(1, fill)
	start := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)
	allow := func(key string, after time.Duration, want bool) {
		t.Helper()
		if limiter.Allow(key, start.Add(after)) != want {
			t.Errorf("Allow(%q) after %s = %t, want %t", key, after, !want, want)
		}
	}

	for i := range 99_999 {
		allow(strconv.Itoa(i), 0, true)
	}
	allow("last", 30*time.Second, true)
	for range 3 {
		allow("new", 30*time.Second, true)
	}
	allow("0", 30*time.Second, false)
	allow("last", 30*time.Second, false)

	// All but the last are full again, but the limiter looks for them once a minute.
	allow("new", time.Minute-time.Nanosecond, true)
	allow("new", time.Minute-time.Nanosecond, true)
	allow("new", time.Minute, true)
	allow("new", time.Minute, false)
	allow("last", time.Minute, false)
}

func TestSweepMakesRoomWithoutWaitingForAMinute(t *testing.T) {
	t.Parallel()
	const fill = 40 * time.Second
	limiter := limit.New(1, fill)
	start := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)
	for i := range 100_000 {
		limiter.Allow(strconv.Itoa(i), start)
	}

	limiter.Sweep(start.Add(fill - time.Nanosecond)) // no bucket is full yet
	for range 2 {
		if !limiter.Allow("new", start.Add(fill)) {
			t.Error("a new key was refused without room for it")
		}
	}
	limiter.Sweep(start.Add(fill))
	if !limiter.Allow("new", start.Add(fill)) {
		t.Error("a new key was refused at once")
	}
	if limiter.Allow("new", start.Add(fill)) {
		t.Error("a new key had no limit after Sweep")
	}
}
