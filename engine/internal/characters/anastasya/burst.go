package anastasya

import (
	"fmt"

	"github.com/genshinsim/gcsim/internal/frames"
	"github.com/genshinsim/gcsim/pkg/core/action"
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
	"github.com/genshinsim/gcsim/pkg/core/player/character"
	"github.com/genshinsim/gcsim/pkg/enemy"
	"github.com/genshinsim/gcsim/pkg/modifier"
)

var (
	burstFrames   []int
	burstHitmark  = 105
	burstLoveKey  = "anastasya-burst-love"
	burstCrownKey = "anastasya-burst-crown"
	loveBonusKey  = "anastasya-love-bonus"

	burstTriumphKey = "anastasya-burst-triumph"

	burstHonorFrames  []int
	burstHonorSeal    = 100
	burstHonorHitmark = 116
	burstHonorKey     = "anastasya-burst-honor"

	skillTriumphFrames []int

	skillDoomFrames   [3][]int
	skillDoomHitmarks = [3][]int{{5, 10, 15, 25, 30, 35}, {19}, {74}}
)

func init() {
	burstFrames = frames.InitAbilSlice(109)
	burstHonorFrames = frames.InitAbilSlice(108)
	burstHonorFrames[action.ActionSwap] = 106

	skillTriumphFrames = frames.InitAbilSlice(26)

	skillDoomFrames[0] = frames.InitAbilSlice(34)
	skillDoomFrames[1] = frames.InitAbilSlice(45)
	skillDoomFrames[2] = frames.InitAbilSlice(100)
}

func (c *char) Burst(p map[string]int) (action.Info, error) {
	switch c.getBlessing() {
	case love:
		return c.burstLove(p)
	case honor:
		return c.burstHonor(p)
	default:
		return action.Info{}, fmt.Errorf("unknown blessing type: %v", c.getBlessing())
	}
}

func (c *char) burstLove(_ map[string]int) (action.Info, error) {
	c.QueueCharTask(func() {
		ai := info.AttackInfo{
			ActorIndex: c.Index(),
			Abil:       "To the New World",
			AttackTag:  attacks.AttackTagElementalBurst,
			ICDTag:     attacks.ICDTagElementalBurst,
			ICDGroup:   attacks.ICDGroupDefault,
			StrikeType: attacks.StrikeTypeDefault,
			Element:    attributes.Cryo,
			Durability: 25,
			Mult:       burstLove[c.TalentLvlBurst()],
		}

		ap := combat.NewBoxHitOnTarget(
			c.Core.Combat.Player(),
			info.Point{Y: -5},
			14,
			12,
		)

		c.Core.QueueAttack(ai, ap, 0, 0)
		c.pauseBlessing(skillTapKey, burstLoveKey, loveDuration)
		c.AddStatus(burstCrownKey, loveDuration, false)
		// Only the party bonus lingers after the 20 s crown window.
		duration := loveDuration + 45
		if p := c.Core.Probe(); p != nil && p.OldVideo {
			duration = loveDuration
		}
		c.AddStatus(loveBonusKey, duration, true)
		c.burstLoveToSeal = true
	}, burstHitmark)

	c.burstSrc = c.Core.F
	c.ConsumeEnergy(7)
	c.SetCD(action.ActionBurst, 18*60)

	return action.Info{
		Frames:          frames.NewAbilFunc(burstFrames),
		AnimationLength: burstFrames[action.InvalidAction],
		CanQueueAfter:   burstFrames[action.ActionSkill], // earliest cancel
		State:           action.BurstState,
	}, nil
}

func (c *char) burstLoveOnSkillTick(ap info.AttackPattern, delay int) {
	if !c.StatusIsActive(burstCrownKey) {
		return
	}
	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             "Burst (DoT)",
		AttackTag:        attacks.AttackTagDirectStellarConduct,
		IgnoreDefPercent: 1,
		Element:          attributes.Cryo,
		Mult:             burstLoveCrownSSC[c.TalentLvlBurst()],
	}
	c.toStellarWithDefault(&ai, burstLoveCrownSSC[c.TalentLvlBurst()], burstLoveCrownSSw[c.TalentLvlBurst()])
	// The extra burst hit follows both skill hits (18–22f from the first).
	c.Core.QueueAttack(ai, ap, delay, delay)
}

