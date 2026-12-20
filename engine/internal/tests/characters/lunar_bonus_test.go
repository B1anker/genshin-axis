package characters

import (
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/columbina"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

func TestIllugaC1Crystallize(t *testing.T) {
	c := fieldTeam(t, keys.Illuga, 1, keys.Diona)
	w := c.Player.ActiveChar()
	w.Energy = 0
	emit := func(e event.Event, actor int, want float64) {
		t.Helper()
		c.Events.Emit(e, c.Combat.PrimaryTarget(), &info.AttackEvent{Info: info.AttackInfo{ActorIndex: actor}})
		if w.Energy != want {
			t.Fatalf("frame %d, event %v: energy %v, want %v", c.F, e, w.Energy, want)
		}
	}
	emit(event.OnCrystallizePyro, 1, 0)
	c.Player.SetActive(1)
	emit(event.OnCrystallizePyro, 0, 0)
	c.Player.SetActive(0)
	emit(event.OnCrystallizePyro, 0, 12)
	emit(event.OnCrystallizeElectro, 0, 12)
	for range 15*60 - 1 {
		advanceCoreFrame(c)
	}
	emit(event.OnLunarCrystallize, 0, 12)
	advanceCoreFrame(c)
	emit(event.OnCrystallizePyro, 0, 24)
}

// Compare the next roll after dispatch. An inactive extra-hit effect must
// not advance the random stream, even if that roll would have missed.
func TestColumbinaA4ExtraHit(t *testing.T) {
	const lc, lcr = event.OnLunarCharged, event.OnLunarCrystallize
	const expiry = 86 + 1200 + 72
	for _, tc := range []struct {
		name        string
		kind, other event.Event
	}{
		{"LunarCharged", lc, lcr}, {"LunarCrystallize", lcr, lc},
	} {
		t.Run(tc.name, func(t *testing.T) {
			after := func(frame int, triggers ...event.Event) float64 {
				t.Helper()
				c := fieldTeam(t, keys.Columbina, 0)
				w := c.Player.ActiveChar()
				e := c.Combat.PrimaryTarget().(*enemy.Enemy)
				if _, err := w.Burst(nil); err != nil {
					t.Fatal(err)
				}
				for c.F < 86 {
					advanceCoreFrame(c)
				}
				if !w.StatusIsActive("columbina-q-buff") {
					t.Fatal("missing burst buff")
				}
				for _, trigger := range triggers {
					c.Events.Emit(trigger, e, &info.AttackEvent{})
				}
				for c.F < frame {
					if c.F == expiry {
						if _, err := w.Burst(nil); err != nil {
							t.Fatal(err)
						}
					}
					advanceCoreFrame(c)
				}
				if w.StatusIsActive("columbina-q-buff") != (frame < expiry || frame >= expiry+86) {
					t.Fatal("unexpected burst expiry")
				}
				c.Rand.Seed(1)
				switch tc.kind {
				case lc:
					e.SetAuraDurability(info.ReactionModKeyElectro, 50, 0)
					e.SetAuraDurability(info.ReactionModKeyHydro, 50, 0)
					e.DoLCAttack()
				case lcr:
					reactable.QueueLunarCrystallize(c, info.SpecialReaction{Target: e, Contributors: [info.MaxChars]bool{true}}, []int{10}, 0)
				}
				return c.Rand.Float64()
			}
			if after(expiry-1, tc.kind) == after(expiry-1) {
				t.Error("buff refresh lost the matching bonus")
			}
			if after(86, tc.other) != after(86) {
				t.Error("one lunar reaction enabled a different reaction's extra hit")
			}
			if after(86, tc.kind, tc.other) != after(86, tc.kind) {
				t.Error("the second reaction changed the first reaction's extra hit")
			}
			if after(expiry, tc.kind) != after(expiry) {
				t.Error("extra hit still rolled after burst expiry")
			}
			if after(expiry+86, tc.kind) != after(expiry+86) {
				t.Error("a new domain reactivated an old bonus")
			}
		})
	}
}
