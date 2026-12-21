// Package server is the HTTP layer: the routes and what all requests share.
package server

import (
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"net/netip"

	"github.com/duorabbit/duorabbit/backend/internal/account"
	"github.com/duorabbit/duorabbit/backend/internal/event"
	"github.com/duorabbit/duorabbit/backend/internal/project"
)

// NewRouter serves the API, which reports the given version, works with accounts, projects and events and believes
// the trusted proxies about the address of a client, and the dashboard and the tracker from files, which are laid out
// like ui.Files. It warns if they have no dashboard, and once if a trusted proxy sends an event without its client.
func NewRouter(
	version string, trustedProxies []netip.Prefix, accounts *account.Service, projects *project.Service,
	events *event.Service, files fs.FS, logger *slog.Logger,
) (*http.ServeMux, error) {
	dashboard, err := fs.Sub(files, "dist/dashboard")
	if err != nil {
		return nil, fmt.Errorf("find the dashboard: %w", err)
	}
	router := http.NewServeMux()
	router.HandleFunc("GET /livez", live)
	addAPI(router, api{version: version, accounts: accounts, projects: projects, events: events}, trustedProxies, logger)
	router.HandleFunc("GET /script.js", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=3600") // ServeFileFS takes it off an error
		http.ServeFileFS(w, r, files, "dist/tracker/script.js")
	})
	router.Handle("/", serveDashboard(dashboard, logger))
	return router, nil
}

// live answers as long as the process runs: it checks nothing else.
func live(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusOK)
}
