// Additional methods for KQM 9ce7ab8's Danica. This package fragment is
// appended by danica.mjs. The pinned engine owns its tables and hit timing.
// Reference: data/characters/danica.json, in particular N11470001-4.
// https://www.miyoushe.com/planet/article/80294033
package danica

import (
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/player/shield"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

import (
	tmpl "github.com/genshinsim/gcsim/internal/template/character"
	"github.com/genshinsim/gcsim/pkg/core"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
)

type char struct {
	*tmpl.Character
	extraState
	will         float64
	skillSrc     int
	doEntrySkill bool
	a4Buff       []float64
}

type extraState struct {
	burstATK   float64
	burstWill  bool
	burstStart int
	frameScale int
	n3Gap      int
	purges     int
	c2Entered  bool
	hymns      [4]int
}

const (
	purgeName  = "Will to Purge (Stellar-Conduct)"
	c2OrderKey = "danica-c2-order"
	c4Cooldown = "danica-c4-cd"
)

func (c *char) Condition(fields []string) (any, error) {
	switch fields[0] {
	case "will":
		if c.StatusIsActive(skillKey) {
			return c.will, nil
		}
		return 0, nil
	case "purges":
		if c.getMaid() == maidCombat {
			return c.purges, nil
		}
		return 0, nil
	default:
		return c.Character.Condition(fields)
	}
}

func (c *char) c2Opening() bool {
	return c.Base.Cons >= 2 && !c.c2Entered
}

func (c *char) canPurge() bool {
	return c.Core.Player.Active() == c.Index() && c.StatusIsActive(skillKey) &&
		c.getMaid() != maidDefend && c.will >= willMax
}

func (c *char) ActionReady(a action.Action, p map[string]int) (bool, action.Failure) {
	switch a {
	case action.ActionSkill:
		if c.canPurge() || c.c2Opening() {
			return true, action.NoFailure
		}
	case action.ActionCharge:
		// Only the C2 order has a validated animation and damage model.
		if !c.StatusIsActive(c2OrderKey) {
			return false, action.Unsupported
		}
		return true, action.NoFailure
	}
	return c.Character.ActionReady(a, p)
}

func (c *char) ChargeAttack(p map[string]int) (action.Info, error) {
	if c.StatusIsActive(c2OrderKey) {
		return c.purge(true)
	}
	return c.Character.ChargeAttack(p)
}

func (c *char) summonAnchor(reset bool) {
	if !reset && c.StatusIsActive(skillKey) {
		return
	}
	c.skillSrc = c.Core.F
	c.will = 0
	c.purges = 0
	c.AddStatus(skillKey, 25*60, true)
	c.a1OnSkill()
	c.refreshHymns()
}

func (c *char) refreshHymns() {
	if c.Base.Cons < 2 {
		return
	}
	for i := range c.hymns {
		c.hymns[i] = 10
	}
}

func (c *char) endShield() {
	if s, ok := c.Core.Player.Shields.Get(shield.DanicaSkill).(*danicaShield); ok {
		// Shield.Tick checks equality; expire on the next frame.
		s.Expires = c.Core.F + 1
	}
}

// A3 has two hits. Only one successful contact of each normal can grant
// Will, even if that contact hits several enemies.
func (c *char) anchorWillCB() func(info.AttackCB) {
	gained := false
	return func(a info.AttackCB) {
		if gained || a.Target.Type() != info.TargettableEnemy || c.Core.Player.Active() != c.Index() ||
			!c.StatusIsActive(skillKey) || c.getMaid() == maidDefend {
			return
		}
		gained = true
		amount := 25
		if c.Base.Ascension >= 4 {
			amount += 25 * min(3, c.purges)
		}
		c.addExcite(float64(amount))
	}
}

func (c *char) scaled(n int) int { return (n*c.frameScale + 50) / 100 }

func (c *char) purge(order bool) (action.Info, error) {
	c.will = 0
	if order {
		c.DeleteStatus(c2OrderKey)
		c.DeleteStatus(maidDefendKey)
		c.DeleteStatus(burstKey)
		c.DeleteStatMod(a4Key)
		c.endShield()
		c.refreshHymns()
	}
	if c.getMaid() != maidCombat {
		c.AddStatus(maidCombatKey, c.StatusDuration(skillKey), true)
		if c.Base.Cons >= 4 {
			c.newShield()
		}
	}
	c.purges++
	c.refillWill()
	c.c1OnSkillEntry()
	last := c.purges == 5
	scale := skillPurge[c.TalentLvlSkill()]
	if order {
		scale *= 1.5
	}
	// The pinned build has no measured Purge action table. Reuse its
	// 42f impact and 60f animation for the other special skill, Protect.
	c.QueueCharTask(func() {
		ai := info.AttackInfo{
			ActorIndex: c.Index(), Abil: purgeName,
			AttackTag: attacks.AttackTagDirectStellarConduct,
			Element:   attributes.Electro, Mult: scale, IgnoreDefPercent: 1,
		}
		if c.burstActive() && c.getMaid() == maidCombat {
			bonus := burstPurge[c.TalentLvlBurst()]
			if c.Base.Cons >= 1 {
				bonus *= 2.2
			}
			ai.Mult *= 1 + bonus
		}
		c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 2), 0, 0)
		if last {
			// Resolve the fifth hit with the anchor's bonuses first.
			c.QueueCharTask(func() {
				c.DeleteStatus(skillKey)
				c.DeleteStatus(maidCombatKey)
				c.DeleteStatus(burstKey)
				c.endShield()
			}, 1)
		}
	}, c.scaled(skillEntryHitmark))
	return action.Info{
		Frames:          func(next action.Action) int { return c.scaled(skillEntryFrames[next]) },
		AnimationLength: c.scaled(skillEntryFrames[action.InvalidAction]),
		CanQueueAfter:   c.scaled(skillEntryFrames[action.ActionDash]),
		State:           action.SkillState,
	}, nil
}

