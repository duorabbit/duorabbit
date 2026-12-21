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
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"syscall"
	"testing"
	"testing/fstest"
	"testing/synctest"
	"time"

	"github.com/duorabbit/duorabbit/backend/internal/account"
	"github.com/duorabbit/duorabbit/backend/internal/event"
	"github.com/duorabbit/duorabbit/backend/internal/project"
	"github.com/duorabbit/duorabbit/backend/internal/server"
)

// runAsProgram in the environment turns the test binary into the program itself.
const runAsProgram = "DUORABBIT_TEST_RUN_AS_PROGRAM"

func TestMain(m *testing.M) {
	if os.Getenv(runAsProgram) != "" {
		main()
		return
	}
	m.Run()
}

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
		// a proxy that the client wrote itself would make any address its own
		"TRUSTED_PROXIES": "10.0.0.0/8, proxy",
	})
	for _, problem := range []string{
		`HTTP_ADDR is "8090", want host:port`,
		`DATA_DIR is "` + parent + `/100%/what?", want a path without ?, % and #`,
		`LOG_FORMAT is "xml", want text or json`,
		`LOG_LEVEL is "loud", want debug, info, warn or error`,
		`TRUSTED_PROXIES is "10.0.0.0/8, proxy", want IPv4 and IPv6 addresses and networks in CIDR notation, ` +
			`separated by commas`,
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

func TestRetentionIsAWholeNumberOfDaysFrom1To3660(t *testing.T) {
	t.Parallel()
	for _, days := range []string{"0", "3661", "abc", "1.5", "-1"} {
		_, stderr := failToStart(t, nil, map[string]string{"EVENT_RETENTION_DAYS": days, "LOG_LEVEL": "loud"})
		for _, problem := range []string{
			`EVENT_RETENTION_DAYS is "` + days + `", want a whole number of days from 1 to 3660`,
			`LOG_LEVEL is "loud", want debug, info, warn or error`,
		} {
			if !strings.Contains(stderr, problem) {
				t.Errorf("stderr does not say: %s\n%s", problem, stderr)
			}
		}
	}
	// An empty value is the default, like that of the other settings.
	for _, days := range []string{"1", "3660", "+30", "030", ""} {
		startProgram(t, map[string]string{"EVENT_RETENTION_DAYS": days}, fstest.MapFS{}).stop()
	}
}

func TestEventLimitIsAWholeNumberOfEventsFrom100To1000000(t *testing.T) {
	t.Parallel()
	for _, limit := range []string{"0", "99", "1000001", "abc", "1.5", "-1"} {
		_, stderr := failToStart(t, nil, map[string]string{"EVENT_LIMIT_PER_HOUR": limit, "LOG_LEVEL": "loud"})
		for _, problem := range []string{
			`EVENT_LIMIT_PER_HOUR is "` + limit + `", want a whole number of events from 100 to 1000000`,
			`LOG_LEVEL is "loud", want debug, info, warn or error`,
		} {
			if !strings.Contains(stderr, problem) {
				t.Errorf("stderr does not say: %s\n%s", problem, stderr)
			}
		}
	}
	// An empty value is the default, like that of the other settings.
	for _, limit := range []string{"100", "1000000", "+200", ""} {
		startProgram(t, map[string]string{"EVENT_LIMIT_PER_HOUR": limit}, fstest.MapFS{}).stop()
	}
}

func TestDataDirectoryMayNotHaveWhatADriverTakesForItself(t *testing.T) {
	t.Parallel()
	for _, character := range []string{"?", "%", "#"} {
		_, stderr := failToStart(t, nil, map[string]string{
			"HTTP_ADDR": "127.0.0.1:0", "DATA_DIR": filepath.Join(t.TempDir(), character),
		})
		if !strings.Contains(stderr, "DATA_DIR is ") {
			t.Errorf("stderr does not refuse %s in DATA_DIR:\n%s", character, stderr)
		}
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

func TestOnlyANewDataDirectoryGetsPermissions(t *testing.T) {
	t.Parallel()
	missing, existing := filepath.Join(t.TempDir(), "data"), t.TempDir()
	if err := os.Chmod(existing, 0o755); err != nil { //nolint:gosec // the point is that others can read it
		t.Fatal(err)
	}
	for dir, want := range map[string]fs.FileMode{missing: 0o700, existing: 0o755} {
		startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
		info, err := os.Stat(dir)
		if err != nil {
			t.Fatal(err)
		}
		if mode := info.Mode().Perm(); mode != want {
			t.Errorf("the permissions of %s are %o, want %o", dir, mode, want)
		}
	}
}

func TestProgramDoesNotStartWhereItCannotWrite(t *testing.T) {
	t.Parallel()
	if os.Geteuid() == 0 {
		t.Fatal("root may write to read-only files: run the tests as an ordinary user")
	}
	for name, test := range map[string]struct {
		used     bool
		readOnly string // in the data directory
		cause    string
	}{
		"new directory":  {false, ".", "Permission denied"},
		"used directory": {true, ".", "attempt to write a readonly database"},
		"SQLite file":    {true, "duorabbit.sqlite", "attempt to write a readonly database"},
		"DuckDB file":    {true, "duorabbit.duckdb", "Permission denied"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			settings := map[string]string{"HTTP_ADDR": "127.0.0.1:0", "DATA_DIR": t.TempDir()}
			if test.used {
				startProgram(t, settings, fstest.MapFS{}).stop()
			}
			readOnly := filepath.Join(settings["DATA_DIR"], test.readOnly)
			if err := os.Chmod(readOnly, 0o500); err != nil { //nolint:gosec // a directory needs the x bit
				t.Fatal(err)
			}
			stdout, _ := failToStart(t, nil, settings)
			if !strings.Contains(stdout, settings["DATA_DIR"]) || !strings.Contains(stdout, test.cause) {
				t.Errorf("the log does not name %s and %q:\n%s", settings["DATA_DIR"], test.cause, stdout)
			}

			if err := os.Chmod(readOnly, 0o700); err != nil { //nolint:gosec // a directory needs the x bit
				t.Fatal(err)
			}
			startProgram(t, settings, fstest.MapFS{}) // the refusal left the data usable
		})
	}
}

func TestSecondCopyStopsAndLeavesTheFirstAlone(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	first := startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})

	// Inside one process DuckDB opens its file twice, so the second copy needs a process of its own.
	output, err := programProcess(t, dir).CombinedOutput()
	if exit, ok := errors.AsType[*exec.ExitError](err); !ok || exit.ExitCode() != 1 {
		t.Errorf("the second copy ended with %v, want the exit code 1", err)
	}
	if !strings.Contains(string(output), dir) || !strings.Contains(string(output), "Conflicting lock is held") {
		t.Errorf("the second copy does not name %s and the lock:\n%s", dir, output)
	}

	if status, _ := get(t, first.url+"/livez"); status != http.StatusOK {
		t.Errorf("GET /livez of the first copy = %d, want 200", status)
	}
	first.stop()
	startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
}

