package linnea

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/construct"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

const (
	skillPoundAttack int = iota
	skillHeavyAttack
)

var (
	skillFrames        []int
	skillRecastFrames  []int
	skillSuperInterval = []int{111, 63, 144} // time from pound -> heavy, heavy -> pound, pound -> pound
	skillSequence      = []int{skillPoundAttack, skillHeavyAttack, skillPoundAttack}
)

const (
	skillRecastKey      = "linnea-skill-recast"
	skillRecastDur      = 0.6 * 60
	skillDur            = 25 * 60
	skillSecondHitDelay = 12
	skillSuperPower     = "linnea-super-power"
	skillSuperStart     = 114 - skillRecastDur // 114 since E cast, but 78f after recast expiry

	skillStandardPower     = "linnea-standard-power"
	skillMillionTonHitmark = 50
	skillStandardStart     = 48
	skillStandardInterval  = 340
	skillMillionAbil       = "Lumi Million Ton Crush"

	skillCD      = 18 * 60
	skillCDStart = 1

	particleICDKey = "linnea-particle-icd"
	particleICD    = 9 * 60
	particleCount  = 3
)

func init() {
	skillFrames = frames.InitAbilSlice(33) // E -> D
	skillFrames[action.ActionAttack] = 20  // E -> recast
	skillFrames[action.ActionAim] = 20
	skillFrames[action.ActionSkill] = 20 // E -> recast
	skillFrames[action.ActionBurst] = 20
	skillFrames[action.ActionJump] = 20
	skillFrames[action.ActionWalk] = 33
	skillFrames[action.ActionSwap] = 20

	skillRecastFrames = frames.InitAbilSlice(10) // E -> D
}

func (c *char) recastDuration() int {
	if probe := c.Core.Probe(); probe != nil && probe.LinneaWindow {
		return 48
	}
	return skillRecastDur
}

func (c *char) superStart() int {
	if probe := c.Core.Probe(); probe != nil && probe.LinneaFirst {
		return 122
	}
	return skillSuperStart
}

func (c *char) hasNearbyMoondrift() bool {
	if probe := c.Core.Probe(); probe != nil && probe.LinneaNearby {
		moons, _ := c.Core.Constructs.ConstructsByType(construct.GeoConstructLunarCrystallize)
		for _, moon := range moons {
			if c.Core.Combat.Player().Pos().Distance(moon.Pos()) < 16 {
				return true
			}
		}
		return false
	}
	return c.Core.Constructs.CountByType(construct.GeoConstructLunarCrystallize) > 0
}

func (c *char) Skill(p map[string]int) (action.Info, error) {
	if c.StatusIsActive(skillRecastKey) {
		return c.skillRecast(), nil
	}
	c.recastCount = 0
	c.DeleteStatus(skillStandardPower)
	c.DeleteStatus(skillSuperPower)

	recast := c.recastDuration()
	c.AddStatus(skillRecastKey, recast, true)
	src := c.Core.F
	c.skillRecastSrc = src
	c.QueueCharTask(func() {
		if c.skillRecastSrc != src {
			return
		}
		if !c.StatusIsActive(skillSuperPower) && c.hasNearbyMoondrift() {
			c.skillHitNum = 1
		}
		c.AddStatus(skillSuperPower, skillDur, false)
		c.skillSrc = src
		c.a1OnLumi(src)
		c.Core.Tasks.Add(func() { c.lumiAttack(src) }, c.superStart())
	}, recast)

	c.c1OnSkill()
	c.SetCDWithDelay(action.ActionSkill, skillCD, skillCDStart)

	lock := skillFrames
	if probe := c.Core.Probe(); probe != nil && probe.LinneaCancel {
		lock = frames.InitAbilSlice(44)
		lock[action.ActionAttack] = 33
		lock[action.ActionSkill] = 16
		lock[action.ActionBurst] = 15
		lock[action.ActionJump] = 14
		lock[action.ActionWalk] = 32
		lock[action.ActionDash] = 14
		lock[action.ActionSwap] = 13
	}
	return action.Info{
		Frames:          frames.NewAbilFunc(lock),
		AnimationLength: lock[action.InvalidAction],
		CanQueueAfter:   lock[action.ActionSwap],
		State:           action.SkillState,
	}, nil
}

func (c *char) lumiAttack(src int) {
	if c.skillSrc != src {
		return
	}
	if !c.StatusIsActive(skillStandardPower) && !c.StatusIsActive(skillSuperPower) {
		return
	}

	attack := skillPoundAttack
	probe := c.Core.Probe()
	if c.StatusIsActive(skillSuperPower) && skillSequence[c.skillHitNum] == skillHeavyAttack &&
		(probe == nil || !probe.LinneaNearby || c.hasNearbyMoondrift()) {
		attack = skillHeavyAttack
	}

	switch attack {
	case skillPoundAttack:
		c.poundPoundHammer(src)
	case skillHeavyAttack:
		c.heavyOverdriveHammer()
	}

	delay := skillSuperInterval[c.skillHitNum]
	if probe != nil && probe.LinneaCycle {
		delay = [3]int{90, 62, 122}[c.skillHitNum]
		if !c.hasNearbyMoondrift() {
			delay = 122
		}
	}
	if c.StatusIsActive(skillStandardPower) {
		delay = skillStandardInterval
	} else {
		c.advanceSkillIndex()
	}

	c.Core.Tasks.Add(func() { c.lumiAttack(src) }, delay)
}

