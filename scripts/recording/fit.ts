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
export interface SharedContributor {
  mult: number
  damage: number
  cr: number
  cd: number
  crit: boolean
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
  contributors?: SharedContributor[]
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

export interface ObservedInput {
  kind: 'attack' | 'charge' | 'dash' | 'jump'
  id: string
  pts: number
  duration: number
  frame?: number
}

export interface FitOptions {
  inputs?: ObservedInput[]
  needsNormal?: ReadonlySet<string>
  trustCastHold?: boolean
}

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
  | {
      kind: 'attack'
      frame: number
      id: string
      hit: number
      cut?: number
      charge?: boolean
      holdFrames?: number
      releaseFrame?: number
      needsNormal?: boolean
      input?: boolean
    } // placed for a log hit or physical LMB input, stopped after `cut` contacts
  | { kind: 'dash'; frame: number; id: string; chargeCancel?: boolean; input?: boolean }
  | { kind: 'jump'; frame: number; id: string; input?: boolean }

const order = { swap: 0, E: 1, Q: 1, dash: 2, jump: 2, attack: 3 }
// A cast the engine thinks is still locked waits this long, then is left out.
// Without a limit one wrong cooldown would push every later action back.
const patience = 30
// Physical LMB/RMB/SPACE inputs mashed deep inside a cutscene or animation lock
// expire after ~0.25s instead of queueing indefinitely and delaying later swaps.
const inputSlack = 15

function renderInputStep(s: Extract<Step, { kind: 'attack' | 'dash' | 'jump' }>, at: number): string {
  const wait = `wait(${at} - f()); `
  const live = `if .${s.id}.onfield > 0 && f() <= ${at + inputSlack}`
  if (s.kind === 'dash') {
    const param = s.chargeCancel ? '[charge_cancel=1]' : ''
    return `${wait}${live} && .${s.id}.dash.ready { ${s.id} dash${param}; }`
  }
  if (s.kind === 'jump') {
    return `${wait}${live} && .${s.id}.jump.ready { ${s.id} jump; }`
  }
  const plungeCond =
    s.id === 'xiao' ? '(.airborne > 0 || (.xiao.status.xiaoburst > 0 && .state == 8))' : '.airborne > 0'
  if (!s.charge) {
    const cut = s.cut ? `[cut=${s.cut}]` : ''
    return `${wait}${live} { if ${plungeCond} { ${s.id} high_plunge; } else { ${s.id} attack${cut}; } }`
  }
  let body: string
  if (s.id === 'mavuika' && (s.holdFrames ?? 0) >= 55 && (s.releaseFrame ?? 0) > at + 30) {
    body = `if .mavuika.nightsoul.state > 0 { while .mavuika.onfield > 0 && .mavuika.nightsoul.state > 0 && f() < ${s.releaseFrame} && .mavuika.charge.ready { mavuika charge; } } else if .mavuika.charge.ready { mavuika charge; }`
  } else if (s.id === 'sandrone' && (s.holdFrames ?? 0) > 0) {
    body = `if .sandrone.charge.ready { sandrone charge[frames=${s.holdFrames}]; }`
  } else if (s.id === 'skirk') {
    body = `if .skirk.status.seven-phase-flash == 0 && .skirk.normal == 1 { skirk attack; } if .skirk.charge.ready { skirk charge; }`
  } else if (s.needsNormal) {
    body = `if .${s.id}.normal == 1 { ${s.id} attack; } if .${s.id}.charge.ready { ${s.id} charge; }`
  } else {
    body = `if .${s.id}.charge.ready { ${s.id} charge; }`
  }
  return `${wait}${live} { if ${plungeCond} { ${s.id} high_plunge; } else { ${body} } }`
}

export function script(steps: Step[], first: string) {
  const lines = [`active ${first};`]
  for (const s of [...steps].sort((a, b) => a.frame - b.frame || order[a.kind] - order[b.kind])) {
    const at = Math.max(0, s.frame)
    if ((s.kind === 'attack' || s.kind === 'dash' || s.kind === 'jump') && s.input) {
      lines.push(renderInputStep(s, at))
      continue
    }
    const wait = `wait(${at} - f()); `
    if (s.kind === 'swap') lines.push(`${wait}${s.id} swap;`)
    else if (s.kind === 'dash')
      lines.push(`${wait}if .${s.id}.dash.ready { ${s.id} dash${s.chargeCancel ? '[charge_cancel=1]' : ''}; }`)
    else if (s.kind === 'jump') lines.push(`${wait}if .${s.id}.jump.ready { ${s.id} jump; }`)
    else if (s.kind === 'attack' && s.charge && s.needsNormal)
      lines.push(`${wait}if .${s.id}.normal == 1 { ${s.id} attack; } if .${s.id}.charge.ready { ${s.id} charge; }`)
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

// Re-rank contributors after every reachable crit outcome for shared Lunar/Stellar reactions.
function sharedDamages(h: SimHit): number[] | null {
  const parts = h.contributors
  if (!h.shared || !parts?.length || parts.length > 6 || !(h.damage > 0)) return null
  const weighted = parts.reduce((sum, p) => sum + p.mult * p.damage, 0)
  if (!(weighted > 0)) return null
  const weights = parts.map((p) => p.mult).sort((a, b) => b - a)
  let combos: number[][] = [[]]
  for (const p of parts) {
    if (!Number.isFinite(p.cd) || !(p.damage > 0)) return null
    const base = p.damage / (p.crit ? 1 + p.cd : 1)
    const outcomes = [...(p.cr < 1 ? [base] : []), ...(p.cr > 0 ? [base * (1 + p.cd)] : [])]
    if (!outcomes.length) return null
    combos = combos.flatMap((c) => outcomes.map((x) => [...c, x]))
  }
  return combos.map(
    (c) => (c.sort((a, b) => b - a).reduce((sum, x, i) => sum + x * weights[i], 0) * h.damage) / weighted,
  )
}

// How far the logged number is from each damage tier, as a log ratio. The replay
// rolls its own crits, so both tiers are derived from the simulated hit.
export function damageGap(observed: number, h: SimHit) {
  if (!(observed > 0)) return null
  if (h.shared) {
    const tiers = sharedDamages(h)
    if (!tiers) return null
    let best = tiers[0]
    let gap = Math.abs(Math.log(observed / best))
    for (let i = 1; i < tiers.length; i++) {
      const g = Math.abs(Math.log(observed / tiers[i]))
      if (g < gap) {
        gap = g
        best = tiers[i]
      }
    }
    return { gap, crit: null, ratio: observed / best }
  }
  const { cd, cr } = h.calc ?? {}
  if (h.id === 'reaction' || typeof h.crit !== 'boolean' || !Number.isFinite(cd)) return null
  const normal = h.damage / (h.crit ? 1 + cd : 1)
  const off = (value: number) => Math.abs(Math.log(observed / value))
  const plain = cr < 1 ? off(normal) : Infinity
  const critical = cr > 0 ? off(normal * (1 + cd)) : Infinity
  const gap = Math.min(plain, critical)
  // Call a crit only if one tier fits and the other one does not.
  const crit = gap <= close && Math.max(plain, critical) > close ? critical < plain : null
  return { gap, crit, ratio: observed / (critical < plain ? normal * (1 + cd) : normal) }
}
// A buff or boss resistance phase can shift damage by ~30-55% and should still align at
// the right moment, while a 3x+ mismatch belongs to a different skill and must not steal
// a contact (2 * skip = 0.70).
const mismatch = (gap: number) => Math.min(0.75, Math.max(0, gap - close) * 0.75)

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
  inputDriven?: boolean
}

const at60 = (seconds: number) => Math.round(seconds * 60)

const totalCost = (costs: Map<string, number>) => {
  let sum = 0
  for (const v of costs.values()) sum += v
  return sum
}

const castActionPattern = (kind: 'E' | 'Q') => (kind === 'Q' ? /^burst/ : /^(skill|hold|unseal)/)

const castExecuted = (s: Extract<Step, { kind: 'E' | 'Q' }>, actions: SimAction[]) =>
  actions.some(
    (a) =>
      a.id === s.id &&
      castActionPattern(s.kind).test(a.action) &&
      a.frame >= s.frame - 1 &&
      a.frame <= s.frame + patience + 30,
  )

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
          : {
              kind: 'E',
              frame,
              id: c.id,
              icon: c.icon,
              hold: Boolean(c.hold),
              plunge: c.plunge,
              cast: c.cast,
            }
      }),
  ]
}

