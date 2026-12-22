# duoRabbit

duoRabbit is open-source, privacy-first, cookieless web analytics that you run on your own server.

**It is in early development.** It counts the views of pages and the visitors of each day, and its API
returns them, but the dashboard does not show them yet. The dashboard lets you create the owner account,
sign in and manage a list of projects.

On Windows, run every command below in WSL.

## Run it in a container

You need Git, Docker with Compose and a server with at least 1 GB of memory.

```sh
git clone https://github.com/duorabbit/duorabbit.git
cd duorabbit
VERSION=$(git describe --tags --always --dirty) docker compose up --build
```

Open http://127.0.0.1:8090 and [create your account](#create-your-account) before giving anyone else
access. To check the build version, open http://127.0.0.1:8090/api/version.

- Only your own machine can reach that address.
- The data is in a Docker volume. `docker compose down` removes the container and keeps the volume.
- To back it up, stop the container and copy the whole volume: each database belongs with the journal next
  to it, and a copy of a running server can miss what it has not written yet.

  ```sh
  docker compose stop
  docker run --rm -v duorabbit_data:/data -v "$PWD":/backup alpine tar czf /backup/duorabbit.tgz -C /data .
  docker compose start
  ```

- To update, run `git pull` and then the last command again. Without `--build` the old version starts,
  and without `VERSION` the API returns `dev`.

## Create your account

Whoever completes setup first owns the server. Keep it on the loopback address until you finish.
Enter your email address and password in the dashboard and choose **Create account**. You are signed
in automatically. Choose **New project** now or sign in again later.

- Use 8 to 128 characters from ASCII letters, digits, spaces and punctuation.
- A password that is easy to guess is refused, for example one made of your address. A few
  unrelated words are enough, without digits or capital letters.
- Keep the password safe: there is no way to recover it yet.
- A server in a network needs HTTPS, for example from a proxy in front of it. Without HTTPS the password
  travels in the open, and a browser does not keep you signed in.

## Count the views of a site

Put this line into every page of the site, with the address of your server and the identifier of the
project. The identifier is the `id` that `/api/projects` on your server shows while you are signed in.

```html
<script
  defer
  src="https://stats.example.com/script.js"
  data-project="k3v5x2mq7tbz"
  referrerpolicy="no-referrer"
></script>
```

- The script sends a view when a page loads and when a single-page application changes the path. Another
  `#…` or other parameters on the same path are not a new view.