func (c *char) willInit() {
	c.Core.Events.Subscribe(event.OnCharacterSwap, func(args ...any) {
		if args[0].(int) != c.Index() {
			return
		}
		c.DeleteStatus(c2OrderKey)
		if c.getMaid() == maidCombat {
			c.endShield()
		}
	}, "danica-leave")

	if c.Base.Ascension >= 4 {
		speed := make([]float64, attributes.EndStatType)
		c.AddStatMod(character.StatMod{
			Base: modifier.NewBase("danica-a4-speed", -1), AffectedStat: attributes.AtkSpd,
			Amount: func() []float64 {
				if c.getMaid() != maidCombat {
					return nil
				}
				speed[attributes.AtkSpd] = 0.2 * float64(min(3, c.purges))
				return speed
			},
		})
	}
	// A cast before entering Combat can refill Will on the first Purge.
	c.Core.Events.Subscribe(event.OnTick, func(args ...any) { c.refillWill() }, "danica-refill")

	if c.Base.Cons < 2 {
		return
	}
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		ai := &args[1].(*info.AttackEvent).Info
		i := ai.ActorIndex
		if ai.AttackTag != attacks.AttackTagDirectStellarConduct || i < 0 || i >= len(c.hymns) || c.hymns[i] <= 0 {
			return
		}
		if i == c.Index() && c.getMaid() == maidCombat {
			c.hymns[i] -= min(c.hymns[i], 2)
			ai.FlatDmg += 5 * c.TotalAtk()
		} else {
			c.hymns[i]--
			ai.FlatDmg += 0.8 * c.TotalAtk()
		}
	}, "danica-c2-hymn")

	if c.Base.Cons < 4 {
		return
	}
	c.Core.Events.Subscribe(event.OnEnemyDamage, func(args ...any) {
		ai := args[1].(*info.AttackEvent).Info
		if ai.AttackTag != attacks.AttackTagDirectStellarConduct || ai.ActorIndex != c.Core.Player.Active() ||
			c.Core.Player.Shields.Get(shield.DanicaSkill) == nil || c.StatusIsActive(c4Cooldown) {
			return
		}
		c.AddStatus(c4Cooldown, 210, false)
		for _, ally := range c.Core.Player.Chars() {
			if ally.Index() != c.Index() {
				ally.AddEnergy("danica-c4", 3)
			}
		}
	}, "danica-c4")

	if c.Base.Cons < 6 {
		return
	}
	c.Core.Events.Subscribe(event.OnApplyAttack, func(args ...any) {
		ai := &args[0].(*info.AttackEvent).Info
		if ai.AttackTag == attacks.AttackTagDirectStellarConduct && c.StatusIsActive(skillKey) {
			ai.Elevation += 0.15
		}
	}, "danica-c6-elevation")
	for _, ally := range c.Core.Player.Chars() {
		ally.AddReactBonusMod(character.ReactBonusMod{
			Base: modifier.NewBase("danica-c6-guardian", -1),
			Amount: func(ai info.AttackInfo) float64 {
				if ai.AttackTag == attacks.AttackTagDirectStellarConduct &&
					c.getMaid() == maidDefend && ally.Index() == c.Core.Player.Active() {
					return min(c.TotalAtk()*0.0001, 0.4)
				}
				return 0
			},
		})
	}
	crit := make([]float64, attributes.EndStatType)
	c.AddAttackMod(character.AttackMod{
		Base: modifier.NewBase("danica-c6-purge", -1),
		Amount: func(atk *info.AttackEvent, _ info.Target) []float64 {
			if atk.Info.Abil != purgeName || c.getMaid() != maidCombat {
				return nil
			}
			scale := min(1, c.TotalAtk()/2000)
			crit[attributes.CR] = 0.1 * scale
			crit[attributes.CD] = scale
			return crit
		},
	})
}

func NewChar(s *core.Core, w *character.CharWrapper, p info.CharacterProfile) error {
	c := char{}
	c.Character = tmpl.NewWithWrapper(s, w)

	c.EnergyMax = 60
	c.frameScale = 100
	c.n3Gap = 13
	// CLI experiments only. Values are per character, never shared across runs.
	if n, ok := p.Params["frame_scale"]; ok {
		c.frameScale = min(150, max(50, n))
	}
	if n, ok := p.Params["n3_gap"]; ok {
		c.n3Gap = min(27, max(0, n))
	}
	c.NormalHitNum = normalHitNum
	c.SkillCon = 5
	c.BurstCon = 3

	w.Character = &c

	return nil
}

func (c *char) Init() error {
	c.stellarInit()
	c.skillInit()
	c.burstInit()
	c.a4Init()
	c.willInit()
	return nil
}

func (c *char) AnimationStartDelay(k info.AnimationDelayKey) int {
	switch k {
	case info.AnimationXingqiuN0StartDelay:
		return 24
	case info.AnimationYelanN0StartDelay:
		return 18
	default:
		return c.Character.AnimationStartDelay(k)
	}
}
