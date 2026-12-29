// Work out normal attacks and the skill behind every logged hit by replaying the
// observed switches, E and Q in the engine. Pure logic, the engine is passed in.
//
// The replay explains the hits of known casts. The first hit it can not explain,
// owned by the member on the field, must come from an attack the HUD does not
// show. Put one attack where its first contact meets that hit, replay, and go on
// with the next unexplained hit. The engine keeps the combo and the stance, so a
// wrong guess shows up as contacts the log does not have.
import { englishAbilityName } from '../../shared/combat/ability-names.ts'
import type { Cast, Stretch, Tap } from './hud.ts'

export interface LogHit {
  time: number
  id: string
  element: string
  damage: number
}
export interface SimHit {
  frame: number
  sourceFrame?: number
  id: string // owner, or "reaction"
  element: string
  damage: number
  ability: string
  tag?: number
  crit?: boolean
  shared?: boolean
  calc?: { cr?: number; cd?: number }
}
export interface SimAction {
  frame: number
  id: string
  action: string
  variant?: string
}
export interface Replay {
  hits: SimHit[]
  actions: SimAction[]
}
export type Simulate = (script: string, seconds: number) => Promise<Replay>

export type ObservedCast = Cast & { hold?: boolean; plunge?: boolean }

export type Step =
  | { kind: 'swap'; frame: number; id: string }
  | {
      kind: 'E'
      frame: number
      id: string
      icon: number | null
      hold: boolean
      plunge?: boolean
      cast?: number
      tried?: boolean
    } // cast: index in the observed casts, tried: a tap only the replay confirms
  | { kind: 'Q'; frame: number; id: string; cast?: number }
  | { kind: 'attack'; frame: number; id: string; hit: number; cut?: number; charge?: boolean } // placed for this log hit, stopped after `cut` contacts

const order = { swap: 0, E: 1, Q: 1, attack: 2 }
// A cast the engine thinks is still locked waits this long, then is left out.
// Without a limit one wrong cooldown would push every later action back.
const patience = 30

export function script(steps: Step[], first: string) {
  const lines = [`active ${first};`]
  for (const s of [...steps].sort((a, b) => a.frame - b.frame || order[a.kind] - order[b.kind])) {
    const at = Math.max(0, s.frame)
    const wait = `wait(${at} - f()); `
    if (s.kind === 'swap') lines.push(`${wait}${s.id} swap;`)
    else if (s.kind === 'attack')
      lines.push(`${wait}${s.id} ${s.charge ? 'charge' : 'attack'}${s.cut ? `[cut=${s.cut}]` : ''};`)
    else {
      const ready = `.${s.id}.${s.kind === 'E' ? 'skill' : 'burst'}.ready`
      // Keep the plunge inside the readiness check so a skipped E can't trigger it on its own.
      const cast = s.kind === 'Q' ? 'burst' : `skill${s.hold ? '[hold=1]' : ''}${s.plunge ? ', high_plunge' : ''}`
      lines.push(`${wait}while !${ready} && f() < ${at + patience} { wait(1); } if ${ready} { ${s.id} ${cast}; }`)
    }
  }
  return lines.join('\n') + '\n'
}

export interface Pair {
  log: number | null
  sim: number | null
  crit: boolean | null // which damage tier the logged number fits, if only one does
  gap: number | null // distance to the nearest tier as a log ratio, null if it can not be told
}
const skip = 0.35
const close = 0.2

// How far the logged number is from each damage tier, as a log ratio. The replay
// rolls its own crits, so both tiers are derived from the simulated hit.
export function damageGap(observed: number, h: SimHit) {
  const { cd, cr } = h.calc ?? {}
  if (h.shared || h.id === 'reaction' || typeof h.crit !== 'boolean' || !Number.isFinite(cd)) return null
  const normal = h.damage / (h.crit ? 1 + cd : 1)
  const off = (value: number) => Math.abs(Math.log(observed / value))
  const plain = cr < 1 ? off(normal) : Infinity
  const critical = cr > 0 ? off(normal * (1 + cd)) : Infinity
  const gap = Math.min(plain, critical)
  // Call a crit only if one tier fits and the other one does not.
  const crit = gap <= close && Math.max(plain, critical) > close ? critical < plain : null
  return { gap, crit, ratio: observed / (critical < plain ? normal * (1 + cd) : normal) }
}
// A buff the replay times differently moves the damage by a third or so, and that
// must not outweigh a contact at the right moment. Another skill is further off.
const mismatch = (gap: number) => Math.min(0.3, Math.max(0, gap - close) * 0.75)

