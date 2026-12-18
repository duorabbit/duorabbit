// Package ui embeds what the frontend build leaves in dist: the dashboard is in dist/dashboard.
package ui

import "embed"

// Without "all:" Go skips names that begin with "_" or ".": the assets of Nuxt and the placeholder
// that lets the program compile before the first frontend build.
//
//go:embed all:dist
var Files embed.FS
