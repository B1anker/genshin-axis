package vesna

import (
	"slices"
	"testing"

	"github.com/genshinsim/gcsim/pkg/avatar"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/reactable"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func init() { testhelper.RegisterTestWeapon() }

func TestC1LastSpiritBlade(t *testing.T) {
	s, err := core.New(core.Opt{Seed: 1})
	if err != nil {
		t.Fatal(err)
	}
	s.Combat.SetPlayer(avatar.New(s, info.Point{}, 1))
	e := enemy.New(s, info.EnemyProfile{Level: 100, Pos: info.Coord{Y: 1, R: 1}})
	s.Combat.AddEnemy(e)
	s.Combat.DefaultTarget = e.Key()
	p := testhelper.DefaultProfile(keys.Vesna, testhelper.TestWeaponKey)
	p.Base.Cons = 1
	if _, err := s.AddChar(p); err != nil {
		t.Fatal(err)
	}
	s.Player.SetActive(0)
	if err := s.Init(); err != nil {
		t.Fatal(err)
	}
	c := s.Player.ActiveChar().Character.(*char)
	c.AddStatus(reactable.RadianceSwirlKey, 1000, false)
	if _, err := c.Skill(nil); err != nil {
		t.Fatal(err)
	}
	// Give enough essence for both lower levels and all four max-level casts.
	for range 6 {
		for range 80 {
			s.F++
			s.Tick()
		}
		c.addSwordEssence(maxSwordEssence)
		if ready, _ := c.ActionReady(action.ActionSkill, nil); !ready {
			t.Fatal("skill ended before the fourth max-level cast")
		}
		if _, err := c.Skill(nil); err != nil {
			t.Fatal(err)
		}
	}
	if ready, _ := c.ActionReady(action.ActionSkill, nil); ready || c.StatusIsActive(skillKey) {
		t.Fatal("fourth max-level cast must end the stance even with spare essence")
	}
	for _, ai := range []info.AttackInfo{
		{AttackTag: attacks.AttackTagReactionStellarSwirl},
		{AttackTag: attacks.AttackTagDirectStellarSwirl, Abil: "Burst" + stellarSwirlText},
		{AttackTag: attacks.AttackTagDirectStellarSwirl, ICDGroup: attacks.ICDGroupVesnaSkill, Abil: "Windborne Blade: Transpose Spirit Blade (C6)" + stellarSwirlText},
	} {
		if got := c.ReactBonus(ai); got != 0 {
			t.Errorf("unexpected C1 bonus %g on %q after stance ended", got, ai.Abil)
		}
	}
	var frames []int
	var last info.AttackInfo
	cast := s.F
	s.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		ai := args[1].(*info.AttackEvent).Info
		if ai.AttackTag != attacks.AttackTagDirectStellarSwirl {
			return
		}
		frames = append(frames, s.F-cast)
		last = ai
		if got := c.ReactBonus(ai); got != 0.2 {
			t.Errorf("frame %d %s: C1 bonus %g, want 0.2", s.F, ai.Abil, got)
		}
	}, "check-c1")
	for range skillSpirit3FinalHitmark + 1 {
		s.F++
		s.Tick()
	}
	if !slices.Equal(frames, []int{24, 33, 41, 50, 70}) {
		t.Fatalf("unexpected Spirit Blade frames %v", frames)
	}
	if got := c.ReactBonus(last); got != 0 {
		t.Fatalf("C1 bonus %g still active after final hit", got)
	}
}
