package anastasya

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
	attackFrames   [][]int
	attackHitmarks = [][]int{{17}, {25}, {11, 26}, {15, 24, 35}, {17}}

	attackHonorFrames      [][]int
	attackHonorHitmarks    = [][]int{{8}, {6, 6 + 14}, {14}, {12, 27, 35}, {32, 42, 51}}
	attackHonorHitHaltTime = []float64{0.02, 0.03, 0.03, 0.03, 0.03}
)

const normalHitNum = 5

func init() {
	attackFrames = make([][]int, normalHitNum)

	attackFrames[0] = frames.InitNormalCancelSlice(attackHitmarks[0][0], 35)
	attackFrames[1] = frames.InitNormalCancelSlice(attackHitmarks[1][0], 26)
	attackFrames[2] = frames.InitNormalCancelSlice(attackHitmarks[2][1], 39)
	attackFrames[3] = frames.InitNormalCancelSlice(attackHitmarks[3][2], 44)
	attackFrames[4] = frames.InitNormalCancelSlice(attackHitmarks[4][0], 52)

	attackHonorFrames = make([][]int, normalHitNum)

	attackHonorFrames[0] = frames.InitNormalCancelSlice(attackHonorHitmarks[0][0], 14)
	attackHonorFrames[1] = frames.InitNormalCancelSlice(attackHonorHitmarks[1][1], 28)
	attackHonorFrames[2] = frames.InitNormalCancelSlice(attackHonorHitmarks[2][0], 26)
	attackHonorFrames[3] = frames.InitNormalCancelSlice(attackHonorHitmarks[3][2], 40)
	attackHonorFrames[4] = frames.InitNormalCancelSlice(attackHonorHitmarks[4][2], 72)
}

func (c *char) Attack(p map[string]int) (action.Info, error) {
	if c.getBlessing() == honor {
		return c.attackHonor(p)
	}
	counter := c.NormalCounter
	travel, ok := p["travel"]
	if !ok {
		travel = 10
	}

	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       fmt.Sprintf("Normal %v", counter),
		AttackTag:  attacks.AttackTagNormal,
		ICDTag:     attacks.ICDTagNormalAttack,
		ICDGroup:   attacks.ICDGroupDefault,
		StrikeType: attacks.StrikeTypePierce,
		Element:    attributes.Physical,
		Mult:       attack[counter][c.TalentLvlAttack()],
		Durability: 25,
	}

	for _, delay := range attackHitmarks[counter] {
		c.Core.QueueAttack(
			ai,
			combat.NewBoxHit(
				c.Core.Combat.Player(),
				c.Core.Combat.PrimaryTarget(),
				info.Point{Y: -0.5},
				0.1,
				1,
			),
			delay,
			delay+travel,
		)
	}

	defer c.AdvanceNormalIndex()

	return action.Info{
		Frames:          frames.NewAttackFunc(c.Character, attackFrames),
		AnimationLength: attackFrames[counter][action.InvalidAction],
		CanQueueAfter:   attackHitmarks[counter][len(attackHitmarks[counter])-1],
		State:           action.NormalAttackState,
	}, nil
}