/**
 * Convert 60fps physical OBS LMB/RMB/SPACE keypresses into engine-guarded Step priors,
 * respecting stretch boundaries, E->plunge mid-air clicks, and pre-swap windup limits.
 */
export function inputSteps(
  stretches: Stretch[],
  casts: ObservedCast[],
  inputs: ObservedInput[],
  start: number,
  duration: number,
  needsNormal?: ReadonlySet<string>,
): Step[] {
  if (!inputs.length || !stretches.length) return []
  const endPts = start + duration
  const observedCasts = casts.filter((c) => c.status === 'observed')
  const swapPts = stretches.slice(1).map((s) => s.pts)

  const consumedBySkillPlunge = (inp: ObservedInput) =>
    (inp.kind === 'attack' || inp.kind === 'charge') &&
    observedCasts.some((c) => {
      if (!c.plunge || c.action !== 'E' || c.id !== inp.id) return false
      const landing = c.pts + (c.hold ? 99 : 60) / 60
      return inp.pts >= c.pts && inp.pts <= landing - 0.2
    })

  const overlapsCastPress = (inp: ObservedInput) =>
    (inp.kind === 'attack' || inp.kind === 'charge') &&
    observedCasts.some((c) => c.id === inp.id && inp.pts >= c.pts - 0.05 && inp.pts <= c.pts + 0.08)

  const sorted = [...inputs]
    .filter((inp) => Boolean(inp.id) && inp.pts >= start - 0.05 && inp.pts <= endPts + 0.05)
    .sort((a, b) => a.pts - b.pts)

  const out: Step[] = []
  for (let i = 0; i < sorted.length; i++) {
    const inp = sorted[i]
    if (consumedBySkillPlunge(inp) || overlapsCastPress(inp)) continue
    const stretch =
      stretches.find((s) => s.id === inp.id && inp.pts >= s.pts - 0.08 && inp.pts <= s.end + 0.05) ??
      stretches.find((s) => inp.pts >= s.pts && inp.pts < s.end)
    if (!stretch || stretch.id !== inp.id) continue

    // An attack started < 0.10s before an observed swap cannot reach hitmark before the swap.
    const nextSwap = swapPts.find((sp) => sp > stretch.pts + 0.05 && sp >= inp.pts)
    if ((inp.kind === 'attack' || inp.kind === 'charge') && nextSwap !== undefined && nextSwap - inp.pts < 0.1) {
      continue
    }

    const minFrame = stretch === stretches[0] ? 0 : at60(stretch.pts - start)
    const frame = Math.max(minFrame, at60(inp.pts - start))

    if (inp.kind === 'dash') {
      const next = sorted[i + 1]
      const chargeCancel =
        inp.id === 'mavuika' &&
        Boolean(next) &&
        next.id === inp.id &&
        next.kind === 'charge' &&
        next.pts - inp.pts <= 0.36
      out.push({ kind: 'dash', frame, id: inp.id, chargeCancel, input: true })
    } else if (inp.kind === 'jump') {
      out.push({ kind: 'jump', frame, id: inp.id, input: true })
    } else if (inp.kind === 'charge') {
      const holdFrames = Math.max(18, at60(inp.duration))
      const nextActionPts = Math.min(
        stretch.end,
        nextSwap ?? Infinity,
        observedCasts.find((c) => c.pts > inp.pts + 0.05)?.pts ?? Infinity,
        sorted[i + 1]?.pts ?? Infinity,
      )
      const releaseFrame = Math.min(frame + holdFrames, Math.max(frame, at60(nextActionPts - start) - 2))
      out.push({
        kind: 'attack',
        frame,
        id: inp.id,
        hit: -1,
        charge: true,
        holdFrames,
        releaseFrame,
        needsNormal: Boolean(needsNormal?.has(inp.id)),
        input: true,
      })
    } else {
      out.push({ kind: 'attack', frame, id: inp.id, hit: -1, charge: false, input: true })
    }
  }
  return out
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
  options: FitOptions = {},
): Promise<Fit> {
  const first = stretches[0].id
  const inputs = options.inputs ?? []
  const hasPhysicalInputs = inputs.length > 0
  const observed = observedSteps(stretches, casts, start)
  const priorInputs = hasPhysicalInputs
    ? inputSteps(stretches, casts, inputs, start, duration, options.needsNormal)
    : []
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
  let steps: Step[] = [...observed, ...priorInputs]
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

  // Ensure physical input priors never crash on kit-specific queue rules (e.g. catalyst CA after N4).
  if (priorInputs.length && !(await attempt(steps, duration))) {
    let safe: Step[] = [...observed]
    for (const inp of priorInputs) {
      const candidate = [...safe, inp]
      if (await attempt(candidate, duration)) {
        safe = candidate
      } else if (inp.kind === 'attack' && inp.charge && !inp.needsNormal) {
        const withNormal = [...safe, { ...inp, needsNormal: true }]
        if (await attempt(withNormal, duration)) safe = withNormal
      }
    }
    steps = safe
  }

  const hasNearbyInput = (id: string, relSec: number, kinds: readonly ObservedInput['kind'][]) => {
    const pts = start + relSec
    return inputs.some(
      (inp) => inp.id === id && kinds.includes(inp.kind) && inp.pts >= pts - 1.5 && inp.pts <= pts + 0.2,
    )
  }

  const dropsObservedCast = (list: Step[], beforeActions: SimAction[], afterActions: SimAction[], uptoFrame: number) =>
    list.some(
      (s) =>
        (s.kind === 'Q' || (s.kind === 'E' && !s.tried)) &&
        s.frame <= uptoFrame - 45 &&
        castExecuted(s, beforeActions) &&
        !castExecuted(s, afterActions),
    )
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
    const stretchFloor = at60(field.pts - start) + 1
    const floor = Math.max(
      stretchFloor,
      ...base
        .filter((s) => s.frame < at60(target.time))
        .map((s) => (s.kind === 'attack' || s.kind === 'dash' ? s.frame + 1 : 0)),
    )

    const pickContact = (hits: SimHit[], afterFrame: number, isCharge: boolean): SimHit | undefined => {
      const fresh = hits.filter(
        (h) => h.id === target.id && h.frame > afterFrame && !known.has(h.frame + h.id + h.ability),
      )
      const firstNew = fresh[0]
      if (!isCharge) return firstNew
      const chargeHit = fresh.find((h) => h.tag === 2)
      if (chargeHit && firstNew && firstNew !== chargeHit) {
        return (damageGap(target.damage, firstNew)?.gap ?? Infinity) <= 0.22 ? firstNew : chargeHit
      }
      return chargeHit ?? firstNew
    }

    let useNeedsNormal = Boolean(charge && options.needsNormal?.has(target.id))
    let frame = Math.max(floor, at60(target.time) - (useNeedsNormal ? 22 : 12))
    let best: { list: Step[]; cost: number; after: Awaited<ReturnType<typeof run>>; contactFrame?: number } | undefined
    for (let tries = 0; tries < 3; tries++) {
      let list: Step[] = [
        ...base,
        { kind: 'attack', frame, id: target.id, hit, charge, ...(useNeedsNormal ? { needsNormal: true } : {}) },
      ]
      let after = await attempt(list, reach)
      if (!after && charge && !useNeedsNormal) {
        useNeedsNormal = true
        list = [...base, { kind: 'attack', frame, id: target.id, hit, charge: true, needsNormal: true }]
        after = await attempt(list, reach)
      }
      if (!after) break
      const contact = pickContact(after.hits, frame, charge)
      if (!dropsObservedCast(list, before.replay.actions, after.replay.actions, reach * 60)) {
        const cost = score(after)
        if (!best || cost < best.cost) best = { list, cost, after, contactFrame: contact?.frame }
      }
      if (!contact) break
      const shift = at60(target.time) - contact.frame
      const next = Math.max(floor, frame + shift)
      if (next === frame) break
      frame = next
    }

    // Dash-cancel discovery: if a preceding swing's recovery locked the character and pushed
    // this contact late (e.g. Hu Tao N1CD or Mavuika dash-cancelled bike CA), test inserting a dash.
    const prevSwing = !options.inputs?.length
      ? (base.findLast(
          (s) => s.kind === 'attack' && s.id === target.id && s.frame >= stretchFloor && s.frame < at60(target.time),
        ) as Extract<Step, { kind: 'attack' }> | undefined)
      : undefined
    const noInterveningCast =
      prevSwing &&
      !base.some(
        (s) =>
          (s.kind === 'E' || s.kind === 'Q' || s.kind === 'swap' || s.kind === 'dash') &&
          s.frame > prevSwing.frame &&
          s.frame < at60(target.time),
      )

    if (
      prevSwing &&
      prevSwing.charge &&
      noInterveningCast &&
      (!best ||
        (best.contactFrame !== undefined && best.contactFrame > at60(target.time) + 6) ||
        (target.id === 'mavuika' && charge && at60(target.time) - prevSwing.frame <= 96))
    ) {
      const prevLanded =
        before.hits.findLast((h) => h.id === target.id && h.frame > prevSwing.frame && h.frame < at60(target.time))
          ?.frame ?? prevSwing.frame + 16
      const dashFrame = Math.max(prevSwing.frame + 6, prevLanded + 1)
      if (dashFrame + 4 < at60(target.time)) {
        const dashStep: Step = {
          kind: 'dash',
          frame: dashFrame,
          id: target.id,
          ...(target.id === 'mavuika' && charge ? { chargeCancel: true } : {}),
        }
        let swingFrame = Math.max(dashFrame + 6, at60(target.time) - (useNeedsNormal ? 22 : 12))
        for (let tries = 0; tries < 2; tries++) {
          const list: Step[] = [
            ...base,
            dashStep,
            {
              kind: 'attack',
              frame: swingFrame,
              id: target.id,
              hit,
              charge,
              ...(useNeedsNormal ? { needsNormal: true } : {}),
            },
          ]
          const after = await attempt(list, reach)
          if (!after) break
          const cost = score(after)
          const contact = pickContact(after.hits, swingFrame, charge)
          if (!best || cost < best.cost - 0.05) {
            best = { list, cost, after, contactFrame: contact?.frame }
          }
          if (!contact) break
          const next = Math.max(dashFrame + 2, swingFrame + (at60(target.time) - contact.frame))
          if (next === swingFrame) break
          swingFrame = next
        }
      }
    }

    // Occluded combo-gap bridging: if 1 intermediate normal swing's floating number was missed
    // in video, there is a >=0.73s silent gap after `prevSwing`'s last contact and a single attack
    // lands on `target` with the wrong combo-step multiplier (`singleGap > 0.085`).
    if (!charge && !options.inputs?.length && prevSwing && !prevSwing.charge && noInterveningCast) {
      const prevLanded =
        before.hits.findLast((h) => h.id === target.id && h.frame > prevSwing.frame && h.frame < at60(target.time))
          ?.frame ?? prevSwing.frame + 12
      const targetFrame = at60(target.time)
      const silentGap = targetFrame - prevLanded
      const singlePair = best?.after.pairs.find((p) => p.log === hit && p.sim !== null)
      const singleGap = singlePair?.gap ?? Infinity
      if (silentGap >= 44 && silentGap <= 105 && singleGap > 0.085) {
        const targetPress = best ? (best.list.at(-1) as Extract<Step, { kind: 'attack' }>).frame : frame
        const midFrame = Math.max(prevLanded + 2, Math.round((prevLanded + targetPress) / 2) - 4)
        let endFrame = Math.max(midFrame + 14, targetPress)
        for (let tries = 0; tries < 2; tries++) {
          const midStep: Step = { kind: 'attack', frame: midFrame, id: target.id, hit: -1, charge: false }
          const endStep: Step = { kind: 'attack', frame: endFrame, id: target.id, hit, charge: false }
          const list: Step[] = [...base, midStep, endStep]
          const after = await attempt(list, reach)
          if (!after) break
          const fresh = after.hits.filter(
            (h) => h.id === target.id && h.frame > midFrame && !known.has(h.frame + h.id + h.ability),
          )
          const midHits = fresh.filter((h) => (h.sourceFrame ?? h.frame) < endFrame)
          const endHits = fresh.filter((h) => (h.sourceFrame ?? h.frame) >= endFrame)
          const endContact = endHits[0]
          const midInsideGap =
            midHits.length > 0 && midHits.every((h) => h.frame > prevLanded + 3 && h.frame < targetFrame - 6)
          const cost = score(after)
          const bridgePair = after.pairs.find((p) => p.log === hit && p.sim !== null)
          const bridgeSim = bridgePair?.sim != null ? after.hits[bridgePair.sim] : undefined
          const bridgeGap = bridgePair?.gap ?? Infinity
          if (
            midInsideGap &&
            endContact &&
            Math.abs(endContact.frame - targetFrame) <= 6 &&
            bridgeSim &&
            (bridgeSim.sourceFrame ?? bridgeSim.frame) >= endFrame &&
            bridgeGap <= 0.03 &&
            cost <= (best?.cost ?? Infinity) + skip - 0.04
          ) {
            best = {
              list,
              cost: Math.min(cost, (best?.cost ?? cost) - 0.06),
              after,
              contactFrame: endContact.frame,
            }
          }
          if (!endContact) break
          const next = Math.max(midFrame + 12, endFrame + (targetFrame - endContact.frame))
          if (next === endFrame) break
          endFrame = next
        }
      }
    }

    if (!best) return null
    // Contacts the log does not have: the attack was cut short by what came next.
    const placed = best.list.at(-1)
    if (placed?.kind === 'attack' && !charge) {
      const contacts = best.after.pairs.filter((p) => {
        const h = best.after.hits[p.sim]
        return h?.id === target.id && h.frame > placed.frame && !known.has(h.frame + h.id + h.ability)
      })
      const landed = contacts.filter((p) => p.log !== null).length
      if (landed && landed < contacts.length) {
        const prefix = best.list.slice(0, -1)
        for (let cut = 1; cut < contacts.length; cut++) {
          const list: Step[] = [...prefix, { ...placed, cut }]
          const after = await attempt(list, reach)
          if (
            after &&
            !dropsObservedCast(list, before.replay.actions, after.replay.actions, reach * 60) &&
            score(after) < best.cost - 0.1
          )
            best = { list, cost: score(after), after }
        }
      }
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
      const target = log[open]
      const end = Math.min(duration, target.time + 2.5)
      const allowNormal = !hasPhysicalInputs || hasNearbyInput(target.id, target.time, ['attack', 'charge'])
      const hasSeededCharge = steps.some(
        (s) =>
          s.kind === 'attack' &&
          s.charge &&
          s.input &&
          s.id === target.id &&
          Math.abs(s.frame / 60 - target.time) <= 0.6,
      )
      const allowCharge = !hasSeededCharge && (!hasPhysicalInputs || hasNearbyInput(target.id, target.time, ['charge']))
      const [first, charge, skill] = await Promise.all([
        allowNormal ? attack(steps, open, end, false) : Promise.resolve(null),
        allowCharge ? attack(steps, open, end, true) : Promise.resolve(null),
        press(open, end),
      ])
      // One charged attack or press can explain several hits at once. To be fair,
      // let normal attacks go on over the same hits before comparing.
      const rival = [charge, skill].reduce((a, b) => (b && (!a || b.cost < a.cost - 0.05) ? b : a))
      let better = first ?? rival
      if (first && rival && rival.cost < first.cost - 0.05) {
        const later = log.flatMap((h, i) =>
          i > open && h.id === target.id && h.time <= target.time + 1 && onField(h) ? i : [],
        )
        let chain = first
        for (const next of later) {
          if (chain.cost <= rival.cost + 0.05) break
          chain = (await attack(chain.list, next, end, false)) ?? chain
        }
        better = rival.cost < chain.cost - 0.05 ? rival : first
      }
      // Guard guessed charged attacks over a longer horizon for the attacking character
      // so a local match can't silently flip a long-lived stance (e.g. Furina Ousia -> Pneuma)
      // or drop an observed cast, without penalizing unattributed teammate coordinated hits
      // (e.g. Xingqiu / Yelan rain swords triggered by Hu Tao N1C).
      const added = better?.list.at(-1)
      if (better && added?.kind === 'attack' && added.charge && !added.input) {
        const guardEnd = Math.min(duration, Math.max(end, target.time + 18))
        const [baseGuard, chargeGuard, normalGuard] = await Promise.all([
          attempt(steps, guardEnd),
          attempt(better.list, guardEnd),
          first ? attempt(first.list, guardEnd) : Promise.resolve(null),
        ])
        const ownCost = (r: Awaited<ReturnType<typeof attempt>>) => (r ? (r.costs.get(target.id) ?? 0) : Infinity)
        const baseOwn = ownCost(baseGuard)
        const chargeOwn =
          chargeGuard &&
          baseGuard &&
          !dropsObservedCast(better.list, baseGuard.replay.actions, chargeGuard.replay.actions, guardEnd * 60)
            ? ownCost(chargeGuard)
            : Infinity
        const normalOwn = ownCost(normalGuard)
        if (chargeOwn > baseOwn - 0.05 || (first && normalOwn < chargeOwn - 0.15)) {
          better = first && normalOwn < baseOwn - 0.05 ? first : null
        }
      }
      if (better) steps = better.list
      progress(target.time)
    }
  }

  // Tap or hold can not be seen in HUD-only mode, and characters frequently mix
  // Hold E and Tap E within one rotation using the same icon (e.g. Skirk hE -> Q
  // opener followed by tE Seven-Phase Flash stance, or Zhongli hE shield / tE pillar).
  // Evaluate each observed E independently over its forward window while never
  // picking a variant that fails to execute the cast.
  const observedSkills = observed
    .filter((s): s is Extract<Step, { kind: 'E' }> => s.kind === 'E')
    .sort((a, b) => a.frame - b.frame)
  for (let i = 0; i < observedSkills.length; i++) {
    const cast = observedSkills[i]
    await fill(cast.frame / 60)
    // The observed landing window already distinguishes the tap and hold variants.
    if (cast.plunge) continue
    const withHold = (hold: boolean) => steps.map((s) => (s === cast ? { ...cast, hold } : s))
    if (options.trustCastHold) {
      const check = await attempt(withHold(true), cast.frame / 60 + 4)
      if (cast.hold && !(check && castExecuted(cast, check.replay.actions))) {
        steps = withHold(false)
      }
      continue
    }
    const nextOwn = observedSkills.slice(i + 1).find((s) => s.id === cast.id)
    const reach = Math.min(
      duration,
      nextOwn
        ? Math.min(cast.frame / 60 + 16, Math.max(cast.frame / 60 + 6, nextOwn.frame / 60))
        : cast.frame / 60 + 12,
    )
    const [tap, hold] = await Promise.all([attempt(withHold(false), reach), attempt(withHold(true), reach)])
    const tapOk = Boolean(tap && castExecuted(cast, tap.replay.actions))
    const holdOk = Boolean(hold && castExecuted(cast, hold.replay.actions))
    const scoreHold = (r: typeof tap) => (r ? (r.costs.get(cast.id) ?? 0) + 0.5 * totalCost(r.costs) : Infinity)
    let pickHold: boolean
    if (tapOk && !holdOk) {
      pickHold = false
    } else if (holdOk && !tapOk) {
      pickHold = true
    } else {
      pickHold = scoreHold(tap) - scoreHold(hold) > 0.1
    }
    if (pickHold && tapOk && holdOk) {
      // If the character stays on-field and lands multiple hits after E, hold can look
      // artificially cheaper before `fill()` places the stance normal attacks that only
      // tap E enables (e.g. Skirk Tap E Seven-Phase Flash vs Hold E + Burst Havoc: Ruin).
      const field = stretches.find(
        (s) => s.id === cast.id && cast.frame / 60 >= s.pts - start - 0.1 && cast.frame / 60 <= s.end - start + 0.1,
      )
      const stretchEnd = field ? Math.min(reach, field.end - start) : cast.frame / 60
      const onFieldAfter = log.filter(
        (h) => h.id === cast.id && h.time > cast.frame / 60 && h.time <= stretchEnd + 0.3,
      ).length
      if (onFieldAfter >= 3) {
        const savedSteps = steps
        const savedTried = new Set(tried)
        steps = savedSteps.map((s) => (s === cast ? { ...cast, hold: true } : s))
        await fill(stretchEnd)
        const holdSteps = steps
        const holdTried = new Set(tried)
        const holdFilled = await run(holdSteps, reach)

        steps = savedSteps.map((s) => (s === cast ? { ...cast, hold: false } : s))
        tried.clear()
        for (const t of savedTried) tried.add(t)
        await fill(stretchEnd)
        const tapFilled = await run(steps, reach)

        if (scoreHold(holdFilled) < scoreHold(tapFilled) - 0.1) {
          steps = holdSteps
          tried.clear()
          for (const t of holdTried) tried.add(t)
        }
        continue
      }
    }
    steps = withHold(pickHold)
  }
  await fill(duration)
  let last = await run(steps, duration)
  // If a physical multi-hit normal attack pressed right before an observed swap kept
  // swinging past the swap time (the player swap-cancelled it), trim its contact count.
  if (priorInputs.length) {
    const swaps = observed.filter((s): s is Extract<Step, { kind: 'swap' }> => s.kind === 'swap')
    for (const sw of swaps) {
      const actualSwap = last.replay.actions.find(
        (a) => a.action === 'swap' && a.id === sw.id && a.frame >= sw.frame - 6 && a.frame <= sw.frame + 60,
      )
      if (!actualSwap || actualSwap.frame <= sw.frame + 12) continue
      const blocker = [...steps]
        .filter(
          (s): s is Extract<Step, { kind: 'attack' }> =>
            s.kind === 'attack' &&
            !s.charge &&
            Boolean(s.input) &&
            !s.cut &&
            s.frame < sw.frame &&
            sw.frame - s.frame <= 45,
        )
        .sort((a, b) => b.frame - a.frame)[0]
      if (!blocker) continue
      for (const cut of [1, 2, 3]) {
        const nextSteps = steps.map((s) => (s === blocker ? { ...blocker, cut } : s))
        const after = await attempt(nextSteps, duration)
        if (!after) continue
        const nextSwap = after.replay.actions.find(
          (a) => a.action === 'swap' && a.id === sw.id && a.frame >= sw.frame - 6 && a.frame <= sw.frame + 60,
        )
        if (
          nextSwap &&
          nextSwap.frame < actualSwap.frame - 6 &&
          totalCost(after.costs) <= totalCost(last.costs) + 0.15
        ) {
          steps = nextSteps
          last = after
          break
        }
      }
    }
  }
  const missing = () => steps.filter((s) => (s.kind === 'E' || s.kind === 'Q') && !castExecuted(s, last.replay.actions))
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
  return { steps, replay: { ...replay, hits }, pairs, sources, dropped, runs, inputDriven: priorInputs.length > 0 }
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

