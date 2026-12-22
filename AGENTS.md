# AGENTS.md

Instructions for AI coding agents and humans working in this repository.

## Project

duoRabbit is open-source, privacy-first, cookieless web analytics in early development: it counts the
views of pages and the visitors of each day, but the dashboard does not show them yet. One Go binary
serves the dashboard and the tracker, the script that sites embed, and keeps its data in SQLite and
DuckDB inside the process, so a server runs one container with one volume.

The licence is AGPL-3.0, except for the tracker: `packages/tracker` is MIT with a `LICENSE` of its own.

## Stack

- Backend: Go with the router of the standard library, `log/slog`, `caarlos0/env`, SQLite through
  `modernc.org/sqlite`, its migrations with `goose`, its queries with `sqlc`, which makes Go functions
  from SQL, DuckDB through `duckdb-go`, Argon2id for the passwords from `golang.org/x/crypto`, and
  `zxcvbn-go` for their strength. DuckDB uses cgo, so building and testing need a C and C++ compiler.
- Contract between the two: OpenAPI 3.0. `oapi-codegen` makes the strict server code for Go from it,
  `openapi-typescript` the types for the `openapi-fetch` client of the dashboard.
- Frontend: Nuxt 4 as a single-page app, Vue 3 and TypeScript 6. Bun installs the packages and runs
  them; Node.js is not needed.
- Tracker: TypeScript that `bun build` turns into one minified classic script.
- End-to-end tests: Playwright with Chromium, from the root `package.json`.
- `backend/go.mod` and `packageManager` in `package.json` set the versions of Go and Bun. The
  `Dockerfile` repeats them with a digest: change the version, the tag and the digest together.

## Layout

```
api/openapi.yaml        the contract: every address under /api/
backend/                the Go module
  cmd/duorabbit/        the program: reads settings, opens the storage, runs the server, writes the events
                        and every hour erases what is due
  internal/server/      the HTTP layer: the routes, the request log and what happens after a panic
    contract/           the Go code generated from the contract
  internal/account/     users, passwords and sessions: their rules and their rows in SQLite
    queries/            the SQL for those rows and the Go code generated from it
  internal/project/     projects, the places that events go to: their rules and their rows in SQLite
    queries/            the SQL for those rows and the Go code generated from it
  internal/event/       views of pages that sites send: their rules, their buffer, their rows in DuckDB, the
                        daily salts of their visitors and tracking_history in SQLite, and the counts by day
    queries/            the SQL for salts and tracking_history and the Go code generated from it
  internal/errtype/     the names of the types inside an error, for a log that must not get its text
  internal/limit/       how often something may happen to a key, counted in memory
  internal/migrations/  the schema of SQLite: numbered SQL files, and the functions that apply both schemas
    duckdb/             the schema of DuckDB, numbered on its own, out of reach of sqlc
  internal/ui/          embeds dist/, where the builds put the dashboard and the tracker
frontend/               the dashboard, a workspace of the root package.json
  app/contract.gen.ts   the TypeScript types generated from the contract
packages/tracker/       the script at /script.js, also a workspace
tests/                  general end-to-end tests for any running server
isolated/               first setup, the tracker and real writes on a disposable server
frontend/test/          message tests with a test catalog
tools/                  a Go module for each tool that the Makefile runs, with its version
playwright.config.ts    starts bin/duorabbit for them, or takes the address of another server
eslint.config.mts       the lint rules for all TypeScript and Vue, also outside frontend/
```

- `.dockerignore` lists what the image build may read. Add every new input of the build there.
- The user documentation lives in `duorabbit/website`.

## Commands

- `make run` starts the server on 127.0.0.1:8090 with its data in `data/`. It serves the dashboard and
  the tracker of the last `make build`. Create the owner account there before making the server
  reachable over the network. Whoever completes setup first owns the server.