func TestProcessStopsWithCode0AndStartsAgain(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	for _, signal := range []os.Signal{os.Interrupt, syscall.SIGTERM} {
		process, _ := startProcess(t, dir)
		if err := process.Process.Signal(signal); err != nil {
			t.Fatal(err)
		}
		if err := process.Wait(); err != nil {
			t.Errorf("after %v the process ended with %v, want the exit code 0", signal, err)
		}
	}
}

func TestStopDuringTheStartIsNotAFailure(t *testing.T) {
	t.Parallel()
	ctx, stop := context.WithCancel(t.Context())
	stop()
	// A name, because the signal can interrupt only the search for its address.
	environ := map[string]string{"HTTP_ADDR": "localhost:0", "DATA_DIR": t.TempDir()}
	var log bytes.Buffer
	if err := run(ctx, "v1.2.3", nil, environ, streams{out: &log, err: io.Discard}, fstest.MapFS{}); err != nil {
		t.Errorf("run returned %v, want no error. The log:\n%s", err, log.String())
	}
}

func TestSecondCtrlCStopsTheProcessAtOnce(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	process, address := startProcess(t, dir)
	// The program waits for the rest of this request, so the first Ctrl+C alone does not end it soon.
	unfinished, err := new(net.Dialer).DialContext(t.Context(), "tcp", address)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = io.WriteString(unfinished, "GET /livez HTTP/1.1\r\n"); err != nil {
		t.Fatal(err)
	}
	get(t, "http://"+address+"/livez") // connections are accepted in turn, so the first one is too

	ended := make(chan error, 1)
	go func() { ended <- process.Wait() }()
	tooLate := time.After(3 * time.Second)
	for running := true; running; {
		// Signals that come too close together arrive as one.
		if err = process.Process.Signal(os.Interrupt); err != nil && !errors.Is(err, os.ErrProcessDone) {
			t.Fatal(err)
		}
		select {
		case err = <-ended:
			running = false
		case <-time.After(50 * time.Millisecond):
		case <-tooLate:
			t.Fatal("the process goes on after the second Ctrl+C")
		}
	}
	if process.ProcessState.String() != "signal: interrupt" {
		t.Errorf("the process ended with %v, want it interrupted", err)
	}
	if err = unfinished.Close(); err != nil {
		t.Error(err)
	}
	startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{}) // the data is still usable
}

