package main

import (
	"encoding/json"
	"slices"
	"testing"
)

func TestQueueBoundaries(t *testing.T) {
	const team = `
bennett char lvl=90/90 cons=0 talent=9,9,9;
bennett add weapon="dullblade" refine=1 lvl=1/20;
kaeya char lvl=90/90 cons=0 talent=9,9,9;
kaeya add weapon="dullblade" refine=1 lvl=1/20;
active bennett;
`
	for _, tc := range []struct {
		name, target, script string
		frames               int
		actions              []string
	}{
		{"empty", "", "", 1200, nil},
		{"wait", "", "wait(0); delay(2); wait(15);", 1200, nil},
		{"swaps", "", "kaeya attack; bennett attack; kaeya attack;", 1200, []string{"swap", "attack", "swap", "attack", "swap", "attack"}},
		{"insufficient energy", "", "bennett burst; bennett burst;", 1200, []string{"burst"}},
		{"damage-mode deadline", " hp=100000", "bennett skill; bennett skill;", 150, []string{"skill"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg := "options iteration=1 duration=20 damage_mode_duration=2.5; target lvl=100 resist=0.1" + tc.target + ";" + team + tc.script
			r, err := sample(cfg, 1, true)
			if err != nil {
				t.Fatal(err)
			}
			if r.Frames != tc.frames {
				t.Fatalf("got %d frames, want %d", r.Frames, tc.frames)
			}
			var events []struct {
				Event string
				Logs  struct{ Action string }
			}
			if err := json.Unmarshal(r.Logs, &events); err != nil {
				t.Fatal(err)
			}
			var executed []string
			for _, e := range events {
				if e.Event == "action" && e.Logs.Action != "" {
					executed = append(executed, e.Logs.Action)
				}
			}
			if !slices.Equal(executed, tc.actions) {
				t.Fatalf("executed %v, want %v", executed, tc.actions)
			}
		})
	}
}
