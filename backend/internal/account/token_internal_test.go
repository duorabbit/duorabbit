package account

import (
	"bytes"
	"encoding/base64"
	"encoding/hex"
	"testing"
)

func TestNewTokenIsRandomAndComesWithItsHash(t *testing.T) {
	t.Parallel()
	token, hash := newToken()
	if raw, err := base64.RawURLEncoding.DecodeString(token); err != nil || len(raw) != 32 {
		t.Errorf("newToken() = %q, want 32 bytes in URL-safe base64: %v", token, err)
	}
	if !bytes.Equal(hash, hashToken(token)) {
		t.Error("the hash is not the one of the token")
	}
	if another, _ := newToken(); another == token {
		t.Error("two tokens are equal")
	}
}

// The databases hold these hashes: another function would end every session.
func TestHashTokenIsSHA256(t *testing.T) {
	t.Parallel()
	const want = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" // of "abc" in FIPS 180
	if got := hex.EncodeToString(hashToken("abc")); got != want {
		t.Errorf("hashToken(abc) = %s, want %s", got, want)
	}
}
