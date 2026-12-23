package simulation

import (
	"testing"

	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/keys"
	"github.com/genshinsim/gcsim/pkg/core/player"
	"github.com/genshinsim/gcsim/pkg/testhelper"
)

func hpTeam(t *testing.T, partner keys.Char) *Simulation {
	t.Helper()
	cfg := &info.ActionList{
		Targets:          []info.EnemyProfile{{Level: 100, Pos: info.Coord{Y: 1, R: 1}}},
		InitialPlayerPos: info.Coord{R: 1},
		Characters: []info.CharacterProfile{
			testhelper.DefaultProfile(keys.Kaeya, keys.DullBlade),
			testhelper.DefaultProfile(partner, keys.DullBlade),
		},
		InitialChar: keys.Kaeya,
		Settings:    info.SimulatorSettings{Duration: 10, Delays: info.Delays{Swap: 2}},
	}
	cfg.Characters[1].Base.Cons = 6
	c, err := NewCore(1, false, cfg)
	if err != nil {
		t.Fatal(err)
	}
	s, err := setup(cfg, c)
	if err != nil {
		t.Fatal(err)
	}
	s.syncEval = true
	return s
}

func TestZeroHPForcedActionsAndPendingSwap(t *testing.T) {
	s := hpTeam(t, keys.Anastasya)
	p := s.C.Player
	s.C.Events.Subscribe(event.OnActionFailed, func(...any) {
		t.Error("a skipped action should not count as waiting for a cooldown")
	}, "zero-hp")
	p.SetActive(1)
	p.ActiveChar().SetHPByRatio(0)
	p.ByIndex(0).AddStatus("anastasya-doom-ready", 60, false)
	if err := p.ReadyCheck(action.ActionSkill, keys.Anastasya, nil); err != player.ErrCharacterDeceased {
		t.Fatalf("skill readiness: %v", err)
	}
	if err := p.Exec(action.ActionSkill, keys.Anastasya, nil); err != player.ErrCharacterDeceased {
		t.Fatalf("forced skill: %v", err)
	}
	if err := p.SetAirborne(player.AirborneStellarSwirl); err != nil {
		t.Fatal(err)
	}
	if err := s.execAction(&action.Eval{Action: action.ActionSwap, Char: keys.Kaeya}); err != nil {
		t.Fatal(err)
	}
	if p.Active() != 0 || s.C.F != 2 || p.Airborne() != player.Grounded {
		t.Fatalf("expected swap without an implicit skill, active=%d frame=%d", p.Active(), s.C.F)
	}
	if err := p.Exec(action.ActionSwap, keys.Anastasya, nil); err != player.ErrCharacterDeceased {
		t.Fatalf("forced swap: %v", err)
	}
	p.ByIndex(1).SetHPByAmount(1)
	if err := p.Exec(action.ActionSwap, keys.Anastasya, nil); err != nil {
		t.Fatal(err)
	}
	p.ByIndex(1).SetHPByRatio(0)
	if _, err := s.advanceFrames(2, nil); err != nil || p.Active() != 0 {
		t.Fatalf("target fell during swap, active=%d err=%v", p.Active(), err)
	}
}

func TestMualaniAttackCooldownStillWaits(t *testing.T) {
	s := hpTeam(t, keys.Mualani)
	p := s.C.Player
	p.SetActive(1)
	if _, err := p.ActiveChar().Skill(nil); err != nil {
		t.Fatal(err)
	}
	if _, err := s.advanceFrames(2, nil); err != nil {
		t.Fatal(err)
	}
	p.ActiveChar().SetCD(action.ActionAttack, 60)
	if err := p.ReadyCheck(action.ActionAttack, keys.Mualani, nil); err != player.ErrActionNotReady {
		t.Fatalf("expected a retryable attack cooldown, got %v", err)
	}
}

func TestC6ReviveCooldown(t *testing.T) {
	for _, partner := range []keys.Char{keys.Barbara, keys.Dahlia} {
		t.Run(partner.String(), func(t *testing.T) {
			s := hpTeam(t, partner)
			active, support := s.C.Player.ActiveChar(), s.C.Player.ByIndex(1)
			want := 1.0
			if partner == keys.Dahlia {
				support.AddStatus("dahlia-favonian-favor", 60, false)
				want = active.MaxHP()
			}
			active.SetHPByRatio(0)
			support.Drain(&info.DrainInfo{ActorIndex: 1, Amount: 1})
			if active.CurrentHPRatio() != 0 {
				t.Fatal("off-field damage revived the active character")
			}
			active.SetHPByRatio(1)
			active.Drain(&info.DrainInfo{ActorIndex: 0, Amount: 1})
			lethal := &info.DrainInfo{ActorIndex: 0, Amount: active.MaxHP() + 1}
			active.Drain(lethal)
			if active.CurrentHPRatio() != want/active.MaxHP() {
				t.Fatalf("first lethal hit: got %v HP, want %v", active.CurrentHP(), want)
			}
			active.Drain(lethal)
			if active.CurrentHPRatio() != 0 {
				t.Fatal("second lethal hit bypassed the cooldown")
			}
		})
	}
}
