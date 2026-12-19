// Attack mods already handle direct stellar hits. Shared reactions bypass
// those mods, so update each contributor before its crit roll and ranking.
export function fixC2(overlay) {
  overlay('internal/characters/anastasya/cons.go', [
    ['atk.Info.Elevation += 0.05\n\t}, c2Key)\n}', `if c.StatusIsActive(c2LoveKey) {
			atk.Snapshot.Stats[attributes.CD] += 0.5
		}
		atk.Info.Elevation += 0.05
	}, c2Key)
}`]
  ])
}
// The 6s gadget records applications. Its last 241f pulse can outlive
// the gadget. Use the same status as the cryo/electro damage modifiers.
export function fixPolestar(overlay) {
  overlay('pkg/enemy/damage.go', [
    ['stacks := char.Tags[reactable.PolestarFieldStacksKey]', `stacks := 0
		if char.StatusIsActive(reactable.PolestarFieldKey) {
			stacks = char.Tags[reactable.PolestarFieldStacksKey]
		}`]
  ])
  overlay('pkg/reactable/stellarconduct_gadget.go', [
    ['p.OnKill = p.unsub', 'p.OnKill = p.unsub\n\tp.OnExpiry = p.unsub'],
    ['p.Core.Events.Unsubscribe(event.OnElementApplied, p.subscriptionKey())', `p.Core.Events.Unsubscribe(event.OnElementApplied, p.subscriptionKey())
	// Discard a partial recording window only when the last field ends.
	for _, g := range p.Core.Combat.Gadgets() {
		if other, ok := g.(*PolestarField); ok && other != p {
			return
		}
	}
	p.Core.Flags.Custom[sscRecordKey] = 0`]
  ])
}

