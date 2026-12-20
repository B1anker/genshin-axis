package linnea

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
	"github.com/genshinsim/gcsim/pkg/reactable"
)

const (
	c1Key     = "linnea-c1"
	c2Key     = "linnea-c2"
	c4Key     = "linnea-c4"
	c4KeySelf = "linnea-c4-self"
	c6Key     = "linnea-c6"
)

func (c *char) c1Init() {
	if c.Base.Cons < 1 {
		return
	}
	c.Core.Events.Subscribe(event.OnMoondriftHarmony, func(args ...any) {
		if _, ok := args[0].(*enemy.Enemy); !ok {
			return
		}
		if !c.StatusIsActive(c1Key) {
			c.c1Stacks = 0
		}
		c.AddStatus(c1Key, 10*60, true)
		stacks := c.c6C1Stacks()
		c.c1Stacks = min(c.c1Stacks+stacks, 18)
	}, "linnea-c1")

	// this is emitted up to 4 times per attack, but we should only consume 1 stack per "attack"
	// so we only add damage in OnSpecialReactionContrib, but we will consume in OnEnemyHit
	c.Core.Events.Subscribe(event.OnSpecialReactionContrib, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		switch atk.Info.AttackTag {
		case attacks.AttackTagReactionLunarCrystallize:
		default:
			return
		}
		if !c.StatusIsActive(c1Key) {
			return
		}

		if c.c1Stacks == 0 {
			return
		}

		maxStacks := 1
		scaling := 0.75

		c6stacks, c6scale := c.c6C1Mult()
		maxStacks *= c6stacks
		scaling *= c6scale

		def := c.TotalDef(false)
		stacks := min(c.c1Stacks, maxStacks)
		amt := def * scaling * float64(stacks)
		if c.Core.Flags.LogDebug {
			c.Core.Log.NewEvent("Linnea C1 proc dmg added to contribution", glog.LogPreDamageMod, atk.Info.ActorIndex).
				Write("before", atk.Info.FlatDmg).
				Write("addition", amt).
				Write("Field Catalog stacks left", c.c1Stacks)
		}
		atk.Info.FlatDmg += amt
	}, "linnea-c1-lcr-reaction")

	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		atk := args[1].(*info.AttackEvent)

		maxStacks := 1
		scaling := 0.75
		if atk.Info.ActorIndex == c.Index() && atk.Info.Abil == skillMillionAbil {
			maxStacks = 5
			scaling = 1.5
		}

		if c.c1Stacks == 0 {
			return
		}

		c6stacks, c6scale := c.c6C1Mult()
		maxStacks *= c6stacks
		scaling *= c6scale

		if !c.StatusIsActive(c1Key) {
			return
		}

		stacks := min(c.c1Stacks, maxStacks)

		switch atk.Info.AttackTag {
		case attacks.AttackTagReactionLunarCrystallize:
			// we added the damage in OnSpecialReactionContrib so we only need to reduce stack count here
			c.c1Stacks -= stacks
			return
		case attacks.AttackTagDirectLunarCrystallize:
		default:
			return
		}

		c.c1Stacks -= stacks
		def := c.TotalDef(false)
		amt := def * scaling * float64(stacks)
		if c.Core.Flags.LogDebug {
			c.Core.Log.NewEvent("Linnea C1 proc dmg add", glog.LogPreDamageMod, atk.Info.ActorIndex).
				Write("before", atk.Info.FlatDmg).
				Write("addition", amt).
				Write("Field Catalog stacks left", c.c1Stacks)
		}
		atk.Info.FlatDmg += amt
	}, "linnea-c1-dmg")
}

func (c *char) c1OnSkill() {
	if c.Base.Cons < 1 {
		return
	}
	if !c.StatusIsActive(c1Key) {
		c.c1Stacks = 0
	}
	c.AddStatus(c1Key, 10*60, true)
	c.c1Stacks = min(c.c1Stacks+c.c6C1Stacks(), 18)
}

