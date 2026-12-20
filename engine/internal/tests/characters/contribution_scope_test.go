package characters

import (
	"math"
	"testing"

	"github.com/genshinsim/gcsim/internal/artifacts/blizzard"
	_ "github.com/genshinsim/gcsim/internal/characters/kaeya"
	"github.com/genshinsim/gcsim/internal/weapons/sword/whitelakefrostfeather"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
)

func TestBlizzardContributionScope(t *testing.T) {
	c, frozen := reactionTeam(t, keys.Kaeya, 0)
	if _, err := blizzard.NewSet(c, c.Player.ByIndex(0), 4, nil); err != nil {
		t.Fatal(err)
	}
	frozen.SetAuraDurability(info.ReactionModKeyFrozen, 50, 1)
	frozen.SetAuraDurability(info.ReactionModKeyCryo, 50, 1)
	cryo := enemy.New(c, info.EnemyProfile{Level: 100, HP: 1e6, Pos: info.Coord{R: 1}})
	cryo.SetAuraDurability(info.ReactionModKeyCryo, 50, 1)
	c.Combat.AddEnemy(cryo)
	neutral := enemy.New(c, info.EnemyProfile{Level: 100, HP: 1e6, Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(neutral)
	calls := 0
	c.Events.Subscribe(event.OnSpecialReactionContrib, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		want := 0.0
		if atk.Info.ActorIndex == 0 {
			switch args[0] {
			case frozen:
				want = .4
			case cryo:
				want = .2
			}
		}
		if got := atk.Snapshot.Stats[attributes.CR]; got != want {
			t.Errorf("target %v actor %d CR=%g want %g", atk.SpecialReaction.Target.Key(), atk.Info.ActorIndex, got, want)
		}
		calls++
	}, "bs-check")
	ai := info.AttackInfo{AttackTag: attacks.AttackTagReactionStellarSwirl, Element: attributes.Anemo, Mult: .75, IgnoreDefPercent: 1}
	for _, target := range []*enemy.Enemy{frozen, cryo, neutral} {
		r := info.SpecialReaction{Target: target, Trigger: 1, Credit: 1, Contributors: [info.MaxChars]bool{true, true}}
		c.QueueSpecialReactionAttackWithSnap(r, ai, [info.MaxChars]info.Snapshot{}, 0)
	}
	if calls != 6 {
		t.Fatalf("got %d contributions", calls)
	}
}

func TestWhitelakeContributionScope(t *testing.T) {
	c, target := reactionTeam(t, keys.Kaeya, 0)
	if _, err := whitelakefrostfeather.NewWeapon(c, c.Player.ByIndex(0), info.WeaponProfile{Refine: 1}); err != nil {
		t.Fatal(err)
	}
	check := func(bonus float64) {
		t.Helper()
		for actor := range 2 {
			atk := info.AttackEvent{Info: info.AttackInfo{ActorIndex: actor, AttackTag: attacks.AttackTagReactionStellarSwirl, Element: attributes.Anemo}}
			c.Events.Emit(event.OnSpecialReactionContrib, target, &atk)
			want := 0.0
			if actor == 0 {
				want = bonus
			}
			if got := atk.Snapshot.Stats[attributes.CD]; got != want {
				t.Errorf("frame %d actor %d CD=%g want %g", c.F, actor, got, want)
			}
		}
	}
	for _, frame := range []int{0, 6, 12} {
		c.F = frame
		check(0)
		atk := info.AttackEvent{Info: info.AttackInfo{ActorIndex: 0, AttackTag: attacks.AttackTagElementalArt}}
		c.Events.Emit(event.OnEnemyHit, target, &atk)
	}
	check(.5)
	c.F = 479
	check(.5)
	c.F = 480
	check(0)
}

func TestIllugaSharedCritWindow(t *testing.T) {
	for _, tc := range []struct {
		cons   int
		cr, cd float64
	}{
		{0, .05, .1}, {6, .1, .3},
	} {
		c, target := reactionTeam(t, keys.Illuga, tc.cons)
		check := func(active bool) {
			t.Helper()
			for actor := range 2 {
				atk := info.AttackEvent{Info: info.AttackInfo{ActorIndex: actor, AttackTag: attacks.AttackTagReactionLunarCrystallize, Element: attributes.Geo}}
				c.Events.Emit(event.OnSpecialReactionContrib, target, &atk)
				cr, cd := atk.Snapshot.Stats[attributes.CR], atk.Snapshot.Stats[attributes.CD]
				var wantCR, wantCD float64
				if actor != 0 && active {
					wantCR, wantCD = tc.cr, tc.cd
				}
				if math.Abs(cr-wantCR) > 1e-9 || math.Abs(cd-wantCD) > 1e-9 {
					t.Errorf("C%d frame %d actor %d CR=%g CD=%g want CR=%g CD=%g", tc.cons, c.F, actor, cr, cd, wantCR, wantCD)
				}
			}
		}
		check(false)
		if _, err := c.Player.ByIndex(0).Burst(nil); err != nil {
			t.Fatal(err)
		}
		check(true)
		c.F = 1199
		check(true)
		c.F = 1200
		check(false)
	}
}