func (c *char) burstInit() {
	for _, char := range c.Core.Player.Chars() {
		char.AddReactBonusMod(character.ReactBonusMod{
			Base: modifier.NewBase(burstLoveKey+"-buff", -1),
			Amount: func(ai info.AttackInfo) float64 {
				if !ai.AttackTag.IsStellar() {
					return 0
				}
				if !c.StatusIsActive(loveBonusKey) {
					return 0
				}
				return burstLoveStellar[c.TalentLvlBurst()]
			},
		})
	}

	c.Core.Events.Subscribe(event.OnCharacterSwap, func(args ...interface{}) {
		prev := args[0].(int)
		if prev != c.Index() {
			return
		}

		if c.burstLoveToSeal && c.StatusDuration(burstLoveKey)>0 {
            c.startSeal(love)
        }
        c.burstLoveToSeal = false
        c.clearDoom()
    }, "anastasya-burst-seal")

	c.Core.Events.Subscribe(event.OnCharacterSwap, func(args ...interface{}) {
		next := args[1].(int)
		if next != c.Index() {
			return
		}
		if !c.StatusIsActive(burstTriumphKey) {
			return
		}
		c.Core.Player.Exec(action.ActionSkill, c.Base.Key, map[string]int{})
	}, "anastasya-burst-triumph")

	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...interface{}) {
		_, ok := args[0].(*enemy.Enemy)
		if !ok {
			return
		}
		atk, ok := args[1].(*info.AttackEvent)
		if !ok {
			return
		}
		if !atk.Info.AttackTag.IsStellar() {
			return
		}

		if !c.Sealed {
			return
		}

		if p := c.Core.Probe(); p == nil || !p.OldVideo {
			if c.Core.F < c.nextUnsealHit {
				return
			}
			c.nextUnsealHit = c.Core.F + loveUnsealHitICD
		}
		c.burstUnsealPoints(2)
	}, "anastasya-burst")
}


const (
	sealedKey       = "anastasya-sealed"
	doomReadyKey    = "anastasya-doom-ready"
	c6HonorReadyKey = "anastasya-c6-honor-ready"
	c6HonorKey      = "anastasya-c6-honor"
	c6LoveKey       = "anastasya-c6-love"
	loveDuration    = 20 * 60
	honorDuration   = 14 * 60
	// Estimated from the seal cracks and unlocks in the Vesna and Sandrone clips.
	loveUnsealHitICD = 12
)

// The seal restricts switching only. Do not suspend particle receipts,
// cooldowns, off-field attacks or the effects of any teammate.
func (c *char) startSeal(mode blessingState) {
	c.clearDoom()
	c.sealMode = mode
	duration := honorDuration
	c.unsealPoints = 120
	if mode == love {
		duration = loveDuration
		c.unsealPoints = 100
		// All party members and targets share one gate, including the opening interval.
		c.nextUnsealHit = c.Core.F + loveUnsealHitICD
	}
	for _, ch := range c.Core.Player.Chars() {
		if (ch.Index() == c.Index()) != (mode == love) {
			continue
		}
		ch.Sealed = true
		ch.AddStatus(sealedKey, duration, false)
	}
	serial := c.burstSrc
	c.Core.Tasks.Add(func() { c.burstUnsealTicker(serial) }, 12)
	// 120 progress at five per second would otherwise lock the team for
	// 24 seconds when idle. The independent 14 s lifetime is a hard cap.
	c.Core.Tasks.Add(func() {
		if serial == c.burstSrc && c.unsealPoints > 0 {
			c.burstUnsealPoints(c.unsealPoints)
		}
	}, duration)
}

func (c *char) burstUnsealTicker(serial int) {
	if c.burstSrc != serial || c.unsealPoints <= 0 {
		return
	}
	c.burstUnsealPoints(1)
	if c.unsealPoints > 0 {
		c.Core.Tasks.Add(func() { c.burstUnsealTicker(serial) }, 12)
	}
}