const swings = new Set(['attack', 'charge', 'final'])
const plunges = new Set(['high_plunge', 'low_plunge'])
export function explain(log: LogHit[], { steps, replay, pairs, sources, inputDriven }: Fit) {
  const hits: Explained[] = log.map(() => ({ skill: null, source: null, crit: null, status: 'unmatched', ratio: null }))
  const own = (h: SimHit, simIdx: number) => {
    const action = replay.actions.findLast((a) => a.id === h.id && a.frame <= (h.sourceFrame ?? h.frame))
    if (!action) return null
    if (swings.has(action.action) && (h.tag === 1 || h.tag === 2 || h.sourceFrame === action.frame)) return action
    if (plunges.has(action.action) && !sources[simIdx] && (h.tag === 3 || h.sourceFrame === action.frame)) return action
    return null
  }
  const attacks = new Map<SimAction, Attack>()
  for (const a of replay.actions)
    if (swings.has(a.action) || plunges.has(a.action))
      attacks.set(a, {
        frame: a.frame,
        id: a.id,
        name: '',
        charged: a.action === 'charge' || a.action === 'final',
        hits: [],
        extra: 0,
      })
  for (const p of pairs) {
    if (p.sim === null) continue
    const h = replay.hits[p.sim]
    const attack = attacks.get(own(h, p.sim))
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
  // An inferred attack without logged hits has no evidence; a physical input attack
  // confirmed by an engine contact stays in the reconstructed timeline even when OCR missed its float.
  const placed = [...attacks.values()]
    .filter((a) => a.hits.length > 0 || (Boolean(inputDriven) && a.extra > 0))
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