- `bun run dev` starts the development server of the dashboard. It passes `/api` on to the server of
  `make run` on 127.0.0.1:8090. It empties the built dashboard: run `make build` again before you look
  at the page through the Go server.
- `make generate` writes the Go code and the TypeScript types from `api/openapi.yaml`, and the Go code from
  the SQL that `backend/sqlc.yaml` lists. Commit them together with their source: `make check` stops when
  they do not match.
- `make build` builds the dashboard, the tracker and then the binary, `bin/duorabbit`, with the version
  from `git describe`. A binary that was given no version calls itself `dev`.
- `make fmt` fixes the formatting: gofumpt and goimports for Go, Oxfmt for the rest. It leaves the
  generated code alone.
- `make check` runs every check and leaves tracked files alone. CI runs exactly this command. It needs
  neither Docker nor a built dashboard.
- `make e2e` builds the binary, installs Chromium and runs the end-to-end tests. The binary gets a free
  port and a temporary data directory, so a running `make run` is not in the way. On Linux Chromium
  needs system libraries: the `README.md` has the command.
- `SERVER_ADDR=127.0.0.1:8090 bun --bun playwright test` runs only the general suite against a server that is
  already there and starts nothing; `make e2e` has to run once before it, for the packages and Chromium.
  CI does this with the container of `compose.yaml`.
- `VERSION=$(git describe --tags --always --dirty) docker compose up --build` runs the container with
  the version of the checkout. Check it with `GET /api/version`. Without `VERSION` the API returns `dev`.

Commands that need JavaScript packages install them from `bun.lock` themselves, and the tools for Go
run through `go tool` at the version in `tools/<tool>/go.mod`.

## CI and dependencies

- `check` runs for every pull request and for `main`. Once a week and by hand it also runs
  `bun audit --audit-level=high`, because Dependabot makes no security updates for Bun.
- `image` is started by hand for a branch. It builds the image on amd64 and arm64, starts both and only
  then publishes them to `ghcr.io/duorabbit/duorabbit` as `sha-` with the first 7 characters of the
  commit, and as `edge` from `main`.
- Its input `release` makes a release, numbered by `.github/release-version.sh` from the git tags. `alpha`
  publishes the commit as the next `0.1.0-alpha.N` and `alpha`, for a test server. `stable` builds the commit of
  the newest alpha again, once it is in `main`, and publishes it as `0.1.0` and `latest`. The run sets the git tag,
  `v0.1.0-alpha.N` or `v0.1.0`, only after the images are out: do not set these tags by hand.
- Dependabot proposes updates once a week. Its pull request for the image of Go or Bun changes only the
  `Dockerfile`, so `make check` fails there and names the other place: change that one in the same pull
  request.
- Dependabot does not notice a new major version of a Go module, because its path changes: look for those
  by hand.
- `duckdb-go` always comes alone. `2.20001.0` there means DuckDB 2.0.1, and a new DuckDB can write a file
  that the one before does not open.
- `modernc.org/sqlite` needs exactly the version of `modernc.org/libc` in its own `go.mod`, and `goose` asks
  for a newer one, so `backend/go.mod` has an `exclude`. It names a single version: after an update of either
  `make check` can stop at another one and tells what to change.
- For a vulnerable package: update it; if another package holds it back, put it into `overrides` in
  `package.json`; if there is no fix, or the flaw cannot reach us, add `--ignore=<advisory>` to the audit
  with the reason next to it.
- `tar` is in `overrides` because `@mapbox/node-pre-gyp`, which comes with Nuxt, asks for version 7, and
  that has known vulnerabilities. Remove it when Nuxt no longer brings version 7.

## Code

- Work is finished when `make check` is green.
- `run` in `backend/cmd/duorabbit` gets everything it depends on from outside: the stop signal,
  arguments, environment, output, the version and the files of the dashboard and the tracker. There is
  no global state, and only this package reads the environment.
