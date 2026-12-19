package main

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"
)

func TestProgramIsAlive(t *testing.T) {
	t.Parallel()
	url := startProgram(t, map[string]string{}, fstest.MapFS{}).url
	if status, body := get(t, url+"/livez"); status != http.StatusOK || body != "" {
		t.Errorf("GET /livez = %d %q, want 200 and no body", status, body)
	}
}

func TestWithoutSettingsTheNetworkCannotConnect(t *testing.T) {
	t.Chdir(t.TempDir())
	if err := os.WriteFile(".env", []byte("HTTP_ADDR=:1\nDATA_DIR=other\n"), 0o600); err != nil { // nobody reads it
		t.Fatal(err)
	}
	// Whoever holds the port, the program tells in its error which address it wanted.
	if taken, err := new(net.ListenConfig).Listen(t.Context(), "tcp", "127.0.0.1:8090"); err == nil {
		t.Cleanup(func() {
			if err = taken.Close(); err != nil {
				t.Error(err)
			}
		})
	}
	stdout, _ := failToStart(t, nil, map[string]string{})
	if !strings.Contains(stdout, "listen tcp 127.0.0.1:8090: bind: address already in use") {
		t.Errorf("the program did not try to listen on 127.0.0.1:8090:\n%s", stdout)
	}
	for _, name := range []string{"duorabbit.sqlite", "duorabbit.duckdb"} {
		if _, err := os.Stat(filepath.Join("data", name)); err != nil {
			t.Errorf("the default data directory: %v", err)
		}
	}
}

func TestBadSettingsAreReportedTogether(t *testing.T) {
	t.Parallel()
	parent := t.TempDir()
	stdout, stderr := failToStart(t, nil, map[string]string{
		"HTTP_ADDR":  "8090",
		"DATA_DIR":   parent + "/100%/what?",
		"LOG_FORMAT": "xml",
		"LOG_LEVEL":  "loud",
	})
	for _, problem := range []string{
		`HTTP_ADDR is "8090", want host:port`,
		`DATA_DIR is "` + parent + `/100%/what?", want a path without ? and %`,
		`LOG_FORMAT is "xml", want text or json`,
		`LOG_LEVEL is "loud", want debug, info, warn or error`,
	} {
		if !strings.Contains(stderr, problem) {
			t.Errorf("stderr does not say: %s\n%s", problem, stderr)
		}
	}
	if stdout != "" {
		t.Errorf("there is a log before its format is known:\n%s", stdout)
	}
	if entries, err := os.ReadDir(parent); err != nil || len(entries) > 0 {
		t.Errorf("the program left %v next to its data directory, error %v", entries, err)
	}
}

func TestLogIsJSONWhenAsked(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{"LOG_FORMAT": "json", "LOG_LEVEL": "debug"}, fstest.MapFS{})
	for line := range strings.Lines(p.startLog) {
		if !json.Valid([]byte(line)) {
			t.Errorf("the line is not JSON: %s", line)
		}
	}
}

func TestLogLevelHidesWhatIsBelowIt(t *testing.T) {
	t.Parallel()
	taken := strings.TrimPrefix(startProgram(t, map[string]string{}, fstest.MapFS{}).url, "http://")
	for level, hasWarning := range map[string]bool{"debug": true, "info": true, "warn": true, "error": false} {
		// A taken port gives an error in the log, and the missing dashboard a warning.
		stdout, _ := failToStart(t, nil, map[string]string{
			"HTTP_ADDR": taken, "DATA_DIR": t.TempDir(), "LOG_LEVEL": level,
		})
		if strings.Contains(stdout, "level=WARN") != hasWarning || !strings.Contains(stdout, "level=ERROR") {
			t.Errorf("LOG_LEVEL=%s, want an error and a warning: %t, got:\n%s", level, hasWarning, stdout)
		}
	}
}

func TestTakenPortIsAnErrorOfItsOwn(t *testing.T) {
	t.Parallel()
	taken := strings.TrimPrefix(startProgram(t, map[string]string{}, fstest.MapFS{}).url, "http://")
	stdout, stderr := failToStart(t, nil, map[string]string{"HTTP_ADDR": taken, "DATA_DIR": t.TempDir()})
	if want := "listen on HTTP_ADDR: listen tcp " + taken + ": bind: address already in use"; !strings.Contains(stdout, want) {
		t.Errorf("the log does not say: %s\n%s", want, stdout)
	}
	if stderr != "" {
		t.Errorf("the settings are fine, but stderr says:\n%s", stderr)
	}
}

func TestAnyArgumentIsAnError(t *testing.T) {
	t.Parallel()
	for _, argument := range []string{"serve", "--help", ""} {
		_, stderr := failToStart(t, []string{argument}, map[string]string{
			"HTTP_ADDR": "127.0.0.1:0", "DATA_DIR": t.TempDir(),
		})
		if want := fmt.Sprintf("unknown argument %q", argument); !strings.Contains(stderr, want) {
			t.Errorf("stderr has no %s:\n%s", want, stderr)
		}
	}
}

func TestProgramKeepsBothDatabasesInTheDataDirectory(t *testing.T) {
	t.Parallel()
	dir := filepath.Join(t.TempDir(), "missing", "data")
	startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{}).stop()

	// Neither of these opens creates a missing file.
	sqlite := filepath.Join(dir, "duorabbit.sqlite")
	if mode := queryString(t, "sqlite", "file:"+sqlite+"?mode=ro", "PRAGMA journal_mode"); mode != "wal" {
		t.Errorf("the journal mode of SQLite is %q, want wal", mode)
	}
	duckdb := filepath.Join(dir, "duorabbit.duckdb")
	if name := queryString(t, "duckdb", duckdb+"?access_mode=read_only", "SELECT current_database()"); name != "duorabbit" {
		t.Errorf("DuckDB calls its database %q, want duorabbit", name)
	}
}

