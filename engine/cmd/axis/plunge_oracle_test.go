package main

import (
	"encoding/json"
	"os"
	"strconv"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/player"
	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

// This test-only oracle starts with the status that Xianyun's burst supplies.
// The production parser and simulator have no fixture-only airborne shortcut.
func TestPlungeOracle(t *testing.T) {
	path := os.Getenv("AXIS_PLUNGE_CONFIG")
	if path == "" {
		t.Skip("requires a differential fixture")
	}
	src, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	seed, err := strconv.ParseUint(os.Getenv("AXIS_PLUNGE_SEED"), 10, 64)
	if err != nil {
		t.Fatal(err)
	}
	file := ast.NewFile()
	input, script, err := simulator.Parse(file, string(src))
	if err != nil {
		t.Fatal(err)
	}
	c, err := simulation.NewCore(int64(seed), true, input)
	if err != nil {
		t.Fatal(err)
	}
	ev, err := eval.NewEvaluator(file, script, c)
	if err != nil {
		t.Fatal(err)
	}
	s, err := simulation.NewSample(input, ev, c, true)
	if err != nil {
		t.Fatal(err)
	}
	if os.Getenv("AXIS_PLUNGE_BOOSTED") == "1" {
		c.Player.ActiveChar().AddStatus(player.XianyunAirborneBuff, 960, false)
	}
	result, err := s.Run()
	if err != nil {
		t.Fatal(err)
	}
	logs, err := c.Log.Dump()
	if err != nil {
		t.Fatal(err)
	}
	out := &sampleResult{Trace: s.Trace, Version: version, Config: string(src), Seed: strconv.FormatUint(seed, 10), InitialCharacter: input.InitialChar.String(), CharacterDetails: s.InitialDetails, TargetDetails: simulator.TargetDetails(input), Logs: logs, TotalDamage: result.TotalDamage, DPS: result.DPS}
	f, err := os.Create(os.Getenv("AXIS_PLUNGE_OUTPUT"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err = json.NewEncoder(f).Encode(out); err != nil {
		t.Fatal(err)
	}
}
