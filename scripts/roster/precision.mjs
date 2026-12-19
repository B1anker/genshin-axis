import {linkCrits} from './linked-crits.mjs'

// Timing estimates are in simulation frames (60 Hz). The measurements and
// transfer limits are documented in examples/validation/hits.md.
export function patchPrecision(overlay,{guard=true,dance=true,coord=true,linked=true,snapshot=true,contacts=true,handoff=true}={}){
  // Allow cancelling the two physical contacts of N4 into Q. As with N5,
  // a cut must be explicit. Full strings and default rotations are unchanged.
  overlay('internal/characters/anastasya/attack.go',[
    ['counter == 4 && (cut == 1 || cut == 2)', '(counter == 4 || counter == 3) && (cut == 1 || cut == 2)'],
    ['if next == action.ActionSkill { return marks[cut-1] }',
      'if next == action.ActionSkill || next == action.ActionBurst { return marks[cut-1] }']
  ])
  // Protect: the ATK increase is already visible on the cancelled N2
  // contact during the cinematic, before either opening burst component.
  if(guard)overlay('internal/characters/danica/burst.go',[
    ['c.burstStart = c.Core.F + buffDelay',`c.burstStart = c.Core.F + buffDelay
	if c.getMaid() == maidDefend { c.burstStart = c.Core.F }`]
  ])
  // Protect Q: relative contacts on the dummy clock are approximately
  // 0, .12, .25 and .50 s. The last hit varies (1.08–1.47 s), so
  // preserve its original offset until that spread is understood.
  if(contacts){
    overlay('internal/characters/danica/burst.go',[
      ['for i, delay := range burstHitmarks {', `marks := burstHitmarks
    if c.getMaid() == maidDefend {
        first := burstHitmarks[0]
        marks = []int{first, first+7, first+15, first+30, burstHitmarks[4]}
    }
    for i, delay := range marks {`]
    ])
    // The second normal can still land just after a buffered Q has
    // begun. Preserve all other cancels and the normal's hit time.
    overlay('internal/characters/danica/attack.go',[
      ['defer c.AdvanceNormalIndex()',`defer c.AdvanceNormalIndex()
    queue := lastHit
    if anchor && counter == 1 && c.getMaid() == maidDefend {
        queue = max(1, lastHit-1)
        original := follow
        follow = func(next action.Action) int {
            if next == action.ActionBurst { return queue }
            return original(next)
        }
    }`],
      ['CanQueueAfter:   lastHit,','CanQueueAfter:   queue,']
    ])
  }
  if(dance)overlay('internal/characters/odette/skill.go',[
    ['skillTickDelay         = []int{109, 125}','skillTickDelay         = []int{112, 127}']
  ])
  // Proc cooldown still starts at the triggering hit, not on impact.
  if(coord)overlay('internal/characters/danica/skill.go',[
    ['c.Core.QueueAttack(ai, ap, 5, 5)',`delay := 10
		switch atk.Info.AttackTag {
		case attacks.AttackTagElementalArt:
			delay = 9
		case attacks.AttackTagDirectStellarConduct:
			delay = 14
		}
		c.Core.QueueAttack(ai, ap, delay, delay)`]
  ])
  if(linked)linkCrits(overlay)
  if(snapshot)snapshotAlyosha(overlay)
  if(snapshot&&handoff)replaceHuntingGround(overlay)
  // Explicit whiff: the cast still starts the dance and weapon effects.
  // No enemy application, on-hit effect or particle on the initial strike.
  overlay('internal/characters/odette/skill.go',[
    ['c.Core.QueueAttack(\n\t\tai,\n\t\tap,\n\t\tskillHitmark,',
      'if p["miss"] == 0 { c.Core.QueueAttack(\n\t\tai,\n\t\tap,\n\t\tskillHitmark,'],
    ['c.particleCB,\n\t)\n\n\tc.QueueCharTask', 'c.particleCB,\n\t) }\n\n\tc.QueueCharTask']
  ])
}

// The six volleys have six stable pairs of damage bands, including
// periods after Noblesse, Tenacity or the field bonus changes. Capture
// once inside the wind-up, after cast buffs and before the earliest swap.
function snapshotAlyosha(overlay){
  overlay('internal/characters/alyosha/burst.go',[
    ['c.Core.Tasks.Add(func() { c.burstTicker(src) }, 79)', `c.Core.Tasks.Add(func() {
        if src != c.burstSrc { return }
        ai := info.AttackInfo{ActorIndex: c.Index(), Abil: "Burst",
            AttackTag: attacks.AttackTagElementalBurst, Element: attributes.Electro,
            Mult: burst[c.TalentLvlBurst()]}
        snap := c.Snapshot(&ai)
        c.Core.Tasks.Add(func() { c.burstTicker(src, snap) }, 79-30)
    }, 30)`],
    ['func (c *char) burstTicker(src int)', 'func (c *char) burstTicker(src int, snap info.Snapshot)'],
    ['c.Core.QueueAttack(ai, combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 5), 0, 0)',
      'c.Core.QueueAttackWithSnap(ai, snap, combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 5), 0)'],
    ['c.Core.QueueAttack(aiDog, combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 5), 39, 39, c.c2MakeBurstCB())',
      'c.Core.QueueAttackWithSnap(aiDog, snap, combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 5), 39, c.c2MakeBurstCB())'],
    ['c.burstTicker(src) }, 119)', 'c.burstTicker(src, snap) }, 120)']
  ])
}

// Recasting replaces both parts of the hunting ground together. Three
// overlapping casts bracket the handoff at +8..26f. Use their midpoint,
// independent of skill level, roster, damage, and the start of the ICD.
function replaceHuntingGround(overlay){
  overlay('internal/characters/alyosha/burst.go',[
    ['c.burstSrc = src',`const handoff = 17
    duration := 14*60+c.c2BurstDur()
    c.Core.Tasks.Add(func() {
        c.burstSrc = src
        c.AddStatus(burstKey, duration-handoff, true)
    }, handoff)`],
    ['c.AddStatus(burstKey, 14*60+c.c2BurstDur(), true)',''],
    ['c.Core.QueueAttackWithSnap(aiDog, snap, combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 5), 39, c.c2MakeBurstCB())',
      `ap := combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 5)
    c.Core.Tasks.Add(func() {
        // A bite queued by the outgoing field may still be in flight.
        // Only a valid bite can deal damage and apply the mark.
        if c.burstSrc == src && c.StatusIsActive(burstKey) {
            c.Core.QueueAttackWithSnap(aiDog, snap, ap, 0, c.c2MakeBurstCB())
        }
    }, 39)`]
  ])
}
