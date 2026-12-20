package characters

import (
	"math"
	"math/rand"
	"testing"

	_ "github.com/genshinsim/gcsim/internal/characters/alyosha"
	_ "github.com/genshinsim/gcsim/internal/characters/diona"
	_ "github.com/genshinsim/gcsim/internal/characters/illuga"
	_ "github.com/genshinsim/gcsim/internal/characters/linnea"
	_ "github.com/genshinsim/gcsim/internal/characters/zibai"
	"github.com/genshinsim/gcsim/internal/weapons/common"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func fieldTeam(t *testing.T, lead keys.Char, cons int, others ...keys.Char) *core.Core {
	t.Helper()
	c, trgs := makeCore(1)
	c.Rand.Seed(1)
	c.Combat.DefaultTarget = trgs[0].Key()
	for i, k := range append([]keys.Char{lead}, others...) {
		p := testhelper.DefaultProfile(k, testhelper.TestWeaponKey)
		if i == 0 {
			p.Base.Cons = cons
		}
		if _, err := c.AddChar(p); err != nil {
			t.Fatal(err)
		}
	}
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	return c
}

func TestZibaiEnhancedParticle(t *testing.T) {
	for seed := int64(1); seed <= 12; seed++ {
		c := fieldTeam(t, keys.Zibai, 0)
		w := c.Player.ActiveChar()
		w.AddStatus("zibai-skill", 300, true)
		c.Rand.Seed(seed)
		// The damage roll and normal attack energy proc precede the particle roll.
		rolls := rand.New(rand.NewSource(seed))
		rolls.Float64()
		rolls.Float64()
		want := rolls.Float64() <= .67
		count := 0
		c.Events.Subscribe(event.OnParticleReceived, func(args ...any) {
			p := args[0].(character.Particle)
			if p.Source != "zibai" || p.Num != 1 || p.Ele != attributes.Geo || p.Produced != 11 {
				t.Fatalf("seed %d: particle %+v", seed, p)
			}
			count++
		}, "check")
		if _, err := w.Attack(nil); err != nil {
			t.Fatal(err)
		}
		for range 130 {
			advanceCoreFrame(c)
		}
		if (count == 1) != want || count > 1 || w.StatusIsActive("zibai-particle-icd") != want {
			t.Fatalf("seed %d: count=%d expected proc=%v", seed, count, want)
		}
		advanceCoreFrame(c)
		if w.StatusIsActive("zibai-particle-icd") {
			t.Fatal("particle cooldown exceeded 120 frames")
		}
	}
}

func TestZibaiExit(t *testing.T) {
	c := fieldTeam(t, keys.Zibai, 4, keys.Diona)
	w := c.Player.ActiveChar()
	w.AddStatus("zibai-skill", 300, true)
	w.AddStatus("zibai-c4", 300, false)
	if _, err := w.Attack(nil); err != nil {
		t.Fatal(err)
	}
	if w.NextNormalCounter() != 2 {
		t.Fatal("expected next attack to be N2")
	}
	c.Events.Emit(event.OnCharacterSwap, 0, 1)
	if w.NextNormalCounter() != 1 || w.StatusIsActive("zibai-c4") || w.StatusIsActive("zibai-skill") {
		t.Fatal("phase, fourth-hit buff or normal chain survived swap")
	}
}

func TestZibaiLithicAndAlyoshaMoonsign(t *testing.T) {
	c := fieldTeam(t, keys.Alyosha, 0, keys.Zibai)
	if n := c.Player.GetMoonsignLevel(); n != 1 {
		t.Errorf("Alyosha raised moonsign to %d", n)
	}
	holder := c.Player.ActiveChar()
	before := holder.Stat(attributes.CR)
	if _, err := common.NewLithic().NewWeapon(c, holder, info.WeaponProfile{Refine: 1}); err != nil {
		t.Fatal(err)
	}
	c.Events.Emit(event.OnInitialize)
	if delta := holder.Stat(attributes.CR) - before; math.Abs(delta-.03) > 1e-9 {
		t.Errorf("Zibai lithic CR=%g", delta)
	}
}

func TestIllugaC4AfterBurst(t *testing.T) {
	for _, cons := range []int{0, 4} {
		c := fieldTeam(t, keys.Illuga, cons, keys.Diona)
		w := c.Player.ActiveChar()
		def := w.TotalDef(false)
		seen := false
		c.Events.Subscribe(event.OnApplyAttack, func(args ...any) {
			atk := args[0].(*info.AttackEvent)
			if atk.Info.Abil != "Shadowless Reflection" {
				return
			}
			seen = true
			if w.StatModIsActive("illuga-c4") || atk.Snapshot.Stats.TotalDEF() != def {
				t.Fatalf("C%d burst used its own defense buff", cons)
			}
		}, "check")
		if _, err := w.Burst(nil); err != nil {
			t.Fatal(err)
		}
		for range 48 {
			advanceCoreFrame(c)
		}
		if !seen {
			t.Fatal("burst did not land")
		}
		if cons == 0 {
			continue
		}
		if math.Abs(w.TotalDef(false)-def-200) > 1e-7 {
			t.Fatal("missing defense buff after hit")
		}
		c.Player.SetActive(1)
		for range 60 {
			advanceCoreFrame(c)
		}
		if !c.Player.ActiveChar().StatModIsActive("illuga-c4") {
			t.Fatal("missing refresh on active teammate")
		}
		for range 6 {
			advanceCoreFrame(c)
		}
		if w.StatModIsActive("illuga-c4") {
			t.Fatal("old recipient still buffed")
		}
	}
}

func TestDionaC6Expiry(t *testing.T) {
	for key, tag := range map[string]attacks.AttackTag{
		reactable.PolestarFieldKey: attacks.AttackTagDirectStellarConduct,
		reactable.RadianceSwirlKey: attacks.AttackTagReactionStellarSwirl,
	} {
		t.Run(key, func(t *testing.T) {
			c := fieldTeam(t, keys.Diona, 6, keys.Illuga)
			w := c.Player.ActiveChar()
			w.AddStatus(key, 600, false)
			if _, err := w.Burst(nil); err != nil {
				t.Fatal(err)
			}
			ai := info.AttackInfo{AttackTag: tag}
			for range 118 {
				advanceCoreFrame(c)
			}
			c.Player.SetActive(1)
			for range 119 {
				advanceCoreFrame(c)
			}
			if w.ReactBonus(ai) != .4 {
				t.Fatal("bonus missing before expiry")
			}
			advanceCoreFrame(c)
			if w.ReactBonus(ai) != 0 || c.Player.ActiveChar().ReactBonus(ai) != .4 {
				t.Fatal("bonus did not expire independently")
			}
		})
	}
}

func TestLinneaRecast(t *testing.T) {
	for _, inputs := range []string{"AAA", "EEE", "AEA", "EAE"} {
		t.Run(inputs, func(t *testing.T) {
			c := fieldTeam(t, keys.Linnea, 0)
			w := c.Player.ActiveChar()
			hammers := 0
			c.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
				if args[1].(*info.AttackEvent).Info.Abil == "Lumi Million Ton Crush" {
					hammers++
				}
			}, "check")
			move, err := w.Skill(nil)
			if err != nil {
				t.Fatal(err)
			}
			for _, input := range inputs {
				if move.Frames(action.ActionAttack) != move.Frames(action.ActionSkill) || move.CanQueueAfter > move.Frames(action.ActionSkill) {
					t.Fatal("A and E must enter the same recast window")
				}
				for range move.Frames(action.ActionSkill) {
					advanceCoreFrame(c)
				}
				act := w.Skill
				if input == 'A' {
					act = w.Attack
				}
				move, err = act(nil)
				if err != nil || move.State != action.SkillState {
					t.Fatal("expected feed action", err)
				}
			}
			for range 60 {
				advanceCoreFrame(c)
			}
			if w.StatusIsActive("linnea-skill-recast") || hammers != 1 || w.Charges(action.ActionSkill) != 0 {
				t.Fatalf("hammers=%d, charges=%d", hammers, w.Charges(action.ActionSkill))
			}
			move, err = w.Attack(nil)
			if err != nil || move.State != action.NormalAttackState {
				t.Fatal("expected normal after recasts")
			}
		})
	}
}