// Order-preserving alignment of one owner's hits of one element.
export function align(log: LogHit[], sim: SimHit[]): { pairs: Pair[]; costs: Map<string, number> } {
  const groups = new Map<string, { log: number[]; sim: number[] }>()
  const group = (h: { id: string; element: string }) => {
    const key = h.id + '/' + h.element
    if (!groups.has(key)) groups.set(key, { log: [], sim: [] })
    return groups.get(key)
  }
  log.forEach((h, i) => group(h).log.push(i))
  sim.forEach((h, i) => group(h).sim.push(i))
  const out: Pair[] = []
  const costs = new Map<string, number>()
  for (const [key, { log: a, sim: b }] of groups) {
    const id = key.split('/')[0]
    const w = b.length + 1
    const cost = new Float64Array((a.length + 1) * w)
    const pair = (i: number, j: number) => {
      const l = log[a[i]]
      const s = sim[b[j]]
      const d = damageGap(l.damage, s)
      return Math.abs(l.time - s.frame / 60) + (d ? mismatch(d.gap) : 0)
    }
    for (let i = 0; i <= a.length; i++)
      for (let j = 0; j <= b.length; j++) {
        if (!i || !j) cost[i * w + j] = skip * (i + j)
        else
          cost[i * w + j] = Math.min(
            cost[(i - 1) * w + j] + skip,
            cost[i * w + j - 1] + skip,
            cost[(i - 1) * w + j - 1] + pair(i - 1, j - 1),
          )
      }
    costs.set(id, (costs.get(id) ?? 0) + cost.at(-1))
    for (let i = a.length, j = b.length; i || j; ) {
      if (!j || (i && cost[i * w + j] === cost[(i - 1) * w + j] + skip))
        out.push({ log: a[--i], sim: null, crit: null, gap: null })
      else if (!i || cost[i * w + j] === cost[i * w + j - 1] + skip)
        out.push({ log: null, sim: b[--j], crit: null, gap: null })
      else {
        const d = damageGap(log[a[--i]].damage, sim[b[--j]])
        out.push({ log: a[i], sim: b[j], crit: d?.crit ?? null, gap: d?.gap ?? null })
      }
    }
  }
  return { pairs: out, costs }
}

export interface Source {
  kind: 'E' | 'Q' | 'Switch-in'
  frame: number
  cast?: number
}
export interface Fit {
  steps: Step[]
  replay: Replay
  pairs: Pair[]
  sources: (Source | null)[] // what caused each replayed hit, attacks aside
  dropped: Step[] // observed casts the engine never ran
  runs: number
}

const at60 = (seconds: number) => Math.round(seconds * 60)

export function observedSteps(stretches: Stretch[], casts: ObservedCast[], start: number): Step[] {
  return [
    ...stretches.slice(1).map((s): Step => ({ kind: 'swap', frame: at60(s.pts - start), id: s.id })),
    ...casts
      .map((c, cast) => ({ ...c, cast }))
      .filter((c) => c.status === 'observed')
      .map((c): Step => {
        const frame = at60(c.pts - start)
        return c.action === 'Q'
          ? { kind: 'Q', frame, id: c.id, cast: c.cast }
          : { kind: 'E', frame, id: c.id, icon: c.icon, hold: Boolean(c.hold), plunge: c.plunge, cast: c.cast }
      }),
  ]
}

