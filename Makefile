.PHONY: run build

run: export DATA_DIR ?= $(CURDIR)/data
run:
	go -C backend run ./cmd/duorabbit

build:
	bun ci
	bun run --cwd frontend build
	go -C backend build -o ../bin/duorabbit ./cmd/duorabbit
