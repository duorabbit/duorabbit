// Package account keeps the users of the dashboard, their passwords and their sessions.
package account

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"

	"golang.org/x/crypto/argon2"
)

const (
	argonMemory  = 19456 // KiB
	argonTime    = 2
	argonThreads = 1
	argonKeyLen  = 32
	saltLen      = 16
)

// maxHashes is how many Argon2id runs and scores of a password go at a time: each one takes a whole core, and
// a run also ~19 MiB.
const maxHashes = 2

// hasher bounds concurrent Argon2id runs and scores.
type hasher struct{ sem chan struct{} }

func newHasher() *hasher { return &hasher{sem: make(chan struct{}, maxHashes)} }

// acquire takes a slot for one of them, waiting for a free one or ctx.Done(); release gives it back.
func (h *hasher) acquire(ctx context.Context) error {
	select {
	case h.sem <- struct{}{}:
		return nil
	case <-ctx.Done():
		return fmt.Errorf("wait for hashing slot: %w", ctx.Err())
	}
}

func (h *hasher) release() { <-h.sem }

// hash returns the PHC string for password, waiting for a free slot or ctx.Done().
func (h *hasher) hash(ctx context.Context, password string) (string, error) {
	if err := h.acquire(ctx); err != nil {
		return "", err
	}
	defer h.release()
	salt := make([]byte, saltLen)
	_, _ = rand.Read(salt) // never fails since Go 1.24
	key := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	return encodePHC(salt, key), nil
}

// encodePHC formats an Argon2id result with the package's fixed parameters.
func encodePHC(salt, key []byte) string {
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version, argonMemory, argonTime, argonThreads,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key))
}

// dummyPHC is verified for an unknown address and for a user without a password, so both cost as much as a
// wrong password.
func dummyPHC() string { return encodePHC(make([]byte, saltLen), make([]byte, argonKeyLen)) }

const (
	maxArgonMemory  = 256 * 1024 // KiB
	maxArgonPasses  = 16
	maxArgonThreads = 16
)

var errMalformedPHC = errors.New("malformed argon2id hash")

// verify reports whether phc is the hash of password, waiting for a free slot or ctx.Done().
func (h *hasher) verify(ctx context.Context, phc, password string) (bool, error) {
	var version int
	var memory, passes uint32
	var threads uint8
	parts := strings.Split(phc, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" {
		return false, errMalformedPHC
	}

	// Sscanf ignores trailing input, so each part is also compared with its re-formatted value.
	if n, err := fmt.Sscanf(parts[2], "v=%d", &version); n != 1 || err != nil || version != argon2.Version ||
		parts[2] != fmt.Sprintf("v=%d", version) {
		return false, errMalformedPHC
	}
	if n, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &memory, &passes, &threads); n != 3 || err != nil ||
		memory == 0 || passes == 0 || threads == 0 || parts[3] != fmt.Sprintf("m=%d,t=%d,p=%d", memory, passes, threads) {
		return false, errMalformedPHC
	}
	// a stored hash is trusted, but a corrupt one must not allocate gigabytes or hold the slot
	if memory > maxArgonMemory || passes > maxArgonPasses || threads > maxArgonThreads {
		return false, errMalformedPHC
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false, fmt.Errorf("decode salt: %w", errMalformedPHC)
	}
	want, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(want) == 0 {
		return false, fmt.Errorf("decode key: %w", errMalformedPHC)
	}
	if err := h.acquire(ctx); err != nil {
		return false, err
	}
	defer h.release()
	got := argon2.IDKey([]byte(password), salt, passes, memory, threads, uint32(len(want))) //nolint:gosec // a decoded key is far shorter than 4 GiB
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}
