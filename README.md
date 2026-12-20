# duoRabbit

duoRabbit is open-source, anonymous web analytics that you run on your own server.

**It is in early development and does not collect analytics yet.** The dashboard lets you create
the owner account, sign in and manage a list of projects. The tracker script does nothing yet.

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

## Settings

Everything has a default. The settings are environment variables; for the container, set them in
`compose.yaml`.

| Variable          | Default                    | In the container | Meaning                                                             |
| ----------------- | -------------------------- | ---------------- | ------------------------------------------------------------------- |
| `HTTP_ADDR`       | `127.0.0.1:8090`           | `:8090`          | Host and port; without a host, every address of the machine         |
| `DATA_DIR`        | `data`                     | `/data`          | Folder of the databases; its path has no `?`, `%` or `#`            |
| `LOG_FORMAT`      | `text`                     | `json`           | `text` or `json`                                                    |
| `LOG_LEVEL`       | `info`                     | `info`           | `debug`, `info`, `warn` or `error`                                  |
| `TRUSTED_PROXIES` | local and private networks | the same         | Addresses and networks of proxies, separated by commas; empty: none |

With `make run`, give `DATA_DIR` as a full path: a relative one starts in `backend/`.

A visitor is counted by the address that a trusted proxy names in `X-Forwarded-For`. The default trusts
`127.0.0.0/8`, `::1/128`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` and `fc00::/7`, so Caddy on the same
machine works as it is. nginx needs this line next to `proxy_pass`:

```nginx
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
```

Without it every visitor comes from the proxy, and all those with the same browser count as one a day. Behind
Cloudflare, add its networks to `TRUSTED_PROXIES`.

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
`make e2e` also tests the message catalog and runs first setup on a separate local server with
temporary data. That server always starts from the built binary and ignores `SERVER_ADDR`.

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
