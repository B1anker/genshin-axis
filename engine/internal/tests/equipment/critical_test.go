package equipment

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

// Freeze a clean snapshot and inspect the stats used in the contribution
// pass, independently of the trigger and final damage owner.
func contributionStats(t *testing.T, c *core.Core, e *enemy.Enemy, tag attacks.AttackTag, credit int) [info.MaxChars]attributes.Stats {
	t.Helper()
	var stats [info.MaxChars]attributes.Stats
	seen := [info.MaxChars]bool{}
	c.Events.Subscribe(event.OnSpecialReactionContrib, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		i := atk.Info.ActorIndex
		if seen[i] || args[0] != e {
			t.Fatalf("unexpected contribution for %d", i)
		}
		seen[i] = true
		stats[i] = atk.Snapshot.Stats
	}, "collect")
	defer c.Events.Unsubscribe(event.OnSpecialReactionContrib, "collect")
	r := info.SpecialReaction{Target: e, Trigger: 1, Credit: credit}
	for i := range c.Player.Chars() {
		r.Contributors[i] = true
	}
	element := attributes.Electro
	if tag == attacks.AttackTagReactionStellarSwirl {
		element = attributes.Anemo
	}
	ai := info.AttackInfo{AttackTag: tag, Element: element, Mult: 1, IgnoreDefPercent: 1}
	c.QueueSpecialReactionAttackWithSnap(r, ai, [info.MaxChars]info.Snapshot{}, 0)
	c.Tasks.Run()
	if seen != r.Contributors {
		t.Fatalf("contributions %v want %v", seen, r.Contributors)
	}
	return stats
}

func TestDisenchantmentContributorAndEnemyScope(t *testing.T) {
	a, b, d := plain(keys.Lisa), plain(keys.Kaeya), plain(keys.Barbara)
	a.Sets[keys.DisenchantmentInDeepShadow] = 4
	b.Sets[keys.DisenchantmentInDeepShadow] = 2
	d.Sets[keys.DisenchantmentInDeepShadow] = 4
	c, e := team(t, a, b, d)
	neutral := addEnemy(c)
	c.Player.SetActive(1)
	owner := c.Player.ByIndex(0)
	near(t, "superconduct bonus", owner.ReactBonus(info.AttackInfo{AttackTag: attacks.AttackTagSuperconductDamage}), .8)
	near(t, "stellar conduct bonus", owner.ReactBonus(info.AttackInfo{AttackTag: attacks.AttackTagDirectStellarConduct}), .4)
	near(t, "stellar swirl bonus", owner.ReactBonus(info.AttackInfo{AttackTag: attacks.AttackTagReactionStellarSwirl}), 0)
	check := func(target *enemy.Enemy, want float64) {
		t.Helper()
		for _, tag := range []attacks.AttackTag{attacks.AttackTagReactionLunarCharge, attacks.AttackTagReactionStellarSwirl} {
			stats := contributionStats(t, c, target, tag, 1)
			near(t, "first four-piece", stats[0][attributes.CR], want)
			near(t, "two-piece trigger and credit", stats[1][attributes.CR], 0)
			near(t, "second four-piece", stats[2][attributes.CR], want)
		}
		var hit info.AttackEvent
		hit.Info.AttackTag = attacks.AttackTagNormal
		owner.ApplyAttackMods(&hit, target)
		near(t, "ordinary CR", hit.Snapshot.Stats[attributes.CR], want)
	}
	e.AddStatus(reactable.SuperConductShredKey, 4, false)
	check(e, .16)
	check(neutral, 0)
	c.F = 2
	e.AddStatus(reactable.StellarConductShredKey, 5, false)
	check(e, .16) // overlapping debuffs cannot stack twice
	c.F = 6
	check(e, .16)
	c.F = 7
	check(e, 0)
}

func TestNocturnesIndependentCooldownsAndLunarDamage(t *testing.T) {
	c, e := team(t, weapon(keys.Barbara, keys.NocturnesCurtainCall, 1), weapon(keys.Lisa, keys.NocturnesCurtainCall, 5), plain(keys.Kaeya))
	c.Player.SetActive(2)
	a, b := c.Player.ByIndex(0), c.Player.ByIndex(1)
	hp1, hp2 := a.Stat(attributes.HPP), b.Stat(attributes.HPP)
	check := func(hpA, hpB, cdA, cdB, energyA, energyB float64) {
		t.Helper()
		near(t, "R1 HP", a.Stat(attributes.HPP)-hp1, hpA)
		near(t, "R5 HP", b.Stat(attributes.HPP)-hp2, hpB)
		near(t, "R1 energy", a.Energy, energyA)
		near(t, "R5 energy", b.Energy, energyB)
		// A third character gets credit so this hit cannot refresh either weapon.
		for _, tag := range []attacks.AttackTag{attacks.AttackTagReactionLunarCharge, attacks.AttackTagReactionStellarSwirl} {
			stats := contributionStats(t, c, e, tag, 2)
			for i, want := range []float64{cdA, cdB, 0} {
				if tag == attacks.AttackTagReactionStellarSwirl {
					want = 0
				}
				near(t, "shared CD", stats[i][attributes.CD], want)
			}
		}
		for i, want := range []float64{cdA, cdB, 0} {
			for _, tag := range []attacks.AttackTag{attacks.AttackTagNormal, attacks.AttackTagDirectLunarBloom} {
				atk := info.AttackEvent{Info: info.AttackInfo{AttackTag: tag, ActorIndex: i}}
				c.Player.ByIndex(i).ApplyAttackMods(&atk, e)
				expected := 0.
				if tag == attacks.AttackTagDirectLunarBloom {
					expected = want
				}
				near(t, "direct CD", atk.Snapshot.Stats[attributes.CD], expected)
			}
		}
	}
	trigger := func(actor int, ev event.Event) {
		c.Events.Emit(ev, e, &info.AttackEvent{Info: info.AttackInfo{ActorIndex: actor}})
	}
	trigger(2, event.OnLunarCharged)
	check(0, 0, 0, 0, 0, 0)
	trigger(0, event.OnLunarBloom)
	check(.14, 0, .6, 0, 14, 0)
	c.F = 1
	// Damage can independently activate the other wielder off-field.
	ai := info.AttackInfo{ActorIndex: 1, AttackTag: attacks.AttackTagDirectLunarCharged, Element: attributes.Electro, Mult: 1, IgnoreDefPercent: 1}
	c.QueueAttack(ai, combat.NewSingleTargetHit(e.Key()), 0, 0)
	c.Tasks.Run()
	check(.14, .22, .6, 1.4, 14, 18)
	c.F = 719
	check(.14, .22, .6, 1.4, 14, 18)
	c.F = 720
	check(0, .22, 0, 1.4, 14, 18)
	c.F = 721
	check(0, 0, 0, 0, 14, 18)
	c.F = 1079
	trigger(0, event.OnLunarCrystallize)
	check(.14, 0, .6, 0, 14, 18)
	c.F = 1080
	trigger(0, event.OnLunarCharged)
	trigger(1, event.OnLunarCharged)
	check(.14, .22, .6, 1.4, 28, 18)
	c.F = 1081
	trigger(1, event.OnLunarCharged)
	check(.14, .22, .6, 1.4, 28, 36)
}