- Every setting is an environment variable in `backend/cmd/duorabbit/config.go`, checked there, and has a
  row in the table of `README.md`. A bad value stops the start: the message names the variable and the
  allowed values, for all bad ones at once.
- The start brings SQLite and DuckDB up to the newest migration, and tests get the schema from there too. To
  change it, add a file with the next number to `backend/internal/migrations`, or to its `duckdb/` for DuckDB.
  Never edit one that is in `main`: the databases that have it do not run it again. There is no way back, and
  a program does not start on a database that is newer than its migrations.
- The queries of SQLite are in files such as `backend/internal/account/queries/queries.sql`. After a change
  there or in a migration run `make generate`. `sqlc` does not find every mistake, for example a wrong column
  after `ON CONFLICT`, so a test has to run each query. In a transaction use only the queries of `WithTx`.
  With `RETURNING *` next to a computed column it even generates code that reads the columns in the wrong
  order: list them there.
- The queries of DuckDB are written by hand, because `sqlc` does not support it. A test runs each of them.
- Count the different values of a whole period, without `GROUP BY`, in a subquery with `DISTINCT` and not with
  `count(DISTINCT …)`: that one does not spill to disk, and it ran out of memory on 100 million events, where the
  subquery took a second.
- Change the API in `api/openapi.yaml` first, then run `make generate`: the compilers show the code
  that does not fit any more. An error is a body with the single field `code`, and every code is in the
  contract.
- An operation is closed until it is opened: without a session it answers 401. `needsNoSession` in
  `backend/internal/server` lists the open ones. `security: []` in the contract only tells the reader
  about it: the generated code does not have it.
- `POST /api/event` is the operation that pages of other sites call. It needs no session,
  `http.CrossOriginProtection` lets it pass, and its body is JSON whatever `Content-Type` says. `openToSites`
  gives every answer to it `Access-Control-Allow-Origin: *`, those of `readBody` too, so that the owner of a site
  sees why one is refused. Only a 500 loses it with the other headers.
- The client of a request is the address of its connection. When that is in `TRUSTED_PROXIES`, `identifyClients` in
  `backend/internal/server` reads `X-Forwarded-For` from the right and takes the first address that is not a trusted
  proxy: what is further left the client could have written itself. An entry that is not an address stops it at the
  last address it checked. Other headers, such as `Forwarded` or `X-Real-IP`, are not read. The address, whether
  it is still that of a trusted proxy, and `User-Agent` reach an operation in the context of its request.
- The body of a request is read before its session is checked, up to 64 KiB. The upload of a picture is the
  exception: the session comes first and then up to 1 MiB, because otherwise anyone could make the server
  hold a megabyte for each request. `readBody` in `backend/internal/server` sets both limits.
- `operationError` in `backend/internal/server` is the one place that gives an expected error of an
  operation its status and code.
- An erase is a `DELETE` and nothing more, also the one of the retention: no `CHECKPOINT`, `VACUUM` or copy.
  `secure_delete` in the address of the database wipes most of what it deletes, but copies can stay in the file and
  in the journal next to it, `-wal`. Do not promise that what is erased has left the disk: that takes a `VACUUM`,
  which writes the whole file anew while other writes wait, and an empty journal. What DuckDB leaves of erased
  events in its file and its journal nobody has checked.
- An erase of a project takes its row in SQLite first and then its events in DuckDB, with the context of the request.
  In the other order a project restored at that moment would be left without its events. When DuckDB fails, the
  answer is still 204, because the project is gone, and the log gets one line: the hourly cleanup erases the events.
