package account

import (
	"net/mail"
	"regexp"
	"strings"
	"unicode/utf8"
)

const (
	maxEmailLen     = 254
	maxLocalPartLen = 64 // RFC 5321: longer local parts are undeliverable
	minPasswordLen  = 8
	maxPasswordLen  = 128
)

var domainLabel = regexp.MustCompile(`^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$`)

// parseEmail trims s, accepts only a plain ASCII address with a dotted domain and returns it lowercased.
func parseEmail(s string) (string, bool) {
	s = strings.TrimSpace(s)
	if s == "" || len(s) > maxEmailLen {
		return "", false
	}
	for i := range len(s) {
		if s[i] >= utf8.RuneSelf {
			return "", false
		}
	}
	a, err := mail.ParseAddress(s)
	if err != nil || a.Name != "" || a.Address != s {
		return "", false
	}
	at := strings.LastIndexByte(s, '@')
	if at > maxLocalPartLen {
		return "", false
	}
	labels := strings.Split(s[at+1:], ".")
	if len(labels) < 2 {
		return "", false
	}
	for _, l := range labels {
		if !domainLabel.MatchString(l) {
			return "", false
		}
	}
	return strings.ToLower(s), true
}

// validPassword counts runes, not bytes, and never trims.
func validPassword(p string) bool {
	n := utf8.RuneCountInString(p)
	return n >= minPasswordLen && n <= maxPasswordLen
}
