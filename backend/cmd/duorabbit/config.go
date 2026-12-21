package main

import (
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/netip"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/caarlos0/env/v11"
)

type config struct {
	HTTPAddr       string `env:"HTTP_ADDR"  envDefault:"127.0.0.1:8090"`
	DataDir        string `env:"DATA_DIR"   envDefault:"data"`
	LogFormat      string `env:"LOG_FORMAT" envDefault:"text"`
	LogLevel       string `env:"LOG_LEVEL"  envDefault:"info"`
	RetentionText  string `env:"EVENT_RETENTION_DAYS" envDefault:"730"`
	RetentionDays  int    `env:"-"`
	EventLimitText string `env:"EVENT_LIMIT_PER_HOUR" envDefault:"10000"`
	EventLimit     int    `env:"-"`
	// env puts its default also in place of an empty value, and that one trusts nobody.
	TrustedProxies []netip.Prefix `env:"-"`
}

// defaultProxies are on the same machine or in a private network.
const defaultProxies = "127.0.0.0/8, ::1/128, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, fc00::/7"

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
	if cfg.RetentionDays, err = strconv.Atoi(cfg.RetentionText); err != nil || cfg.RetentionDays < 1 ||
		cfg.RetentionDays > 3660 {
		problems = append(problems, fmt.Errorf(
			"EVENT_RETENTION_DAYS is %q, want a whole number of days from 1 to 3660", cfg.RetentionText))
	}
	if cfg.EventLimit, err = strconv.Atoi(cfg.EventLimitText); err != nil || cfg.EventLimit < 100 ||
		cfg.EventLimit > 1_000_000 {
		problems = append(problems, fmt.Errorf(
			"EVENT_LIMIT_PER_HOUR is %q, want a whole number of events from 100 to 1000000", cfg.EventLimitText))
	}
	proxies, set := environ["TRUSTED_PROXIES"]
	if !set {
		proxies = defaultProxies
	}
	if cfg.TrustedProxies, err = parseProxies(proxies); err != nil {
		problems = append(problems, err)
	}
	if len(problems) > 0 {
		return config{}, fmt.Errorf("bad settings:\n%w", errors.Join(problems...))
	}
	return cfg, nil
}

// parseProxies takes addresses and networks separated by commas. An empty list trusts nobody.
func parseProxies(list string) ([]netip.Prefix, error) {
	var proxies []netip.Prefix
	if strings.TrimSpace(list) == "" {
		return proxies, nil
	}
	for entry := range strings.SplitSeq(list, ",") {
		entry = strings.TrimSpace(entry)
		network, err := netip.ParsePrefix(entry)
		if !strings.Contains(entry, "/") {
			var addr netip.Addr
			addr, err = netip.ParseAddr(entry)
			network = netip.PrefixFrom(addr, addr.BitLen())
		}
		if err != nil {
			return nil, fmt.Errorf("TRUSTED_PROXIES is %q, want IPv4 and IPv6 addresses and networks in CIDR notation, "+
				"separated by commas", list)
		}
		proxies = append(proxies, network.Masked())
	}
	return proxies, nil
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