- At its start and then every hour `serve` in `backend/cmd/duorabbit` cleans up in steps, and each runs whatever
  happened to the one before. A failure is one line in the log, and the next hour tries again.
  1. It erases the projects whose 7 days are over. A stop does not cancel this `DELETE` and waits for it, at most
     the 5 seconds that it waits for a lock: the driver can report one as canceled after it has committed it, and
     then the log would not tell that projects are gone.
  2. It erases the events of the projects that SQLite does not have, also those that the buffer wrote after an
     erase. The projects that wait for their erase are on the list and keep their events. Only events from before
     the list was read go: a project created meanwhile keeps its first ones. A stop cancels this step, because on a
     small server a scan of all events can outlast the wait of the container, and the last write of the buffer would
     die with it. The log gets the count of erased events when it is not zero.
  3. It erases the events that came before the retention of their project: the start of the day that is
     `EVENT_RETENTION_DAYS` before today in its current zone, by the same rule as the days of the statistics. The
     projects that wait for their erase are on the list too. Before the first retention `DELETE`, it checks for an expired
     event in DuckDB. If there is none, it skips that project this time. Otherwise it records the project ID in
     SQLite's `tracking_history` so the project remembers receiving views after its last event expires. Once the
     ID is there, cleanup goes straight to the `DELETE` with constants so DuckDB skips blocks of later events.
     If the zone, the check, the record or the `DELETE` fails, the others go on and the step logs one failure.
     A stop cancels this step, like the one before. The log gets
     the count of erased events when it is not zero.
  4. It deletes the salts whose end has passed, so that none outlives the next hour after midnight in the zone of its
     project. A stop cancels this step.
  5. It forgets the full buckets of both limits of events and the old `id` of events, so that without new events a
     hash of an address or of an `id` goes within about an hour too, and logs one line with how many events were over
     each limit since the last such line, when there were any. The stop logs it once more after the last write of the
     buffer and the end of the cleanup: the requests that run after the signal count too.
- The events wait in a buffer, which goes to DuckDB through its `Appender` a second after its first event or at
  once when it has 500. Write it with a context that is never canceled: a canceled one can leave the connection of
  an `Appender` broken.
- A project takes 300 events from one address at once and then one a second, and from all addresses
  `EVENT_LIMIT_PER_HOUR` events at once and as many again over each hour, evenly. An address in IPv6 is its /64, as in
  the hash of a visitor, and `User-Agent` does not matter. `Accept` in `backend/internal/event` checks the project, the
  domain, the room in the buffer, the bot, the limit of the address, the limit of the project, and then come the salt,
  the duplicate and the buffer: what is refused earlier does not use up what comes later. An event over a limit gets
  202, like a bot, and is dropped.
- An event that finds the buffer full gets 503 with `events_overloaded`. The check comes before the bot and the limits,
  so that the answer tells nothing about them and a refusal uses up no limit. Another event can take the last place
  after it, so the room is checked again under the lock that adds the event. Only one refused there has used up its
  place in both limits.
- An event can have an `id`, random for each view. One whose project and `id` the server took in the last 10 minutes is
  a duplicate: it gets 202 and does not count, but uses up its place in both limits. The `id` is remembered last, under
  the lock that adds the event and after the room is checked. Otherwise an event that got 500 or 503, or was over a
  limit, would be a duplicate when it is sent again, and the view would be lost. The memory is a third
  `limit.Limiter`, with one token that comes back in 10 minutes, and the `id` is not in DuckDB: after a restart, or when
  there is no room for a new key, a view that is sent again counts twice.
- The tracker sends a view up to 4 times, with the same body and so the same `id`: again 3, 10 and 30 seconds after
  the attempt before it failed, when `fetch` fails or the status is 500 or above. Any other answer is final. It has no
  rules for single statuses, because our 500 and the error page of a proxy have no CORS header and look like a failed
  request. On `pagehide` each view that waits makes its next attempt at once. No attempt starts more than 5 minutes
  after the view: the 10 minutes in which the server knows the `id` must be longer. What waits is only in the memory
  of the page, never in the storage of the browser.
- The limit of an address does not hold when the client is in `TRUSTED_PROXIES`, with `X-Forwarded-For` or without it:
  it is a proxy then, and all visitors can be behind it. The limit of the project holds.
