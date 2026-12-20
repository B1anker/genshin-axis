// Optional replay input for a fifth normal interrupted by the C6 skill.
// The normal starts (and advances the seal) but none of its hits connect.
// Keep this distinct from a plain four-normal combo and from cut=1/2.
export function patchHonor(overlay,{honorTiming=true,releaseOnContact=honorTiming}={}) {
  // Keep the previous credit timing only for archived replay controls.
  const legacyCredit=releaseOnContact?'':'c.burstHonorOnAttack(counter)'
  const contact=releaseOnContact?`
    // The N5 seal event survives a C6 cancel. Award progress once at
    // the first strike marker, independently of damage or target count.
    // Never transfer a pending strike into a later burst.
    if counter != 4 {
        c.burstHonorOnAttack(counter)
    } else if c.unsealPoints > 0 && c.sealMode == honor {
        serial := c.burstSrc
        c.Core.Tasks.Add(func() {
            if c.burstSrc == serial && c.sealMode == honor {
                c.burstHonorOnAttack(counter)
            }
        }, marks[0])
    }
`:''
  overlay('internal/characters/anastasya/attack.go', [
    // Glory N4 only. Across 14 complete strings, the median contact
    // gaps from hit 1 are 15.3f and 23.4f. Change the shared hitmarks
    // so cancellations, application ICD and damage see the same clock.
    ...(honorTiming?[['{12, 12 + 8, 12 + 8 + 10}','{12, 27, 35}']]:[]),
    ['for i, delay := range marks {', `queueHits := func(elapsed int) {
	for i, delay := range marks {
		delay -= elapsed`],
    ['c.burstHonorOnAttack(counter)', `}

	${contact}
	queueAfter := marks[len(marks)-1]
	var removed func(action.AnimationState)
	if cut, explicit := p["cut"]; explicit && cut == 0 && counter == 4 && c.StatusIsActive(c6HonorReadyKey) {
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
				${legacyCredit}
			}
		}
		// An unavailable or omitted follow-up cannot erase a normal.
		c.Core.Tasks.Add(func() {
			if !interrupted {
				${legacyCredit}
				queueHits(marks[0])
			}
		}, marks[0])
	} else {
		queueHits(0)
		${legacyCredit}
	}`],
    ['CanQueueAfter:   marks[len(marks)-1],', 'CanQueueAfter:   queueAfter,\n\t\tOnRemoved:       removed,']
  ])
}
