package account

import (
	"context"
	"encoding/base64"
	"errors"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"golang.org/x/crypto/argon2"
)

// phcMatches parses an Argon2id PHC string and reports whether it is the hash of password.
func phcMatches(t *testing.T, phc, password string) bool {
	t.Helper()
	parts := strings.Split(phc, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" || parts[2] != "v=19" || parts[3] != "m=19456,t=2,p=1" {
		t.Fatalf("unexpected PHC string shape: %q", phc)
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil || len(salt) != 16 {
		t.Fatalf("bad salt %q: %v", parts[4], err)
	}
	key, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil {
		t.Fatalf("bad key %q: %v", parts[5], err)
	}
	return string(argon2.IDKey([]byte(password), salt, 2, 19456, 1, 32)) == string(key)
}

func TestHashIsArgon2idPHC(t *testing.T) {
	t.Parallel()
	h := newHasher()
	phc, err := h.hash(t.Context(), "correct horse")
	if err != nil {
		t.Fatal(err)
	}
	if !phcMatches(t, phc, "correct horse") {
		t.Error("hash does not match the password")
	}
	if phcMatches(t, phc, "wrong horse") {
		t.Error("hash matches a different password")
	}
	phc2, err := h.hash(t.Context(), "correct horse")
	if err != nil {
		t.Fatal(err)
	}
	if phc == phc2 {
		t.Error("two hashes of the same password are equal: salt is not fresh")
	}
}

func TestVerifyMatchesHash(t *testing.T) {
	t.Parallel()
	h := newHasher()
	phc, err := h.hash(t.Context(), "correct horse")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		password string
		want     bool
	}{{"correct horse", true}, {"correct horsE", false}, {" correct horse", false}} {
		got, err := h.verify(t.Context(), phc, tc.password)
		if err != nil || got != tc.want {
			t.Errorf("verify(%q) = %v, %v; want %v, nil", tc.password, got, err, tc.want)
		}
	}
}

func TestVerifyRejectsMalformedPHC(t *testing.T) {
	t.Parallel()
	salt := base64.RawStdEncoding.EncodeToString(make([]byte, saltLen))
	key := base64.RawStdEncoding.EncodeToString(make([]byte, argonKeyLen))
	for name, phc := range map[string]string{
		"empty":            "",
		"plain":            "plain",
		"argon2i":          "$argon2i$v=19$m=19456,t=2,p=1$" + salt + "$" + key,
		"old version":      "$argon2id$v=18$m=19456,t=2,p=1$" + salt + "$" + key,
		"bad salt":         "$argon2id$v=19$m=19456,t=2,p=1$!!!$" + key,
		"bad key":          "$argon2id$v=19$m=19456,t=2,p=1$" + salt + "$!!!",
		"missing params":   "$argon2id$v=19$" + salt + "$" + key,
		"non-numeric":      "$argon2id$v=19$m=x,t=2,p=1$" + salt + "$" + key,
		"zero threads":     "$argon2id$v=19$m=19456,t=2,p=0$" + salt + "$" + key,
		"empty key":        "$argon2id$v=19$m=19456,t=2,p=1$" + salt + "$",
		"version junk":     "$argon2id$v=19junk$m=19456,t=2,p=1$" + salt + "$" + key,
		"memory over cap":  "$argon2id$v=19$m=262145,t=2,p=1$" + salt + "$" + key,
		"passes over cap":  "$argon2id$v=19$m=19456,t=17,p=1$" + salt + "$" + key,
		"threads over cap": "$argon2id$v=19$m=19456,t=2,p=17$" + salt + "$" + key,
		"params junk":      "$argon2id$v=19$m=19456,t=2,p=1junk$" + salt + "$" + key,
	} {
		if _, err := newHasher().verify(t.Context(), phc, "correct horse"); err == nil {
			t.Errorf("%s: err = nil, want an error", name)
		}
	}
}

func TestVerifyUsesParametersFromPHC(t *testing.T) {
	t.Parallel()
	salt := make([]byte, saltLen)
	key := argon2.IDKey([]byte("correct horse"), salt, 1, 8192, 1, 32)
	phc := "$argon2id$v=19$m=8192,t=1,p=1$" + base64.RawStdEncoding.EncodeToString(salt) + "$" + base64.RawStdEncoding.EncodeToString(key)
	for password, want := range map[string]bool{"correct horse": true, "wrong horse": false} {
		got, err := newHasher().verify(t.Context(), phc, password)
		if err != nil || got != want {
			t.Errorf("verify(%q) = %v, %v; want %v, nil", password, got, err, want)
		}
	}
}

func TestDummyCostsAsMuchAsAHashAndNeverMatches(t *testing.T) {
	t.Parallel()
	got, err := newHasher().verify(t.Context(), dummyPHC(), "correct horse")
	if err != nil || got {
		t.Errorf("verify(dummyPHC) = %v, %v; want false, nil", got, err)
	}
	if phcMatches(t, dummyPHC(), "correct horse") { // also stops at other parameters than those of a hash
		t.Error("the dummy matches a password")
	}
}

func TestExpensiveWorkWaitsForASlotUntilContextEnds(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		h := newHasher()
		for range 2 {
			h.sem <- struct{}{}
		}
		for name, run := range map[string]func(context.Context) error{
			"hash":   func(ctx context.Context) error { _, err := h.hash(ctx, "whatever1"); return err },
			"verify": func(ctx context.Context) error { _, err := h.verify(ctx, dummyPHC(), "whatever1"); return err },
			"strength": func(ctx context.Context) error {
				return h.checkStrength(ctx, "correct horse battery", "me@example.com")
			},
		} {
			ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
			err := run(ctx)
			cancel()
			if !errors.Is(err, context.DeadlineExceeded) {
				t.Errorf("%s: err = %v, want DeadlineExceeded", name, err)
			}

			time.AfterFunc(time.Minute, h.release)
			if err := run(t.Context()); err != nil {
				t.Errorf("%s with a free slot: %v", name, err)
			}
			h.sem <- struct{}{} // hangs if the slot was not given back
		}
	})
}
