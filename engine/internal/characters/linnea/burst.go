package linnea

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var burstFrames []int

const (
	initialHeal = 97 // depends on ping
	hitmark     = 92
)

func init() {
	burstFrames = frames.InitAbilSlice(110)
	burstFrames[action.ActionSkill] = 109
	burstFrames[action.ActionSwap] = 108
}

func (c *char) Burst(p map[string]int) (action.Info, error) {
	probe := c.Core.Probe()
	if probe != nil && probe.LinneaResummon {
		c.resummon()
	} else {
		c.QueueCharTask(func() {
			switch {
			case c.StatusIsActive(skillStandardPower):
				c.AddStatus(skillStandardPower, skillDur, false)
			case c.StatusIsActive(skillSuperPower):
				c.AddStatus(skillSuperPower, skillDur, false)
			default:
				src := c.Core.F
				c.AddStatus(skillSuperPower, skillDur, false)
				c.skillSrc = src
				c.a1OnLumi(src)
				c.Core.Tasks.Add(func() { c.lumiAttack(src) }, c.superStart())
			}
		}, hitmark)
	}

	// initial heal
	c.QueueCharTask(func() {
		heal := burstInitialFlat[c.TalentLvlBurst()] + burstInitialDef[c.TalentLvlBurst()]*c.TotalDef(false)
		c.Core.Player.Heal(info.HealInfo{
			Caller:  c.Index(),
			Target:  -1,
			Message: "Memo: Survival Guide in Extreme Conditions (Initial)",
			Src:     heal,
			Bonus:   c.Stat(attributes.Heal),
		})
	}, initialHeal)

	for i := range 5 {
		c.QueueCharTask(func() {
			heal := burstTickFlat[c.TalentLvlBurst()] + burstTickDef[c.TalentLvlBurst()]*c.TotalDef(false)
			c.Core.Player.Heal(info.HealInfo{
				Caller:  c.Index(),
				Target:  c.Core.Player.Active(),
				Message: "Memo: Survival Guide in Extreme Conditions (Tick)",
				Src:     heal,
				Bonus:   c.Stat(attributes.Heal),
			})
		}, initialHeal+i*120+120)
	}

	c.SetCD(action.ActionBurst, 15*60)
	c.ConsumeEnergy(5)

	lock := burstFrames
	earliest := action.ActionSwap
	if probe != nil && probe.LinneaCancel {
		lock = frames.InitAbilSlice(151)
		lock[action.ActionAttack] = 147
		lock[action.ActionSkill] = 95
		lock[action.ActionDash] = 98
		lock[action.ActionJump] = 99
		lock[action.ActionWalk] = 119
		lock[action.ActionSwap] = 97
		earliest = action.ActionSkill
	}
	return action.Info{
		Frames:          frames.NewAbilFunc(lock),
		AnimationLength: lock[action.InvalidAction],
		CanQueueAfter:   lock[earliest],
		State:           action.BurstState,
	}, nil
}

// Alternative Q hypothesis. The opening summon is retired on cast and
// the replacement starts at the burst hitmark, never both at once.
func (c *char) resummon() {
	src := c.Core.F
	c.skillSrc, c.skillRecastSrc = src, src
	standard := c.StatusIsActive(skillStandardPower)
	c.Core.Tasks.Add(func() {
		if c.skillSrc != src {
			return
		}
		c.skillHitNum = 0
		delay := c.superStart()
		if standard {
			c.DeleteStatus(skillSuperPower)
			c.AddStatus(skillStandardPower, skillDur, false)
			delay = skillStandardStart
		} else {
			c.DeleteStatus(skillStandardPower)
			if c.hasNearbyMoondrift() {
				c.skillHitNum = 1
			}
			c.AddStatus(skillSuperPower, skillDur, false)
		}
		c.a1OnLumi(src)
		c.Core.Tasks.Add(func() { c.lumiAttack(src) }, delay)
	}, hitmark)
}