- Put the line on a page once: two copies count every view twice.
- To see that views arrive, open the network tab of the browser's developer tools on the site and find
  `event`. `202` means that the server took the view, `403` with `domain_not_allowed` that the page is not
  on a domain of the project, and `404` with `project_not_found` that the identifier is wrong. A bot, a
  view over the [limits](#settings) and a second copy of a view with the same `id` get `202` too, but do not
  count. `503` with `events_overloaded` means that the server has no room for the view, because DuckDB does
  not take events or takes them too slowly: the log of the server tells more.
- To leave your own visits out, run `localStorage.duorabbit_ignore = 'true'` in the browser console on
  the site. Automated browsers and page testers such as Lighthouse, also behind PageSpeed Insights, are
  not counted either.
- `GET /api/projects/{id}/stats?from=2026-12-01&to=2026-12-20` returns the views and visitors of each
  day, in the time zone of the project.

After `202` the view waits in the memory of the server and reaches the database within about a second. A
server that is stopped writes what waits, but one that is killed loses it: usually up to a second of views,
and up to 10,000 of them while DuckDB does not take events. A view that DuckDB refuses for good is lost after
its `202` too, and the log counts it as `refused`.

When the answer is `500` or above or does not come, the script sends the view again up to three times: 3, 10
and 30 seconds after the attempt before it failed, but never more than 5 minutes after the view. When the
visitor leaves the page, a view that waits for its next attempt is sent at once. What waits is only in the
memory of the page, so a page that is closed without a network loses its view.

All attempts carry the same random `id`, and within 10 minutes the server counts such copies once. A program
that sends views itself can do the same. A view can still count twice when the server restarted in between,
when the copy comes later, or when the server takes more than 100,000 views with an `id` in 10 minutes: it
remembers no more of them.

## What it collects

The script sets no cookies and keeps nothing in the browser. For each view the server keeps its time, the
host and path of the page, the host and path of the referring site, the five `utm_` parameters, the name
of the browser and of the operating system, and the type of device. It does not keep the other parameters
of the address, the IP address or the User-Agent.

Each view has a random `id`, which tells a second copy of it from a new view. It marks the view and not the
visitor, and it goes neither to the database nor to the log. The server keeps only a hash of it in memory, for
about 10 minutes, or for a little over an hour when no other views with an `id` come.

A visitor is a hash of the site, the IP address and the User-Agent with a random salt of the project. The
salt changes every day and is deleted within an hour after midnight in the time zone of the project, so
the next day the same person is someone new. That is why the visitors of a period are the sum of the
visitors of its days: someone who came on 10 days counts 10 times. For the days before a change of the
time zone of a project, the visitors are approximate.

## Settings

Everything has a default. The settings are environment variables; for the container, set them in
`compose.yaml`.

| Variable               | Default                    | In the container | Meaning                                                                               |
| ---------------------- | -------------------------- | ---------------- | ------------------------------------------------------------------------------------- |
| `HTTP_ADDR`            | `127.0.0.1:8090`           | `:8090`          | Host and port; without a host, every address of the machine                           |
| `DATA_DIR`             | `data`                     | `/data`          | Folder of the databases; its path has no `?`, `%` or `#`                              |
| `LOG_FORMAT`           | `text`                     | `json`           | `text` or `json`                                                                      |
| `LOG_LEVEL`            | `info`                     | `info`           | `debug`, `info`, `warn` or `error`                                                    |
| `EVENT_RETENTION_DAYS` | `730`                      | the same         | Whole days before today whose events stay, from 1 to 3660                             |
| `EVENT_LIMIT_PER_HOUR` | `10000`                    | the same         | Events that each project takes at once, and again over each hour, from 100 to 1000000 |
| `TRUSTED_PROXIES`      | local and private networks | the same         | Addresses and networks of proxies, separated by commas; empty: none                   |

With `make run`, give `DATA_DIR` as a full path: a relative one starts in `backend/`.

At the start and then every hour the server erases the events that came before the first of the
`EVENT_RETENTION_DAYS` whole days before today, in the time zone of each project. After that many days the
database stops growing, but its file does not shrink: DuckDB reuses the space of erased events, and only a
copy of the database makes the file small again, see
[Reclaiming space](https://duckdb.org/docs/2.0/operations_manual/footprint_of_duckdb/reclaiming_space). Copies
of erased events can stay in the file until their space is reused. A lower value erases the older events at
the next cleanup, that is right after the start, and there is no way to get them back.

Anyone who sees the identifier of a project in a page can send made-up views to it. So that they do not fill
the disk, each project takes `EVENT_LIMIT_PER_HOUR` events at once and then as many again over each hour,
evenly. From one address, in IPv6 from one /64 network, it takes 300 events at once and then one a second, so
one address can add up to 86,700 views a day. An address in `TRUSTED_PROXIES` has only the limit of the
project. With `EVENT_LIMIT_PER_HOUR` below 3600 one address can use up the whole limit of the project. The
server drops the events over a limit without an error, and the other projects go on as before. During an
attack a part of the real views of the project is lost too. The server cannot tell made-up events that come
from many addresses from real ones, but you can block an address in your own proxy.

With the default limit and the longest addresses of pages, an attack on one project takes up to about 1.2 GB of
the disk a day, and as much for each other project under attack. Ordinary events take a small part of that.

Once an hour and when it stops, the server logs how many events it dropped, if any, as `over_client_limit` for the
limit of an address and `over_project_limit` for that of a project. Without an attack, many events in
`over_client_limit` usually mean that a proxy is missing in `TRUSTED_PROXIES`, so that all its visitors share the
limit of one address, like those of a large office, and many in `over_project_limit` that `EVENT_LIMIT_PER_HOUR` is
too low.

A visitor is counted by the address that a trusted proxy names in `X-Forwarded-For`. The default trusts
`127.0.0.0/8`, `::1/128`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` and `fc00::/7`, so Caddy on the same
machine works as it is. nginx needs this line next to `proxy_pass`:

```nginx
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
```

Without it every visitor comes from the proxy, and all those with the same browser count as one a day; the
log warns of this once. Behind Cloudflare, add its networks to `TRUSTED_PROXIES`.

## Develop

You need:

- Go and Bun, in the versions that `backend/go.mod` and `packageManager` in `package.json` name.
  `make check` stops at another Bun and prints the command that installs this one.
- Git, Make and a C and C++ compiler, which DuckDB needs: `xcode-select --install` on macOS,
  `sudo apt install build-essential` on Debian and Ubuntu.

Start the server and the dashboard, each in a terminal of its own:

```sh
make run
```

```sh
bun run dev
```

Open http://localhost:3000: the page follows your changes in `frontend/` and asks the server on
127.0.0.1:8090 for its data. The server itself shows the dashboard only after `make build`, and
`bun run dev` removes that build. After Ctrl+C `make run` prints `Error 1`: this comes from `go run` and
is not a failure.

Check your change:

```sh
make check # formatting, linters, types, Go tests and more; run it as an ordinary user, not as root
make build # bin/duorabbit, the server with the dashboard and the tracker inside
make e2e   # builds the same and tests it in Chromium
```

The general Playwright suite can run against an existing server with
`SERVER_ADDR=127.0.0.1:8090 bun --bun playwright test`. It leaves stored data alone.
`make e2e` also tests the message catalog and runs first setup and the tracker on a separate local
server with temporary data. That server always starts from the built binary and ignores `SERVER_ADDR`.

On Linux Chromium needs system libraries. On Debian and Ubuntu install them once, before the first
`make e2e`:

```sh
bun ci
bun --bun playwright install --with-deps chromium
```

[AGENTS.md](AGENTS.md) describes the code, its rules and the other commands.
[CONTRIBUTING.md](CONTRIBUTING.md) says how to propose a change.

## Help

- Questions: [Discussions](https://github.com/duorabbit/duorabbit/discussions).
- Bugs and proposals: [Issues](https://github.com/duorabbit/duorabbit/issues).
- Vulnerabilities: privately, see [SECURITY.md](SECURITY.md).

## Licence

duoRabbit is under [AGPL-3.0](LICENSE), except for the tracker, the script that sites embed:
`packages/tracker` is under [MIT](packages/tracker/LICENSE).
