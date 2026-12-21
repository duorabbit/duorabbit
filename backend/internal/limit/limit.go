// Package limit counts how often something happens to a key, in the memory of this process.
package limit

import (
	"hash/maphash"
	"maps"
	"sync"
	"time"
)

// maxKeys bounds the memory of a Limiter, also while requests come from any number of addresses.
const maxKeys = 100_000

// Limiter gives each key a bucket of tokens that fills up all the time. It keeps no key, only its hash with a seed
// that never leaves the process, so a key may be personal, such as an address.
type Limiter struct {
	refill time.Duration // for one token
	fill   time.Duration // for a whole bucket
	seed   maphash.Seed

	mu     sync.Mutex
	fullAt map[uint64]time.Time // when the bucket of a key is full again
	swept  time.Time            // when Allow last forgot the full buckets
}

// New returns a Limiter whose buckets hold burst tokens, are full at first and fill up in fill.
func New(burst int, fill time.Duration) *Limiter {
	return &Limiter{
		refill: fill / time.Duration(burst),
		fill:   fill,
		seed:   maphash.MakeSeed(),
		mu:     sync.Mutex{},
		fullAt: make(map[uint64]time.Time),
		swept:  time.Time{},
	}
}

// Allow takes a token from the bucket of key and reports whether there was one. A new key that finds no room passes and
// is not remembered. Take now from time.Now: with its monotonic reading a clock that is set back does not block a key.
func (l *Limiter) Allow(key string, now time.Time) bool {
	hash := maphash.String(l.seed, key)
	l.mu.Lock()
	defer l.mu.Unlock()
	if now.Sub(l.swept) >= time.Minute { // it goes through all keys, too much for each call
		l.sweep(now)
		l.swept = now
	}
	fullAt, known := l.fullAt[hash]
	if !known && len(l.fullAt) >= maxKeys {
		return true
	}
	if fullAt.Before(now) {
		fullAt = now
	}
	fullAt = fullAt.Add(l.refill)
	if fullAt.Sub(now) > l.fill {
		return false
	}
	l.fullAt[hash] = fullAt
	return true
}

// Sweep forgets the buckets that are full at now, so that no key stays until the next call of Allow.
func (l *Limiter) Sweep(now time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.sweep(now)
}

func (l *Limiter) sweep(now time.Time) {
	maps.DeleteFunc(l.fullAt, func(_ uint64, fullAt time.Time) bool { return !fullAt.After(now) })
}