func (c *char) advanceSkillIndex() {
	if !c.hasNearbyMoondrift() {
		c.skillHitNum = 0
		return
	}

	c.skillHitNum++
	if c.skillHitNum >= 3 {
		c.skillHitNum = 0
	}
}

func (c *char) skillRecast() action.Info {
	c.recastCount++
	src := c.Core.F
	c.skillRecastSrc = src

	feeds := 3
	if probe := c.Core.Probe(); probe != nil && probe.LinneaFourthFeed {
		feeds = 4
	}
	if c.recastCount == feeds {
		c.DeleteStatus(skillRecastKey)
		// do the big hit and then lower frequency
		c.skillHitNum = 0
		c.skillSrc = src
		c.a1OnLumi(src)
		c.Core.Tasks.Add(func() {
			c.millionTonHammer()
		}, skillMillionTonHitmark)
		c.AddStatus(skillStandardPower, skillDur, false)
		c.Core.Tasks.Add(func() { c.lumiAttack(src) }, skillMillionTonHitmark+skillStandardStart)
	} else {
		recast := c.recastDuration()
		c.AddStatus(skillRecastKey, recast, true)
		c.QueueCharTask(func() {
			if c.skillRecastSrc != src {
				return
			}
			if !c.StatusIsActive(skillSuperPower) && c.hasNearbyMoondrift() {
				c.skillHitNum = 1
			}
			c.AddStatus(skillSuperPower, skillDur, false)
			c.skillSrc = src
			c.a1OnLumi(src)
			c.Core.Tasks.Add(func() { c.lumiAttack(src) }, c.superStart())
		}, recast)
	}

	return action.Info{
		Frames:          frames.NewAbilFunc(skillRecastFrames),
		AnimationLength: skillRecastFrames[action.InvalidAction],
		CanQueueAfter:   skillRecastFrames[action.ActionJump],
		State:           action.SkillState, // TODO: does this matter?
	}
}

func (c *char) millionTonHammer() {
	ai := info.AttackInfo{
		Abil:             skillMillionAbil,
		ActorIndex:       c.Index(),
		AttackTag:        attacks.AttackTagDirectLunarCrystallize,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeBlunt,
		Element:          attributes.Geo,
		Mult:             skillMillion[c.TalentLvlSkill()],
		UseDef:           true,
		IgnoreDefPercent: 1,
	}
	snap := c.Snapshot(&ai)
	c.c2MillionTonCDBonus(&snap)
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 5)

	ae := info.AttackEvent{
		Info:        ai,
		Pattern:     ap,
		Snapshot:    snap,
		SourceFrame: c.Core.F,
	}

	ae.Callbacks = append(ae.Callbacks, c.particleCB)
	c.Core.QueueAttackEvent(&ae, 0)
	c.c2TriggerMoonDrift(&ae)
}

func (c *char) poundPoundHammer(src int) {
	ai := info.AttackInfo{
		Abil:       "Lumi Pound-Pound Pummeler 1",
		ActorIndex: c.Index(),
		AttackTag:  attacks.AttackTagElementalArt,
		ICDTag:     attacks.ICDTagElementalArt,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypeBlunt,
		Element:    attributes.Geo,
		Durability: 25,
		Mult:       skillPound[c.TalentLvlSkill()],
		UseDef:     true,
	}
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 3)
	c.Core.QueueAttack(ai, ap, 0, 0, c.particleCB)
	gap := skillSecondHitDelay
	if probe := c.Core.Probe(); probe != nil && probe.LinneaGap {
		gap = 21
	}
	c.Core.Tasks.Add(func() {
		if c.skillSrc != src {
			return
		}
		ai.Abil = "Lumi Pound-Pound Pummeler 2"
		c.Core.QueueAttack(ai, ap, 0, 0, c.particleCB)
	}, gap)
}

func (c *char) heavyOverdriveHammer() {
	ai := info.AttackInfo{
		Abil:             "Lumi Heavy Overdrive Hammer",
		ActorIndex:       c.Index(),
		AttackTag:        attacks.AttackTagDirectLunarCrystallize,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeBlunt,
		Element:          attributes.Geo,
		Mult:             skillHeavy[c.TalentLvlSkill()],
		UseDef:           true,
		IgnoreDefPercent: 1,
	}
	snap := c.Snapshot(&ai)
	ap := combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 4)

	ae := info.AttackEvent{
		Info:        ai,
		Pattern:     ap,
		Snapshot:    snap,
		SourceFrame: c.Core.F,
	}
	ae.Callbacks = append(ae.Callbacks, c.particleCB)
	c.Core.QueueAttackEvent(&ae, 0)

	c.c2TriggerMoonDrift(&ae)
}

func (c *char) particleCB(a info.AttackCB) {
	if a.Target.Type() != info.TargettableEnemy {
		return
	}
	if c.StatusIsActive(particleICDKey) {
		return
	}
	c.AddStatus(particleICDKey, particleICD, true)

	c.Core.QueueParticle(c.Base.Key.String(), particleCount, attributes.Geo, c.ParticleDelay)
}
