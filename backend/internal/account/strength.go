package account

import (
	"context"
	"strings"

	"github.com/ccojocar/zxcvbn-go"
)

const (
	minScore = 2 // of 4

	// maxScored is how many characters get a score: the time explodes with the length, and nothing can stop
	// it. 40 characters take ~0.13 s at worst, 128 take ~3 s.
	maxScored = 40
)

// checkStrength returns ErrWeakPassword if someone who knows the address can guess the password. The score takes
// a whole core like a hash, so it waits for the same free slot or ctx.Done().
func (h *hasher) checkStrength(ctx context.Context, password, email string) error {
	if err := h.acquire(ctx); err != nil {
		return err
	}
	defer h.release()
	local, domain, _ := strings.Cut(email, "@")
	known := append([]string{"duorabbit", email, local, domain}, strings.Split(domain, ".")...)
	for i, word := range known {
		known[i] = scoredPart(word) // a longer word would match nothing
	}
	if zxcvbn.PasswordStrength(scoredPart(password), known).Score < minScore {
		return ErrWeakPassword
	}
	return nil
}

func scoredPart(s string) string { return s[:min(len(s), maxScored)] }
