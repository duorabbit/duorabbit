// Package ui embeds what the JavaScript builds leave in dist: the dashboard is in dist/dashboard, the
// tracker in dist/tracker.
package ui

import "embed"

// Without "all:" Go skips names that begin with "_" or ".": the assets of Nuxt and the placeholder
// that lets the program compile before the first build.
//
//go:embed all:dist
var Files embed.FS
