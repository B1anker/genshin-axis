package revelation_test

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

func openPolestarField(t *testing.T, f *fixture) {
	t.Helper()
	f.target.SetAuraDurability(info.ReactionModKeyCryo, 25, 1)
	atk := info.AttackEvent{Info: info.AttackInfo{ActorIndex: 0, Element: attributes.Electro, Durability: 25}}
	if !f.target.TryStellarConduct(&atk) || !f.actor.StatusIsActive(reactable.PolestarFieldKey) {
		t.Fatal("stellar conduct did not create a field")
	}
}

func TestBeidouC6RevelationGates(t *testing.T) {
	for _, tc := range []struct {
		name              string
		cons, unlock      int
		field             bool
		electro, cryo, em float64
	}{
		{"C5", 5, 1, true, 0, 0, 0},
		{"locked", 6, 0, true, -.15, 0, 0},
		{"outside", 6, 1, false, -.15, 0, 0},
		{"active", 6, 1, true, -.15, -.15, 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := setup(t, keys.Beidou, tc.cons, tc.unlock)
			far := enemy.New(f.Core, info.EnemyProfile{Level: 100, Pos: info.Coord{X: 10, R: 1}})
			f.Combat.AddEnemy(far)
			base := f.actor.Stat(attributes.EM)
			if tc.field {
				openPolestarField(t, f)
			}
			closeTo(t, f.actor.Stat(attributes.EM), base)
			f.burst(t)
			f.advance(t, 29)
			closeTo(t, f.target.TraceModifiers()[attributes.Cryo], 0)
			closeTo(t, f.target.TraceModifiers()[attributes.Electro], 0)
			f.advance(t, 1)
			closeTo(t, f.actor.Stat(attributes.EM)-base, tc.em)
			closeTo(t, f.target.TraceModifiers()[attributes.Electro], tc.electro)
			closeTo(t, f.target.TraceModifiers()[attributes.Cryo], tc.cryo)
			closeTo(t, far.TraceModifiers()[attributes.Cryo], 0)
			closeTo(t, far.TraceModifiers()[attributes.Electro], 0)
			// Measure a Cryo hit with a fixed snapshot, excluding the field's own DMG bonus.
			dmg := f.target.HandleAttack(&info.AttackEvent{Info: info.AttackInfo{
				ActorIndex: 1, Element: attributes.Cryo, FlatDmg: 100, IgnoreDefPercent: 1,
			}})
			closeTo(t, dmg, 100*(1-tc.cryo/2))
		})
	}
}

func TestBeidouC6SwapAndFieldExpiration(t *testing.T) {
	f := setup(t, keys.Beidou, 6, 1)
	owner, ally := f.actor.Stat(attributes.EM), f.ally.Stat(attributes.EM)
	check := func(ownerBonus, allyBonus, cryo float64) {
		t.Helper()
		closeTo(t, f.actor.Stat(attributes.EM)-owner, ownerBonus)
		closeTo(t, f.ally.Stat(attributes.EM)-ally, allyBonus)
		closeTo(t, f.target.TraceModifiers()[attributes.Cryo], cryo)
		closeTo(t, f.target.TraceModifiers()[attributes.Electro], -.15)
	}
	f.burst(t)
	f.advance(t, 31)
	check(0, 0, 0)
	openPolestarField(t, f)
	check(200, 0, 0)
	f.advance(t, 29)
	check(200, 0, -.15)
	if err := f.Player.Exec(action.ActionSwap, keys.Bennett, nil); err != nil {
		t.Fatal(err)
	}
	f.advance(t, 1)
	check(0, 200, -.15)
	// The field refreshes the character's status before the gadget expires.
	// Check the final buff boundary, including a partly elapsed C6 pulse.
	f.advance(t, 211) // F272, one frame after refresh and before the F300 C6 pulse
	check(0, 200, -.15)
	f.advance(t, 159)
	left := f.actor.StatusDuration(reactable.PolestarFieldKey)
	if left < 2 {
		t.Fatal("polestar buff did not refresh")
	}
	f.advance(t, left-1)
	check(0, 200, -.15)
	f.advance(t, 1)
	check(0, 0, 0)
	openPolestarField(t, f)
	f.advance(t, 30)
	check(0, 200, -.15)
}

func TestBeidouC6BurstExpiration(t *testing.T) {
	f := setup(t, keys.Beidou, 6, 1)
	base := f.actor.Stat(attributes.EM)
	f.burst(t)
	f.advance(t, 865)
	f.actor.AddStatus(reactable.PolestarFieldKey, 100, false)
	f.advance(t, 34)
	closeTo(t, f.actor.Stat(attributes.EM)-base, 200)
	closeTo(t, f.target.TraceModifiers()[attributes.Cryo], -.15)
	f.advance(t, 1)
	closeTo(t, f.actor.Stat(attributes.EM)-base, 0)
	closeTo(t, f.target.TraceModifiers()[attributes.Cryo], 0)
	closeTo(t, f.target.TraceModifiers()[attributes.Electro], -.15)
}