// Reference clocks, build assumptions and the held-out hits are recorded
// alongside the video fixtures in examples/validation.
export function calibrate(overlay) {
  fixC2(overlay)
  fixPolestar(overlay)
  // BV1c9m2zzESo P1. Keep input lockouts separate from the damage frames.
  overlay('internal/characters/anastasya/skill.go', [
    ['skillHoldHitmark    = 10','skillHoldHitmark    = 44']
  ])
  overlay('internal/characters/anastasya/attack.go', [
    ['{32, 32, 32}', '{32, 42, 51}'],
    ['attackHonorHitmarks[4][0], 72','attackHonorHitmarks[4][2], 72'],
    // When the replay explicitly cancels N5 after the first or second
    // hit, omit later contacts including the stellar finisher.
    ['func (c *char) attackHonor(_ map[string]int)', 'func (c *char) attackHonor(p map[string]int)'],
    ['for i, delay := range attackHonorHitmarks[counter] {',`marks := attackHonorHitmarks[counter]
	follow := frames.NewAttackFunc(c.Character, attackHonorFrames)
	if cut := p["cut"]; counter == 4 && (cut == 1 || cut == 2) {
		marks = marks[:cut]
		full := follow
		follow = func(next action.Action) int {
			if next == action.ActionSkill { return marks[cut-1] }
			return full(next)
		}
	}
	for i, delay := range marks {`],
    ['Frames:          frames.NewAttackFunc(c.Character, attackHonorFrames)', 'Frames:          follow'],
    ['CanQueueAfter:   attackHonorHitmarks[counter][len(attackHonorHitmarks[counter])-1]', 'CanQueueAfter:   marks[len(marks)-1]']
  ])
  // BV1ovUBzkEGp: A-dash-A after purge 2. One contact for each
  // interrupted N3, while an uninterrupted N3 retains both contacts.
  overlay('internal/characters/danica/attack.go', [
    ['lastHit := impact','lastHit := impact\n\tcut := anchor && counter == 2 && p["cut"] == 1'],
    ['if counter == 2 { gap = c.n3Gap }','if counter == 2 && !cut { gap = c.n3Gap }'],
    ['if counter == 2 && lastHit == impact { hit() }','if counter == 2 && !cut && lastHit == impact { hit() }']
  ])
  // In BV1c9m2zzESo, Odette opens the field at 5.76 s. Her first
  // Coda at 6.27 s already gets the stronger shred. Refresh on entry,
  // without starting a second copy of the periodic distance check.
  overlay('internal/characters/danica/asc.go', [
    ['ap := combat.NewCircleHitOnTarget', `c.refreshShred()
	c.QueueCharTask(func() { c.a1Ticker(src) }, 1*60)
}

func (c *char) refreshShred() {
	ap := combat.NewCircleHitOnTarget`],
    ['\n\tc.QueueCharTask(func() { c.a1Ticker(src) }, 1*60)\n}\n\nfunc (c *char) a4Init()', '\n}\n\nfunc (c *char) a4Init()']
  ])
  overlay('internal/characters/danica/stellar.go', [
    ['func (c *char) stellarInit() {', `func (c *char) stellarInit() {
	c.Core.Events.Subscribe(event.OnStellarConduct, func(args ...any) {
		if c.Base.Ascension < 1 || !c.StatusIsActive(skillKey) || c.getRadiance() == radianceStellarConduct {
			return
		}
		// The field is created after this event. Leave the triggering
		// hit untouched and recheck skill state after creation.
		c.Core.Tasks.Add(func() {
			if c.StatusIsActive(skillKey) && c.getRadiance() == radianceStellarConduct {
				c.refreshShred()
			}
		}, 1)
	}, "danica-radiance-entry")`]
  ])

  // BV1eZhd6fEGv P2 & P12. Only on a successful hit, but before the RES
  // multiplier is evaluated. Keep the same keyed mods so repeats refresh.
  overlay('internal/characters/vodyanitsa/vodyanitsa.go', [
    ['func (c *char) Init() error {','func (c *char) Init() error {\n\tc.initShred()']
  ])
  overlay('internal/characters/vodyanitsa/skill.go', [
    ['import (','import (\n\t"github.com/genshinsim/gcsim/pkg/core/event"'],
    ['skillHitmark, c.particleCB, c.skillShredCB)', 'skillHitmark, c.particleCB)'],
    ['0, 0, c.particleCB, c.skillShredCB)', '0, 0, c.particleCB)'],
    // The first E grants new stacks only after its damage. Do not
    // prematurely remove any remaining stacks from a previous cast.
    ['c.a4OnSkill()', 'c.Core.Tasks.Add(c.a4OnSkill, skillHitmark+1)'],
    [`func (c *char) skillShredCB(ac info.AttackCB) {
	if ac.Target.Type() != info.TargettableEnemy {
		return
	}

	e, ok := ac.Target.(*enemy.Enemy)
	if !ok {
		return
	}`,`func (c *char) initShred() {
	c.Core.Events.Subscribe(event.OnEnemyHit, func(args ...any) {
		ai := args[1].(*info.AttackEvent).Info
		if ai.ActorIndex != c.Index() || (ai.Abil != "Rechitativ: Sonorous Dawn" && ai.Abil != "Horn of Spring's Call") {
			return
		}
		if e, ok := args[0].(*enemy.Enemy); ok {
			c.applyShred(e)
		}
	}, "vodyanitsa-pre-shred")
}

func (c *char) applyShred(e *enemy.Enemy) {`]
  ])

  // Only Tugarin activates marks. C2 refreshes one mark just before
  // each bite, without consuming an existing one twice (BV1ovUBzkEGp).
  overlay('internal/characters/alyosha/burst.go', [
    ['0, 0, c.c2MakeBurstCB())', '0, 0)']
  ])
  overlay('internal/characters/alyosha/cons.go', [
    ['return c.triggerSkillMarkCB(true)', `activate := c.triggerSkillMarkCB(false)
	marked := false
	return func(ac info.AttackCB) {
		if e, ok := ac.Target.(*enemy.Enemy); ok && !marked {
			e.AddStatus(skillMarkKey, 15*60, true)
			marked = true
		}
		activate(ac)
	}`]
  ])

  // BV1ovUBzkEGp F133–152. Finish the initial strike before the
  // summon grants C2 ATK and resistance reduction. Keep the tick time.
  overlay('internal/characters/odette/skill.go', [
    ['c.startDanceDouble(0, skillFirstTickDelay, false)\n\t}, 23)',
      'c.startDanceDouble(0, skillFirstTickDelay-1, false)\n\t}, skillHitmark+1)']
  ])
  // New Bough's stat mod is installed AFTER the engine has snapped
  // the hit. Carry only the new ATK stack into the triggering direct hit.
  // An AoE uses one stack and one shared attack sequence for all targets.
  overlay('internal/weapons/sword/newbough/newbough.go', [
    ['w := &Weapon{}',`w := &Weapon{}
	var procAttack int
	var procATK float64`],
    ['if char.StatusIsActive(icdKey) {',`if procAttack != 0 && atk.AttackSequence == procAttack {
			atk.Snapshot.Stats[attributes.ATKP] += procATK
			return
		}
		if char.StatusIsActive(icdKey) {`],
    ['w.stacks++',`w.stacks++
			if !atk.Info.AttackTag.IsReaction() || atk.Info.AttackTag.IsDirect() {
				procAttack = atk.AttackSequence
				procATK = normalATK
				if isRadiance(char) { procATK = radianceATK }
				atk.Snapshot.Stats[attributes.ATKP] += procATK
			}`]
  ])
}