func TestStopLetsARunningRequestFinish(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		outcome := stopDuringRequest(t, func(w http.ResponseWriter, r *http.Request, data storage) {
			time.Sleep(7999 * time.Millisecond) // net/http looks for the end only twice a second
			if err := ping(r.Context(), data); err != nil {
				t.Errorf("the request lost the databases: %v", err)
			}
			if _, err := io.WriteString(w, "the whole answer"); err != nil {
				t.Error(err)
			}
		})
		if outcome.err != nil || outcome.took > 8*time.Second {
			t.Errorf("the stop took %v and ended with %v, want no error within 8s", outcome.took, outcome.err)
		}
		if outcome.answer != "the whole answer" {
			t.Errorf("the client got %q, want the whole answer", outcome.answer)
		}
		if err := ping(t.Context(), outcome.data); err == nil {
			t.Error("the databases are still open")
		}
	})
}

func TestStopCutsOffARequestAfter8Seconds(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		outcome := stopDuringRequest(t, func(_ http.ResponseWriter, r *http.Request, data storage) {
			select {
			case <-r.Context().Done():
			case <-time.After(time.Hour): // without the limit the test fails instead of hanging
			}
			time.Sleep(500 * time.Millisecond)
			if err := ping(context.WithoutCancel(r.Context()), data); err != nil {
				t.Errorf("the request lost the databases before its end: %v", err)
			}
		})
		if !strings.HasSuffix(outcome.answer, "EOF") {
			t.Errorf("the client got %q, want a closed connection", outcome.answer)
		}
		if !errors.Is(outcome.err, context.DeadlineExceeded) || outcome.took != 8500*time.Millisecond {
			t.Errorf("the stop took %v and ended with %v, want 8.5s and the exceeded limit", outcome.took, outcome.err)
		}
		if err := ping(t.Context(), outcome.data); err == nil {
			t.Error("the databases are still open")
		}
	})
}

func TestStopDoesNotWaitForARequestThatIgnoresIt(t *testing.T) {
	t.Parallel()
	synctest.Test(t, func(t *testing.T) {
		outcome := stopDuringRequest(t, func(_ http.ResponseWriter, r *http.Request, data storage) {
			time.Sleep(time.Hour)
			if err := ping(context.WithoutCancel(r.Context()), data); err != nil {
				t.Errorf("the request lost the databases: %v", err)
			}
		})
		if outcome.err == nil || outcome.took != 9*time.Second {
			t.Errorf("the stop took %v and ended with %v, want 9s and an error", outcome.took, outcome.err)
		}
	})
}

func TestSQLiteStaysUntouchedWhenDuckDBDoesNotOpen(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "duorabbit.duckdb"), []byte("not a database"), 0o600); err != nil {
		t.Fatal(err)
	}
	failToStart(t, nil, map[string]string{"HTTP_ADDR": "127.0.0.1:0", "DATA_DIR": dir})
	if _, err := os.Stat(filepath.Join(dir, "duorabbit.sqlite")); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("the state of duorabbit.sqlite is %v, want no such file", err)
	}
}

func TestDuckDBTakesNoExtensionsFromTheNetwork(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	settings := queryRunningDuckDB(t, dir,
		"SELECT concat_ws(' ', current_setting('autoinstall_known_extensions'), current_setting('autoload_known_extensions'))")
	if settings != "false false" {
		t.Errorf("installing and loading of extensions are %q, want false false", settings)
	}
}

func TestDuckDBKeepsToTheMemoryAndThreadsItWasMeasuredWith(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	startProgram(t, map[string]string{"DATA_DIR": dir}, fstest.MapFS{})
	settings := queryRunningDuckDB(t, dir, `SELECT concat_ws(' | ',
		current_setting('memory_limit'), current_setting('threads'), current_setting('temp_directory'))`)
	// DuckDB resolves the links in the path of its file, and on macOS the temporary directory is behind one.
	resolved, err := filepath.EvalSymlinks(dir)
	if err != nil {
		t.Fatal(err)
	}
	// 512MB counts in units of 1000, and DuckDB shows units of 1024.
	if want := "488.2 MiB | 2 | " + filepath.Join(resolved, "duorabbit.duckdb.tmp"); settings != want {
		t.Errorf("the memory, the threads and the place for spilled data of DuckDB are %q, want %q", settings, want)
	}
}

