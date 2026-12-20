//go:build axis_audit

// A diagnostic runner only. One independent core per seed, same code path
// as pkg/worker, no debug logging or in-game stat modifiers for benchmarks.
package main

import (
	"encoding/json"
	"io"
	"log"
	"os"
	"strings"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

type input struct {
	Probe      core.Probe
	Config     string
	Seed       int64
	N          int
	StartFrame int
	Seconds    float64
}

func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

func main() {
	var request input
	decoder := json.NewDecoder(os.Stdin)
	decoder.DisallowUnknownFields()
	check(decoder.Decode(&request))
	if decoder.Decode(new(any)) != io.EOF {
		log.Fatal("extra data after measurement request")
	}
	if request.StartFrame < 0 || request.Seconds < 0 || request.N < 1 || request.Seed < 0 {
		log.Fatal("invalid measurement window")
	}
	if request.Probe.Opening || request.Probe.Marks != nil || request.Probe.Isolated != "" {
		log.Fatal("clip conditions require a single replay")
	}
	file := ast.NewFile()
	cfg, actions, err := simulator.Parse(file, request.Config)
	check(err)
	out := json.NewEncoder(os.Stdout)
	for i := 0; i < request.N; i++ {
		seed := request.Seed + int64(i)
		core, err := simulation.NewCore(seed, false, cfg)
		check(err)
		probe := request.Probe
		core.SetProbe(&probe)
		ev, err := eval.NewEvaluator(file, actions, core)
		check(err)
		sim, err := simulation.New(cfg, ev, core)
		check(err)
		r, err := sim.Run()
		check(err)
		row := map[string]float64{"seed": float64(seed), "frames": float64(r.Duration), "dps": r.DPS}
		// Keep the original benchmark unchanged by default. For video, run
		// through the warm-up but only count events in [start, end). The
		// stopwatch may stop between frames. Do not round it for DPS.
		start := request.StartFrame
		window := start != 0 || request.Seconds != 0
		seconds := request.Seconds
		if seconds == 0 {
			seconds = float64(r.Duration-start) / 60
		}
		if seconds <= 0 || seconds > float64(r.Duration-start)/60 {
			log.Fatal("simulation does not cover measurement window")
		}
		outside := func(frame int) bool {
			return window && (frame < start || float64(frame-start)/60 >= seconds)
		}
		var damage float64
		for _, c := range r.Characters {
			for _, a := range c.ActionEvents {
				if outside(a.Frame) {
					continue
				}
				if a.Action == "burst" {
					row[c.Name+".Q"]++
				}
				row["last"] = max(row["last"], float64(a.Frame))
			}
			for _, d := range c.DamageEvents {
				if outside(d.Frame) {
					continue
				}
				damage += d.Damage
				dps := d.Damage * 60 / float64(r.Duration)
				if window {
					dps = d.Damage / seconds
				}
				row[c.Name] += dps
				for _, prefix := range []string{"Triumph (C6)", "Doom 3", "Will to Purge", "Storm Anchor Normal", "Skill Entry", "Stellar Swirl Detonation"} {
					if strings.HasPrefix(d.Source, prefix) {
						row[prefix]++
						row[prefix+".dps"] += dps
					}
				}
			}
		}
		if window {
			row["dps"] = damage / seconds
		}
		check(out.Encode(row))
	}
}