func TestIllugaC4SupersededTicker(t *testing.T) {
	c := fieldTeam(t, keys.Illuga, 4, keys.Diona)
	w := c.Player.ActiveChar()
	if _, err := w.Burst(nil); err != nil {
		t.Fatal(err)
	}
	// Recast after the cooldown, offset from the original pulse grid.
	for range 920 {
		advanceCoreFrame(c)
	}
	if _, err := w.Burst(nil); err != nil {
		t.Fatal(err)
	}
	for range 48 {
		advanceCoreFrame(c)
	}
	c.Player.SetActive(1)
	for range 40 {
		advanceCoreFrame(c)
	} // old pulse would land here
	if c.Player.ActiveChar().StatModIsActive("illuga-c4") {
		t.Fatal("old C4 pulse survived recast")
	}
	for range 20 {
		advanceCoreFrame(c)
	}
	if !c.Player.ActiveChar().StatModIsActive("illuga-c4") {
		t.Fatal("new C4 pulse did not land")
	}
}

func TestDionaRevelationWindow(t *testing.T) {
	for _, hold := range []int{0, 1} {
		c := fieldTeam(t, keys.Diona, 2)
		w := c.Player.ActiveChar()
		var hits int
		c.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
			if args[1].(*info.AttackEvent).Info.Abil == "Icy Paw (Revelation)" {
				hits++
			}
		}, "check")
		if _, err := w.Skill(map[string]int{"hold": hold}); err != nil {
			t.Fatal(err)
		}
		for range 1230 {
			switch c.F {
			case 50, 259, 260, 1200:
				c.Events.Emit(event.OnSuperconduct, c.Combat.PrimaryTarget(), &info.AttackEvent{})
			}
			advanceCoreFrame(c)
		}
		if hits != 6 {
			t.Fatalf("hold=%d: expected two triples, got %d", hold, hits)
		}
	}
}

