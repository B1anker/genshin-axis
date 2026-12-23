package characters

import (
	"math"
	"slices"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/barbara"
	_ "github.com/genshinsim/gcsim/internal/characters/escoffier"
	_ "github.com/genshinsim/gcsim/internal/characters/faruzan"
	_ "github.com/genshinsim/gcsim/internal/characters/gorou"
	_ "github.com/genshinsim/gcsim/internal/characters/linnea"
	_ "github.com/genshinsim/gcsim/internal/characters/razor"
	_ "github.com/genshinsim/gcsim/internal/characters/shenhe"
	_ "github.com/genshinsim/gcsim/internal/characters/traveler/cryo/aether"
	_ "github.com/genshinsim/gcsim/internal/characters/traveler/cryo/lumine"
	_ "github.com/genshinsim/gcsim/internal/characters/vodyanitsa"
	_ "github.com/genshinsim/gcsim/internal/characters/zibai"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/construct"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/gadget"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func reactionTeam(t *testing.T, key keys.Char, cons int) (*core.Core, *enemy.Enemy) {
	t.Helper()
	c, _ := makeCore(0)
	c.Rand.Seed(1)
	c.Flags.DamageMode = true
	c.Combat.DamageMode = true
	e := enemy.New(c, info.EnemyProfile{Level: 100, HP: 1e6, Pos: info.Coord{R: 1}})
	c.Combat.AddEnemy(e)
	c.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(key, testhelper.TestWeaponKey)
	p.Base.Cons = cons
	if _, err := c.AddChar(p); err != nil {
		t.Fatal(err)
	}
	// Shenhe is a Cryo teammate without constellation effects.
	if key != keys.Shenhe {
		if _, err := c.AddChar(testhelper.DefaultProfile(keys.Shenhe, testhelper.TestWeaponKey)); err != nil {
			t.Fatal(err)
		}
	}
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	return c, e
}

func TestSpecialReactionCritDamageBuffs(t *testing.T) {
	for _, tc := range []struct {
		key     keys.Char
		cons    int
		burst   bool
		frame   int
		status  string
		element attributes.Element
		bonus   float64
	}{
		{keys.Escoffier, 1, false, 0, "escoffier-c1", attributes.Cryo, .6},
		{keys.Faruzan, 6, true, 43, "faruzan-c6", attributes.Anemo, .4},
		{keys.Gorou, 6, false, 34, "gorou-c6", attributes.Geo, .1},
		{keys.Shenhe, 2, true, 47, "shenhe-c2", attributes.Cryo, .15},
	} {
		t.Run(tc.key.String(), func(t *testing.T) {
			c, target := reactionTeam(t, tc.key, tc.cons)
			caster := c.Player.ByIndex(0)
			receiver := len(c.Player.Chars()) - 1
			check := func(ele attributes.Element, want float64) {
				t.Helper()
				tag := attacks.AttackTagReactionStellarSwirl
				if ele == attributes.Geo {
					tag = attacks.AttackTagReactionLunarCrystallize
				}
				attack := info.AttackEvent{Info: info.AttackInfo{AttackTag: tag, ActorIndex: receiver, Element: ele}}
				c.Events.Emit(event.OnSpecialReactionContrib, target, &attack)
				if got := attack.Snapshot.Stats[attributes.CD]; math.Abs(got-want) > 1e-9 {
					t.Fatalf("frame %d %v CD=%g want %g", c.F, ele, got, want)
				}
			}
			check(tc.element, 0)
			action := caster.Skill
			if tc.burst {
				action = caster.Burst
			}
			if _, err := action(nil); err != nil {
				t.Fatal(err)
			}
			for range tc.frame {
				advanceCoreFrame(c)
			}
			check(tc.element, tc.bonus)
			other := attributes.Cryo
			if tc.element == attributes.Cryo {
				other = attributes.Anemo
			}
			check(other, 0)
			c.F = c.Player.ByIndex(receiver).StatusExpiry(tc.status)
			check(tc.element, 0)
		})
	}
}

func TestSpecialReactionRazorC2(t *testing.T) {
	c, target := reactionTeam(t, keys.Razor, 2)
	hit := func(damage float64) {
		c.QueueAttackWithSnap(info.AttackInfo{
			ActorIndex: 1, FlatDmg: damage, IgnoreDefPercent: 1, Element: attributes.Physical, SourceIsSim: true,
		}, info.Snapshot{}, combat.NewSingleTargetHit(target.Key()), 0)
		c.Tasks.Run()
	}
	check := func(actor int, want float64) {
		t.Helper()
		atk := info.AttackEvent{Info: info.AttackInfo{ActorIndex: actor, AttackTag: attacks.AttackTagReactionLunarCharge}}
		c.Events.Emit(event.OnSpecialReactionContrib, target, &atk)
		if got := atk.Snapshot.Stats[attributes.CR]; got != want {
			t.Fatalf("HP %g actor %d CR=%g want %g", target.HP(), actor, got, want)
		}
	}
	hit(700000)
	check(0, 0) // Exactly 30%.
	hit(1)
	check(0, .1)
	check(1, 0)
	c.Combat.DamageMode = false
	check(0, 0)
}

func TestCryoTravelerIcepointWithoutSkill(t *testing.T) {
	for _, key := range []keys.Char{keys.LumineCryo, keys.AetherCryo} {
		t.Run(key.String(), func(t *testing.T) {
			c, target := reactionTeam(t, key, 0)
			w := c.Player.ActiveChar()
			attack := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: 1, AttackTag: attacks.AttackTagDirectStellarSwirl}}
			for i := range 3 {
				c.F = i * 120
				c.Events.Emit(event.OnEnemyDamage, target, attack, 1.0, false)
			}
			if _, err := w.ChargeAttack(nil); err != nil {
				t.Fatal(err)
			}
			for name, want := range map[string]int{"icepoint": 0, "frostglow": 2} {
				if got, err := w.Condition([]string{name}); err != nil || got != want {
					t.Fatalf("%s=%v want %d, err=%v", name, got, want, err)
				}
			}
		})
	}
}

