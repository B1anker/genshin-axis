package simulation

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/info"
)

func TestDurationBoundaries(t *testing.T) {
	for _, tc := range []struct {
		name   string
		damage bool
		limit  float64
		end    int
	}{
		{"hp default", true, 0, 600 * 60},
		{"hp explicit", true, 2.5, 150},
		{"fixed", false, 2.5, 60},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg := &info.ActionList{Settings: info.SimulatorSettings{DamageMode: tc.damage, DamageModeDuration: tc.limit, Duration: 1}}
			c, err := NewCore(1, false, cfg)
			if err != nil {
				t.Fatal(err)
			}
			if err = SetupTargetsInCore(c, info.Point{}, 1, []info.EnemyProfile{{HP: 100, Pos: info.Coord{R: 1}}}); err != nil {
				t.Fatal(err)
			}
			if c.Flags.DamageMode != tc.damage || c.Combat.DamageMode != tc.damage {
				t.Fatal("inconsistent damage mode")
			}
			s := Simulation{C: c, cfg: cfg}
			c.F = tc.end - 1
			if s.stopCheck() {
				t.Fatal("stopped early")
			}
			c.F++
			if !s.stopCheck() {
				t.Fatal("still waiting at deadline")
			}
		})
	}
}
