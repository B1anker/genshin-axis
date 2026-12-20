package danica

import (
	"fmt"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var (
	attackFrames          [][]int
	attackHitmarks        = []int{27, 24, 19, 41}
	attackPoiseDMG        = []float64{105.8, 98.1, 115.34, 151.68}
	attackHitlagHaltFrame = []float64{0.10, 0.10, 0.09, 0.15}
	attackHitboxes        = [][]float64{{2}, {2}, {2}, {2, 3}}
	attackOffsets         = []float64{1, 1, 1, -1}
)

const normalHitNum = 4

func init() {
	attackFrames = make([][]int, normalHitNum)

	attackFrames[0] = frames.InitNormalCancelSlice(attackHitmarks[0], 54)
	attackFrames[0][action.ActionAttack] = 38
	attackFrames[0][action.ActionCharge] = 41

	attackFrames[1] = frames.InitNormalCancelSlice(attackHitmarks[1], 66)
	attackFrames[1][action.ActionAttack] = 46
	attackFrames[1][action.ActionCharge] = 48

	attackFrames[2] = frames.InitNormalCancelSlice(attackHitmarks[2], 72)
	attackFrames[2][action.ActionAttack] = 31
	attackFrames[2][action.ActionCharge] = 40

	attackFrames[3] = frames.InitNormalCancelSlice(attackHitmarks[3], 112)
	attackFrames[3][action.ActionAttack] = 106
	attackFrames[3][action.ActionCharge] = 109
}

func (c *char) Attack(p map[string]int) (action.Info, error) {
	anchor := c.StatusIsActive(skillKey)
    if c.getMaid() == maidCombat { c.NormalCounter = max(c.NormalCounter, min(3, c.purges)) }

	ai := info.AttackInfo{
		ActorIndex:         c.Index(),
		Abil:               fmt.Sprintf("Normal %v", c.NormalCounter),
		AttackTag:          attacks.AttackTagNormal,
		ICDTag:             attacks.ICDTagNormalAttack,
		ICDGroup:           attacks.ICDGroupDefault,
		StrikeType:         attacks.StrikeTypeBlunt,
		Element:            attributes.Physical,
		Durability:         25,
		Mult:               attack[c.NormalCounter][c.TalentLvlAttack()],
		HitlagFactor:       0.01,
		HitlagHaltFrames:   attackHitlagHaltFrame[c.NormalCounter] * 60,
		CanBeDefenseHalted: true,
	}

	counter := c.NormalCounter
    if anchor {
        ai.Abil = fmt.Sprintf("Storm Anchor Normal %v", counter+1)
        ai.Element = attributes.Electro
        ai.IgnoreInfusion = true
        ai.Mult = skillAttack[counter][c.TalentLvlSkill()]
    }
    speed := c.Stat(attributes.AtkSpd)
	impact := frames.AtkSpdAdjust(attackHitmarks[counter], speed)
	follow := frames.NewAttackFunc(c.Character, attackFrames)
	length := attackFrames[counter][action.InvalidAction]
	lastHit := impact
	cut := anchor && counter == 2 && p["cut"] == 1
	if anchor {
		first := [4]int{17,19,15,40}[counter]
		nextNormal := [4]int{32,37,42,106}[counter]
		gap := 0
		if counter == 2 && !cut { gap = c.n3Gap }
		adjust := func(n int) int { return frames.AtkSpdAdjust(c.scaled(n), speed) }
		impact, lastHit = adjust(first), adjust(first+gap)
		length = adjust(length)
		follow = func(next action.Action) int {
			if next == action.ActionAttack { return adjust(nextNormal) }
			if attackFrames[counter][next] == attackHitmarks[counter] { return lastHit }
			return max(lastHit,adjust(attackFrames[counter][next]))
		}
	}
	// Both contacts share one Will grant, even against multiple targets.
	grant := c.anchorWillCB()
	hit := func() {
		ai.PoiseDMG = attackPoiseDMG[counter]

		ap := combat.NewCircleHitOnTarget(
			c.Core.Combat.Player(),
			info.Point{Y: attackOffsets[counter]},
			attackHitboxes[counter][0],
		)
		if counter == 3 {
			ap = combat.NewBoxHitOnTarget(
				c.Core.Combat.Player(),
				info.Point{Y: attackOffsets[counter]},
				attackHitboxes[counter][0],
				attackHitboxes[counter][1],
			)
		}

		if anchor {
            c.Core.QueueAttack(ai, ap, 0, 0, grant)
        } else {
            c.Core.QueueAttack(ai, ap, 0, 0)
        }
	}
	// QueueCharTask observes hitlag immediately. A zero-gap comparison
	// must emit both hits from one task to keep them on the same frame.
	c.QueueCharTask(func() {
		hit()
		if counter == 2 && !cut && lastHit == impact { hit() }
	}, impact)
	if counter == 2 && lastHit > impact { c.QueueCharTask(hit, lastHit) }

	defer c.AdvanceNormalIndex()
    queue := lastHit
    if anchor && counter == 1 && c.getMaid() == maidDefend {
        queue = max(1, lastHit-1)
        original := follow
        follow = func(next action.Action) int {
            if next == action.ActionBurst { return queue }
            return original(next)
        }
    }

	return action.Info{
		Frames:          follow,
		AnimationLength: length,
		CanQueueAfter:   queue,
		State:           action.NormalAttackState,
	}, nil
}
