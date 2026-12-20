// Command axis runs the combat engine from the CLI or a browser worker.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strconv"

	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/model"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

// Set at build time. The stamp is shared by all command modes.
var version = "dev"

// execute is the file-based CLI adapter.
func execute(args []string, stdout io.Writer) error {
	output, err := run(args, func() (string, error) {
		return simulator.ReadConfig("team.txt")
	})
	if err != nil {
		return err
	}
	path := "out.json"
	if len(args) > 0 {
		switch args[0] {
		case "version":
			return json.NewEncoder(stdout).Encode(output)
		case "replay":
			path = "trace.json"
		}
	}
	out, err := os.Create(path)
	if err != nil {
		return err
	}
	if err := json.NewEncoder(out).Encode(output); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

// Defer loading the config until after validating the mode and optional seed.
// In particular, version never needs a config.
func run(args []string, readConfig func() (string, error)) (any, error) {
	mode := "panel"
	if len(args) > 0 {
		mode = args[0]
	}
	if mode == "version" && len(args) == 1 {
		return map[string]any{"version": version, "capabilities": capabilities()}, nil
	}
	switch mode {
	case "panel":
		if len(args) > 1 {
			return nil, errors.New("panel takes no seed")
		}
	case "sample", "replay", "batch":
		if len(args) > 2 {
			return nil, fmt.Errorf("%s takes at most one decimal seed", mode)
		}
	default:
		return nil, errors.New("usage: axis panel | (batch|sample|replay) [seed] | version")
	}

	var seed uint64
	if len(args) == 2 {
		parsed, err := strconv.ParseUint(args[1], 10, 64)
		if err != nil {
			return nil, fmt.Errorf("invalid seed: %w", err)
		}
		seed = parsed
	} else if mode != "panel" {
		seed = uint64(simulator.CryptoRandSeed())
	}

	cfg, err := readConfig()
	if err != nil {
		return nil, err
	}
	switch mode {
	case "panel":
		return sampleOptions{seed: 1, panelOnly: true}.run(cfg)
	case "batch":
		return batch(cfg, seed)
	default:
		return sample(cfg, seed, mode == "replay")
	}
}

// Use the same trials for every candidate in an optimizer search.
func batch(cfg string, first uint64) (*model.SimulationResult, error) {
	file := ast.NewFile()
	simcfg, actions, err := simulator.Parse(file, cfg)
	if err != nil {
		return nil, err
	}
	seeds := make([]int64, simcfg.Settings.Iterations)
	for i := range seeds {
		seeds[i] = int64(first + uint64(i))
	}
	result, err := simulator.RunWithSeededConfig(context.Background(), file, cfg, simcfg, actions, seeds)
	if err != nil {
		return nil, err
	}
	result.SampleSeed = strconv.FormatUint(first, 10)
	result.SimVersion = &version
	return result, nil
}