// queryRunningDuckDB reads from the database of a program that runs in this process. DuckDB opens the file
// only once in a process and refuses options that differ from those of the program.
func queryRunningDuckDB(t *testing.T, dir, query string) string {
	t.Helper()
	return queryString(t, "duckdb", filepath.Join(dir, "duorabbit.duckdb")+duckdbParams, query)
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
	startLog string                // up to the line with the address
	stop     func() (later string) // waits for the end and returns the rest of the log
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
	startLog, address := readAddress(t, lines)

	// A pipe has no buffer: the program would block on its next log line if nobody read it.
	var later bytes.Buffer
	exited := make(chan error, 1)
	go func() {
		_, err := io.Copy(&later, lines)
		exited <- err
	}()
	stop := sync.OnceValue(func() string {
		cancel()
		if err := <-exited; err != nil {
			t.Errorf("run after the stop signal: %v", err)
		}
		return later.String()
	})
	t.Cleanup(func() { stop() })
	return program{url: "http://" + address, startLog: startLog, stop: stop}
}

// programProcess is the program in a process of its own: this test binary, see TestMain. It is killed
// after 10 seconds.
func programProcess(t *testing.T, dir string) *exec.Cmd {
	t.Helper()
	executable, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	ctx, kill := context.WithTimeout(t.Context(), 10*time.Second)
	t.Cleanup(kill)
	process := exec.CommandContext(ctx, executable) //nolint:gosec // it is this test binary
	process.Env = []string{runAsProgram + "=1", "HTTP_ADDR=127.0.0.1:0", "DATA_DIR=" + dir}
	return process
}

func startProcess(t *testing.T, dir string) (process *exec.Cmd, address string) {
	t.Helper()
	process = programProcess(t, dir)
	log, err := process.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err = process.Start(); err != nil {
		t.Fatal(err)
	}
	_, address = readAddress(t, bufio.NewReader(log))
	return process, address
}

func readAddress(t *testing.T, log *bufio.Reader) (startLog, address string) {
	t.Helper()
	listening := regexp.MustCompile(`INFO.+listening.+(127\.0\.0\.1:\d+)`)
	for {
		line, err := log.ReadString('\n')
		startLog += line
		if err != nil {
			t.Fatalf("the log ended before the address: %v\n%s", err, startLog)
		}
		if found := listening.FindStringSubmatch(line); found != nil {
			return startLog, found[1]
		}
	}
}

type stopOutcome struct {
	answer string // what the client received, or its error
	took   time.Duration
	err    error
	data   storage
}