- Every limit in memory on how often something may happen to a key goes through `backend/internal/limit`. It keeps a
  hash of the key with a random seed of the process, and not the key. After a restart nothing is used up. It remembers
  up to 100 000 keys and forgets the unused ones at most once a minute, and when `Sweep` is called. A new
  key that finds no room is not limited.
- An event whose row the `Appender` refuses is dropped, and the rest of its batch is written. A batch that DuckDB
  does not take stays in the buffer and is tried again a second later, also when 500 events wait. The buffer holds
  10 000 events, together with the batch that is being written. Each failed write is one line in the log with the
  counts of the refused, discarded and waiting events: `refused` are those whose row DuckDB did not take, and
  `discarded` those that got 503 since the last such line. When the last write loses events, `count` in its line has
  only events that the server took, and `discarded` the refusals. When it loses none but there were refusals, the log
  gets the ordinary line of a failed write.
- A request handler ends soon after the context of its request is done. A stop gives the running requests
  8 seconds, cuts the rest off, writes the buffer of events the last time and waits one more second for their
  handlers before it closes the databases. If a handler is still running then, the program ends without closing
  them, and an event that it adds is lost.
- Wrap an error with what was being done: `open <file>: <cause>`. Return it up to `run`, which
  reports it once.
- Add a package, an option or an interface together with the first code that needs it.
- A comment tells why: a reason or a trap that the code cannot show.
- An exception from a linter covers one line and names the rule and the reason:
  `//nolint:rule // reason` in Go, `// eslint-disable-next-line rule -- reason` in TypeScript.

## Dashboard API

- Pages import from each module's `index.ts`. Keep requests, keys and form logic inside their module.
  Components call composables and display translated messages. They never interpret HTTP statuses or
  build query keys.
- Add a typed operation to the module's `requests.ts`. Pass the cancellation signal to the shared
  client in `shared/api.ts` and the attempt signal to the HTTP call. Check the status and required
  response fields before returning data. Never display raw server errors.
- Use the module's key factory for reads and targeted invalidation. Include all normalized parameters
  that affect the result. Set freshness and retention in the composable. Only safe reads opt into
  `safeRead`. Never retry or queue writes automatically. Check an uncertain creation with a fresh read.
- Use mutations for ordinary writes. Call requests directly from composables handling credentials
  so passwords and tokens stay out of the cache, keys, URLs, logs and errors.
- `make check` exercises the ESLint import rules with Vue examples in `tools/api-imports.mjs`.

## Tests

- Test what is visible from outside: an HTTP answer, an exit, a line of the log. A test should survive
  a change of the internal structure.
- `tests/` covers what a browser or an HTTP client sees. These tests know the address of the server and
  nothing else about it: the same ones run against the binary and the container. They leave no trace
  there, because the address can be the one of a server in use. Intercept writes before they leave
  the browser, even when testing against the container.
- `make e2e` and CI also run `frontend/test/` and `isolated/` separately. Only `isolated/` may create
  an owner, change sessions, save projects or send events to a real server. Each test starts its own
  binary on a free loopback port, takes the address from its output and removes its temporary data after
  shutdown. Never take the address for writes from `SERVER_ADDR`.
- The tracker sends events only in the tests of `isolated/`. They turn `navigator.webdriver` off and set a
  `userAgent` without `HeadlessChrome`: the tracker is silent in an automated browser, and the server does
  not count a headless one. The clock of the page is moved, so that no test waits for the next attempt.
- Playwright does not show a request that a page sends during `pagehide`, neither in `page.route` nor in
  `page.on('request')`. The tests of leaving a page count the views on a Node.js server of their own, which passes them
  on to duoRabbit. It serves `/script.js` too, because the tracker sends the views to where it came from.
- Go tests cover the rest: the API with a fresh database for each test, because the first setup works only
  once, and also settings, storage, logs, the stop. They start the whole program through
  `run`, with their own environment, data directory and dashboard files, and talk to it over real HTTP.
  They do not need a built dashboard.
