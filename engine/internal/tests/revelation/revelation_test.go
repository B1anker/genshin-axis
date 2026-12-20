package revelation_test

import (
	"math"
	"slices"
	"strings"
	"testing"

	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/simulation"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

type hit struct {
	frame int
	info.AttackInfo
}
type fixture struct {
	*core.Core
	actor  *character.CharWrapper
	ally   *character.CharWrapper
	target *enemy.Enemy
	hits   []hit
}

func setup(t *testing.T, id keys.Char, cons, unlock int) *fixture {
	t.Helper()
	c, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	if err := simulation.SetupTargetsInCore(c, info.Point{Y: -1}, 1, []info.EnemyProfile{{Level: 100, Pos: info.Coord{R: 1}}}); err != nil {
		t.Fatal(err)
	}
	p := testhelper.DefaultProfile(id, keys.DullBlade)
	p.Base.Cons = cons
	p.Params["revelation"] = unlock
	if _, err := c.AddChar(p); err != nil {
		t.Fatal(err)
	}
	if _, err := c.AddChar(testhelper.DefaultProfile(keys.Bennett, keys.DullBlade)); err != nil {
		t.Fatal(err)
	}
	c.Player.SetActive(0)
	if err := c.Init(); err != nil {
		t.Fatal(err)
	}
	f := &fixture{Core: c, actor: c.Player.ByIndex(0), ally: c.Player.ByIndex(1), target: c.Combat.PrimaryTarget().(*enemy.Enemy)}
	c.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		a := args[1].(*info.AttackEvent)
		f.hits = append(f.hits, hit{c.F, a.Info})
	}, "test-hits")
	return f
}

func (f *fixture) advance(t *testing.T, n int) {
	t.Helper()
	for range n {
		f.F++
		if err := f.Tick(); err != nil {
			t.Fatal(err)
		}
	}
}
func (f *fixture) skill(t *testing.T, params map[string]int) {
	t.Helper()
	if _, err := f.actor.Skill(params); err != nil {
		t.Fatal(err)
	}
}
func (f *fixture) burst(t *testing.T) {
	t.Helper()
	if _, err := f.actor.Burst(nil); err != nil {
		t.Fatal(err)
	}
}
func (f *fixture) attack(t *testing.T) {
	t.Helper()
	if _, err := f.actor.Attack(nil); err != nil {
		t.Fatal(err)
	}
	f.advance(t, 40)
}
func (f *fixture) charge(t *testing.T) {
	t.Helper()
	if _, err := f.actor.ChargeAttack(nil); err != nil {
		t.Fatal(err)
	}
	f.advance(t, 30)
}
func (f *fixture) attacksNamed(name string) []hit {
	var hits []hit
	for _, h := range f.hits {
		if strings.HasPrefix(h.Abil, name) {
			hits = append(hits, h)
		}
	}
	return hits
}
func closeTo(t *testing.T, actual, want float64) {
	t.Helper()
	if math.Abs(actual-want) > 1e-9 || math.IsNaN(actual) {
		t.Fatalf("got %.12f, want %.12f", actual, want)
	}
}

func TestCynoPactsworn(t *testing.T) {
	for _, unlock := range []int{0, 1} {
		f := setup(t, keys.Cyno, 2, unlock)
		f.skill(t, nil)
		if f.actor.StatusIsActive("cyno-q") != (unlock == 1) {
			t.Fatal("E should only grant Pactsworn when unlocked")
		}
		f.advance(t, 17)
		if f.actor.Charges(action.ActionSkill) != 0 || f.actor.Charges(action.ActionSpecialSkill) != 0 {
			t.Fatal("E did not start both cooldowns")
		}
		f.advance(t, 180)
		ok, _ := f.actor.ActionReady(action.ActionSkill, nil)
		if ok != (unlock == 1) || f.actor.Charges(action.ActionSkill) != 0 {
			t.Fatal("ordinary and special E must use separate cooldowns")
		}
		f.burst(t)
		if err := f.actor.NextQueueItemIsValid(keys.Cyno, action.ActionCharge, nil); err == nil {
			t.Fatal("Q followed by immediate CA must fail")
		}
		f.attack(t)
		if err := f.actor.NextQueueItemIsValid(keys.Cyno, action.ActionCharge, nil); err != nil {
			t.Fatal(err)
		}
		f.charge(t)
		if len(f.attacksNamed("Pactsworn Pathclearer Charge")) != 1 {
			t.Fatal("missing burst charge attack")
		}
	}
}