func (c *char) burstUnsealPoints(amt float64) {
	if c.unsealPoints <= 0 {
		return
	}
	c.unsealPoints = max(0, c.unsealPoints-amt)
	c.Core.Log.NewEvent(fmt.Sprintf("unseal points (%v)", c.unsealPoints), glog.LogCharacterEvent, c.Index()).Write("amt", amt)
	if c.unsealPoints > 0 {
		return
	}
	// The shared meter ends the actual lock for all three characters.
	// Keep their one-shot keys separate from the lock and the 8 s A1 tail.
	for _, ch := range c.Core.Player.Chars() {
		if !ch.Sealed {
			continue
		}
		ch.Sealed = false
		ch.DeleteStatus(sealedKey)
		c.Core.Log.NewEvent("swap unsealed", glog.LogCooldownEvent, ch.Index())
		c.a1OnUnseal(ch)
		if c.sealMode == love {
			c.AddStatus(burstTriumphKey, loveDuration, false)
		} else if left := c.StatusDuration(skillHoldKey); left > 0 {
			c.unsealReady[ch.Index()] = true
			ch.AddStatus(doomReadyKey, left, false)
		}
	}
	if c.sealMode == honor {
		c.c6OnUnseal()
	}
}

func (c *char) doomReady(i int) bool {
	return c.unsealReady[i] && c.StatusDuration(skillHoldKey) > 0
}

func (c *char) nextDoom() int {
	for _, ch := range c.Core.Player.Chars() {
		if c.doomReady(ch.Index()) {
			return ch.Index() + 1
		}
	}
	return 0
}

func (c *char) clearDoom() {
	for _, ch := range c.Core.Player.Chars() {
		if c.unsealReady[ch.Index()] {
			c.unsealReady[ch.Index()] = false
			ch.DeleteStatus(doomReadyKey)
		}
	}
}

// Keep a single paused interval for an effect. Recasting Q before its
// previous end must not count the overlapping frames twice.
func (c *char) pauseBlessing(skillKey, burstKey string, duration int) {
	left := c.StatusDuration(burstKey)
	c.AddStatus(burstKey, duration, true)
	if c.StatusDuration(skillKey) > 0 {
		c.ExtendStatus(skillKey, duration-left)
	}
}

// N11490004 ends the pause when the third shot is released. Its animation
// can straddle the natural end of Q. Return only the unused pause frames.
func (c *char) resumeHonor() {
	if left := c.StatusDuration(burstHonorKey); left > 0 {
		c.ExtendStatus(skillHoldKey, -left)
		c.DeleteStatus(burstHonorKey)
	}
}
func (c *char) skillTriumph() (action.Info, error) {
	// Triumph ends additional strikes without ending the party damage bonus.
	if p := c.Core.Probe(); p == nil || !p.OldVideo {
		c.DeleteStatus(burstCrownKey)
	}
	ai := info.AttackInfo{
		ActorIndex:       c.Index(),
		Abil:             "Triumph",
		AttackTag:        attacks.AttackTagDirectStellarConduct,
		IgnoreDefPercent: 1,
		Element:          attributes.Cryo,
		Mult:             burstLoveTriumphSSC[c.TalentLvlBurst()],
	}
	c.toStellarWithDefault(&ai, burstLoveTriumphSSC[c.TalentLvlBurst()], burstLoveTriumphSSw[c.TalentLvlBurst()])
	c.Core.QueueAttack(
		ai,
		combat.NewCircleHitOnTarget(c.Core.Combat.PrimaryTarget(), nil, 5),
		28,
		28,
	)
	c.DeleteStatus(burstTriumphKey)
	return action.Info{
		Frames:          frames.NewAbilFunc(skillTriumphFrames),
		AnimationLength: skillTriumphFrames[action.InvalidAction],
		CanQueueAfter:   skillTriumphFrames[action.ActionDash], // earliest cancel
		State:           action.SkillState,
	}, nil
}

