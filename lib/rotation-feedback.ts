// These are observations from one replay, for proposing rotations only.
// A later particle/application can itself move when a rotation changes.
const nearby = 120

function burstGaps(sample, team) {
  if (!sample.energy) return []
  const { players, events } = sample.energy
  const gaps = []
  for (const [index, player] of players.entries()) {
    for (const q of player.skips) {
      // Alternate costs, Fighting Spirit and Subtlety aren't ordinary ER checks.
      if (q.mode !== 'normal') continue
      const deficit = Math.max(0, q.need - q.value)
      const cd = Math.max(0, q.until - q.frame)
      if (!deficit && !cd) continue
      const next = sample.actions.find((a) => a.frame >= q.frame && a.action !== 'swap')
      if (next?.index === index && next.action === 'burst') continue
      const window = player.windows.find((w) => w.mode === 'normal' && w.start >= q.frame)
      const full = player.full.find((f) => f >= q.frame)
      // Only particles already in flight can arrive just by waiting. Don't
      // claim a future skill's particles, queued drops or overflow as gains.
      const ball =
        deficit &&
        events.find(
          (e) =>
            e.type === 'particle' &&
            e.frame > q.frame &&
            e.frame - q.frame <= nearby &&
            e.produced != null &&
            e.produced <= q.frame &&
            e.recipients.some((r) => r.index === index && r.delta > 0),
        )
      const particle = ball
        ? {
            frame: ball.frame,
            produced: ball.produced,
            source: team[ball.source]?.id ?? null,
            active: team[ball.active]?.id ?? null,
          }
        : null
      gaps.push({
        id: team[index].id,
        frame: q.frame,
        deficit,
        cd,
        particle,
        full: !deficit ? 0 : full == null ? null : full - q.frame,
        wait: window ? window.start - q.frame : null,
      })
    }
  }
  return gaps.sort((a, b) => (a.wait ?? Infinity) - (b.wait ?? Infinity) || a.deficit - b.deficit || a.cd - b.cd)
}

// Require an actual trigger on this enemy before trying the same pairing
// in either direction. In particular, every Melt might have gone to Cryo.
const pairs = {
  melt: ['pyro', 'cryo'],
  vaporize: ['pyro', 'hydro'],
  overload: ['pyro', 'electro'],
  electrocharged: ['hydro', 'electro'],
  lunarcharged: ['hydro', 'electro'],
  freeze: ['hydro', 'cryo'],
  superconduct: ['cryo', 'electro'],
  'stellar-conduct': ['cryo', 'electro'],
  bloom: ['hydro', 'dendro'],
  lunarbloom: ['hydro', 'dendro'],
  burning: ['pyro', 'dendro'],
}
const hasAura = (h, key) => h.aura.before.some((s) => s.startsWith(key + ':'))

function pairings(hits) {
  const rules = new Map()
  function add(reaction, element, source, needs = source) {
    rules.set([reaction, element, source].join('/'), { reaction, element, source, needs })
  }
  for (const h of hits)
    for (const reaction of h.aura.triggers) {
      if (Object.hasOwn(pairs, reaction)) {
        const [a, b] = pairs[reaction]
        add(reaction, a, b)
        add(reaction, b, a)
      } else if (['quicken', 'aggravate', 'spread'].includes(reaction)) {
        add('spread', 'dendro', 'electro', 'quicken')
        add('aggravate', 'electro', 'dendro', 'quicken')
      } else if (reaction === 'lunarcrystallize') add(reaction, 'geo', 'hydro')
      else if (reaction === 'stellar-swirl') {
        for (const key of ['pyro', 'cryo', 'electro', 'hydro']) if (hasAura(h, key)) add(reaction, 'anemo', key)
      } else if (/^(swirl|crystallize)-/.test(reaction)) add(reaction, h.element, reaction.split('-')[1])
    }
  return [...rules.values()]
}

function auraGaps(hits: any[], team: any[]) {
  const rules = pairings(hits)
  const groups = Map.groupBy(hits, (h) => [h.index, h.tag, h.ability, h.element].join('/'))
  const gaps = []
  for (const group of groups.values()) {
    const { index, tag, ability, element, target } = group[0]
    // Prefer the reaction actually associated with this particular move.
    const choices = rules
      .filter((r) => r.element === element)
      .map((r) => ({ ...r, reacted: group.filter((h) => h.aura.triggers.includes(r.reaction)).length }))
      .sort((a, b) => b.reacted - a.reacted)
    for (const { reaction, source, needs, reacted } of choices) {
      const missed = group.filter((h) => h.damage > 0 && !h.aura.reacted && !hasAura(h, needs))
      if (!missed.length) continue
      const providers = Map.groupBy(
        hits.filter((h) => h.index !== index && h.element === source),
        (h) => h.index,
      )
      if (!providers.size) continue
      // A near application is a timing lead, even if it actually consumed
      // the existing aura. The only test of the new order is a fresh sim.
      const matches = [...providers]
        .map(([actor, applications]) => {
          const delays = []
          let i = 0
          for (const h of missed) {
            while (applications[i]?.frame <= h.frame) i++
            const gap = applications[i]?.frame - h.frame
            if (gap <= nearby) delays.push(gap)
          }
          delays.sort((a, b) => a - b)
          return { actor, delays, total: applications.length }
        })
        .sort((a, b) => b.delays.length - a.delays.length || b.total - a.total)
      const { actor, delays } = matches[0]
      gaps.push({
        id: team[index].id,
        tag,
        ability,
        element,
        target,
        reaction,
        needs,
        provider: team[actor].id,
        delay: delays[Math.floor(delays.length / 2)] ?? null,
        hits: group.length,
        reacted,
        missedDamage: missed.reduce((sum, h) => sum + h.damage, 0),
      })
      break
    }
  }
  return gaps
}

export function rotationFeedback(sample: any, team: any[], trace?: any) {
  const observed = (h) => team[h.index] && h.frame >= 0 && h.frame < (trace?.frames ?? Infinity)
  const hits: any[] = sample.hits.filter((h: any) => observed(h) && h.aura && !h.shared)
  const counts = new Map()
  function count(index, reaction) {
    const key = index + '/' + reaction
    if (!counts.has(key)) counts.set(key, { id: team[index].id, reaction, count: 0 })
    counts.get(key).count++
  }
  for (const h of hits) for (const reaction of h.aura.triggers) count(h.index, reaction)
  // Reactions on Dendro cores are logged against the gadget, not enemies.
  // A delayed damage packet can hit zero to many enemies, so never count it.
  if (!trace?.warning)
    for (const { event, msg, char_index: index, frame } of trace?.logs ?? []) {
      if (event !== 'element' || !observed({ index, frame })) continue
      if (msg === 'hyperbloom triggered') count(index, 'hyperbloom')
      if (msg === 'burgeon triggered') count(index, 'burgeon')
    }
  const targets = Map.groupBy(
    hits.filter((h) => h.aura.applied > 0),
    (h) => h.target,
  )
  const aura = [...targets.values()].flatMap((group) => auraGaps(group, team))
  const generators = new Set()
  for (const e of sample.energy?.events ?? []) {
    if (e.type === 'particle' && e.count > 0 && team[e.source]) generators.add(team[e.source].id)
  }
  return {
    generators: [...generators],
    energy: burstGaps(sample, team),
    aura: aura.sort((a, b) => b.missedDamage - a.missedDamage),
    reactions: [...counts.values()].sort((a, b) => b.count - a.count),
  }
}