export async function fit(
  log: LogHit[],
  stretches: Stretch[],
  casts: ObservedCast[],
  start: number,
  duration: number,
  simulate: Simulate,
  progress: (seconds: number) => void = () => {},
  taps: Tap[] = [],
): Promise<Fit> {
  const first = stretches[0].id
  const observed = observedSteps(stretches, casts, start)
  // E pressed again during a skill shows no cooldown of its own. These are the
  // moments at which that may have happened.
  const maybe: Extract<Step, { kind: 'E' }>[] = [
    ...casts.flatMap((c, cast) => (c.status === 'unsure' && c.action === 'E' ? { ...c, cast } : [])),
    ...taps.map((t) => ({ ...t, icon: null, cast: undefined })),
  ].map((c) => ({
    kind: 'E',
    frame: at60(c.pts - start),
    id: c.id,
    icon: c.icon,
    hold: false,
    cast: c.cast,
    tried: true,
  }))
  let steps = observed
  let runs = 0
  const run = async (list: Step[], until: number) => {
    runs++
    const seconds = Math.min(duration, until)
    const replay = await simulate(script(list, first), Math.ceil(seconds) + 1)
    // The log stops at its last hit, and the replay may land that one a moment later.
    const end = seconds === duration ? seconds + 0.3 : seconds
    const hits = replay.hits.filter((h) => h.damage > 0 && h.frame <= end * 60)
    const near = log.filter((h) => h.time <= seconds)
    return { replay, hits, ...align(near, hits) }
  }
  // A trial the engine refuses, such as a hold for someone without one, is a bad
  // guess and not a reason to stop.
  const attempt = (list: Step[], until: number) => run(list, until).catch((): null => null)
  // Members keep hitting for a moment after they leave, with arrows in flight.
  const onField = (h: LogHit) =>
    stretches.some((s) => s.id === h.id && s.pts - start <= h.time && h.time <= s.end - start + 0.5)

  const attack = async (base: Step[], hit: number, reach: number, charge: boolean) => {
    const target = log[hit]
    // Only this member's hits count. Companions triggered by the attack shift a
    // little in every replay, and that noise can outweigh a single contact.
    const score = (r: { costs: Map<string, number> }) => r.costs.get(target.id) ?? 0
    const before = await run(base, reach)
    const known = new Set(before.hits.map((h) => h.frame + h.id + h.ability))
    const field = stretches.findLast((s) => s.id === target.id && s.pts - start <= target.time)
    const floor = Math.max(
      at60(field.pts - start) + 1,
      ...base.filter((s) => s.frame < at60(target.time)).map((s) => (s.kind === 'attack' ? s.frame + 1 : 0)),
    )
    let frame = Math.max(floor, at60(target.time) - 12)
    let best: { list: Step[]; cost: number; after: Awaited<ReturnType<typeof run>> } | undefined
    for (let tries = 0; tries < 3; tries++) {
      const list: Step[] = [...base, { kind: 'attack', frame, id: target.id, hit, charge }]
      const after = await attempt(list, reach)
      if (!after) break
      const cost = score(after)
      if (!best || cost < best.cost) best = { list, cost, after }
      const contact = after.hits.find(
        (h) => h.id === target.id && h.frame > frame && !known.has(h.frame + h.id + h.ability),
      )
      if (!contact) break
      const shift = at60(target.time) - contact.frame
      const next = Math.max(floor, frame + shift)
      if (next === frame) break
      frame = next
    }
    if (!best) return null
    // Contacts the log does not have: the attack was cut short by what came next.
    const placed = best.list.at(-1) as Extract<Step, { kind: 'attack' }>
    const contacts = best.after.pairs.filter((p) => {
      const h = best.after.hits[p.sim]
      return h?.id === target.id && h.frame > placed.frame && !known.has(h.frame + h.id + h.ability)
    })
    const landed = contacts.filter((p) => p.log !== null).length
    if (!charge && landed && landed < contacts.length)
      for (let cut = 1; cut < contacts.length; cut++) {
        const list = [...base, { ...placed, cut }]
        const after = await attempt(list, reach)
        if (after && score(after) < best.cost - 0.1) best = { list, cost: score(after), after }
      }
    return best.cost > score(before) - 0.1 ? null : best
  }

  // The same hit from one more E press at a moment E was tapped.
  const press = async (hit: number, reach: number) => {
    const { id, time } = log[hit]
    const cost = (r: Awaited<ReturnType<typeof attempt>>) => (r ? (r.costs.get(id) ?? 0) : Infinity)
    const near = maybe.filter(
      (m) =>
        m.id === id &&
        m.frame < at60(time) &&
        m.frame > at60(time) - 105 &&
        !steps.some((s) => s.kind === 'E' && s.id === id && Math.abs(s.frame - m.frame) < 6),
    )
    if (!near.length) return null
    const [before, ...after] = await Promise.all(
      [steps, ...near.map((m) => [...steps, m])].map((l) => attempt(l, reach)),
    )
    const costs = after.map(cost)
    const least = Math.min(...costs)
    if (least > cost(before) - 0.1) return null
    // Mashing gives several taps the game answers with the same press.
    const pick = near[costs.findIndex((c) => c <= least + 0.02)]
    return { list: [...steps, pick], cost: least }
  }

  // Unexplained hits of the member on the field, in time order, up to a time.
  const tried = new Set<number>()
  const fill = async (until: number) => {
    for (;;) {
      const reach = Math.min(duration, until + 2.5)
      const { pairs } = await run(steps, reach)
      const open = pairs
        .flatMap((p) => (p.log !== null && p.sim === null ? p.log : []))
        .filter((i) => log[i].time <= until && !tried.has(i) && log[i].id !== 'reaction' && onField(log[i]))
        .sort((a, b) => a - b)[0]
      if (open === undefined) return
      tried.add(open)
      const end = Math.min(duration, log[open].time + 2.5)
      const [first, charge, skill] = await Promise.all([
        attack(steps, open, end, false),
        attack(steps, open, end, true),
        press(open, end),
      ])
      // One charged attack or press can explain several hits at once. To be fair,
      // let normal attacks go on over the same hits before comparing.
      const rival = [charge, skill].reduce((a, b) => (b && (!a || b.cost < a.cost - 0.05) ? b : a))
      let better = first ?? rival
      if (first && rival && rival.cost < first.cost - 0.05) {
        const later = log.flatMap((h, i) =>
          i > open && h.id === log[open].id && h.time <= log[open].time + 1 && onField(h) ? i : [],
        )
        let chain = first
        for (const next of later) {
          if (chain.cost <= rival.cost + 0.05) break
          chain = (await attack(chain.list, next, end, false)) ?? chain
        }
        better = rival.cost < chain.cost - 0.05 ? rival : first
      }
      if (better) steps = better.list
      progress(log[open].time)
    }
  }

  // Tap or hold can not be seen. Take the one that explains the next hits better,
  // once per member and icon.
  const holds = new Map<string, boolean>()
  for (const cast of observed.filter((s) => s.kind === 'E').sort((a, b) => a.frame - b.frame)) {
    if (cast.kind !== 'E') continue
    await fill(cast.frame / 60)
    // The observed landing window already distinguishes the tap and hold variants.
    if (cast.plunge) continue
    const key = cast.id + '/' + cast.icon
    const withHold = (hold: boolean) => steps.map((s) => (s === cast ? { ...cast, hold } : s))
    if (!holds.has(key)) {
      const reach = cast.frame / 60 + 4
      const [tap, hold] = await Promise.all([attempt(withHold(false), reach), attempt(withHold(true), reach)])
      const own = (r: typeof tap) => (r ? (r.costs.get(cast.id) ?? 0) : Infinity)
      holds.set(key, own(hold) < own(tap) - 0.1)
    }
    steps = withHold(holds.get(key))
  }
  await fill(duration)
  let last = await run(steps, duration)
  const missing = () =>
    steps.filter((s) => {
      if (s.kind !== 'E' && s.kind !== 'Q') return false
      const names = s.kind === 'Q' ? /^burst/ : /^(skill|hold|unseal)/
      return !last.replay.actions.some(
        (a) => a.id === s.id && names.test(a.action) && a.frame >= s.frame - 1 && a.frame <= s.frame + patience + 30,
      )
    })
  // Steps added later can push out a press that was only tried.
  const idle = missing().filter((s) => s.kind === 'E' && s.tried)
  if (idle.length) {
    steps = steps.filter((s) => !idle.includes(s))
    last = await run(steps, duration)
  }
  const dropped = missing()
  const { replay, hits, pairs } = last
  const without = async (left: Set<Step>) =>
    (
      await run(
        steps.filter((s) => !left.has(s)),
        duration,
      )
    ).hits
  const sources = await trace(steps, replay.actions, hits, without)
  return { steps, replay: { ...replay, hits }, pairs, sources, dropped, runs }
}

