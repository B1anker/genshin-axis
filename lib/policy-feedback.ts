// Replay data identifies opportunities. Only another full simulation can
// measure whether an earlier swap or a different aura is worth pursuing.
const swirlable = new Set(['pyro', 'hydro', 'electro', 'cryo'])

function swirlGaps(hits: any[], team: any[]) {
  const gaps: { element: string; target: number; damage: number; uncovered: number; providers: string[] }[] = []
  if (!team.some((c) => c.element === 'anemo' && c.sets?.filter((s) => s === 'viridescentvenerer').length === 2))
    return gaps
  // Include off-field damage and elements that never triggered a Swirl.
  // A zero-damage application can supply aura, but cannot itself miss damage.
  const groups = Map.groupBy(
    hits.filter((h) => swirlable.has(h.element)),
    (h) => h.target + '/' + h.element,
  )
  for (const group of groups.values()) {
    const { element, target } = group[0]
    const applications = new Map<number, number>()
    let damage = 0,
      uncovered = 0
    for (const h of group) {
      if (h.aura?.applied > 0 && !h.shared) applications.set(h.index, (applications.get(h.index) ?? 0) + 1)
      if (!(h.damage > 0) || !h.applied) continue
      damage += h.damage
      if (!h.applied.some((a) => a.key === 'vv' + element)) uncovered += h.damage
    }
    if (!uncovered) continue
    const providers = [...applications.keys()]
      .sort(
        (a, b) =>
          Number(team[b].element === element) - Number(team[a].element === element) ||
          applications.get(b) - applications.get(a),
      )
      .map((i) => team[i].id)
    gaps.push({ element, target, damage, uncovered, providers })
  }
  return gaps.sort((a, b) => b.uncovered - a.uncovered)
}

// Conditions must be known engine fields, never arbitrary text from a log.
// For a periodic stat buff, check its source rather than the next tick.
type Trigger = 'skill' | 'burst' | 'either'
const timers = new Map<string, [string, Trigger]>([
  ['bennett-field', ['.status.bennettburst', 'burst']],
  ['nahida-a1', ['.status.nahida-q', 'burst']],
  ['furina-burst-damage-buff', ['.furina.status.furina-burst', 'burst']],
  ['yelan-a4', ['.yelan.status.yelanburst', 'burst']],
  ['shenhe-a1', ['.shenhe.status.shenheburst', 'burst']],
  ['shenhe-quill-hook', ['shenhe-quill', 'skill']],
])
for (const key of ['tom-4pc', 'raiden-e', 'sucrose-hexerei-skill', 'shenhe-a4-press']) timers.set(key, [key, 'skill'])
for (const key of ['nob-4pc', 'sucrose-hexerei-burst']) timers.set(key, [key, 'burst'])
for (const element of swirlable) timers.set('kazuha-a4-' + element, ['kazuha-a4-' + element, 'either'])

// Summons and coordinated attacks don't appear in the recipient's snapshot.
// These are the deployed timers, not the E/Q cooldowns. Global timers use
// char_index -1 in the trace, character timers belong to the summoner.
const deployments = new Map<string, [string, string, Trigger]>([
  ['oz-active', ['fischl', '.fischl.oz-duration', 'either']],
  ['yelanburst', ['yelan', '.yelan.status.yelanburst', 'burst']],
  ['xingqiuburst', ['xingqiu', '.xingqiu.status.xingqiuburst', 'burst']],
  ['xianglingburst', ['xiangling', '.status.xianglingburst', 'burst']],
  ['kuki-e', ['kukishinobu', '.status.kuki-e', 'skill']],
  // Kokomi's Q can extend an active jellyfish, but only E can recreate it.
  ['kokomiskill', ['sangonomiyakokomi', '.status.kokomiskill', 'skill']],
  ['birgitta', ['ineffa', '.ineffa.status.birgitta', 'either']],
  ['furina-skill', ['furina', '.furina.status.furina-skill', 'skill']],
])

