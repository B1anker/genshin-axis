package danica

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/enemy"
)

var (
	skillFrames      []int
	skillEntryFrames []int
)

const (
	skillHitmark      = 22
	skillEntryHitmark = 42
	skillKey          = "danica-skill"
	skillICDKey       = "danica-skill-icd"
	skillExciteICDKey = "danica-skill-excite-icd"
	particleICDKey    = "danica-particle-icd"

	maidDefendKey = "danica-maid-defend"
	maidCombatKey = "danica-maid-combat"

	entrySkillCDKey = "danica-entry-skill-cd"

	willMax = 100
)

func init() {
	skillFrames = frames.InitAbilSlice(44)
	skillFrames[action.ActionBurst] = 34
	skillFrames[action.ActionDash] = 34
	skillFrames[action.ActionJump] = 34

	skillEntryFrames = frames.InitAbilSlice(60)
}

func (c *char) Skill(p map[string]int) (action.Info, error) {
	if c.doEntrySkill || c.c2Opening() {
		return c.entrySKill()
	}
	if c.canPurge() {
		return c.purge(false)
	}

	c.QueueCharTask(func() {
		c.summonAnchor(false)
		ai := info.AttackInfo{
			ActorIndex:         c.Index(),
			Abil:               "Skill",
			AttackTag:          attacks.AttackTagElementalArt,
			ICDTag:             attacks.ICDTagElementalArt,
			ICDGroup:           attacks.ICDGroupDefault,
			StrikeType:         attacks.StrikeTypeDefault,
			PoiseDMG:           100,
			Element:            attributes.Electro,
			Durability:         25,
			HitlagFactor:       0.01,
			HitlagHaltFrames:   0.04 * 60,
			Mult:               skill[c.TalentLvlSkill()],
			CanBeDefenseHalted: true,
		}

		ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 2)
		if probe := c.Core.Probe(); probe != nil && probe.OldAnchor {
			ai.StrikeType = attacks.StrikeTypeBlunt
		}
		c.Core.QueueAttack(ai, ap, 0, 0, c.particleCB)

	}, skillHitmark)

	c.SetCDWithDelay(action.ActionSkill, 18*60, 20)

	return action.Info{
		Frames:          frames.NewAbilFunc(skillFrames),
		AnimationLength: skillFrames[action.InvalidAction],
		CanQueueAfter:   skillFrames[action.ActionDash], // earliest cancel
		State:           action.SkillState,
	}, nil
}

func (c *char) entrySKill() (action.Info, error) {
	c.will = 0
	c.AddStatus(maidDefendKey, 25*60, true)
	c.summonAnchor(true)
	if c.c2Opening() {
		c.c2Entered = true
		c.AddStatus(c2OrderKey, 6*60, true)
	}
	c.a4OnSkillEntry()
	c.newShield()
	c.doEntrySkill = false
	c.AddStatus(entrySkillCDKey, 16*60, false)
	c.c1OnSkillEntry()
	c.QueueCharTask(func() {
		ai := info.AttackInfo{
			ActorIndex:       c.Index(),
			Abil:             "Skill Entry",
			AttackTag:        attacks.AttackTagDirectStellarConduct,
			StrikeType:       attacks.StrikeTypeBlunt,
			Element:          attributes.Electro,
			Mult:             skillProtect[c.TalentLvlSkill()],
			IgnoreDefPercent: 1,
		}

		ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 2)
		if probe := c.Core.Probe(); probe != nil && probe.OldAnchor {
			ai.StrikeType = attacks.StrikeTypeDefault
		}
		c.Core.QueueAttack(ai, ap, 0, 0, c.particleCB)
	}, skillEntryHitmark)

	return action.Info{
		Frames:          frames.NewAbilFunc(skillEntryFrames),
		AnimationLength: skillEntryFrames[action.InvalidAction],
		CanQueueAfter:   skillEntryFrames[action.ActionDash], // earliest cancel
		State:           action.SkillState,
	}, nil
}