// Summons keep hitting for many seconds, also past the next press, so the last
// press is not always the cause. Replay with some of a member's casts left out:
// a hit needs the first cast that makes it appear when they are added one by one,
// and a later cast takes over if it brings the same hit without the earlier ones.
async function trace(
  steps: Step[],
  actions: SimAction[],
  hits: SimHit[],
  without: (left: Set<Step>) => Promise<SimHit[]>,
) {
  const sources: (Source | null)[] = hits.map(() => null)
  const isCast = (s: Step) => s.kind === 'E' || s.kind === 'Q'
  for (const id of new Set(steps.filter(isCast).map((s) => s.id))) {
    const casts = steps.filter((s) => isCast(s) && s.id === id).sort((a, b) => a.frame - b.frame)
    // A replay that fails explains nothing.
    const replays = (cut: (k: number) => Step[]) =>
      Promise.all(casts.map((_, k) => without(new Set(cut(k))).catch((): SimHit[] => [])))
    const [firstOnly, lastOnly] = await Promise.all([
      replays((k) => casts.slice(k)), // before cast k
      replays((k) => casts.slice(0, k)), // from cast k on
    ])
    const entries = actions.filter((a) => a.id === id && a.variant?.endsWith('_entry'))
    hits.forEach((h, i) => {
      if (h.id !== id) return
      // Leaving casts out moves hit pauses by a few frames.
      const same = (o: SimHit) => o.id === id && o.ability === h.ability && Math.abs(o.frame - h.frame) <= 5
      const before = firstOnly.findIndex((list) => list.some(same))
      const needed = before < 0 ? casts.findLastIndex((s) => s.frame <= h.frame) : before - 1
      const renewed = lastOnly.findLastIndex((list, k) => casts[k].frame <= h.frame && list.some(same))
      // There without any press: a passive, or the skill that fires on switching in.
      const step = needed < 0 ? undefined : casts[Math.max(needed, renewed)]
      const entry = entries.findLast((a) => a.frame <= h.frame)
      const skill = step ? step.kind === 'E' : h.tag === 4 || h.tag === 5 || h.tag === 36
      // That skill sets up everything E does anew, so it takes over from E.
      if (entry && skill && entry.frame > (step?.frame ?? -1)) sources[i] = { kind: 'Switch-in', frame: entry.frame }
      else if (step?.kind === 'E' || step?.kind === 'Q')
        sources[i] = { kind: step.kind, frame: step.frame, cast: step.cast }
    })
  }
  return sources
}

