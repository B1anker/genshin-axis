package revelation_test

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/shield"
	"github.com/genshinsim/gcsim/pkg/enemy"
)

func TestBeidouTidecallerHold(t *testing.T) {
	// The hold selects an existing damage tier. Compare against manual
	// counters with no revelation rather than copying multipliers here.
	var tiers [3]hit
	for i := range tiers {
		f := setup(t, keys.Beidou, 0, 0)
		f.skill(t, map[string]int{"counter": i})
		f.advance(t, 23)
		if len(f.hits) != 1 {
			t.Fatalf("missing counter tier %d", i)
		}
		tiers[i] = f.hits[0]
	}
	for _, tc := range []struct {
		name                                 string
		unlock, hold, counter, level, refund int
	}{
		{"tap", 1, 0, 0, 0, 0},
		{"original counter", 1, 0, 2, 2, 0},
		{"before first", 1, 47, 0, 0, 0},
		{"first", 1, 48, 0, 1, 1},
		{"before second", 1, 95, 0, 1, 1},
		{"second", 1, 96, 0, 2, 2},
		{"capped", 1, 144, 1, 2, 2},
		{"manual and automatic", 1, 48, 1, 2, 2},
		{"manual only", 1, 1, 1, 1, 1},
		{"locked", 0, 96, 0, 0, 0},
		{"locked manual", 0, 48, 1, 1, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := setup(t, keys.Beidou, 0, tc.unlock)
			f.actor.Energy = 0
			params := map[string]int{"counter": tc.counter}
			if tc.hold > 0 {
				params["hold"] = tc.hold
			}
			ability, err := f.actor.Skill(params)
			if err != nil {
				t.Fatal(err)
			}
			if ability.AnimationLength != 45+tc.hold || ability.CanQueueAfter != 24+tc.hold ||
				ability.Frames(action.ActionSwap) != 44+tc.hold || ability.Frames(action.ActionDash) != 24+tc.hold {
				t.Fatal("unexpected action or cancel frames")
			}
			if sh := f.Player.Shields.Get(shield.BeidouThunderShield); sh == nil || sh.Expiry() != 23+tc.hold {
				t.Fatal("shield did not last to hitmark")
			}
			if tc.hold > 0 {
				f.advance(t, tc.hold-1)
				if f.actor.StatModIsActive("beidou-a4-atkspd") {
					t.Fatal("A4 granted before release")
				}
				f.advance(t, 1)
			}
			if f.actor.StatModIsActive("beidou-a4-atkspd") != (tc.level == 2) {
				t.Fatal("wrong A4 state on release")
			}
			f.advance(t, 3)
			if f.actor.Charges(action.ActionSkill) != 1 {
				t.Fatal("cooldown began before release + 4")
			}
			f.advance(t, 1)
			if got := f.actor.Cooldown(action.ActionSkill); got != 450 {
				t.Fatalf("initial cooldown %d, want 450", got)
			}
			f.advance(t, 18)
			if len(f.hits) != 0 || f.actor.Energy != 0 {
				t.Fatal("attack or refund before hitmark")
			}
			f.advance(t, 1)
			if len(f.hits) != 1 || f.hits[0].frame != 23+tc.hold || f.hits[0].Abil != tiers[tc.level].Abil {
				t.Fatalf("unexpected hits %v", f.hits)
			}
			closeTo(t, f.hits[0].Mult, tiers[tc.level].Mult)
			closeTo(t, f.actor.Energy, 8*float64(tc.refund))
			closeTo(t, f.ParticleForecast(f.actor, "incoming"), 3*float64(tc.level+2)*f.actor.Stat(attributes.ER))
			if got, want := f.actor.Cooldown(action.ActionSkill), max(0, 431-240*tc.refund); got != want {
				t.Fatalf("remaining cooldown %d, want %d", got, want)
			}
			f.advance(t, 431)
			if f.actor.Charges(action.ActionSkill) != 1 {
				t.Fatal("original cooldown worker restored an extra charge")
			}
		})
	}
}

func TestBeidouTidecallerHitGate(t *testing.T) {
	f := setup(t, keys.Beidou, 0, 1)
	f.actor.Energy = 0
	f.target.SetPos(info.Point{X: 30})
	f.skill(t, map[string]int{"hold": 48})
	f.advance(t, 71)
	if len(f.hits) != 0 || f.actor.Cooldown(action.ActionSkill) != 431 || f.actor.Energy != 0 {
		t.Fatal("miss granted a refund")
	}
	f.advance(t, 431)
	f.target.SetPos(info.Point{})
	f.Combat.AddEnemy(enemy.New(f.Core, info.EnemyProfile{Level: 100, Pos: info.Coord{R: 1}}))
	f.skill(t, map[string]int{"hold": 48})
	f.advance(t, 71)
	if len(f.hits) != 2 || f.actor.Cooldown(action.ActionSkill) != 191 {
		t.Fatal("two targets should reduce cooldown exactly once")
	}
	closeTo(t, f.actor.Energy, 8)
	closeTo(t, f.ParticleForecast(f.actor, "incoming"), 9*f.actor.Stat(attributes.ER))
}

func TestBeidouTidecallerRefundICD(t *testing.T) {
	for _, interval := range []int{899, 900} {
		f := setup(t, keys.Beidou, 0, 1)
		f.actor.Energy = 0
		f.skill(t, map[string]int{"hold": 48})
		f.advance(t, 71)
		closeTo(t, f.actor.Energy, 8)
		// Change the duration of the second hold. Only the hit-to-hit
		// interval determines eligibility, even at the exact 15s boundary.
		f.advance(t, interval-119)
		f.actor.Energy = 0
		f.skill(t, map[string]int{"hold": 96})
		f.advance(t, 119)
		if got := f.hits[len(f.hits)-1].Abil; got != "Tidecaller (Level 2)" {
			t.Fatalf("ICD prevented stacking, got %q", got)
		}
		if interval == 899 {
			closeTo(t, f.actor.Energy, 0)
			if f.actor.Cooldown(action.ActionSkill) != 431 {
				t.Fatal("early cooldown reduction")
			}
		} else {
			closeTo(t, f.actor.Energy, 16)
			if f.actor.Charges(action.ActionSkill) != 1 {
				t.Fatal("two layers must fully refresh E")
			}
		}
	}
}