- One exception is `startWithTestRoute`: the HTTP server with one more route, for a request that is
  slower than any real route or that fails. The tests of what the start and the stop do with the databases need
  only the server too, such as a stop during an erase. `serveInMemory` is the same for fake time, and
  `serveTestRoute` on the real network, with the log. `startInMemory` gives the real routes to a test that needs
  fake time, such as 30 days without a request, and `startWithStorage` also the databases and the log. What a real
  route can show in real time is tested through `run`. A connection in memory comes from `127.0.0.1`, like that of a
  test on the real network, so `X-Forwarded-For` names the client in both.
- Another is the tests inside `backend/internal/account`, only for what no answer shows: the
  format of a hash, the queue for hashing and scoring, how a token is stored, the long lists of addresses and
  passwords, which setups, logins and password changes cost a hash or a score, a password that changes during a
  login or another change, the removal of ended sessions and of ended counters of attempts.
- The tests of `backend/internal/limit` are one more, only for what happens when there is no room for a new key and
  for `Sweep`. So is the one inside `backend/internal/event`, for the cleanup that forgets the old `id` of events: only
  the room that it makes shows it, and using that up over HTTP takes a minute.
- The last one is the two tests of `openSQLite` with tables of their own: what its parameters promise to every
  transaction and connection.
- A test of an exit code or a signal starts the program as a process of its own, with `startProcess` or,
  if the program must refuse to start, with `programProcess`.
- The databases in tests are real, in a temporary directory.
- A test of the statistics of today reads those of yesterday and today together: in UTC the day can change during
  the test.
- Run the Go tests as an ordinary user: root may write to read-only files, so a test of them fails on
  purpose.
- Go tests use the standard `testing` package alone.
- A bug fix starts with a test that shows the bug.

## Logs

The product promises privacy-first, cookieless analytics, and the logs keep that promise at every level,
`debug` included. A log line never holds the IP address of a client, the email address of a user, the name,
description, domains or identifier of a project, `User-Agent`, `Referer`, the path or parameters of a
request, its headers, cookies or body, the `id` of an event or its hash, the hash of a visitor or a salt.
Nor does it tell how many duplicates came. Log the pattern of the route instead of the path. The text of an
error or a panic can quote a request too, so check it before you log it.

- `server.Supervise` writes the line of each request: method, route, status, duration. A method that HTTP
  does not know is `OTHER`. `unmatched` is an address that the router does not match and every `CONNECT`.
  `aborted` marks an answer that was cut off.
- The line of `POST /api/event` with a status below 500 is at the level `debug`, like that of `/livez` with 200:
  every view of a site sends one, a refused one too when a stranger has copied the script, and the owner of the
  site sees the reason in the browser. So is the line with 503: while DuckDB takes no events every view gets one, and
  the failed writes have lines of their own.
- An expected error of an operation has a status and a code of its own and leaves only the line of the
  request. An unexpected one, and a panic in any handler, give the client a 500 with `internal_error` and
  the log the types of the error and the stack, never the text. Only the text of a panic from Go itself is
  there, without its numbers. If the answer has already begun, the connection breaks, so that the client
  does not take a part for the whole.
- The text of an error of DuckDB never goes to the log, because it can quote a row of events. A failed write of
  events logs the types that `errtype.Of` names instead.
- Do not log `debug.Stack()`: it prints the arguments of the calls, and an IP address is readable there.
- `panic(http.ErrAbortHandler)` ends a request whose client is gone. It is not logged as a failure.

## Language and commits

- Code, comments, commit messages and documentation are in English.
- The product is duoRabbit in text and on screen. Addresses, paths, packages, the binary, its files and
  the image stay `duorabbit`.
- A commit message starts with an imperative verb: `Add the event endpoint`.
- Commits and pull requests carry no AI attribution: no `Co-authored-by` trailer for an AI, no
  "Generated with" line.
