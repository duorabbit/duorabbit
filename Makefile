# Dependabot updates the tools in these modules. One for all would not build: their dependencies conflict.
go_tool = go -C backend tool -modfile=../tools/$(1)/go.mod $(1)
GOLANGCI_LINT := $(call go_tool,golangci-lint)
GOPLS         := $(call go_tool,gopls)
GOVULNCHECK   := $(call go_tool,govulncheck)
GITLEAKS      := $(call go_tool,gitleaks)
OAPI_CODEGEN  := $(call go_tool,oapi-codegen) -config internal/server/contract/oapi-codegen.yaml
SQLC          := $(call go_tool,sqlc)

# bun.lock has the version of this one.
OPENAPI_TS := bun --bun run --cwd frontend openapi-typescript ../api/openapi.yaml -o app/contract.gen.ts

GO_VERSION  = $(shell sed -n 's/^go //p' backend/go.mod)
# The linter refuses code for a newer Go than the one it was built with, and its module does not know ours.
export GOTOOLCHAIN = go$(GO_VERSION)+auto
BUN_VERSION = $(shell sed -n 's/.*"packageManager": "bun@\([^"]*\)".*/\1/p' package.json)

.PHONY: run generate build fmt check e2e

# CodeQL builds the Go code with a plain "make" and would wait for the server of "make run" forever.
.DEFAULT_GOAL := build

run: export DATA_DIR ?= $(CURDIR)/data
run:
	go -C backend run ./cmd/duorabbit

generate:
	bun ci
	$(OAPI_CODEGEN) -o internal/server/contract/contract.gen.go ../api/openapi.yaml
	$(OPENAPI_TS)
	$(SQLC) generate

build:
	bun ci
	bun run --cwd frontend build
	bun run --cwd packages/tracker build
	go -C backend build -ldflags "-X main.version=$$(git describe --tags --always --dirty)" \
		-o ../bin/duorabbit ./cmd/duorabbit

fmt:
	bun ci
	bun --bun oxfmt
	$(GOLANGCI_LINT) fmt

check:
# gitleaks finds nothing and succeeds when git fails or the history is cut off.
	@test "$$(git rev-parse --is-shallow-repository)" = false || { \
		echo 'The search for secrets needs the whole history: git fetch --unshallow'; exit 1; }
	@test -z "$$(git ls-files docs)" || { \
		echo 'Remove docs/ from git: the documentation lives in duorabbit/website.'; exit 1; }
	@for image in 'golang:$(GO_VERSION)' 'oven/bun:$(BUN_VERSION)'; do \
		found=$$(grep -oE "$${image%:*}:[^-@ ]+" Dockerfile | sort -u); \
		test "$$found" = "$$image" || { \
			echo "Dockerfile builds on \"$$found\", but backend/go.mod and package.json ask for $$image."; \
			exit 1; }; \
	done
	@test "$$(bun --version)" = '$(BUN_VERSION)' || { \
		echo 'The checks need Bun $(BUN_VERSION): curl -fsSL https://bun.com/install | bash -s bun-v$(BUN_VERSION)'; \
		exit 1; }
# Without HEAD gitleaks also reads the other local branches.
	$(GITLEAKS) git --redact --verbose --no-banner --log-opts=HEAD ..
	go -C backend mod tidy -diff
# The SQLite driver needs exactly the libc of its own go.mod, but Go takes the newest that any module asks for.
	@want=$$(sed -n 's|.*modernc\.org/libc ||p' "$$(go -C backend list -m -f '{{.GoMod}}' modernc.org/sqlite)"); \
	found=$$(go -C backend list -m -f '{{.Version}}' modernc.org/libc); \
	test "$$found" = "$$want" || { \
		echo "backend/go.mod selects modernc.org/libc $$found, but modernc.org/sqlite needs exactly $$want."; \
		echo "Exclude $$found there, or drop the exclude of $$want, and run: go -C backend mod tidy"; \
		exit 1; }
	$(GOLANGCI_LINT) run
# What an editor shows for Go, down to the hints: an agent that writes files from the shell does not see it.
# Nobody edits generated code, so it is left out. gopls succeeds whatever it finds.
	@found=$$($(GOPLS) check -severity=hint \
		$$(cd backend && grep -rL --include='*.go' '^// Code generated .* DO NOT EDIT' .)) && test -z "$$found" || { \
		printf '%s\n' "$$found"; exit 1; }
	bun ci
# Without -o oapi-codegen prints the code.
	@{ $(OAPI_CODEGEN) ../api/openapi.yaml | diff -u backend/internal/server/contract/contract.gen.go - && \
		$(OPENAPI_TS) --check; } || { \
		echo 'The generated code does not match api/openapi.yaml: run "make generate" and commit the result.'; \
		exit 1; }
	@$(SQLC) diff || { \
		echo 'The generated code does not match the SQL: run "make generate" and commit the result.'; \
		exit 1; }
	bun tools/messages.mjs
	bun test tools/messages.test.mjs
	bun --bun oxfmt --check
# The type check writes frontend/.nuxt, and ESLint reads its configuration from there.
	bun --bun run --cwd frontend nuxt typecheck
	bun --bun tsc
	bun --bun tsc -p packages/tracker
	bun --bun eslint --max-warnings=0
	bun tools/api-imports.mjs
	go -C backend test -race -shuffle=on ./...
	$(GOVULNCHECK) ./...

e2e: build
	bun --bun playwright install chromium
	bun --bun playwright test
	bun --bun playwright test --config frontend/test --output test-results/messages
	bun --bun playwright test --config isolated --output test-results/isolated