function refreshGaps(hits: any[], team: any[], trace: any, driver: string) {
  // Retain the strongest single hint per support. Adding gaps of two
  // overlapping buffs would count the same damage twice.
  const gaps = new Map<string, { id: string; key: string; ready: string; uncovered: number }>()
  function add(id: string, key: string, uncovered: number, trigger?: Trigger) {
    const ready =
      trigger === 'either'
        ? '(.' + id + '.skill.ready || .' + id + '.burst.ready)'
        : trigger
          ? '.' + id + '.' + trigger + '.ready'
          : ''
    if (uncovered > (gaps.get(id)?.uncovered ?? 0)) gaps.set(id, { id, key, ready, uncovered })
  }

  // Compare only moves that actually benefited from this effect at least
  // once. A burst-only buff, for example, doesn't belong on normal attacks.
  // Use the hit's own snapshot even if it landed after the provider left.
  const effects = new Map<string, { id: string; damage: number }>()
  const moves = Map.groupBy(
    hits.filter((h) => h.applied),
    (h) => h.tag + '/' + h.element + '/' + h.ability,
  )
  for (const group of moves.values()) {
    const buffs = new Map<string, string>()
    for (const h of group)
      for (const a of h.applied) {
        const id = team[a.source]?.id
        if (id && id !== driver && typeof a.key === 'string' && !a.key.startsWith('vv')) buffs.set(a.key, id)
      }
    for (const [key, id] of buffs) {
      for (const h of group) {
        if (h.applied.some((a) => a.key === key)) continue
        const total = effects.get(key)?.damage ?? 0
        effects.set(key, { id, damage: total + h.damage })
      }
    }
  }
  for (const [effect, { id, damage }] of effects) {
    const [key, trigger] = timers.get(effect) ?? ['']
    add(id, key && !key.startsWith('.') ? '.' + driver + '.mods.' + key : key, damage, trigger)
  }
  const windows = new Map<string, { frame: number; ended: number }[]>()
  for (const row of trace?.logs ?? []) {
    if (row.event !== 'status' || !(row.ended > row.frame)) continue
    const status = row.logs?.key
    const deploy = deployments.get(status)
    if (!deploy || deploy[0] === driver) continue
    const slot = team.findIndex((c) => c.id === deploy[0])
    if (slot < 0 || row.char_index !== (deploy[1].startsWith('.status.') ? -1 : slot)) continue
    if (!windows.has(status)) windows.set(status, [])
    windows.get(status).push(row)
  }
  // A delayed strike from a departed driver is not an opportunity to
  // interrupt that driver's combo. Keep it for snapshot analysis above.
  const active = trace?.active ?? []
  const onField =
    windows.size && active.length
      ? hits.filter((h) => team[active.findLast((a) => a.frame <= h.frame)?.data]?.id === driver)
      : hits
  for (const [status, spans] of windows) {
    let uncovered = 0
    for (const h of onField) {
      if (!spans.some((s) => s.frame <= h.frame && h.frame < s.ended)) uncovered += h.damage
    }
    const [id, key, trigger] = deployments.get(status)
    add(id, key, uncovered, trigger)
  }
  return [...gaps.values()].sort((a, b) => b.uncovered - a.uncovered)
}

export function policyFeedback(sample: any, team: any[], trace: any, driver: string) {
  const observed = (h: any) =>
    team[h.index] &&
    h.frame >= 0 &&
    h.frame < (trace?.frames ?? Infinity) &&
    Number.isInteger(h.target) &&
    h.target >= 1 &&
    h.target <= 3
  const hits = trace?.warning ? [] : (sample.hits ?? []).filter(observed)
  const own = hits.filter((h) => team[h.index].id === driver && h.damage > 0 && !h.shared)
  const physical = own.filter((h) => h.element === 'physical' && [1, 2, 3].includes(h.tag)).length
  // Drop short precasts and the truncated last turn when a complete
  // attacking turn is available. Use the median to resist unusually long waits.
  const active = trace?.warning ? [] : (trace?.active ?? [])
  const lengths = [],
    complete = []
  for (const [i, row] of active.entries()) {
    if (team[row.data]?.id !== driver) continue
    const end = active[i + 1]?.frame ?? trace.frames
    if (!(end > row.frame)) continue
    lengths.push(end - row.frame)
    if (
      active[i + 1] &&
      sample.actions?.some(
        (a) =>
          a.index === row.data &&
          a.frame >= row.frame &&
          a.frame < end &&
          ['attack', 'charge', 'aim', 'high_plunge', 'low_plunge'].includes(a.action),
      )
    )
      complete.push(end - row.frame)
  }
  const turns = (complete.length ? complete : lengths).sort((a, b) => a - b)
  const frames = turns[Math.floor(turns.length / 2)] ?? 0
  return { swirls: swirlGaps(hits, team), refresh: refreshGaps(own, team, trace, driver), field: { frames, physical } }
}

export type PolicyFeedback = ReturnType<typeof policyFeedback>