func (c *char) c2Init() {
	if c.Base.Cons < 2 {
		return
	}
	m := make([]float64, attributes.EndStatType)
	m[attributes.CD] = 0.4
	c.Core.Events.Subscribe(event.OnMoondriftHarmony, func(args ...any) {
		if _, ok := args[0].(*enemy.Enemy); !ok {
			return
		}
		for _, char := range c.Core.Player.Chars() {
			switch char.Base.Element {
			case attributes.Geo:
			case attributes.Hydro:
			default:
				continue
			}
			char.AddStatMod(character.StatMod{
				Base:         modifier.NewBaseWithHitlag(c2Key, 8*60),
				AffectedStat: attributes.CD,
				Amount: func() []float64 {
					return m
				},
			})
		}
	}, "linnea-c2")
}

func (c *char) c2MillionTonCDBonus(snap *info.Snapshot) {
	if c.Base.Cons < 2 {
		return
	}
	snap.Stats[attributes.CD] += 1.5
}

func (c *char) c2TriggerMoonDrift(ae *info.AttackEvent) {
	if c.Base.Cons < 2 {
		return
	}
	if c.Core.Player.GetMoonsignLevel() < 2 {
		return
	}
	c.Core.Log.NewEventBuildMsg(glog.LogCharacterEvent, c.Index(), "Triggering C2 Moondrift Harmony")
	target := c.Core.Combat.PrimaryTarget()
	var members [info.MaxChars]bool
	for i, char := range c.Core.Player.Chars() {
		members[i] = char.Base.Element == attributes.Hydro || char.Base.Element == attributes.Geo
	}
	c.Core.Events.Emit(event.OnMoondriftHarmony, target, ae)
	reactable.QueueLunarCrystallize(c.Core, info.SpecialReaction{
		Target: target, Trigger: c.Index(), Credit: c.Index(), Contributors: members,
	}, []int{1, 4, 7}, 0)
}

func (c *char) c4Init() {
	if c.Base.Cons < 4 {
		return
	}
	m := make([]float64, attributes.EndStatType)
	m[attributes.DEFP] = 0.25
	c.Core.Events.Subscribe(event.OnMoondriftHarmony, func(args ...any) {
		if _, ok := args[0].(*enemy.Enemy); !ok {
			return
		}
		for _, char := range c.Core.Player.Chars() {
			char.AddStatMod(character.StatMod{
				Base:         modifier.NewBaseWithHitlag(c4Key, 5*60),
				AffectedStat: attributes.DEFP,
				Amount: func() []float64 {
					if c.Core.Player.Active() == char.Index() {
						return m
					}
					return nil
				},
			})
		}

		c.AddStatMod(character.StatMod{
			Base:         modifier.NewBaseWithHitlag(c4KeySelf, 5*60),
			AffectedStat: attributes.DEFP,
			Amount: func() []float64 {
				return m
			},
		})
	}, "linnea-c4")
}

func (c *char) c6C1Stacks() int {
	if c.Base.Cons < 6 {
		return 6
	}
	return 18
}

func (c *char) c6C1Mult() (int, float64) {
	if c.Base.Cons < 6 {
		return 1, 1.0
	}
	return 2, 1.5
}

func (c *char) c6Init() {
	if c.Base.Cons < 6 {
		return
	}

	if c.Core.Player.GetMoonsignLevel() < 2 {
		return
	}

	amt := 0.25
	c.Core.Events.Subscribe(event.OnApplyAttack, func(args ...any) {
		atk := args[0].(*info.AttackEvent)
		if atk.Info.AttackTag == attacks.AttackTagDirectLunarCrystallize {
			atk.Info.Elevation += amt
		}
	}, c6Key+"-direct")

	c.Core.Events.Subscribe(event.OnSpecialReactionContrib, func(args ...any) {
		atk := args[1].(*info.AttackEvent)
		if atk.Info.AttackTag == attacks.AttackTagReactionLunarCrystallize {
			atk.Info.Elevation += amt
		}
	}, c6Key+"-reaction")
}
