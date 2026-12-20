function section(source, begin, end) {
  const from = source.indexOf(begin), to = source.indexOf(end, from)
  if (from < 0 || to < 0) throw Error('无法定位星扩散补丁位置 '+begin)
  return source.slice(from, to)
}

// Reuse the pinned gcsim release for the entire kit, including hit frames,
// particles, talent curves, stack limits and cancellation of an earlier E.
// KQM has a single vortex type and emits its contribution event under a
// different name. Keep KQM's event and attack IDs intact for both binaries.
export function patchVodyanitsa(overlay, readBase, readKqm) {
  for (const name of ['attack', 'charge', 'skill', 'burst', 'zz_vodyanitsa.dm', 'cons', 'vodyanitsa', 'asc']) {
    const path = 'internal/characters/vodyanitsa/'+name+'.go'
    const base = readBase(path)
      .replaceAll('OnSpecialReactionContrib', 'OnSpecialReactionAttack')
      .replaceAll('reactable.RadianceSwirlBonusDurKey', 'reactable.StellarSwirlBonusDurKey')
    const edits = [[readKqm(path), base]]
    if (name === 'vodyanitsa') {
      edits.push(['nearbyWanderingVortexExp int', 'nearbyWanderingVortexExp int\n\twandering                bool'])
    }
    if (name === 'asc') {
      // One shared vortex at a time. Convert on E or on the first swirl
      // during E. Later swirls only feed that vortex, without renewing shred.
      edits.push(
        ['\t"github.com/genshinsim/gcsim/pkg/gadget"\n', ''],
        [section(base, '\tc.Core.Events.Subscribe(event.OnStellarVortex,', 'func (c *char) a1ApplyShred()'), `	c.Core.Events.Subscribe(event.OnStellarSwirl, func(args ...any) {
		if c.StatusIsActive(skillKey) && !c.wandering {
			c.wandering = true
			c.a1ApplyShred()
		}
	}, a1Key)

	c.Core.Events.Subscribe(event.OnStellarVortexDetonate, func(args ...any) {
		if !c.wandering {
			return
		}
		c.wandering = false
		c.nearbyWanderingVortexExp = c.Core.F + 5*60
		c.a1ApplyShred()
	}, "vodyanitsa-ssw")
}

func (c *char) recentWandering() bool {
	return c.wandering || c.Core.F < c.nearbyWanderingVortexExp
}

`],
        ['if g.GadgetTyp() != info.GadgetTypStellarVortex {', 'if c.wandering || g.GadgetTyp() != info.GadgetTypStellarVortex {'],
        ['g.SetGadgetTyp(info.GadgetTypWanderingVortex)', 'c.wandering = true']
      )
    }
    overlay(path, edits)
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
    ['queueStellarSwirl(charIndex int)', 'queueStellarSwirl(charIndex int, mod info.ReactionModKey)'],
    ['r.queueStellarSwirl(a.Info.ActorIndex)', 'r.queueStellarSwirl(a.Info.ActorIndex, mod)'],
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
