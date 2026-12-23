package vesna

import (
	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var chargeFrames, infusedChargeFrames []int

const chargeHitmark = 31

// P12 shows two distinct pinions arriving together after each charged slash.
// Approximate the flight at melee range. See examples/validation/stellar-windows.md.
const chargePinionDelay = 48

func init() {
	// charge -> x
	chargeFrames = frames.InitAbilSlice(59)
	chargeFrames[action.ActionAttack] = 56
	chargeFrames[action.ActionSkill] = chargeHitmark
	chargeFrames[action.ActionBurst] = chargeHitmark
	chargeFrames[action.ActionDash] = chargeHitmark
	chargeFrames[action.ActionJump] = chargeHitmark
	chargeFrames[action.ActionSwap] = chargeHitmark
	infusedChargeFrames = append([]int(nil), chargeFrames...)
	infusedChargeFrames[action.ActionAttack] = 50 // CA -> N1: 50 + 6 hitlag + 13 - 31 = 38
}

func (c *char) ChargeAttack(p map[string]int) (action.Info, error) {
	ai := info.AttackInfo{
		ActorIndex:         c.Index(),
		Abil:               "Charge Attack",
		AttackTag:          attacks.AttackTagExtra,
		ICDTag:             attacks.ICDTagExtraAttack,
		ICDGroup:           attacks.ICDGroupDefault,
		StrikeType:         attacks.StrikeTypeSlash,
		Element:            attributes.Physical,
		Durability:         25,
		HitlagHaltFrames:   0.03 * 60,
		HitlagFactor:       0.01,
		CanBeDefenseHalted: true,
		Mult:               charge[c.TalentLvlAttack()],
	}

	var cb info.AttackCBFunc
	if c.StatusIsActive(skillKey) {
		ai.Element = attributes.Anemo
		ai.IgnoreInfusion = true
		cb = c.skillStacksCB(2)
	}

	ap := combat.NewBoxHitOnTarget(c.Core.Combat.Player(), info.Point{Y: -0.1}, 2.8, 4.8)

	c.Core.QueueAttack(ai, ap, chargeHitmark, chargeHitmark, cb)
	table := chargeFrames
	if c.StatusIsActive(skillKey) {
		if probe := c.Core.Probe(); probe != nil && probe.OldVideo {
			c.pinionAttack(30)
		} else {
			table = infusedChargeFrames
			for range 2 {
				c.pinionAttack(chargeHitmark + chargePinionDelay)
			}
		}
	}
	return action.Info{
		Frames:          frames.NewAbilFunc(table),
		AnimationLength: chargeFrames[action.InvalidAction],
		CanQueueAfter:   chargeHitmark,
		State:           action.ChargeAttackState,
	}, nil
}