func TestCynoEndseerTimer(t *testing.T) {
	for _, startWithBurst := range []bool{false, true} {
		f := setup(t, keys.Cyno, 2, 1)
		f.actor.AddStatus(reactable.PolestarFieldKey, 1200, false)
		oldDelay := 265
		if startWithBurst {
			f.burst(t)
			oldDelay = 328
		} else {
			f.skill(t, nil)
		}
		f.advance(t, 100)
		f.Events.Emit(event.OnCharacterSwap, 0, 1)
		if f.actor.StatusIsActive("cyno-q") || !f.ally.StatusIsActive("cyno-together-we-rise") {
			t.Fatal("incorrect swap state")
		}
		f.Events.Emit(event.OnCharacterSwap, 1, 0)
		// Reset only the test cooldown to exercise two timer generations in one horizon.
		f.actor.ResetActionCooldown(action.ActionBurst)
		f.burst(t)
		f.advance(t, oldDelay-100)
		if f.actor.StatusIsActive("cyno-a1") {
			t.Fatalf("stale A1 timer fired at %d", f.F)
		}
		f.advance(t, 428-oldDelay)
		if !f.actor.StatusIsActive("cyno-a1") {
			t.Fatal("new A1 timer did not fire")
		}
		f.skill(t, nil)
		f.advance(t, 28)
		bolts := f.attacksNamed("Duststalker Bolt")
		if len(bolts) != 3 || bolts[0].AttackTag != attacks.AttackTagDirectStellarConduct {
			t.Fatalf("got %d bolts", len(bolts))
		}
	}
}

func TestWriothesleyStellar(t *testing.T) {
	for _, unlock := range []int{0, 1} {
		f := setup(t, keys.Wriothesley, 6, unlock)
		f.actor.AddStatus(reactable.PolestarFieldKey, 1200, false)
		f.actor.SetHPByRatio(.8)
		f.skill(t, nil)
		for range 5 {
			f.attack(t)
		}
		f.charge(t)
		if unlock == 0 {
			for _, h := range f.hits {
				if h.AttackTag == attacks.AttackTagDirectStellarConduct {
					t.Fatal("disabled revelation caused stellar hit")
				}
			}
			continue
		}
		for prefix, tag := range map[string]attacks.AttackTag{"Normal 5": attacks.AttackTagWrioSSCN5, "Luster:": attacks.AttackTagWrioSSCCA} {
			hits := f.attacksNamed(prefix)
			if len(hits) != 2 || !slices.Contains(hits[0].AdditionalTags, tag) || hits[0].AttackTag != attacks.AttackTagDirectStellarConduct || hits[1].AttackTag != hits[0].AttackTag {
				t.Fatalf("%s has %d hits or wrong tags", prefix, len(hits))
			}
			closeTo(t, hits[1].Mult/hits[0].Mult, .2)
		}
		closeTo(t, f.actor.DamageReduction(0), .25)
	}
}

func TestWriothesleyBloodAndStacks(t *testing.T) {
	for _, hp := range []float64{.50, .51, .60} {
		for _, count := range []int{4, 5} {
			f := setup(t, keys.Wriothesley, 2, 1)
			f.actor.AddStatus(reactable.PolestarFieldKey, 1200, false)
			f.skill(t, nil)
			for range count {
				f.Player.Drain(info.DrainInfo{ActorIndex: 0, Amount: 1})
			}
			f.actor.SetHPByRatio(hp)
			f.actor.NormalCounter = 4
			f.attack(t)
			h := f.attacksNamed("Normal 5")
			if len(h) != 1 || (h[0].AttackTag == attacks.AttackTagDirectStellarConduct) != (hp > .50) {
				t.Fatalf("wrong N5 state at HP %g", hp)
			}
			// A fresh sample isolates CA from the HP drain on N5.
			f = setup(t, keys.Wriothesley, 2, 1)
			f.actor.AddStatus(reactable.PolestarFieldKey, 1200, false)
			f.skill(t, nil)
			for range count {
				f.Player.Drain(info.DrainInfo{ActorIndex: 0, Amount: 1})
			}
			f.actor.SetHPByRatio(hp)
			f.charge(t)
			h = f.attacksNamed("Luster:")
			if (len(h) == 1) != (hp < .6) {
				t.Fatalf("wrong CA state at HP %g", hp)
			}
			if len(h) == 0 {
				continue
			}
			base := setup(t, keys.Wriothesley, 2, 1)
			base.actor.AddStatus(reactable.PolestarFieldKey, 1200, false)
			base.actor.SetHPByRatio(hp)
			base.charge(t)
			want := 1.
			if count == 5 {
				want = 1.5
			}
			closeTo(t, h[0].Mult/base.attacksNamed("Luster:")[0].Mult, want)
		}
	}
}

