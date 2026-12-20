package main

import (
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"testing"

	"github.com/genshinsim/gcsim/pkg/agg"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
	"github.com/genshinsim/gcsim/pkg/worker"
)

// Compare every field, including resource totals, KQM reaction sources,
// shield intervals, duration buckets and final energy, before cross-job sums.
func TestBatchMatchesRaw(t *testing.T) {
	for team := 1; team <= 22; team++ {
		t.Run(fmt.Sprintf("%02d", team), func(t *testing.T) {
			cfg, err := os.ReadFile(fmt.Sprintf("../../../docs/engine/inputs/%02d.txt", team))
			if err != nil {
				t.Fatal(err)
			}
			file := ast.NewFile()
			input, actions, err := simulator.Parse(file, string(cfg))
			if err != nil {
				t.Fatal(err)
			}
			trial := func(seed int64) *simulation.Simulation {
				t.Helper()
				job := worker.Job{File: file, Cfg: input.Copy(), Actions: actions.Copy(), Seed: seed}
				s, err := job.NewSimulation(nil)
				if err != nil {
					t.Fatal(err)
				}
				return s
			}
			for _, seed := range []int64{1, 31} {
				raw, err := trial(seed).Run()
				if err != nil {
					t.Fatal(err)
				}
				got, err := trial(seed).RunSummary()
				if err != nil {
					t.Fatal(err)
				}
				want := agg.Summarize(&raw)
				if want.TotalDamage <= 0 || want.Characters[0].DamageBySource.Keys == nil {
					t.Fatalf("missing raw damage for seed %d", seed)
				}
				if !reflect.DeepEqual(want, got) {
					t.Fatalf("batch summary differs from full result for seed %d", seed)
				}
			}
		})
	}
}

func TestPanelStopsAtInitialSnapshot(t *testing.T) {
	panel, err := (sampleOptions{seed: 1, panelOnly: true}).run(testConfig)
	if err != nil {
		t.Fatal(err)
	}
	full, err := sample(testConfig, 1, false)
	if err != nil {
		t.Fatal(err)
	}
	if full.DPS <= 0 || panel.Trace != nil || panel.TotalDamage != 0 || panel.DPS != 0 ||
		!reflect.DeepEqual(panel.CharacterDetails, full.CharacterDetails) ||
		!reflect.DeepEqual(panel.TargetDetails, full.TargetDetails) {
		t.Fatal("unexpected initial state")
	}
	// These are the three log records read for each party member by lib/panel.ts.
	logs := func(result *sampleResult) map[string]any {
		t.Helper()
		var events []struct {
			Event string
			Frame int
			Actor int `json:"char_index"`
			Msg   string
			Logs  map[string]any
		}
		if err := json.Unmarshal(result.Logs, &events); err != nil {
			t.Fatal(err)
		}
		out := make(map[string]any)
		for _, e := range events {
			if e.Frame != 0 {
				if result == panel {
					t.Fatalf("panel ran frame %d", e.Frame)
				}
				continue
			}
			if e.Actor < 0 || e.Actor >= len(result.CharacterDetails) {
				continue
			}
			if e.Event == "snapshot" && e.Msg == "stats-check" ||
				e.Event == "character" && (e.Msg == "starting hp set" || e.Msg == "stat calc done for "+result.CharacterDetails[e.Actor].Name) {
				key := fmt.Sprintf("%d/%s", e.Actor, e.Msg)
				if _, ok := out[key]; !ok {
					out[key] = e.Logs
				}
			}
		}
		return out
	}
	got, want := logs(panel), logs(full)
	if len(got) != len(full.CharacterDetails)*3 || !reflect.DeepEqual(got, want) {
		t.Fatal("missing or changed panel stat sources")
	}
}
