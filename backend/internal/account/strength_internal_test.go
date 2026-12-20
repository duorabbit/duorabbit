package account

import (
	"errors"
	"testing"
)

func TestCheckStrength(t *testing.T) {
	t.Parallel()
	const longDomain = "consulting-and-development-partners-ukraine.com"
	for _, test := range []struct {
		email, password string
		want            error
	}{
		{"me@example.com", "correct horse battery", nil},
		{"me@example.com", "battery staple", nil},            // 2 of 4
		{"me@example.com", "correct horse", ErrWeakPassword}, // 1 of 4

		// Each of these is strong for someone else and weak for one word about the user or the server.
		{"me@example.com", "zelenyhai2026", nil},
		{"me@zelenyhai.io", "Zelenyhai2026", ErrWeakPassword},
		{"zelenyhai@example.com", "zelenyhai2026", ErrWeakPassword},
		{"me@example.com", "mail.kyiv.zelenyhai.com.ua", nil},
		{"me@mail.kyiv.zelenyhai.com.ua", "mail.kyiv.zelenyhai.com.ua", ErrWeakPassword},
		{"me@example.com", "me@" + longDomain, nil},
		{"me@" + longDomain, "me@" + longDomain, ErrWeakPassword},
		{"me@example.com", "duorabbit2026", ErrWeakPassword},
	} {
		if err := newHasher().checkStrength(t.Context(), test.password, test.email); !errors.Is(err, test.want) {
			t.Errorf("checkStrength(%q) for %s = %v, want %v", test.password, test.email, err, test.want)
		}
	}
}
