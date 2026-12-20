package beidou

import (
	"fmt"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/shield"
)

var (
	skillFrames       []int
	skillHitlagStages = []float64{.09, .09, .15}
	skillRadius       = []float64{6, 7, 8}
)

const (
	skillHitmark     = 23
	particleICDKey   = "beidou-particle-icd"
	holdRefundICDKey = "beidou-hold-refund-icd"
)

func init() {
	skillFrames = frames.InitAbilSlice(45)
	skillFrames[action.ActionAttack] = 44
	skillFrames[action.ActionDash] = 24
	skillFrames[action.ActionJump] = 24
	skillFrames[action.ActionSwap] = 44
}

func (c *char) Skill(p map[string]int) (action.Info, error) {
	// hold adds frames before release. Legacy counter-only casts do not
	// imply a hold or grant a refund. Incoming hits still count towards two.
	hold := max(0, p["hold"])
	counter := min(2, max(0, p["counter"]))
	if c.revelation {
		counter = min(2, counter+hold/48)
	}
	if counter == 2 {
		c.QueueCharTask(c.a4, hold)
	}

	ai := info.AttackInfo{
		ActorIndex:         c.Index(),
		Abil:               "Tidecaller",
		AttackTag:          attacks.AttackTagElementalArt,
		ICDTag:             attacks.ICDTagNone,
		ICDGroup:           attacks.ICDGroupDefault,
		StrikeType:         attacks.StrikeTypeBlunt,
		PoiseDMG:           float64(100 * (counter + 1)),
		Element:            attributes.Electro,
		Durability:         50,
		Mult:               skillbase[c.TalentLvlSkill()] + skillbonus[c.TalentLvlSkill()]*float64(counter),
		HitlagFactor:       0.01,
		HitlagHaltFrames:   skillHitlagStages[counter] * 60,
		CanBeDefenseHalted: true,
	}
	if counter > 0 {
		ai.Abil += fmt.Sprintf(" (Level %v)", counter)
	}
	c.Core.QueueAttack(
		ai,
		combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, skillRadius[counter]),
		skillHitmark+hold,
		skillHitmark+hold,
		c.makeSkillCB(counter, hold > 0),
	)

	// add shield
	c.Core.Player.Shields.Add(&shield.Tmpl{
		ActorIndex: c.Index(),
		Target:     c.Index(),
		Src:        c.Core.F,
		ShieldType: shield.BeidouThunderShield,
		Name:       "Tidecaller (Shield)",
		HP:         shieldPer[c.TalentLvlSkill()]*c.MaxHP() + shieldBase[c.TalentLvlSkill()],
		Ele:        attributes.Electro,
		Expires:    c.Core.F + skillHitmark + hold, // last until hitmark
	})

	c.SetCDWithDelay(action.ActionSkill, 450, 4+hold)

	return action.Info{
		Frames:          frames.NewAbilFuncWithOffset(skillFrames, hold),
		AnimationLength: skillFrames[action.InvalidAction] + hold,
		CanQueueAfter:   skillFrames[action.ActionDash] + hold, // earliest cancel
		State:           action.SkillState,
	}, nil
}

func (c *char) makeSkillCB(counter int, held bool) info.AttackCBFunc {
	return func(a info.AttackCB) {
		if a.Target.Type() != info.TargettableEnemy {
			return
		}
		if held && c.revelation && counter > 0 && !c.StatusIsActive(holdRefundICDKey) {
			c.AddStatus(holdRefundICDKey, 15*60, false)
			c.ReduceActionCooldown(action.ActionSkill, 4*60*counter)
			c.AddEnergy("beidou-hold-refund", 8*float64(counter))
		}
		if c.StatusIsActive(particleICDKey) {
			return
		}
		c.AddStatus(particleICDKey, 0.4*60, true)

		// 2 if no hit, 3 if 1 hit, 4 if perfect
		c.Core.QueueParticle(c.Base.Key.String(), 2+float64(counter), attributes.Electro, c.ParticleDelay)
	}
}
