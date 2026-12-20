package equipment

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/keys"
)

func TestGestFirstNormalAttack(t *testing.T) {
	for _, tc := range []struct {
		name  string
		gear  keys.Weapon
		frame int
	}{
		{"control", keys.InvalidWeapon, 45},
		{"gest", keys.GestOfTheMightyWolf, 41},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, _ := team(t, weapon(keys.Razor, tc.gear, 1))
			if err := c.Player.Exec(action.ActionAttack, keys.Razor, nil); err != nil {
				t.Fatal(err)
			}
			for ; c.F < 50 && c.Player.IsAnimationLocked(action.ActionAttack); c.F++ {
				c.Player.AnimationHandler.Tick()
			}
			if c.F != tc.frame {
				t.Fatalf("first N1 → N2 lock ended F%d, want F%d", c.F, tc.frame)
			}
		})
	}
}

func TestGestOneSwingHitsTwoTargets(t *testing.T) {
	c, _ := team(t, weapon(keys.Razor, keys.GestOfTheMightyWolf, 1))
	addEnemy(c)
	owner := c.Player.ActiveChar()
	base := owner.Stat(attributes.DmgP)
	if err := c.Player.Exec(action.ActionAttack, keys.Razor, nil); err != nil {
		t.Fatal(err)
	}
	for c.F < 25 {
		c.F++
		if err := c.Tick(); err != nil {
			t.Fatal(err)
		}
	}
	// The weapon's 0.01s gate permits one trigger on the same frame.
	near(t, "one normal hit stack across both targets", owner.Stat(attributes.DmgP)-base, .075)
}

func TestGestNormalIntoCharge(t *testing.T) {
	c, _ := team(t, weapon(keys.Noelle, keys.GestOfTheMightyWolf, 1), weapon(keys.Razor, keys.GestOfTheMightyWolf, 5))
	owner, other := c.Player.ActiveChar(), c.Player.ByIndex(1)
	base := owner.Stat(attributes.AtkSpd)
	otherBase := other.Stat(attributes.AtkSpd)
	if err := c.Player.Exec(action.ActionAttack, keys.Noelle, nil); err != nil {
		t.Fatal(err)
	}
	near(t, "active normal attack", owner.Stat(attributes.AtkSpd)-base, .1)
	near(t, "other copy off field", other.Stat(attributes.AtkSpd)-otherBase, 0)
	for c.F < 100 && c.Player.IsAnimationLocked(action.ActionCharge) {
		c.F++
		c.Player.AnimationHandler.Tick()
	}
	start := c.F
	if err := c.Player.Exec(action.ActionCharge, keys.Noelle, nil); err != nil {
		t.Fatal(err)
	}
	near(t, "charge speed", owner.Stat(attributes.AtkSpd)-base, 0)
	for c.F < start+100 && c.Player.IsAnimationLocked(action.ActionCharge) {
		c.F++
		c.Player.AnimationHandler.Tick()
	}
	// Noelle's unmodified first spin has 56 frames of windup and a 23f hitmark.
	if got := c.F - start; got != 79 {
		t.Fatalf("charge after normal took %d frames, want 79", got)
	}
}

func TestGestStacksAndRefresh(t *testing.T) {
	c, _ := team(t, weapon(keys.Noelle, keys.GestOfTheMightyWolf, 1), plain(keys.Razor), plain(keys.Venti))
	ch := c.Player.ActiveChar()
	dmg, cd := ch.Stat(attributes.DmgP), ch.Stat(attributes.CD)
	check := func(stacks float64) {
		t.Helper()
		near(t, "DMG", ch.Stat(attributes.DmgP)-dmg, .075*stacks)
		near(t, "Hexerei CRIT DMG", ch.Stat(attributes.CD)-cd, .075*stacks)
	}
	c.F = 1
	if err := c.Player.Exec(action.ActionCharge, keys.Noelle, nil); err != nil {
		t.Fatal(err)
	}
	check(2)
	c.F = 80
	if err := c.Player.Exec(action.ActionCharge, keys.Noelle, nil); err != nil {
		t.Fatal(err)
	}
	check(2) // second spin does not begin another charged attack
	c.F = 81
	if err := c.Player.Exec(action.ActionSkill, keys.Noelle, nil); err != nil {
		t.Fatal(err)
	}
	check(4)
	c.F = 82
	if err := c.Player.Exec(action.ActionCharge, keys.Noelle, nil); err != nil {
		t.Fatal(err)
	}
	check(4)
	c.F = 321
	check(4)
	c.F++
	check(0)
	if err := c.Player.Exec(action.ActionSkill, keys.Noelle, nil); err != nil {
		t.Fatal(err)
	}
	check(2)
}