export interface Attack {
  frame: number
  id: string
  name: string // which hit of the combo, as the engine counted it
  charged: boolean
  hits: number[] // log hits
  extra: number // contacts the log does not have
}
export interface Explained {
  skill: string | null
  source: { kind: Source['kind'] | 'Normal' | 'Charged'; frame: number; cast?: number } | null
  crit: boolean | null
  // matched: right time, owner and element, and the damage fits.
  // damage: the same, but the damage is off, so check the gear or the skill.
  // unmatched: nothing in the replay explains it.
  status: 'matched' | 'damage' | 'unmatched'
  ratio: number | null // logged damage over the nearest tier
}

const swings = new Set(['attack', 'charge'])
export function explain(log: LogHit[], { steps, replay, pairs, sources }: Fit) {
  const hits: Explained[] = log.map(() => ({ skill: null, source: null, crit: null, status: 'unmatched', ratio: null }))
  const own = (h: SimHit) => {
    const action = replay.actions.findLast((a) => a.id === h.id && a.frame <= (h.sourceFrame ?? h.frame))
    return swings.has(action?.action) && (h.tag === 1 || h.tag === 2 || h.sourceFrame === action.frame) ? action : null
  }
  const attacks = new Map<SimAction, Attack>()
  for (const a of replay.actions)
    if (swings.has(a.action))
      attacks.set(a, { frame: a.frame, id: a.id, name: '', charged: a.action === 'charge', hits: [], extra: 0 })
  for (const p of pairs) {
    if (p.sim === null) continue
    const h = replay.hits[p.sim]
    const attack = attacks.get(own(h))
    if (attack) {
      // "Normal 1 (Stellar-Conduct)" is the same swing as "Normal 1".
      const name = englishAbilityName(h.id, h.ability.replace(/ \([^()]*\)$/, ''))
      // Normals are numbered by combo step, charged attacks by hit.
      attack.name ||= attack.charged ? name.replace(/ \d+$/, '') : name
      if (p.log === null) attack.extra++
      else attack.hits.push(p.log)
    }
    if (p.log === null) continue
    const fits = p.gap === null || p.gap <= close
    hits[p.log] = {
      skill: englishAbilityName(h.id, h.ability),
      source: attack ? { kind: attack.charged ? 'Charged' : 'Normal', frame: attack.frame } : sources[p.sim],
      crit: p.crit,
      status: fits ? 'matched' : 'damage',
      ratio: damageGap(log[p.log].damage, h)?.ratio ?? null,
    }
  }
  // An attack that never touched anything has no evidence behind it.
  const placed = [...attacks.values()]
    .filter((a) => a.hits.length)
    .map((a) => ({ ...a, hits: a.hits.sort((x, y) => x - y) }))
  const entries = replay.actions
    .filter((a) => a.variant?.endsWith('_entry'))
    .map((a) => ({
      frame: a.frame,
      id: a.id,
      hits: hits.flatMap((h, i) =>
        h.source?.kind === 'Switch-in' && h.source.frame === a.frame && log[i].id === a.id ? i : [],
      ),
    }))
  const presses = steps.flatMap((s) =>
    s.kind === 'E' && s.tried
      ? {
          frame: s.frame,
          id: s.id,
          cast: s.cast,
          hits: hits.flatMap((h, i) =>
            h.source?.kind === 'E' && h.source.frame === s.frame && log[i].id === s.id ? i : [],
          ),
        }
      : [],
  )
  return { hits, presses, attacks: placed.sort((a, b) => a.frame - b.frame), entries }
}

