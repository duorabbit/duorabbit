package server

import (
	"bytes"
	"io/fs"
	"log/slog"
	"net/http"
	"strings"
	"time"
)

const notBuilt = "the dashboard is not built into this program: " +
	"run make build to add it, or bun run dev to start it separately"

// serveDashboard answers with a file of the build or, at any other address, with the page: the
// application there finds out by itself what to show.
func serveDashboard(files fs.FS, logger *slog.Logger) http.HandlerFunc {
	page, pageErr := fs.ReadFile(files, "index.html")
	if pageErr != nil {
		logger.Warn(notBuilt)
	}
	return func(w http.ResponseWriter, r *http.Request) {
		// The router sends other methods here for every address outside /api/, those registered for GET too.
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Cache-Control", "no-cache") // the browser may keep a copy, but asks every time
		name := strings.TrimPrefix(r.URL.Path, "/")
		content, err := fs.ReadFile(files, name)
		asset := strings.HasPrefix(name+"/", "_nuxt/") // the folder itself has no page either
		switch {
		case err != nil && asset:
			http.NotFound(w, r)
			return
		case err != nil && pageErr != nil:
			http.Error(w, notBuilt, http.StatusServiceUnavailable)
			return
		case err != nil:
			name, content = "index.html", page
		// Names in builds/ have no hash: an open tab learns about a new build from latest.json there.
		case asset && !strings.HasPrefix(name, "_nuxt/builds/"):
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(content))
	}
}