func TestVodyanitsaNewVortexShred(t *testing.T) {
	c, target := reactionTeam(t, keys.Vodyanitsa, 0)
	if _, err := c.Player.ActiveChar().Skill(nil); err != nil {
		t.Fatal(err)
	}
	g := gadget.New(c, target.Pos(), 1, info.GadgetTypStellarVortex)
	c.Events.Emit(event.OnStellarVortex, g)
	if g.GadgetTyp() != info.GadgetTypWanderingVortex || target.ResistModIsActive("vodyanitsa-a1") {
		t.Fatal("the creating hit must precede the new Wandering Vortex's RES reduction")
	}
	advanceCoreFrame(c)
	if !target.ResistModIsActive("vodyanitsa-a1") {
		t.Fatal("expected the Anemo RES reduction on the next frame")
	}
}

func TestVodyanitsaSharedCharges(t *testing.T) {
	c, targets := makeCore(2)
	c.Rand.Seed(1)
	c.Combat.DefaultTarget = targets[0].Key()
	for _, key := range []keys.Char{keys.Vodyanitsa, keys.Shenhe, keys.Barbara} {
		p := testhelper.DefaultProfile(key, testhelper.TestWeaponKey)
		if key == keys.Vodyanitsa {
			p.Stats[attributes.HP] = 65000 // cap A4 at 6500
		}
		if _, err := c.AddChar(p); err != nil {
			t.Fatal(err)
		}
	}
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	w := c.Player.ActiveChar()
	if _, err := w.Skill(nil); err != nil {
		t.Fatal(err)
	}
	for range 35 {
		advanceCoreFrame(c)
	}
	ap := combat.NewCircleHitOnTarget(targets[0], nil, 8)
	c.Events.Emit(event.OnStellarVortexDetonate, 0, &[info.MaxChars]bool{}, &ap, gadget.New(c, info.Point{}, 1, info.GadgetTypWanderingVortex))
	check := func(lead, chorus int) {
		t.Helper()
		for k, want := range map[string]int{"lead-vocal": lead, "chorus": chorus} {
			if got, err := w.Condition([]string{k}); err != nil || got != want {
				t.Fatalf("%s=%v want %d, err=%v", k, got, want, err)
			}
		}
	}
	check(25, 10)
	contributions := 0
	c.Events.Subscribe(event.OnSpecialReactionContrib, func(args ...any) {
		if got := args[1].(*info.AttackEvent).Info.FlatDmg; got != 6500 {
			t.Fatalf("unexpected A4 bonus %g", got)
		}
		contributions++
	}, "a4-check")
	ai := info.AttackInfo{AttackTag: attacks.AttackTagReactionStellarSwirl, Element: attributes.Cryo, Mult: 1, IgnoreDefPercent: 1}
	r := info.SpecialReaction{Contributors: [info.MaxChars]bool{true, true, true}}
	for _, target := range targets {
		r.Target = target
		c.QueueSpecialReactionAttack(r, ai, 0, 0)
	}
	check(23, 8) // Two targets. Both off-field contributors share one charge per target.
	r.Contributors[1] = false
	c.QueueSpecialReactionAttack(r, ai, 0, 3)
	c.Player.SetActive(1)
	for range 3 {
		advanceCoreFrame(c)
	}
	check(23, 7) // At impact, both contributors are now off field.
	if contributions != 8 {
		t.Fatalf("received %d contributions", contributions)
	}
}

