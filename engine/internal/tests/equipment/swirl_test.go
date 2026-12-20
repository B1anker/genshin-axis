package equipment

import (
	"testing"

	"github.com/genshinsim/gcsim/internal/template/nightsoul"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

// Go through TrySwirlCryo so the test also covers selection and emission of
// the stellar event. The Cryo source must never be mistaken for the trigger.
func swirl(t *testing.T, c *core.Core, e *enemy.Enemy, actor int, stellar bool) {
	t.Helper()
	if stellar {
		c.Flags.Custom[reactable.StellarSwirlEnableKey] = 1
	} else {
		delete(c.Flags.Custom, reactable.StellarSwirlEnableKey)
	}
	e.SetAuraDurability(info.ReactionModKeyCryo, 50, 2)
	a := info.AttackEvent{AttackSequence: c.Combat.NextAttackSequence(), Info: info.AttackInfo{ActorIndex: actor, Element: attributes.Anemo, Durability: 25}}
	if !e.TrySwirlCryo(&a) || !a.Reacted {
		t.Fatal("Cryo swirl did not trigger")
	}
}

func TestAstralVultureTriggerAndActiveWearer(t *testing.T) {
	c, e := team(t, weapon(keys.Venti, keys.AstralVulturesCrimsonPlumage, 1), weapon(keys.Faruzan, keys.AstralVulturesCrimsonPlumage, 5), plain(keys.Kaeya))
	a, b := c.Player.ByIndex(0), c.Player.ByIndex(1)
	atk1, atk2 := a.Stat(attributes.ATKP), b.Stat(attributes.ATKP)
	check := func(x, y float64) {
		t.Helper()
		near(t, "R1 ATK", a.Stat(attributes.ATKP)-atk1, x)
		near(t, "R5 ATK", b.Stat(attributes.ATKP)-atk2, y)
	}
	swirl(t, c, e, 1, true) // off-field, other bow is active
	check(0, 0)
	swirl(t, c, e, 0, true)
	check(.24, 0)
	c.F = 1
	c.Player.SetActive(1)
	swirl(t, c, e, 1, false) // ordinary swirl still works
	check(.24, .48)
	c.F = 719
	swirl(t, c, e, 0, true) // off-field cannot extend the buff
	swirl(t, c, e, 1, true) // refresh, no stacking
	check(.24, .48)
	c.F = 720
	check(0, .48)
	c.F = 1438
	check(0, .48)
	c.F = 1439
	check(0, 0)
}

func TestScrollStellarSwirlElementPairAndExpiration(t *testing.T) {
	first, second := plain(keys.Venti), plain(keys.Faruzan)
	first.Sets[keys.ScrollOfTheHeroOfCinderCity] = 4
	second.Sets[keys.ScrollOfTheHeroOfCinderCity] = 4
	c, e := team(t, first, second, plain(keys.Kaeya), plain(keys.Lisa))
	// The two bonuses have separate expiry frames. Refreshing the basic
	// bonus with a second set cannot replace or extend the Nightsoul bonus.
	stats := []attributes.Stat{attributes.AnemoP, attributes.CryoP, attributes.HydroP, attributes.ElectroP, attributes.PyroP}
	base := make([]attributes.Stats, len(c.Player.Chars()))
	for i, ch := range c.Player.Chars() {
		for _, s := range stats {
			base[i][s] = ch.Stat(s)
		}
	}
	check := func(bonus float64) {
		t.Helper()
		for i, ch := range c.Player.Chars() {
			for _, s := range stats {
				want := 0.
				if s == attributes.AnemoP || s == attributes.CryoP {
					want = bonus
				}
				near(t, ch.Base.Key.String()+" "+s.String(), ch.Stat(s)-base[i][s], want)
			}
		}
	}
	c.Player.SetActive(3)
	c.Player.ByIndex(0).AddStatus(nightsoul.NightsoulBlessingStatus, 1, false)
	swirl(t, c, e, 0, true)
	check(.4)
	c.F = 20
	swirl(t, c, e, 1, true)
	check(.4)
	c.F = 919
	check(.4)
	c.F = 920
	check(.28)
	c.F = 1199
	check(.28)
	c.F = 1200
	check(0)
}

func TestScrollRequiresWearerAndMatchingElement(t *testing.T) {
	a, b := plain(keys.Venti), plain(keys.Lisa)
	a.Sets[keys.ScrollOfTheHeroOfCinderCity] = 2
	b.Sets[keys.ScrollOfTheHeroOfCinderCity] = 4
	c, e := team(t, a, b, plain(keys.Kaeya))
	base := make([]attributes.Stats, len(c.Player.Chars()))
	for i, ch := range c.Player.Chars() {
		base[i][attributes.AnemoP] = ch.Stat(attributes.AnemoP)
		base[i][attributes.CryoP] = ch.Stat(attributes.CryoP)
	}
	swirl(t, c, e, 0, true)
	for i, ch := range c.Player.Chars() {
		near(t, "ineligible Anemo buff", ch.Stat(attributes.AnemoP), base[i][attributes.AnemoP])
		near(t, "ineligible Cryo buff", ch.Stat(attributes.CryoP), base[i][attributes.CryoP])
	}
}
