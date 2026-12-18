// Package server is the HTTP layer: the routes and what all requests share.
package server

import (
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
)

// NewRouter serves the dashboard from files, which are laid out like ui.Files, and warns if they
// have none.
func NewRouter(files fs.FS, logger *slog.Logger) (*http.ServeMux, error) {
	dashboard, err := fs.Sub(files, "dist/dashboard")
	if err != nil {
		return nil, fmt.Errorf("find the dashboard: %w", err)
	}
	router := http.NewServeMux()
	router.HandleFunc("GET /livez", live)
	router.Handle("/", serveDashboard(dashboard, logger))
	return router, nil
}

// live answers as long as the process runs: it checks nothing else.
func live(w http.ResponseWriter, _ *http.Request) {
	w.WriteHeader(http.StatusOK)
}