func TestDataDirectoryMayLookLikeAURL(t *testing.T) {
	t.Chdir(t.TempDir())
	startProgram(t, map[string]string{"DATA_DIR": "file:data"}, fstest.MapFS{}).stop()
	for _, name := range []string{"duorabbit.sqlite", "duorabbit.duckdb"} {
		if _, err := os.Stat(filepath.Join("file:data", name)); err != nil {
			t.Error(err)
		}
	}
}

func TestRootAnswersWithThePageOfTheDashboard(t *testing.T) {
	t.Parallel()
	const page = "<title>the dashboard</title>"
	files := fstest.MapFS{"dist/dashboard/index.html": {Data: []byte(page)}}
	url := startProgram(t, map[string]string{}, files).url
	if status, body := get(t, url+"/"); status != http.StatusOK || body != page {
		t.Errorf("GET / = %d %q, want 200 and the page", status, body)
	}
}

func TestWithoutABuiltDashboardTheProgramTellsHowToGetOne(t *testing.T) {
	t.Parallel()
	p := startProgram(t, map[string]string{}, fstest.MapFS{})
	if !strings.Contains(p.startLog, "level=WARN") {
		t.Errorf("the log has no warning:\n%s", p.startLog)
	}
	for _, path := range []string{"/", "/sites/example.com"} {
		status, body := get(t, p.url+path)
		if status != http.StatusServiceUnavailable ||
			!strings.Contains(body, "make build") || !strings.Contains(body, "bun run dev") {
			t.Errorf("GET %s = %d %q, want 503 and both ways to get the dashboard", path, status, body)
		}
	}
	if status, _ := get(t, p.url+"/livez"); status != http.StatusOK {
		t.Errorf("GET /livez = %d, want 200", status)
	}
	if status, _ := get(t, p.url+"/script.js"); status != http.StatusNotFound {
		t.Errorf("GET /script.js = %d, want 404", status)
	}
	if status, body := get(t, p.url+"/api/version"); status != http.StatusOK || body != `{"version":"v1.2.3"}`+"\n" {
		t.Errorf("GET /api/version = %d %q, want 200 and the version of the program", status, body)
	}
}

// failToStart runs a program that must refuse to start and returns what it wrote. The time is
// limited: if the program starts by mistake, the test fails instead of hanging.
func failToStart(t *testing.T, args []string, environ map[string]string) (stdout, stderr string) {
	t.Helper()
	ctx, stop := context.WithTimeout(t.Context(), 10*time.Second)
	defer stop()
	var out, errOut bytes.Buffer
	if err := run(ctx, "v1.2.3", args, environ, streams{out: &out, err: &errOut}, fstest.MapFS{}); err == nil {
		t.Errorf("run with the arguments %q and the settings %q returned no error", args, environ)
	}
	return out.String(), errOut.String()
}

type program struct {
	url      string
	startLog string // up to the line with the address
	stop     func()
}

// startProgram runs the program on a free port. It stops at the end of the test at the latest.
func startProgram(t *testing.T, environ map[string]string, files fstest.MapFS) program {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	logReader, logWriter := io.Pipe()
	environ["HTTP_ADDR"] = "127.0.0.1:0"
	if environ["DATA_DIR"] == "" {
		environ["DATA_DIR"] = t.TempDir()
	}
	go func() {
		// Closing with the error of run hands it over to whoever reads the log.
		logWriter.CloseWithError(run(ctx, "v1.2.3", nil, environ, streams{out: logWriter, err: io.Discard}, files))
	}()

	lines := bufio.NewReader(logReader)
	address := regexp.MustCompile(`INFO.+listening.+(127\.0\.0\.1:\d+)`)
	var startLog string
	var started []string
	for started == nil {
		line, err := lines.ReadString('\n')
		if err != nil {
			t.Fatalf("the log ended before the address: %v\n%s", err, startLog)
		}
		startLog += line
		started = address.FindStringSubmatch(line)
	}

	// A pipe has no buffer: the program would block on its next log line if nobody read it.
	exited := make(chan error, 1)
	go func() {
		_, err := io.Copy(io.Discard, lines)
		exited <- err
	}()
	stop := sync.OnceFunc(func() {
		cancel()
		if err := <-exited; err != nil {
			t.Errorf("run after the stop signal: %v", err)
		}
	})
	t.Cleanup(stop)
	return program{url: "http://" + started[1], startLog: startLog, stop: stop}
}

func queryString(t *testing.T, driver, source, query string) (value string) {
	t.Helper()
	db, err := sql.Open(driver, source)
	if err != nil {
		t.Fatal(err)
	}
	err = db.QueryRowContext(t.Context(), query).Scan(&value)
	if err = errors.Join(err, db.Close()); err != nil {
		t.Fatalf("%s %s: %v", driver, source, err)
	}
	return value
}

func get(t *testing.T, url string) (status int, body string) {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, url, http.NoBody)
	if err != nil {
		t.Fatal(err)
	}
	client := http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	content, err := io.ReadAll(resp.Body)
	if err = errors.Join(err, resp.Body.Close()); err != nil {
		t.Fatal(err)
	}
	return resp.StatusCode, string(content)
}
