package account

import (
	"strings"
	"testing"
)

func TestParseEmail(t *testing.T) {
	t.Parallel()
	local64 := strings.Repeat("a", 64)
	// the longest address is 254 bytes, and a label of a domain is at most 63
	domain := func(last int) string {
		return strings.Repeat("b", 63) + "." + strings.Repeat("c", 63) + "." + strings.Repeat("d", last) + ".com"
	}
	for name, tc := range map[string]struct{ in, want string }{
		"spaces and capitals":      {" Me@Example.COM ", "me@example.com"},
		"plus tag and subdomain":   {"First.Last+tag@Sub.Example.io", "first.last+tag@sub.example.io"},
		"254 bytes":                {local64 + "@" + domain(57), local64 + "@" + domain(57)},
		"255 bytes":                {local64 + "@" + domain(58), ""},
		"65-byte local part":       {local64 + "a@example.com", ""},
		"empty":                    {"", ""},
		"no @":                     {"colleague", ""},
		"no domain":                {"colleague@", ""},
		"no dot in the domain":     {"me@localhost", ""},
		"trailing dot":             {"me@example.com.", ""},
		"quoted local part":        {`"me"@example.com`, ""},
		"display name":             {"Me <me@example.com>", ""},
		"IP literal":               {"me@[127.0.0.1]", ""},
		"non-ASCII local part":     {"пошта@example.com", ""},
		"non-ASCII domain":         {"me@приклад.укр", ""},
		"empty label":              {"me@example..com", ""},
		"label starts with a dash": {"me@-example.com", ""},
	} {
		if got, ok := parseEmail(tc.in); got != tc.want || ok != (tc.want != "") {
			t.Errorf("%s: parseEmail(%q) = %q, %v; want %q", name, tc.in, got, ok, tc.want)
		}
	}
}

func TestValidPassword(t *testing.T) {
	t.Parallel()
	for password, want := range map[string]bool{
		"1234567":                false,
		"12345678":               true,
		"  pass  ":               true,
		"!~ first and last":      true,
		strings.Repeat("a", 128): true,
		strings.Repeat("a", 129): false,
		"пароль із кирилицею":    false,
		"caf\u00e9 au lait":      false,
		"tab\tinside":            false,
		"delete\x7finside":       false,
		"line break\n":           false,
	} {
		if got := validPassword(password); got != want {
			t.Errorf("validPassword(%q) = %v, want %v", password, got, want)
		}
	}
}
