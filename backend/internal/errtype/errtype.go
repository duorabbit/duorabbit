// Package errtype names an error for a log that must not get its text: the text can quote a request or a row.
package errtype

import (
	"fmt"
	"strings"
)

// Of also names the types of the errors inside cause: the outer one alone tells little.
func Of(cause any) string {
	types := []string{fmt.Sprintf("%T", cause)}
	switch err := cause.(type) {
	case interface{ Unwrap() error }:
		if inside := err.Unwrap(); inside != nil {
			types = append(types, Of(inside))
		}
	case interface{ Unwrap() []error }:
		for _, inside := range err.Unwrap() {
			types = append(types, Of(inside))
		}
	}
	return strings.Join(types, ": ")
}
