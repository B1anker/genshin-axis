// Command axis runs the native combat engine. Each invocation reads team.txt
// in the caller's working directory except for version, which prints JSON.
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

func main() {
	if err := execute(os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func execute(args []string, stdout io.Writer) error {
	mode := "panel"
	if len(args) > 0 {
		mode = args[0]
	}
	if mode == "version" && len(args) == 1 {
		return json.NewEncoder(stdout).Encode(map[string]any{"version": version, "capabilities": capabilities()})
	}
	switch mode {
	case "panel":
		if len(args) > 1 {
			return errors.New("panel takes no seed")
		}
	case "sample", "replay", "batch":
		if len(args) > 2 {
			return fmt.Errorf("%s takes at most one decimal seed", mode)
		}
	default:
		return errors.New("usage: axis panel | (batch|sample|replay) [seed] | version")
	}

	var seed uint64
	if len(args) == 2 {
		parsed, err := strconv.ParseUint(args[1], 10, 64)
		if err != nil {
			return fmt.Errorf("invalid seed: %w", err)
		}
		seed = parsed
	} else if mode != "panel" {
		seed = uint64(simulator.CryptoRandSeed())
	}

	const input = "team.txt"
	path := "out.json"
	var output any
	if mode == "panel" {
		result, err := simulator.Run(context.Background(), simulator.Options{ConfigPath: input})
		if err != nil {
			return err
		}
		result.SimVersion = &version
		output = result
	} else {
		cfg, err := simulator.ReadConfig(input)
		if err != nil {
			return err
		}
		switch mode {
		case "batch":
			output, err = batch(cfg, seed)
		case "sample", "replay":
			if mode == "replay" {
				path = "trace.json"
			}
			output, err = sample(cfg, seed, mode == "replay")
		}
		if err != nil {
			return err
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