func TestLinneaC4Defense(t *testing.T) {
	for _, cons := range []int{3, 4} {
		c := fieldTeam(t, keys.Linnea, cons, keys.Diona, keys.Zibai)
		var before [3]float64
		for i, w := range c.Player.Chars() {
			before[i] = w.Stat(attributes.DEFP)
		}
		trigger := func() {
			c.Events.Emit(event.OnMoondriftHarmony, c.Combat.PrimaryTarget(), &info.AttackEvent{})
		}
		check := func(want ...float64) {
			t.Helper()
			for i, w := range c.Player.Chars() {
				bonus := want[i]
				if cons < 4 {
					bonus = 0
				}
				got := w.Stat(attributes.DEFP) - before[i]
				if math.Abs(got-bonus) > 1e-8 {
					t.Fatalf("C%d frame %d char %d: DEF bonus %g, want %g", cons, c.F, i, got, bonus)
				}
			}
		}
		check(0, 0, 0)
		trigger()
		check(.5, 0, 0)
		c.Player.SetActive(1)
		check(.25, .25, 0)
		for range 100 {
			advanceCoreFrame(c)
		}
		trigger()
		check(.25, .25, 0)
		c.Player.SetActive(2)
		for range 299 {
			advanceCoreFrame(c)
		}
		check(.25, 0, .25)
		advanceCoreFrame(c)
		check(0, 0, 0)
	}
}
