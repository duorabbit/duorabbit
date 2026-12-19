package main

import (
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/caarlos0/env/v11"
)

type config struct {
	HTTPAddr  string `env:"HTTP_ADDR"  envDefault:"127.0.0.1:8090"`
	DataDir   string `env:"DATA_DIR"   envDefault:"data"`
	LogFormat string `env:"LOG_FORMAT" envDefault:"text"`
	LogLevel  string `env:"LOG_LEVEL"  envDefault:"info"`
}

// The settings are strings checked here, because the errors of env name the Go field and not the
// variable.
func readConfig(args []string, environ map[string]string) (config, error) {
	if len(args) > 0 {
		return config{}, fmt.Errorf("unknown argument %q: the program takes none", args[0])
	}
	cfg, err := env.ParseAsWithOptions[config](env.Options{Environment: environ})
	if err != nil {
		return config{}, fmt.Errorf("read settings: %w", err)
	}
	// At the start of a path DuckDB takes "name:" for an extension and SQLite "file:" for a URL. Errors
	// with the whole path also show where the program looked.
	if cfg.DataDir, err = filepath.Abs(cfg.DataDir); err != nil {
		return config{}, fmt.Errorf("find DATA_DIR: %w", err)
	}

	var problems []error
	if !isHostPort(cfg.HTTPAddr) {
		problems = append(problems, fmt.Errorf("HTTP_ADDR is %q, want host:port", cfg.HTTPAddr))
	}
	// The drivers take options after "?". The one of DuckDB also decodes "%" and loses the options after "#".
	if strings.ContainsAny(cfg.DataDir, "?%#") {
		problems = append(problems, fmt.Errorf("DATA_DIR is %q, want a path without ?, %% and #", cfg.DataDir))
	}
	if cfg.LogFormat != "text" && cfg.LogFormat != "json" {
		problems = append(problems, fmt.Errorf("LOG_FORMAT is %q, want text or json", cfg.LogFormat))
	}
	if _, known := logLevels()[cfg.LogLevel]; !known {
		problems = append(problems, fmt.Errorf("LOG_LEVEL is %q, want debug, info, warn or error", cfg.LogLevel))
	}
	if len(problems) > 0 {
		return config{}, fmt.Errorf("bad settings:\n%w", errors.Join(problems...))
	}
	return cfg, nil
}

func isHostPort(addr string) bool {
	_, port, err := net.SplitHostPort(addr)
	if err != nil {
		return false
	}
	_, err = strconv.ParseUint(port, 10, 16)
	return err == nil
}

func logLevels() map[string]slog.Level {
	return map[string]slog.Level{
		"debug": slog.LevelDebug,
		"info":  slog.LevelInfo,
		"warn":  slog.LevelWarn,
		"error": slog.LevelError,
	}
}

func newLogger(cfg config, output io.Writer) *slog.Logger {
	options := &slog.HandlerOptions{Level: logLevels()[cfg.LogLevel]}
	if cfg.LogFormat == "json" {
		return slog.New(slog.NewJSONHandler(output, options))
	}
	return slog.New(slog.NewTextHandler(output, options))
}