func TestMizukiTravelAndExit(t *testing.T) {
	f := setup(t, keys.YumemizukiMizuki, 2, 1)
	em, other := f.actor.NonExtraStat(attributes.EM), f.ally.Stat(attributes.EM)
	f.skill(t, map[string]int{"travel": 9, "skip_ticks": 1})
	closeTo(t, f.actor.Stat(attributes.EM), em*1.1)
	closeTo(t, f.ally.Stat(attributes.EM)-other, em*.1)
	closeTo(t, f.target.TraceModifiers()[attributes.Anemo], -.2)
	extra := make([]float64, attributes.EndStatType)
	extra[attributes.EM] = 500
	f.actor.AddStatMod(character.StatMod{Base: modifier.NewBase("test-extra", -1), AffectedStat: attributes.EM, Extra: true, Amount: func() []float64 { return extra }})
	f.advance(t, 3)
	if ok, _ := f.actor.ActionReady(action.ActionWalk, nil); !ok {
		t.Fatal("walk blocked in Dreamdrifter")
	}
	for _, p := range []map[string]int{{"travel": 5}, nil} {
		if _, err := f.actor.Walk(p); err != nil {
			t.Fatal(err)
		}
	}
	f.advance(t, 35)
	hits := f.attacksNamed("Dreamdrifter Continuous Attack")
	if len(hits) != 1 || hits[0].frame != 38 {
		t.Fatal("cloud must launch after 18 + 15 frames and travel five frames")
	}
	closeTo(t, f.ally.Stat(attributes.EM)-other, em*.1)
	if _, err := f.actor.Walk(map[string]int{"skip_ticks": 2}); err != nil {
		t.Fatal(err)
	}
	f.advance(t, 74)
	hits = f.attacksNamed("Dreamdrifter Continuous Attack")
	if len(hits) != 2 || hits[1].frame != 112 {
		t.Fatal("changing skip_ticks discarded travel")
	}
	f.Events.Emit(event.OnCharacterSwap, 0, 1)
	f.advance(t, 90)
	closeTo(t, f.ally.Stat(attributes.EM), other)
	closeTo(t, f.target.TraceModifiers()[attributes.Anemo], 0)
	if len(f.attacksNamed("Dreamdrifter Continuous Attack")) != 2 {
		t.Fatal("cloud task survived exit")
	}
}

func TestWriothesleySkillDuration(t *testing.T) {
	f := setup(t, keys.Wriothesley, 2, 1)
	base := f.actor.Stat(attributes.ATKP)
	f.actor.AddStatus(reactable.PolestarFieldKey, 1200, false)
	f.actor.SetHPByRatio(.5)
	f.skill(t, nil)
	f.charge(t)
	f.advance(t, 600)
	if !f.actor.StatusIsActive("wriothesley-e") {
		t.Fatal("C1 did not extend Chilling Penalty")
	}
	closeTo(t, f.actor.Stat(attributes.ATKP)-base, .06)
	f.Events.Emit(event.OnCharacterSwap, 0, 1)
	closeTo(t, f.actor.Stat(attributes.ATKP), base)
}

func TestMizukiC6(t *testing.T) {
	for _, em := range []float64{400, 750, 1200} {
		f := setup(t, keys.YumemizukiMizuki, 6, 1)
		cr, cd := f.actor.Stat(attributes.CR), f.actor.Stat(attributes.CD)
		bonus := make([]float64, attributes.EndStatType)
		bonus[attributes.EM] = em - f.actor.NonExtraStat(attributes.EM)
		f.actor.AddStatMod(character.StatMod{Base: modifier.NewBase("test-em", -1), AffectedStat: attributes.EM, Amount: func() []float64 { return bonus }})
		f.skill(t, nil)
		f.advance(t, 31)
		want := min(max(em-500, 0), 500.)
		closeTo(t, f.actor.Stat(attributes.CR)-cr, want*.0004)
		closeTo(t, f.actor.Stat(attributes.CD)-cd, want*.0016)
		// Apply the shared bonus once to each participant and remove it
		// immediately on exit, independently of the personal EM bonus.
		for _, active := range []bool{true, false} {
			if !active {
				f.Events.Emit(event.OnCharacterSwap, 0, 1)
			}
			for i := range 2 {
				ae := &info.AttackEvent{Info: info.AttackInfo{ActorIndex: i, AttackTag: attacks.AttackTagReactionStellarSwirl}}
				f.Events.Emit(event.OnSpecialReactionContrib, f.target, ae)
				if active {
					closeTo(t, ae.Snapshot.Stats[attributes.CR], .1)
					closeTo(t, ae.Snapshot.Stats[attributes.CD], .2)
				} else {
					closeTo(t, ae.Snapshot.Stats[attributes.CR], 0)
					closeTo(t, ae.Snapshot.Stats[attributes.CD], 0)
				}
			}
		}
	}
}
