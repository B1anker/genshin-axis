package main

import (
	"encoding/json"
	"math"
	"os"
	"testing"
)

func TestReleaseOnly(t *testing.T) {
	for _, tc := range []struct {
		name         string
		frame, actor int
		damage       float64
	}{
		{"shenhe-c2", 45, 1, 505.773982}, {"yelan-aim", 383, 0, 645.4457803734739},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg, err := os.ReadFile("../../../docs/engine/" + tc.name + ".txt")
			if err != nil {
				t.Fatal(err)
			}
			r, err := sample(string(cfg), 1, true)
			if err != nil {
				t.Fatal(err)
			}
			var events []struct {
				Event string
				Frame int
				Actor int `json:"char_index"`
				Logs  struct{ Damage float64 }
			}
			if err := json.Unmarshal(r.Logs, &events); err != nil {
				t.Fatal(err)
			}
			for _, e := range events {
				if e.Event == "damage" && e.Actor == tc.actor {
					if e.Frame == tc.frame && math.Abs(e.Logs.Damage-tc.damage) < 1e-6 {
						return
					}
					t.Log(e.Frame, e.Logs.Damage)
				}
			}
			t.Fatalf("missing release hit at %d", tc.frame)
		})
	}
}