func (c *char) attackHonor(p map[string]int) (action.Info, error) {
	counter := c.NormalCounter
	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             fmt.Sprintf("Normal %v", counter),
		AttackTag:        attacks.AttackTagNormal,
		ICDTag:           attacks.ICDTagAnastasyaHonorNA,
		ICDGroup:         attacks.ICDGroupAnastasyaHonorNA,
		StrikeType:       attacks.StrikeTypePierce,
		Element:          attributes.Cryo,
		Mult:             skillAttack[counter][c.TalentLvlSkill()] * (1 + c.c2MultBonus()),
		HitlagFactor:     0.01,
		HitlagHaltFrames: attackHonorHitHaltTime[counter] * 60,
		Durability:       25,
	}

	if counter == 4 {
		ai.IsDeployable = true
	}

	marks := attackHonorHitmarks[counter]
	follow := frames.NewAttackFunc(c.Character, attackHonorFrames)
	probe := c.Core.Probe()
	if probe != nil && (probe.OldHonor || probe.Fourth || probe.Fifth) {
		switch {
		case counter == 3:
			marks = []int{12, 20, 30}
			if probe.Fourth {
				marks = []int{12, 28, 34}
			}
		case counter == 4 && probe.Fifth:
			marks = []int{32, 41, 51}
		}
		override := append([][]int(nil), attackHonorFrames...)
		override[counter] = frames.InitNormalCancelSlice(marks[len(marks)-1], override[counter][action.InvalidAction])
		follow = frames.NewAttackFunc(c.Character, override)
	}
	if cut := p["cut"]; (counter == 4 || counter == 3 && (probe == nil || !probe.OldVideo)) && (cut == 1 || cut == 2) {
		marks = marks[:cut]
		full := follow
		follow = func(next action.Action) int {
			if probe != nil && probe.Swap && counter == 3 && cut == 2 && next == action.ActionSwap {
				return 19
			}
			if next == action.ActionSkill || next == action.ActionBurst && (probe == nil || !probe.OldVideo) {
				return marks[cut-1]
			}
			return full(next)
		}
	}
	queueHits := func(elapsed int) {
		for i, delay := range marks {
			delay -= elapsed
			if i == len(attackHonorHitmarks[counter])-1 {
				sscMult := skillAttackSSC[counter][c.TalentLvlSkill()] * (1 + c.c2MultBonus())
				sswMult := skillAttackSSw[counter][c.TalentLvlSkill()] * (1 + c.c2MultBonus())
				c.toStellar(&ai, sscMult, sswMult)
			}
			ap := combat.NewCircleHitOnTargetFanAngle(
				c.Core.Combat.Player(),
				info.Point{Y: -0.5},
				5,
				180,
			)
			snapshot := delay
			if probe != nil && probe.Swap && counter == 3 && i == 1 {
				snapshot = marks[0]
			}
			c.Core.QueueAttack(ai, ap, snapshot, delay)
		}

	}

	// The N5 seal event survives a C6 cancel. Award progress once at
	// the first strike marker, independently of damage or target count.
	// Never transfer a pending strike into a later burst.
	creditOnStart := probe != nil && probe.OldHonor
	if !creditOnStart && counter != 4 {
		c.burstHonorOnAttack(counter)
	} else if !creditOnStart && c.unsealPoints > 0 && c.sealMode == honor {
		serial := c.burstSrc
		delay := marks[0]
		if probe != nil {
			delay -= probe.Advance
		}
		c.Core.Tasks.Add(func() {
			if c.burstSrc == serial && c.sealMode == honor {
				c.burstHonorOnAttack(counter)
			}
		}, delay)
	}

	queueAfter := marks[len(marks)-1]
	if probe != nil && probe.Swap && counter == 3 && len(marks) == 2 {
		queueAfter = marks[0]
	}
	var removed func(action.AnimationState)
	if cut, explicit := p["cut"]; explicit && cut == 0 && counter == 4 && (probe == nil || !probe.OldVideo && !probe.OldTiming) && c.StatusIsActive(c6HonorReadyKey) {
		// The skill is buffered during N5's rise, before its first contact
		// at +32f. The observed input is ~8 video frames into this motion.
		queueAfter = 16
		start, full := c.Core.F, follow
		follow = func(next action.Action) int {
			if next == action.ActionSkill && c.Core.F-start < marks[0] && c.StatusIsActive(c6HonorReadyKey) {
				return queueAfter
			}
			return full(next)
		}

		// SetActionUsed removes the previous action *after* the new skill
		// has been selected. Let that skill spend the free shot before N5
		// can complete the seal and replace it with the three team shots.
		interrupted := false
		removed = func(next action.AnimationState) {
			if next == action.SkillState && c.Core.F-start < marks[0] {
				interrupted = true
				if creditOnStart {
					c.burstHonorOnAttack(counter)
				}

			}
		}
		// An unavailable or omitted follow-up cannot erase a normal.
		c.Core.Tasks.Add(func() {
			if !interrupted {
				if creditOnStart {
					c.burstHonorOnAttack(counter)
				}

				queueHits(marks[0])
			}
		}, marks[0])
	} else {
		queueHits(0)
		if creditOnStart {
			c.burstHonorOnAttack(counter)
		}

	}

	defer c.AdvanceNormalIndex()

	return action.Info{
		Frames:          follow,
		AnimationLength: attackHonorFrames[counter][action.InvalidAction],
		CanQueueAfter:   queueAfter,
		OnRemoved:       removed,
		State:           action.NormalAttackState,
	}, nil
}