func (c *char) skillInit() {
	c.Core.Events.Subscribe(event.OnEnemyDamage, func(args ...interface{}) {
		if c.Core.Player.Active() == c.Index() {
			return
		}

		e, ok := args[0].(*enemy.Enemy)
		if !ok {
			return
		}

		atk, ok := args[1].(*info.AttackEvent)
		if !ok {
			return
		}

		// An Electro-Charged tick owned by the driver isn't an attack
		// by that driver. Direct stellar/lunar hits are still eligible.
		tag := atk.Info.AttackTag
		probe := c.Core.Probe()
		if (probe == nil || !probe.OldAnchor) && tag.IsReaction() && !tag.IsDirect() {
			return
		}
		if c.Core.Player.Active() != atk.Info.ActorIndex {
			return
		}

		switch atk.Info.Element {
		case attributes.Electro, attributes.Cryo:
		default:
			return
		}

		if !c.StatusIsActive(skillKey) {
			return
		}

		if c.getMaid() != maidCombat && !c.StatusIsActive(skillExciteICDKey) {
			c.addExcite(50)
			c.AddStatus(skillExciteICDKey, 0.1*60, true)
		}

		if c.StatusIsActive(skillICDKey) && !(probe != nil && probe.Contact && c.StatusDuration(skillICDKey) <= 15 &&
			tag == attacks.AttackTagNormal && atk.Info.Durability > 0) {
			return
		}

		// The extra 15f is an estimate of re-arming time, independent of
		// contact. Lisa normals, Adagio and Skill (Hold) measure about 7f.
		// Piercing Honor attacks and direct stellar hits take about 10f.
		anchorResponse, anchorContact := 15, 10
		if atk.Info.StrikeType == attacks.StrikeTypeDefault && (tag == attacks.AttackTagNormal || tag == attacks.AttackTagElementalArt) {
			anchorContact = 7
		}
		if probe != nil {
			if probe.OldAnchorContact {
				anchorContact = 10
			}
			if probe.OldAnchor || probe.ShortGate {
				anchorResponse = 0
			}
			if probe.OldAnchor {
				anchorContact = 5
				if probe.OldTiming {
					anchorContact = 10
					if tag == attacks.AttackTagElementalArt {
						anchorContact = 9
					}
					if tag == attacks.AttackTagDirectStellarConduct {
						anchorContact = 14
					}
				}
			}
		}
		c.AddStatus(skillICDKey, anchorResponse+1.5*60, true)

		ai := info.AttackInfo{
			ActorIndex: c.Index(),
			Abil:       "Skill (Coordinated)",
			AttackTag:  attacks.AttackTagElementalArt,
			ICDTag:     attacks.ICDTagNone,
			ICDGroup:   attacks.ICDGroupDefault,
			StrikeType: attacks.StrikeTypeDefault,
			Element:    attributes.Electro,
			Durability: 25,
			Mult:       skillCoord[c.TalentLvlSkill()],
		}

		ap := combat.NewCircleHitOnTarget(e, nil, 2)
		c.Core.QueueAttack(ai, ap, anchorContact, anchorContact)
	}, skillKey)

	c.Core.Events.Subscribe(event.OnCharacterSwap, func(args ...interface{}) {
		next := args[1].(int)
		if next != c.Index() {
			return
		}

		if !c.c2Opening() && (c.will < willMax || !c.StatusIsActive(skillKey)) {
			return
		}

		if c.StatusIsActive(entrySkillCDKey) {
			return
		}

		if c.getMaid() == maidCombat {
			return
		}

		c.doEntrySkill = true
		c.Core.Player.Exec(action.ActionSkill, c.Base.Key, map[string]int{})
	}, skillKey)
}

func (c *char) addExcite(amt float64) {
	c.will = min(c.will+amt, willMax)
}

func (c *char) particleCB(a info.AttackCB) {
	if a.Target.Type() != info.TargettableEnemy {
		return
	}
	if c.StatusIsActive(particleICDKey) {
		return
	}
	c.AddStatus(particleICDKey, 14*60, false)
	c.Core.QueueParticle(c.Base.Key.String(), 5, attributes.Electro, c.ParticleDelay)
}

type maidState int

const (
	maidNone maidState = iota
	maidDefend
	maidCombat
)

func (c *char) getMaid() maidState {
	if c.StatusIsActive(maidDefendKey) {
		return maidDefend
	}
	if c.StatusIsActive(maidCombatKey) {
		return maidCombat
	}
	return maidNone
}
