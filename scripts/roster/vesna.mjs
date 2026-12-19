import {readFileSync} from 'node:fs'

// Pinned KQM fork 9ce7ab8. Apply to both the simulator and its recorder.
// data/characters/vesna.json: 星耀祝礼 grants Stellar Swirl, not a Moonsign.
// 操典·制胜有道 grants two stacks on entry. skill.go grants 12 parts and
// consumes essencePerStack (six) for each non-free Windborne Blade.
export function patchVesna(overlay) {
  overlay('internal/characters/vesna/vesna.go', [
    ['\n\tc.Moonsign = 1\n', ''],
    ['return c.swordEssence / 3, nil', 'return c.swordEssence / essencePerStack, nil']
  ])
  // Normal and charged attacks can summon Wind Pinion only while armed.
  // Gate the summon at input, not damage time. The C6 path has its own check.
  for (const action of ['attack', 'charge']) {
    overlay('internal/characters/vesna/'+action+'.go', [
      ['\tc.pinionAttack(30)', '\tif c.StatusIsActive(skillKey) {\n\t\tc.pinionAttack(30)\n\t}']
    ])
  }
}

function section(source, begin, end) {
  const from = source.indexOf(begin), to = source.indexOf(end, from)
  if (from < 0 || to < 0) throw Error('无法定位星扩散补丁位置 '+begin)
  return source.slice(from, to)
}