func TestLinneaConsumesOneStackPerSharedHit(t *testing.T) {
	c, target := reactionTeam(t, keys.Linnea, 1)
	c.Events.Emit(event.OnMoondriftHarmony, target, &info.AttackEvent{})
	r := info.SpecialReaction{Target: target, Contributors: [info.MaxChars]bool{true, true}}
	ai := info.AttackInfo{AttackTag: attacks.AttackTagReactionLunarCrystallize, Element: attributes.Geo, Mult: 1, IgnoreDefPercent: 1}
	var seen int
	c.Events.Subscribe(event.OnSpecialReactionContrib, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if got := atk.Info.FlatDmg > 0; got != (seen < 12) {
			t.Fatalf("contribution %d flat dmg %v", seen, atk.Info.FlatDmg)
		}
		seen++
	}, "test")
	for range 7 {
		c.QueueSpecialReactionAttack(r, ai, 0, 0)
	}
	if seen != 14 {
		t.Fatalf("got %d contributions", seen)
	}
}

// G119's proximity estimate is an offline comparison. It is deliberately
// excluded from the production attack decision until verified in game.
func TestLinneaC2SharedMembership(t *testing.T) {
	checkLinneaC2SharedMembership(t, nil)
}

func checkLinneaC2SharedMembership(t *testing.T, enableDistanceProbe func(*core.Core)) {
	for _, tc := range []struct {
		name         string
		hasConstruct bool
		distance     float64
	}{
		{"none", false, 0}, {"near", true, 1}, {"far", true, 30},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c, targets := makeCore(1)
			if enableDistanceProbe != nil {
				enableDistanceProbe(c)
			}
			c.Rand.Seed(1)
			e := targets[0]
			c.Combat.DefaultTarget = e.Key()
			for i, key := range []keys.Char{keys.Shenhe, keys.Linnea, keys.Zibai, keys.Barbara} {
				p := testhelper.DefaultProfile(key, testhelper.TestWeaponKey)
				if i == 1 {
					p.Base.Cons = 2
				}
				if _, err := c.AddChar(p); err != nil {
					t.Fatal(err)
				}
			}
			c.Player.SetActive(1)
			if err := c.Init(); err != nil {
				t.Fatal(err)
			}
			if tc.hasConstruct {
				e.SetPos(info.Point{X: tc.distance})
				e.SetAuraDurability(info.ReactionModKeyHydro, 25, 3)
				if !e.TryAddLCr(&info.AttackEvent{Info: info.AttackInfo{ActorIndex: 2, Element: attributes.Geo, Durability: 50}}) {
					t.Fatal("failed to set up moondrifts")
				}
				e.SetPos(info.Point{})
			}
			var nearby bool
			moondrifts, _ := c.Constructs.ConstructsByType(construct.GeoConstructLunarCrystallize)
			for _, m := range moondrifts {
				nearby = nearby || c.Combat.Player().Pos().Distance(m.Pos()) < 16
			}
			if nearby != (tc.name == "near") {
				t.Fatal("invalid proximity fixture")
			}
			var frames []int
			c.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
				atk := args[1].(*info.AttackEvent)
				if atk.Info.AttackTag != attacks.AttackTagReactionLunarCrystallize {
					return
				}
				if atk.Info.ActorIndex != 1 || atk.SpecialReaction.Contributors != [info.MaxChars]bool{false, true, true, true} {
					t.Fatalf("unexpected contributors: %+v", atk.SpecialReaction)
				}
				frames = append(frames, c.F)
			}, "check")
			if _, err := c.Player.ActiveChar().Skill(nil); err != nil {
				t.Fatal(err)
			}
			for range 130 {
				advanceCoreFrame(c)
			}
			var want []int
			if tc.hasConstruct && (enableDistanceProbe == nil || nearby) {
				want = []int{115, 118, 121}
			}
			if !slices.Equal(frames, want) {
				t.Fatalf("C2 hit frames %v, want %v", frames, want)
			}
		})
	}
}
