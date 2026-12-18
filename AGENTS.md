# AGENTS.md

Instructions for AI coding agents and humans working in this repository.

## Project

duorabbit is open-source anonymous web analytics in early development: it does not collect anything
yet. One Go binary serves the dashboard and keeps its data in SQLite and DuckDB inside the process,
so a server runs one container with one volume.

## Stack

- Backend: Go with the router of the standard library, `log/slog`, `caarlos0/env`, SQLite through
  `modernc.org/sqlite` and DuckDB through `duckdb-go`. DuckDB uses cgo, so building and
  testing need a C compiler.
- Frontend: Nuxt 4 as a single-page app, Vue 3 and TypeScript 6. Bun installs the packages and runs
  them; Node.js is not needed.
- `backend/go.mod` and `packageManager` in `package.json` set the versions of Go and Bun. The
  `Dockerfile` repeats them with a digest: change the version, the tag and the digest together.

## Layout

```
backend/                the Go module
  cmd/duorabbit/        the program: reads settings, opens the storage, runs the server
  internal/server/      the HTTP layer: the routes
  internal/ui/          embeds dist/, where the frontend build puts the dashboard
frontend/               the dashboard, a workspace of the root package.json
eslint.config.mts       the lint rules for all TypeScript and Vue, also outside frontend/
```

- `.dockerignore` lists what the image build may read. Add every new input of the build there.
- The user documentation lives in `duorabbit/website`.

## Commands

- `make run` starts the server on 127.0.0.1:8090 with its data in `data/`. It serves the dashboard of
  the last `make build`.
- `bun run dev` starts the development server of the dashboard. It empties the built dashboard: run
  `make build` again before you look at the page through the Go server.
- `make build` builds the dashboard and then the binary, `bin/duorabbit`.
- `make fmt` fixes the formatting: gofumpt and goimports for Go, Oxfmt for the rest.
- `make check` runs every check and leaves tracked files alone. CI runs exactly this command. It needs
  neither Docker nor a built dashboard.

Commands that need JavaScript packages install them from `bun.lock` themselves, and the tools for Go
run through `go run` at the version in the `Makefile`.

## Code

- Work is finished when `make check` is green.
- `run` in `backend/cmd/duorabbit` gets everything it depends on from outside: the stop signal,
  arguments, environment, output and the files of the dashboard. There is no global state, and only
  this package reads the environment.
- Wrap an error with what was being done: `open <file>: <cause>`. Return it up to `run`, which
  reports it once.
- Add a package, an option or an interface together with the first code that needs it.
- A comment tells why: a reason or a trap that the code cannot show.
- An exception from a linter covers one line and names the rule and the reason:
  `//nolint:rule // reason` in Go, `// eslint-disable-next-line rule -- reason` in TypeScript.

## Tests

- Test what is visible from outside: an HTTP answer, an exit, a line of the log. A test should survive
  a change of the internal structure.
- Go tests start the whole program through `run`, with their own environment, data directory and
  dashboard files, and talk to it over real HTTP. They do not need a built dashboard.
- The databases in tests are real, in a temporary directory.
- Tests use the standard `testing` package alone.
- A bug fix starts with a test that shows the bug.

## Logs

The product promises anonymity, and the logs keep that promise at every level, `debug` included. A log
line never holds an IP address, `User-Agent`, `Referer`, the path or parameters of a request, its
headers, cookies or body. Log the pattern of the route instead of the path. The text of an error or a
panic can quote a request too, so check it before you log it.

## Language and commits

- Code, comments, commit messages and documentation are in English.
- A commit message starts with an imperative verb: `Add the event endpoint`.
- Commits and pull requests carry no AI attribution: no `Co-authored-by` trailer for an AI, no
  "Generated with" line.