// stopDuringRequest stops the server while it is busy with a request to a test route. Call it inside
// synctest.Test: the time there is fake and jumps ahead when everyone waits.
func stopDuringRequest(t *testing.T, route func(http.ResponseWriter, *http.Request, storage)) stopOutcome {
	t.Helper()
	data, err := openStorage(t.Context(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	ended := make(chan struct{})
	s := serveInMemory(t, data, io.Discard, func(w http.ResponseWriter, r *http.Request) {
		defer close(ended)
		route(w, r, data)
	}, defaultRetention, defaultEventLimit)
	t.Cleanup(func() { // whatever still runs or is open at the end of synctest.Test is a panic
		<-ended
		if closeErr := data.close(); closeErr != nil {
			t.Error(closeErr)
		}
	})
	const url = "http://duorabbit/test"
	answered := make(chan string)
	go func() {
		_, answer, requestErr := fetch(t.Context(), s.client, url)
		if requestErr != nil {
			answer = requestErr.Error()
		}
		answered <- answer
	}()
	synctest.Wait() // until the route is busy

	signaled := time.Now() //nolint:forbidigo // the test is about the time of the stop
	s.stop()
	synctest.Wait() // until the server waits for the route
	if _, _, err = fetch(t.Context(), s.client, url); err == nil {
		t.Error("the server took a new request after the stop signal")
	}
	answer, err := <-answered, <-s.stopped
	took := time.Since(signaled) //nolint:forbidigo // the test is about the time of the stop
	return stopOutcome{answer: answer, took: took, err: err, data: data}
}

// defaultRetention is the default of EVENT_RETENTION_DAYS.
const defaultRetention = 730

// defaultEventLimit is the default of EVENT_LIMIT_PER_HOUR.
const defaultEventLimit = 10_000

// startInMemory runs the server with its real routes and returns what call is for the real network. Call it
// inside synctest.Test, for a test in which days pass.
func startInMemory(t *testing.T, retentionDays, eventLimit int) (
	request func(method, path, body string, header http.Header) reply,
) {
	t.Helper()
	request, _ = startWithStorage(t, io.Discard, retentionDays, eventLimit)
	return request
}

// startWithStorage is startInMemory for a test that also needs the databases or the log.
func startWithStorage(t *testing.T, log io.Writer, retentionDays, eventLimit int) (
	request func(method, path, body string, header http.Header) reply, data storage,
) {
	t.Helper()
	data, err := openStorage(t.Context(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	s := serveInMemory(t, data, log, http.NotFound, retentionDays, eventLimit)
	t.Cleanup(func() {
		s.stop()
		if err := <-s.stopped; err != nil {
			t.Error(err)
		}
	})
	// Every hour the server erases what is due. A request at the same moment would wait for that and
	// move the time by some milliseconds. This way the test is always a nanosecond behind.
	time.Sleep(time.Nanosecond)
	return func(method, path, body string, header http.Header) reply {
		t.Helper()
		return callWith(t, s.client, method, "http://duorabbit"+path, body, header)
	}, data
}

type memoryServer struct {
	listener memoryListener
	client   *http.Client
	stop     context.CancelFunc
	stopped  <-chan error
}

// serveInMemory is startWithTestRoute in memory. Call it inside synctest.Test.
func serveInMemory(
	t *testing.T, data storage, log io.Writer, route http.HandlerFunc, retentionDays, eventLimit int,
) memoryServer {
	t.Helper()
	listener := memoryListener{conns: make(chan net.Conn), closed: make(chan struct{})}
	client := &http.Client{Transport: &http.Transport{DialContext: listener.dial, DisableKeepAlives: true}}
	stop, stopped := startWithTestRoute(
		t, listener, slog.New(slog.NewTextHandler(log, nil)), data, route, retentionDays, eventLimit)
	return memoryServer{listener: listener, client: client, stop: stop, stopped: stopped}
}

// startWithTestRoute runs the HTTP server with one more route, /test, because no real one is slow or fails. The
// tests of what the start and the stop do with the databases need only the server too, such as a stop during an erase.
func startWithTestRoute(
	t *testing.T, listener net.Listener, logger *slog.Logger, data storage, route http.HandlerFunc,
	retentionDays, eventLimit int,
) (stop context.CancelFunc, stopped <-chan error) {
	t.Helper()
	trustedProxies, err := parseProxies(defaultProxies)
	if err != nil {
		t.Fatal(err)
	}
	projects := project.New(data.sqlite)
	events := event.New(data.duckdb, data.sqlite, projects, retentionDays, eventLimit, logger)
	router, err := server.NewRouter("v1.2.3", trustedProxies, account.New(data.sqlite), projects, events,
		fstest.MapFS{}, slog.New(slog.DiscardHandler))
	if err != nil {
		t.Fatal(err)
	}
	router.HandleFunc("/test", route)
	ctx, stop := context.WithCancel(t.Context())
	exited := make(chan error, 1)
	go func() { exited <- serve(ctx, listener, router, data, events, logger) }()
	return stop, exited
}

// memoryListener takes connections in memory, because the fake time of synctest stands still while
// anything waits for the real network.
type memoryListener struct {
	conns  chan net.Conn
	closed chan struct{}
}

func (l memoryListener) dial(context.Context, string, string) (net.Conn, error) {
	client, accepted := net.Pipe()
	select {
	case l.conns <- fromLoopback{accepted}:
		return client, nil
	case <-l.closed:
		return nil, net.ErrClosed
	}
}

func (l memoryListener) Accept() (net.Conn, error) {
	select {
	case conn := <-l.conns:
		return conn, nil
	case <-l.closed:
		return nil, net.ErrClosed
	}
}

func (l memoryListener) Close() error {
	select {
	case <-l.closed: // by the test, because the server closes it only once
		return net.ErrClosed
	default:
		close(l.closed)
		return nil
	}
}

func (l memoryListener) Addr() net.Addr { return &net.TCPAddr{} }

// fromLoopback comes from where a test connects on the real network, and not from "pipe".
type fromLoopback struct{ net.Conn }

func (fromLoopback) RemoteAddr() net.Addr { return &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)} }

// ping fails if a database is closed.
func ping(ctx context.Context, data storage) error {
	return errors.Join(data.duckdb.PingContext(ctx), data.sqlite.PingContext(ctx))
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
	client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
	status, body, err := fetch(t.Context(), client, url)
	if err != nil {
		t.Fatal(err)
	}
	return status, body
}

func fetch(ctx context.Context, client *http.Client, url string) (status int, body string, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, http.NoBody)
	if err != nil {
		return 0, "", fmt.Errorf("make a request: %w", err)
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, "", fmt.Errorf("send the request: %w", err)
	}
	content, err := io.ReadAll(resp.Body)
	return resp.StatusCode, string(content), errors.Join(err, resp.Body.Close())
}
