# duorabbit

duorabbit is open-source, anonymous web analytics that you run on your own server.

**It is in early development and does not collect analytics yet.** Today it is one program that opens
its databases, shows a dashboard page with the version of the server, and serves a tracker script that
does nothing.

On Windows, run every command below in WSL.

## Run it in a container

You need Git and Docker with Compose.

```sh
git clone https://github.com/duorabbit/duorabbit.git
cd duorabbit
VERSION=$(git describe --tags --always --dirty) docker compose up --build
```

Open http://127.0.0.1:8090: the page shows the version that you have built.

- Only your own machine can reach that address, because there is no sign-in yet.
- The data is in a Docker volume. `docker compose down` removes the container and keeps the volume.
- To update, run `git pull` and then the last command again. Without `--build` the old version starts,
  and without `VERSION` the page shows `dev`.

## Settings

Everything has a default. The settings are environment variables; for the container, set them in
`compose.yaml`.

| Variable     | Default          | In the container | Meaning                                                     |
| ------------ | ---------------- | ---------------- | ----------------------------------------------------------- |
| `HTTP_ADDR`  | `127.0.0.1:8090` | `:8090`          | Host and port; without a host, every address of the machine |
| `DATA_DIR`   | `data`           | `/data`          | Folder of the databases; its path has no `?` and no `%`     |
| `LOG_FORMAT` | `text`           | `json`           | `text` or `json`                                            |
| `LOG_LEVEL`  | `info`           | `info`           | `debug`, `info`, `warn` or `error`                          |

With `make run`, give `DATA_DIR` as a full path: a relative one starts in `backend/`.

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

duorabbit is under [AGPL-3.0](LICENSE), except for the tracker, the script that sites embed:
`packages/tracker` is under [MIT](packages/tracker/LICENSE).