func (c *char) burstHonor(_ map[string]int) (action.Info, error) {
	c.QueueCharTask(func() {
		c.burstLoveToSeal = false
        c.pauseBlessing(skillHoldKey, burstHonorKey, honorDuration)
        c.startSeal(honor)
    }, burstHonorSeal)

	c.QueueCharTask(func() {
		ai := info.AttackInfo{
			ActorIndex: c.Index(),
			Abil:       "The Evernight Yields to Dawn",
			Element:    attributes.Cryo,
		}
		ssc := burstHonorSSC[c.TalentLvlBurst()] * (1 + c.c2MultBonus())
		ssw := burstHonorSSw[c.TalentLvlBurst()] * (1 + c.c2MultBonus())
		c.toStellarWithDefault(&ai, ssc, ssw)

		ap := combat.NewBoxHitOnTarget(
			c.Core.Combat.Player(),
			info.Point{Y: -5},
			14,
			12,
		)
		c.Core.QueueAttack(ai, ap, 0, 0)
	}, burstHonorHitmark)

	c.burstSrc = c.Core.F
	c.ConsumeEnergy(7)
	c.SetCD(action.ActionBurst, 18*60)

	return action.Info{
		Frames:          frames.NewAbilFunc(burstHonorFrames),
		AnimationLength: burstHonorFrames[action.InvalidAction],
		CanQueueAfter:   burstHonorFrames[action.ActionSkill], // earliest cancel
		State:           action.BurstState,
	}, nil
}

func (c *char) burstHonorOnAttack(counter int) {
	switch counter {
	case 0:
		c.burstUnsealPoints(10)
	case 1, 2:
		c.burstUnsealPoints(20)
	case 3, 4:
		c.burstUnsealPoints(30)
	default:
		panic("invalid attack counter")
	}
}

func (c *char) skillDoom(unseal int) (action.Info, error) {
	if unseal > len(c.Core.Player.Chars()) {
		return action.Info{}, fmt.Errorf("invalid unseal index: %v", unseal)
	}

	unseal -= 1 // convert to 0-indexed

	char := c.Core.Player.ByIndex(unseal)
	if !c.doomReady(unseal) {
		return action.Info{}, fmt.Errorf("character %v is not sealed", char.Base.Key.String())
	}

	if c.getBlessing() != honor {
		return action.Info{}, fmt.Errorf("cannot use unsealing skill in love blessing")
	}

	counter := 3
	for _, char := range c.Core.Player.Chars() {
		if char.Index() == c.Index() {
			continue
		}
		if c.unsealReady[char.Index()] {
			counter--
		}
	}
	if counter < 0 {
		return action.Info{}, fmt.Errorf("invalid unseal counter: %v", counter)
	}

	ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 7)

	if counter == 0 {
		ai := info.AttackInfo{
			ActorIndex:       c.Index(),
			Abil:             "Doom 1",
			AttackTag:        attacks.AttackTagElementalArt,
			Durability:       25,
			ICDTag: attacks.ICDTagElementalArt,
			ICDGroup: attacks.ICDGroupDefault,
			Element: attributes.Cryo,
			Mult: burstHonorSkill1[c.TalentLvlBurst()] * (1 + c.c2MultBonus()),
		}
		for i := range 5 {
			c.Core.QueueAttack(ai, ap, skillDoomHitmarks[counter][i], skillDoomHitmarks[counter][i])
		}
	}

	ai := info.AttackInfo{
		ActorIndex: c.Index(),
		Abil:       fmt.Sprintf("Doom %v", counter+1),
		Element:    attributes.Cryo,
	}
	ssc := burstHonorSkillSSC[counter][c.TalentLvlBurst()] * (1 + c.c2MultBonus())
	ssw := burstHonorSkillSSw[counter][c.TalentLvlBurst()] * (1 + c.c2MultBonus())
	c.toStellarWithDefault(&ai, ssc, ssw)
	c.Core.QueueAttack(
		ai,
		ap,
		skillDoomHitmarks[counter][len(skillDoomHitmarks[counter])-1],
		skillDoomHitmarks[counter][len(skillDoomHitmarks[counter])-1],
	)
	c.unsealReady[unseal] = false
    char.DeleteStatus(doomReadyKey)
    if counter == 2 {
        src := c.burstSrc
        c.Core.Tasks.Add(func() {
            if src == c.burstSrc { c.resumeHonor() }
        },skillDoomHitmarks[2][0])
    }
    return action.Info{
		Frames:          frames.NewAbilFunc(skillDoomFrames[counter]),
		AnimationLength: skillDoomFrames[counter][action.InvalidAction],
		CanQueueAfter:   skillDoomFrames[counter][action.ActionDash], // earliest cancel
		State:           action.SkillState,
	}, nil
}
