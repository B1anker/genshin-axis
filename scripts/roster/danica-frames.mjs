import {readFileSync} from 'node:fs'

// Apply after patchDanica. Keeping the timing and kit changes independent
// lets the benchmark attribute a shorter combo separately from Q's damage.
export function patchDanicaFrames(overlay,readKqm,{timing=true,mechanics=true}={}) {
  const path=file=>'internal/characters/danica/'+file+'.go'
  const change=(file,edits)=>overlay(path(file),edits)
  if (timing) {
    change('danica',[
      ['\t"github.com/genshinsim/gcsim/internal/frames"\n',''],
      ['type extraState struct {',`type extraState struct {
	frameScale int
	n3Gap int`],
      ['w *character.CharWrapper, _ info.CharacterProfile','w *character.CharWrapper, p info.CharacterProfile'],
      ['c.EnergyMax = 60',`c.EnergyMax = 60
	c.frameScale = 100
	c.n3Gap = 13
	// CLI experiments only. Values are per character, never shared across runs.
	if n, ok := p.Params["frame_scale"]; ok { c.frameScale = min(150,max(50,n)) }
	if n, ok := p.Params["n3_gap"]; ok { c.n3Gap = min(27,max(0,n)) }`],
      ['func (c *char) purge(order bool)',`func (c *char) scaled(n int) int { return (n*c.frameScale+50)/100 }

func (c *char) purge(order bool)`],
      ['}, skillEntryHitmark)', '}, c.scaled(skillEntryHitmark))'],
      ['Frames:          frames.NewAbilFunc(skillEntryFrames),','Frames:          func(next action.Action) int { return c.scaled(skillEntryFrames[next]) },'],
      ['AnimationLength: skillEntryFrames[action.InvalidAction],','AnimationLength: c.scaled(skillEntryFrames[action.InvalidAction]),'],
      ['CanQueueAfter:   skillEntryFrames[action.ActionDash],','CanQueueAfter:   c.scaled(skillEntryFrames[action.ActionDash]),']
    ])
    // TapTap https://www.taptap.cn/moment/882240322095023335
    // tc_1797394363424_c95335eb341130b6.gif, 88 frames, 3.54s.
    // Zero-based images 16,30,44,49,71 have visual strikes at
    // 0.64,1.20,1.76,1.97,2.87s (variable 30/40/50ms image delays).
    // Approximate N1..4 starts at images 9,22,38,55. At 60Hz the fit below
    // gives relative contacts 0,34,67,80,134 before hitlag. No target in
    // the clip, so these are timing proxies, not verified collision frames.
    // Preserve the fallback endlag, unarmed normals and engine hitlag.
    change('attack',[
      [`// Use the existing four-hit animation profile for Storm Anchor.
    impact := frames.AtkSpdAdjust(attackHitmarks[counter], c.Stat(attributes.AtkSpd))`,
      `speed := c.Stat(attributes.AtkSpd)
	impact := frames.AtkSpdAdjust(attackHitmarks[counter], speed)
	follow := frames.NewAttackFunc(c.Character, attackFrames)
	length := attackFrames[counter][action.InvalidAction]
	lastHit := impact
	if anchor {
		first := [4]int{17,19,15,40}[counter]
		nextNormal := [4]int{32,37,42,106}[counter]
		gap := 0
		if counter == 2 { gap = c.n3Gap }
		adjust := func(n int) int { return frames.AtkSpdAdjust(c.scaled(n), speed) }
		impact, lastHit = adjust(first), adjust(first+gap)
		length = adjust(length)
		follow = func(next action.Action) int {
			if next == action.ActionAttack { return adjust(nextNormal) }
			if attackFrames[counter][next] == attackHitmarks[counter] { return lastHit }
			return max(lastHit,adjust(attackFrames[counter][next]))
		}
	}`],
      [`// need char queue because of potential hitlag from C4
	c.QueueCharTask(func() {`,`// Both contacts share one Will grant, even against multiple targets.
	grant := c.anchorWillCB()
	hit := func() {`],
      ['c.Core.QueueAttack(ai, ap, 0, 0, c.anchorWillCB())','c.Core.QueueAttack(ai, ap, 0, 0, grant)'],
      [`        // Both talent tables specify a double hit on N3. Its individual
        // hit spacing is unknown; resolve both on the same hit frame.
        if counter == 2 { c.Core.QueueAttack(ai, ap, 0, 0) }
    }, impact)`,`	}
	// QueueCharTask observes hitlag immediately. A zero-gap comparison
	// must emit both hits from one task to keep them on the same frame.
	c.QueueCharTask(func() {
		hit()
		if counter == 2 && lastHit == impact { hit() }
	}, impact)
	if counter == 2 && lastHit > impact { c.QueueCharTask(hit, lastHit) }`],
      ['Frames:          frames.NewAttackFunc(c.Character, attackFrames),','Frames:          follow,'],
      ['AnimationLength: attackFrames[c.NormalCounter][action.InvalidAction],','AnimationLength: length,'],
      ['CanQueueAfter:   impact,','CanQueueAfter:   lastHit,']
    ])
  }
  if (!mechanics) return
  // https://meropide.cn/chs/characters/达妮卡/theorycraft/
  // https://meropide.cn/chs/reference/伤害公式/
  // https://www.miyoushe.com/zzz/article/80294033
  const local=readFileSync(new URL('./danica.go',import.meta.url),'utf8')
  const old=local.slice(local.indexOf('// The burst grants'),local.indexOf('if c.Base.Cons < 2 {',local.indexOf('// The burst grants')))
  change('danica',[
    ['type extraState struct {',`type extraState struct {
	burstATK float64
	burstWill bool
	burstStart int`],
    // Switching from Protect to Purge ends the previous attendant form.
    ['c.DeleteStatus(maidDefendKey)','c.DeleteStatus(maidDefendKey)\n		c.DeleteStatus(burstKey)'],
    ['c.purges++','c.purges++\n	c.refillWill()'],
    // Multiply the direct stellar component, not C2's separate flat bonus.
    ['c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 2), 0, 0)',`if c.burstActive() && c.getMaid() == maidCombat {
			bonus := burstPurge[c.TalentLvlBurst()]
			if c.Base.Cons >= 1 { bonus *= 2.2 }
			ai.Mult *= 1 + bonus
		}
		c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 2), 0, 0)`],
    [old,`// A cast before entering Combat can refill Will on the first Purge.
	c.Core.Events.Subscribe(event.OnTick, func(args ...any) { c.refillWill() }, "danica-refill")

	`],
    ['if ally.Index() != ai.ActorIndex {','if ally.Index() != c.Index() {']
  ])
  change('skill',[
    // Shield snapshots include the guardian form's A4 ATK.
    ['\tc.a4OnSkillEntry()\n',''],
    ['c.newShield()', 'c.a4OnSkillEntry()\n	c.newShield()']
  ])
  const burst=readKqm(path('burst'))
  const before=burst.slice(burst.indexOf('\t\t\tc.Core.QueueAttack(ai,'),burst.indexOf('\n\t\t}, delay)'))
  const star=before.replace('c.toStellar(&ai, burst1SSC[c.TalentLvlBurst()])',`mult := burst1SSC[c.TalentLvlBurst()]
                if i == 4 { mult = burst5SSC[c.TalentLvlBurst()] }
                c.toStellar(&ai, mult)`)
  change('burst',[
    // Order is known, precise offsets are not. Resolve stellar first at
    // the same hitmark, before that strike can change the target aura.
    [star,`			ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 2)
			if (i == 0 || i == 4) && c.getRadiance() == radianceStellarConduct {
				extra := ai
				mult := burst1SSC[c.TalentLvlBurst()]
				if i == 4 { mult = burst5SSC[c.TalentLvlBurst()] }
				c.toStellar(&extra, mult)
				c.Core.QueueAttack(extra, ap, 0, 0)
			}
			c.Core.QueueAttack(ai, ap, 0, 0)`],
    [`c.QueueCharTask(func() {
		if c.getRadiance() == radianceStellarConduct {
			c.AddStatus(burstKey, 20*60, true)
            if c.getMaid() == maidCombat { c.will = willMax }
		}
	}, buffDelay)`,`c.burstStart = c.Core.F + buffDelay
	c.burstWill = true
	c.burstATK = c.SelectStat(true, attributes.BaseATK, attributes.ATKP, attributes.ATK).TotalATK()
	c.AddStatus(burstKey, 20*60, false)`],
    ['func (c *char) burstInit() {',`func (c *char) burstActive() bool {
	return c.Core.F >= c.burstStart && c.StatusIsActive(burstKey) && c.getRadiance() == radianceStellarConduct
}

func (c *char) refillWill() {
	if c.burstWill && c.getMaid() == maidCombat && c.burstActive() {
		c.will = willMax
		c.burstWill = false
	}
}

func (c *char) burstInit() {`],
    ['!c.StatusIsActive(burstKey) || c.getMaid() != maidDefend','!c.burstActive() || c.getMaid() != maidDefend'],
    ['totalNonExtraAtk := c.SelectStat(true, attributes.BaseATK, attributes.ATKP, attributes.ATK).TotalATK()', 'totalNonExtraAtk := c.burstATK']
  ])
}