// Median of logged over simulated damage. Buffs move single hits, wrong gear
// moves them all.
export function gearCheck(log: LogHit[], hits: Explained[]) {
  const ratios = new Map<string, number[]>()
  hits.forEach((h, i) => {
    if (h.ratio === null) return
    if (!ratios.has(log[i].id)) ratios.set(log[i].id, [])
    ratios.get(log[i].id).push(h.ratio)
  })
  return [...ratios].map(([id, list]) => {
    list.sort((a, b) => a - b)
    return { id, count: list.length, ratio: list[list.length >> 1] }
  })
}

// seconds is when the attack was pressed, as in casts.tsv. hits is what the
// game's log shows.
export function attacksTsv(log: LogHit[], attacks: Attack[]) {
  const lines = attacks.map((a) => {
    const hits = a.hits.map((i) => log[i])
    return [
      (a.frame / 60).toFixed(2),
      a.id,
      a.name,
      hits.map((h) => h.time.toFixed(2)).join(','),
      hits.reduce((n, h) => n + h.damage, 0),
    ].join('\t')
  })
  return ['seconds\tid\tname\thits\tdamage', ...lines].join('\n') + '\n'
}

export function skillsTsv(log: LogHit[], hits: Explained[]) {
  const lines = hits.map((h, i) =>
    [
      log[i].time.toFixed(2),
      log[i].id,
      log[i].element,
      log[i].damage,
      h.skill ?? '',
      h.source?.kind ?? '',
      h.source ? (h.source.frame / 60).toFixed(2) : '',
      h.crit === null ? '' : h.crit ? 'crit' : 'normal',
      h.status,
      h.ratio?.toFixed(3) ?? '',
    ].join('\t'),
  )
  return ['seconds\tid\telement\tdamage\tskill\taction\tpressed\ttier\tstatus\tratio', ...lines].join('\n') + '\n'
}
