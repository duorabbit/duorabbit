package project

import (
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	maxNameLen        = 100
	maxDescriptionLen = 500
	maxDomains        = 20
	maxDomainLen      = 253
)

var (
	ErrInvalidName        = errors.New("the name is empty, too long or has a control character")
	ErrInvalidDescription = errors.New("the description is too long or has a control character")
	ErrInvalidTimeZone    = errors.New("not a name of a time zone")
	ErrInvalidDomain      = errors.New("not a host name")
	ErrTooManyDomains     = errors.New("too many domains")
)

var (
	zoneName = regexp.MustCompile(`^[A-Z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$`)
	hostName = regexp.MustCompile(`^` + hostLabel + `(\.` + hostLabel + `)*$`)
)

const hostLabel = `[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?`

// Settings are what a user may change. The fields have the order of contract.ProjectSettings, which is generated, so
// that one converts into the other.
type Settings struct {
	AllowedDomains []string
	Description    string
	Name           string
	TimeZone       string
}

// clean returns the settings as they are stored, or the error of the first bad one. The order of the checks is
// a promise of the contract.
func (s Settings) clean() (Settings, error) {
	var err error
	if s.Name, err = cleanName(s.Name); err != nil {
		return Settings{}, err
	}
	if s.Description, err = cleanDescription(s.Description); err != nil {
		return Settings{}, err
	}
	if !validTimeZone(s.TimeZone) {
		return Settings{}, ErrInvalidTimeZone
	}
	if s.AllowedDomains, err = cleanDomains(s.AllowedDomains); err != nil {
		return Settings{}, err
	}
	return s, nil
}

// cleanName looks for control characters before it trims: TrimSpace would take a line break off the end.
func cleanName(name string) (string, error) {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" || utf8.RuneCountInString(trimmed) > maxNameLen || strings.ContainsFunc(name, unicode.IsControl) {
		return "", ErrInvalidName
	}
	return trimmed, nil
}

func cleanDescription(description string) (string, error) {
	description = strings.ReplaceAll(description, "\r\n", "\n")
	trimmed := strings.TrimSpace(description)
	if utf8.RuneCountInString(trimmed) > maxDescriptionLen || strings.ContainsFunc(description, func(r rune) bool {
		return unicode.IsControl(r) && r != '\n' && r != '\t'
	}) {
		return "", ErrInvalidDescription
	}
	return trimmed, nil
}

// validTimeZone also needs the pattern: LoadLocation takes names that are in no list, such as Europe//Kyiv, and
// files of the system that are no zones of their own. Local is the zone of the server, whatever that is.
func validTimeZone(name string) bool {
	if name == "Local" || !zoneName.MatchString(name) {
		return false
	}
	// shortcut: a disk that ignores case, as on macOS, lets Europe/KYIV pass, compare with a list when that matters
	_, err := time.LoadLocation(name)
	return err == nil
}

// cleanDomains returns the domains in small letters, each once and in the same order.
func cleanDomains(domains []string) ([]string, error) {
	if domains == nil { // missing or null: an empty list would let every site in for a client that forgot it
		return nil, ErrInvalidDomain
	}
	var unique []string
	for _, domain := range domains {
		domain = strings.TrimSpace(domain)
		if len(domain) > maxDomainLen || !hostName.MatchString(domain) {
			return nil, ErrInvalidDomain
		}
		if domain = strings.ToLower(domain); !slices.Contains(unique, domain) {
			unique = append(unique, domain)
		}
	}
	if len(unique) > maxDomains {
		return nil, ErrTooManyDomains
	}
	return unique, nil
}
