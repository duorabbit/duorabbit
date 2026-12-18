package main

import (
	"fmt"

	"github.com/caarlos0/env/v11"
)

type config struct {
	HTTPAddr string `env:"HTTP_ADDR" envDefault:"127.0.0.1:8090"`
	DataDir  string `env:"DATA_DIR"  envDefault:"data"`
}

func readConfig(args []string, environ map[string]string) (config, error) {
	if len(args) > 0 {
		return config{}, fmt.Errorf("unknown argument %q: the program takes none", args[0])
	}
	cfg, err := env.ParseAsWithOptions[config](env.Options{Environment: environ})
	if err != nil {
		return config{}, fmt.Errorf("read settings: %w", err)
	}
	return cfg, nil
}
