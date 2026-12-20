package characters

import (
	"math"
	"slices"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

const hunterMark = "alyohsa-hunters-mark"

// Pin the existing hitmark and snapshotted 120-frame cadence independently
// of G053's proposed six-frame delay and G081's C2 mark placement.
func TestAlyoshaMarkConsumption(t *testing.T) {
	c, targets := makeCore(2)
	c.Rand.Seed(1)
	c.Combat.DefaultTarget = targets[0].Key()
	if _, err := c.AddChar(testhelper.DefaultProfile(keys.Alyosha, testhelper.TestWeaponKey)); err != nil {
		t.Fatal(err)
	}
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	w := c.Player.ActiveChar()
	initial := w.Stat(attributes.ATKP)
	particles := 0
	var waves, bites []int
	c.Events.Subscribe(event.OnParticleReceived, func(args ...any) {
		p := args[0].(character.Particle)
		if p.Source != "alyosha" || p.Ele != attributes.Electro || p.Num != 5 || p.Produced != 18 {
			t.Fatalf("unexpected particles %+v", p)
		}
		particles++
	}, "alyosha-particles")
	c.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		if args[0] != targets[0] {
			return
		}
		a := args[1].(*info.AttackEvent)
		switch a.Info.Abil {
		case "Burst":
			waves = append(waves, c.F)
		case "Tugarin":
			bites = append(bites, c.F)
		default:
			return
		}
		if a.Snapshot.Stats[attributes.ATKP] != initial {
			t.Errorf("field resnapshotted at frame %d", c.F)
		}
	}, "alyosha-bites")
	if _, err := w.Skill(nil); err != nil {
		t.Fatal(err)
	}
	for c.F < 17 {
		advanceCoreFrame(c)
	}
	for _, e := range targets {
		if e.StatusIsActive(hunterMark) {
			t.Fatal("pre-hit mark")
		}
	}
	advanceCoreFrame(c)
	for _, e := range targets {
		if !e.StatusIsActive(hunterMark) {
			t.Fatal("skill missed its hit-frame mark")
		}
	}
	for c.F < 30 {
		advanceCoreFrame(c)
	}
	if _, err := w.Burst(nil); err != nil {
		t.Fatal(err)
	}
	for c.F < 147 {
		advanceCoreFrame(c)
	}
	for _, e := range targets {
		if !e.StatusIsActive(hunterMark) {
			t.Fatal("mark lost before bite")
		}
	}
	advanceCoreFrame(c)
	for _, e := range targets {
		if e.StatusIsActive(hunterMark) {
			t.Fatal("bite left a mark behind")
		}
	}
	if math.Abs(w.Stat(attributes.ATKP)-initial-.1166) > 1e-8 || particles != 1 {
		t.Fatalf("two targets gave ATK=%g particle batches=%d", w.Stat(attributes.ATKP)-initial, particles)
	}
	for c.F < 1047 {
		advanceCoreFrame(c)
	}
	if !slices.Equal(waves, []int{109, 229, 349, 469, 589, 709, 829}) || !slices.Equal(bites, []int{148, 268, 388, 508, 628, 748, 868}) {
		t.Fatalf("main %v bites %v", waves, bites)
	}
	if w.Stat(attributes.ATKP) == initial {
		t.Fatal("buff expired early")
	}
	advanceCoreFrame(c)
	if w.Stat(attributes.ATKP) != initial {
		t.Fatal("unmarked bite refreshed buff")
	}
}

func TestAlyoshaC6ActiveBuff(t *testing.T) {
	c := fieldTeam(t, keys.Alyosha, 6, keys.Diona)
	w, ally := c.Player.ActiveChar(), c.Player.ByIndex(1)
	e := c.Combat.PrimaryTarget().(*enemy.Enemy)
	w.AddStatus(reactable.PolestarFieldKey, 1000, false)
	ally.SetHPByRatio(.5)
	preHP := ally.CurrentHP()
	atk := info.AttackInfo{AttackTag: attacks.AttackTagDirectStellarConduct}
	check := func(stacks int) {
		t.Helper()
		if e.StatusIsActive(hunterMark) {
			t.Fatalf("unexpected C2 mark at frame %d", c.F)
		}
		for i, char := range c.Player.Chars() {
			n := stacks
			if i != c.Player.Active() {
				n = 0
			}
			em := 100.
			if n == 2 {
				em += 100
			}
			if math.Abs(char.Stat(attributes.ATKP)-char.BaseStats[attributes.ATKP]-.1484*float64(n)) > 1e-8 || char.Stat(attributes.EM) != em || math.Abs(char.ReactBonus(atk)-.2*float64(n)) > 1e-8 {
				t.Fatalf("frame %d char %d expected %d stacks, ATK=%g EM=%g react=%g", c.F, i, n, char.Stat(attributes.ATKP), char.Stat(attributes.EM), char.ReactBonus(atk))
			}
		}
	}
	if _, err := w.Burst(nil); err != nil {
		t.Fatal(err)
	}
	for c.F < 79 {
		advanceCoreFrame(c)
	}
	check(0)
	if ally.CurrentHP() <= preHP {
		t.Fatal("C4 failed to heal lowest HP ally")
	}
	for c.F < 117 {
		advanceCoreFrame(c)
	}
	check(0)
	advanceCoreFrame(c)
	check(1)
	c.Player.SetActive(1)
	check(1)
	for c.F < 238 {
		advanceCoreFrame(c)
	}
	check(2)
	for c.F < 358 {
		advanceCoreFrame(c)
	}
	check(2)
	c.Player.SetActive(0)
	check(2)
}

func TestAlyoshaHandoffInvalidatesOutgoingBite(t *testing.T) {
	c := fieldTeam(t, keys.Alyosha, 2)
	w := c.Player.ActiveChar()
	var bites []int
	c.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		if args[1].(*info.AttackEvent).Info.Abil == "Tugarin" {
			bites = append(bites, c.F)
		}
	}, "alyosha-bites")
	if _, err := w.Burst(nil); err != nil {
		t.Fatal(err)
	}
	for c.F < 95 {
		advanceCoreFrame(c)
	}
	// Isolate field replacement while a bite is in flight.
	w.ResetActionCooldown(action.ActionBurst)
	if _, err := w.Burst(nil); err != nil {
		t.Fatal(err)
	}
	for c.F < 212 {
		advanceCoreFrame(c)
	}
	if len(bites) > 0 || w.StatusIsActive("alyohsa-hunters-precision") {
		t.Fatal("superseded bite dealt damage or activated the buff")
	}
	advanceCoreFrame(c)
	if !slices.Equal(bites, []int{213}) || !w.StatusIsActive("alyohsa-hunters-precision") {
		t.Fatal("replacement bite did not consume its C2 mark")
	}
}
