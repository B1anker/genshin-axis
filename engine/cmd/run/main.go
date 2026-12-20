// Small command adapter for the pinned KQMSim source. Deliberately excludes
// the upstream web server, automatic updates and artifact optimizer.
package main

import (
	"context"
	"encoding/json"
	"log"
	"os"
	"strconv"

	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

func main() {
	opts := simulator.Options{ConfigPath: "team.txt"}
	var result any
	var err error
	if len(os.Args) == 2 && os.Args[1] == "sample" {
		var cfg string
		cfg, err = simulator.ReadConfig(opts.ConfigPath)
		if err == nil {
			result, err = simulator.GenerateSampleWithSeed(cfg, uint64(simulator.CryptoRandSeed()), opts)
		}
	} else if len(os.Args) == 3 && os.Args[1] == "batch" {
		// Identical trials for every candidate in one optimizer search.
		first, parseErr := strconv.ParseInt(os.Args[2], 10, 64)
		if parseErr != nil {
			log.Fatal(parseErr)
		}
		cfg, readErr := simulator.ReadConfig(opts.ConfigPath)
		if readErr != nil {
			log.Fatal(readErr)
		}
		file := ast.NewFile()
		simcfg, actions, parseErr := simulator.Parse(file, cfg)
		if parseErr != nil {
			log.Fatal(parseErr)
		}
		seeds := make([]int64, simcfg.Settings.Iterations)
		for i := range seeds {
			seeds[i] = first + int64(i)
		}
		result, err = simulator.RunWithSeededConfig(context.Background(), file, cfg, simcfg, actions, seeds)
	} else {
		result, err = simulator.Run(context.Background(), opts)
	}
	if err != nil {
		log.Fatal(err)
	}
	out, err := os.Create("out.json")
	if err != nil {
		log.Fatal(err)
	}
	defer out.Close()
	if err := json.NewEncoder(out).Encode(result); err != nil {
		log.Fatal(err)
	}
}
