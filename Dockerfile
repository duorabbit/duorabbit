# Docker ignores the tag next to a digest: change both.
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS frontend
WORKDIR /src
COPY package.json bun.lock ./
COPY frontend/package.json frontend/
COPY packages/tracker/package.json packages/tracker/
RUN bun ci
COPY frontend frontend
RUN bun run --cwd frontend build
COPY packages packages
RUN bun run --cwd packages/tracker build

FROM golang:1.27.5-trixie@sha256:0927a69e8e51ee2a7c8a9eebd81faf0dc9b363f3192a7e84f8c9b41635565f3c AS build
WORKDIR /src/backend
COPY backend .
COPY --from=frontend /src/backend/internal/ui/dist internal/ui/dist
# The context has no git history to take the version from.
ARG VERSION
# The caches spare "go mod download", which would also fetch DuckDB for every other platform.
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
	go build -ldflags "-X main.version=$VERSION" -o /duorabbit ./cmd/duorabbit
RUN mkdir /data

# The same Debian as above: the binary needs its C and C++ libraries.
FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd
COPY --from=build /duorabbit /duorabbit
# A new volume takes the owner of this folder; without it the program could not write there.
COPY --from=build --chown=65532:65532 /data /data
# An erase makes SQLite copy the database into a temporary file, and a read-only container has no other place for it.
ENV SQLITE_TMPDIR=/data
ENV HTTP_ADDR=:8090 DATA_DIR=/data LOG_FORMAT=json
ENTRYPOINT ["/duorabbit"]