// Reuse the pinned gcsim release for the entire kit, including hit frames,
// particles, talent curves, stack limits and cancellation of an earlier E.
// The KQM fork lacks creation events and Vodyanitsa's wandering subtype.
// Keep one state per gadget and use the release's lifecycle callbacks.
// Optional build-time controls support paired sensitivity measurements.
export function patchVodyanitsa(overlay, readBase, readKqm, {upgrade=true, opening=true, radius=6}={}) {
  if (!Number.isFinite(radius) || radius<=0) throw Error('无效的风旋合并半径')
  for (const path of ['pkg/core/info/gadget.go','pkg/gadget/gadget.go']) {
    overlay(path, [[readKqm(path),readBase(path)]])
  }
  overlay('pkg/core/event/event.go', [
    ['OnStellarVortexDetonate // src char, contribMap, AttackPattern;', 'OnStellarVortexDetonate // src char, contribMap, AttackPattern, gadget\n\tOnStellarVortex // gadget']
  ])
  // One ApplyAttack loops over targets and makes a separate AttackEvent copy
  // for each. Do not group by frame: two distinct attacks can be simultaneous.
  overlay('pkg/core/combat/combat.go', [['type Handler struct {','type Handler struct {\n\tattackSequence int']])
  overlay('pkg/core/info/combat.go', [['type AttackEvent struct {','type AttackEvent struct {\n\tAttackSequence int']])
  overlay('pkg/core/combat/attack.go', [
    ['h.Events.Emit(event.OnApplyAttack, a)', 'h.attackSequence++\n\ta.AttackSequence = h.attackSequence\n\th.Events.Emit(event.OnApplyAttack, a)']
  ])
  const gadget='pkg/reactable/stellarswirl_gadget.go'
  const model=readFileSync(new URL('./vortex.go',import.meta.url),'utf8')
    .replace(/sswGroupRadius\s+= 6\.0/, 'sswGroupRadius = '+radius)
    .replace(/sswGroupOpening\s+= true/, 'sswGroupOpening = '+Boolean(opening))
    .replace(/sswUpgrade\s+= true/, 'sswUpgrade = '+Boolean(upgrade))
  overlay(gadget, [[readKqm(gadget),model]])

  for (const name of ['attack', 'charge', 'skill', 'burst', 'zz_vodyanitsa.dm', 'cons', 'vodyanitsa', 'asc']) {
    const path = 'internal/characters/vodyanitsa/'+name+'.go'
    let base = readBase(path)
      .replaceAll('OnSpecialReactionContrib', 'OnSpecialReactionAttack')
      .replaceAll('reactable.RadianceSwirlBonusDurKey', 'reactable.StellarSwirlBonusDurKey')

    if (name === 'asc') {
      // Apply the release's 5 m shred around each vortex rather than the
      // player. Reapplying the same modifier refreshes, never stacks.
      base=base.replace(section(base,'\t\t// we assume the last ssw vortex','\t\tg.SetGadgetTyp(info.GadgetTypWanderingVortex)'),'')
        .replaceAll('c.a1ApplyShred()', 'c.a1ApplyShred(g.Pos())')
        .replace('func (c *char) a1ApplyShred() {','func (c *char) a1ApplyShred(center info.Point) {')
        .replace('combat.NewCircleHitOnTarget(c.Core.Combat.Player(), nil, 5)','combat.NewCircleHitOnTarget(center, nil, 5)')
    }
    overlay(path, [[readKqm(path),base]])
  }

  // Frozen must remember the Cryo contributors even when Hydro triggers
  // Freeze. KQM exposes the same overlap operation for one source at a time.
  const freeze = 'pkg/reactable/freeze.go'
  overlay(freeze, [
    [readKqm(freeze), readBase(freeze)],
    ['r.attachOverlapSrcs(info.ReactionModKeyFrozen, 2*d, info.ZeroDur, srcs)', `for _, src := range srcs {
		r.attachOverlap(info.ReactionModKeyFrozen, 2*d, info.ZeroDur, src)
	}`]
  ])

  // Match the release's aura, ICD and snapshot timing. Each target's
  // contribution callbacks must run immediately before its own OnEnemyHit
  // for Lead Vocal and Chorus to consume at most one stack each per hit.
  const swirl = 'pkg/reactable/stellarswirl.go'
  const src = readKqm(swirl), base = readBase(swirl)
  overlay(swirl, [
    ['queueStellarSwirl(charIndex int)', 'queueStellarSwirl(charIndex int, mod info.ReactionModKey, attack int)'],
    ['r.queueStellarSwirl(a.Info.ActorIndex)', 'r.queueStellarSwirl(a.Info.ActorIndex, mod, a.AttackSequence)'],
    [section(src,'\tr.addSSwContributor(contribMap)','func (r *Reactable) calcStellarSwirlDmg'),
      '\tr.feedVortex(attack, charIndex, contribMap)\n}\n\n'],
    [src.slice(src.indexOf('func sswContributorKey(')),''],
    [section(src,'\tsswStackKey ', '\tStellarSwirlBonusDurKey '),'\tsswMaxStacks = 6\n'],
    ['r.reduce(attributes.Cryo,', 'r.reduce(mod.Element(),'],
    ['char.AddStatus(SswKey, 8*60+bonusDur, false)', `if char.StatusDuration(SswKey) < 8*60+bonusDur {
			char.AddStatus(SswKey, 8*60+bonusDur, false)
		}`],
    [section(src, '\t\tICDTag:', '\t\tStrikeType:'), section(base, '\t\tICDTag:', '\t\tStrikeType:')],
    [section(src, '\tvar contribMap', '\tbonusMult :='), section(base, '\tvar contribMap', '\tfor _, e :=')],
    [`		ai, snap := r.calcStellarSwirlDmg(e, ai, ap, contribMap, 0.75*(1+bonusMult), charIndex)
		ai.ActorIndex = charIndex
		r.core.QueueAttackWithSnap(ai, snap, combat.NewSingleTargetHit(e.Key()), 3)`,
    `		r.core.Tasks.Add(func() {
			ai, snap := r.calcStellarSwirlDmg(e, ai, ap, contribMap, 0.75*(1+bonusMult), charIndex)
			ai.ActorIndex = charIndex
			r.core.QueueAttackWithSnap(ai, snap, combat.NewSingleTargetHit(e.Key()), 0)
		}, 3)`]
  ])
}
