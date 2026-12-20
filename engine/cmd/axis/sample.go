package main

import (
	"encoding/json"
	"strconv"

	"github.com/genshinsim/gcsim/pkg/gcs/ast"
	"github.com/genshinsim/gcsim/pkg/gcs/eval"
	"github.com/genshinsim/gcsim/pkg/model"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/simulator"
)

// A replay is a single sample with additional trace fields. Logs are already
// JSON in emission order, including the order of events within each frame.
type sampleResult struct {
	*simulation.Trace
	Version          string             `json:"version"`
	Config           string             `json:"config"`
	Seed             string             `json:"seed"`
	InitialCharacter string             `json:"initial_character"`
	CharacterDetails []*model.Character `json:"character_details"`
	TargetDetails    []*model.Enemy     `json:"target_details"`
	Logs             json.RawMessage    `json:"logs"`
	TotalDamage      float64            `json:"total_damage"`
	DPS              float64            `json:"dps"`
}

func sample(cfg string, seed uint64, trace bool) (*sampleResult, error) {
	return sampleOptions{seed: seed, trace: trace}.run(cfg)
}

type sampleOptions struct {
	seed      uint64
	trace     bool
	panelOnly bool
}

func (opts sampleOptions) run(cfg string) (*sampleResult, error) {
	file := ast.NewFile()
	input, script, err := simulator.Parse(file, cfg)
	if err != nil {
		return nil, err
	}
	c, err := simulation.NewCore(int64(opts.seed), true, input)
	if err != nil {
		return nil, err
	}
	if err := configure(c); err != nil {
		return nil, err
	}
	out := &sampleResult{
		Version: version,
		Config:  cfg,
		Seed:    strconv.FormatUint(opts.seed, 10),
	}
	if opts.panelOnly {
		out.CharacterDetails, err = simulation.InitialPanel(input, c)
		if err != nil {
			return nil, err
		}
	} else {
		evaluator, err := eval.NewEvaluator(file, script, c)
		if err != nil {
			return nil, err
		}
		s, err := simulation.NewSample(input, evaluator, c, opts.trace)
		if err != nil {
			return nil, err
		}
		result, err := s.Run()
		if err != nil {
			return nil, err
		}
		out.Trace = s.Trace
		out.CharacterDetails = s.InitialDetails
		out.TotalDamage, out.DPS = result.TotalDamage, result.DPS
	}
	out.InitialCharacter = input.InitialChar.String()
	out.TargetDetails = simulator.TargetDetails(input)
	out.Logs, err = c.Log.Dump()
	if err != nil {
		return nil, err
	}
	return out, nil
}
