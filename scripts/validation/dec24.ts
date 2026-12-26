// The HUD counter gives an ordering even when the dummy's centiseconds tie.
// Never use damage or crit to choose which attack corresponds to an observation.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { validatedSample } from '../rust-validation.ts'
import { align } from './hit-replay.ts'
import { replayTrace } from './probe.ts'
import type { Baseline } from './field.ts'

const dir = join(import.meta.dir, '../../examples/validation/field/dec24')
const tolerance = 30
const waves = [25, 37, 49]

function observations(tsv: string) {
  return tsv
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((line, i) => {
      const [frame, t, id, ability, damage, tier, start] = line.split('\t')
      if (
        !(
          +frame >= 0 &&
          +t >= 0 &&
          +damage > 0 &&
          id &&
          ability &&
          ['normal', 'crit', 'roll', 'shared'].includes(tier)
        ) ||
        (tier === 'shared') !== Number.isFinite(+start)
      )
        throw Error('Invalid observation #' + (i + 1))
      return { n: i + 1, frame: +frame, t: +t, id, ability, damage: +damage, tier, start: +start }
    })
}
type Row = ReturnType<typeof observations>[number]

// Re-rank the contributors after each possible crit outcome. This only
// establishes reachability. Do not infer a specific roll from a shared hit.
function reachable(hit: any) {
  const parts = hit.contributors
  const weighted = parts.reduce((sum, p) => sum + p.mult * p.damage, 0)
  const weights = parts.map((p) => p.mult).sort((a, b) => b - a)
  let combinations: number[][] = [[]]
  for (const p of parts) {
    const base = p.damage / (p.crit ? 1 + p.cd : 1)
    const outcomes = [...(p.cr < 1 ? [base] : []), ...(p.cr > 0 ? [base * (1 + p.cd)] : [])]
    combinations = combinations.flatMap((c) => outcomes.map((x) => [...c, x]))
  }
  return combinations.map(
    (c) => (c.sort((a, b) => b - a).reduce((sum, x, i) => sum + x * weights[i], 0) * hit.damage) / weighted,
  )
}

const nearestWave = (delay: number) => waves.reduce((a, b) => (Math.abs(delay - b) < Math.abs(delay - a) ? b : a))
// Missing and ambiguous rows are counted separately. A newly resolved
// hit must meet the same 1% damage threshold as other new measurements.
const perMille = (error: number) => (error < 0.01 ? 0 : Math.floor(error * 1000))
const frames = (gap: number) => Math.max(0, Math.round(Math.abs(gap)) - 2)

function harmony(rows: Row[], trace: any, hits: any[], metrics: Record<string, number>) {
  const triggers = trace.logs.filter((e) => e.msg === 'Moondrift Harmony triggered')
  const groups = Array.from(Map.groupBy(rows, (r) => r.start).values())
  let aligned = 0,
    singles = 0,
    possible = 0
  const used = new Set()
  metrics['harmony.count'] = Math.abs(groups.length - triggers.length)
  for (const [i, group] of groups.entries()) {
    const trigger = triggers[i]
    const { id, start } = group[0]
    const key = 'harmony.' + (i + 1)
    const gap = trigger ? Math.abs(trigger.frame - start * 60) : Infinity
    const owner = trigger && trace.character_details[trigger.char_index].name === id
    const matched = owner && gap < 18
    if (matched) aligned += group.length
    metrics[key + '.owner'] = Number(!owner)
    metrics[key + '.timing'] = trigger ? frames(gap) : trace.frames
    metrics[key + '.miss'] = Number(!matched)
    for (const wave of waves) {
      const observed = group.filter((r) => nearestWave((r.t - start) * 60) === wave)
      const emitted = hits.filter(
        (h) =>
          trigger &&
          h.frame >= trigger.frame &&
          h.frame < (triggers[i + 1]?.frame ?? Infinity) &&
          nearestWave(h.frame - trigger.frame) === wave,
      )
      for (const h of emitted) used.add(h)
      metrics[key + '.wave' + wave] = Math.abs(observed.length - emitted.length)
      for (const r of observed) {
        const single = matched && observed.length === 1 && emitted.length === 1
        const error = single ? Math.min(...reachable(emitted[0]).map((x) => Math.abs(x / r.damage - 1))) : Infinity
        if (single) singles++
        if (error < 0.01) possible++
        metrics['#' + r.n + '.ambiguous'] = Number(!single)
        metrics['#' + r.n + '.unreachable'] = Number(!(error < 0.01))
        metrics['#' + r.n + '.timing'] = single ? frames(r.t * 60 - emitted[0].frame) : tolerance
      }
    }
  }
  metrics['harmony.unassigned'] = hits.length - used.size
  return { observed: rows.length, emitted: hits.length, aligned, singles, possible }
}

export function scoreClip(tsv: string, trace: any) {
  const rows = observations(tsv)
  const direct = rows.filter((r) => r.tier !== 'shared')
  const shared = rows.filter((r) => r.tier === 'shared')
  const roster = trace.character_details.map((c) => c.name)
  const physical = new Set(direct.filter((r) => r.ability === 'Physical').map((r) => r.id))
  const sample = validatedSample(trace)
  const sharedHits = sample.hits.filter((h) => h.shared && h.target === 1 && h.damage > 0)
  const hits = trace.logs
    .filter((e) => e.event === 'calc' && e.logs.target === 1 && e.logs.damage > 0)
    .map((e, index) => ({
      index: e.char_index,
      frame: e.frame,
      order: index,
      logs: e.logs,
      ability: e.logs.ele === 19 && physical.has(roster[e.char_index]) ? 'Physical' : e.msg,
    }))
  const sharedAbilities = new Set(shared.map((r) => r.ability))
  const { pairs, extras } = align(
    direct,
    hits.filter((h) => !sharedAbilities.has(h.ability)),
    tolerance,
    roster,
  )
  const metrics: Record<string, number> = { extra: extras.length }
  let within = 0,
    large = 0,
    matched = 0
  const missing: number[] = [],
    inversions: number[] = []
  for (const [i, row] of direct.entries()) {
    const hit = pairs[i]
    const key = '#' + row.n
    const previous = pairs[i - 1]
    const reversed = !!(hit && previous && previous.order > hit.order)
    metrics[key + '.order'] = Number(reversed)
    if (reversed) inversions.push(row.n)
    metrics[key + '.missing'] = Number(!hit)
    metrics[key + '.timing'] = hit ? frames(hit.frame - row.t * 60) : tolerance
    if (!hit) {
      missing.push(row.n)
      metrics[key + '.damage'] = 0
      continue
    }
    matched++
    const l = hit.logs
    const tier = l.cr >= 1 ? 'crit' : l.cr <= 0 ? 'normal' : row.tier
    const value = tier === 'crit' ? l.dmg_if_crit : tier === 'normal' ? l.pre_crit_dmg : l.damage
    if (!Number.isFinite(value)) throw Error('Missing damage for ' + key)
    const error = Math.abs(value / row.damage - 1)
    metrics[key + '.damage'] = perMille(error)
    if (error < 0.01) within++
    if (error >= 0.05) large++
  }
  const harmonyResult = harmony(shared, trace, sharedHits, metrics)
  return {
    metrics,
    summary: {
      observed: direct.length,
      matched,
      within,
      large,
      missing,
      extra: extras.length,
      inversions,
      harmony: harmonyResult,
    },
  }
}

export function replayDec24(binary: string) {
  const limits: Baseline = {}
  const clips = Object.entries({ frost: 1, geo: 1, bloom: 7 }).map(([id, seed]) => {
    const config = readFileSync(join(dir, id + '.txt'), 'utf8')
    const tsv = readFileSync(join(dir, id + '.tsv'), 'utf8')
    const { metrics, summary } = scoreClip(tsv, replayTrace(binary, config, seed))
    const input = createHash('sha256')
      .update(JSON.stringify({ config, tsv, seed, tolerance, waves, keys: Object.keys(metrics).sort() }))
      .digest('hex')
    limits[id] = { input, metrics }
    return { id, seed, ...summary }
  })
  return { clips, limits }
}

// Omitted limits are zero. The hash includes the complete set of metric
// names, so deleting an assertion also invalidates the input digest.
export function dec24Baseline(current: Baseline): Baseline {
  const limits: Baseline = JSON.parse(readFileSync(join(dir, 'baseline.json'), 'utf8'))
  for (const [id, data] of Object.entries(limits)) {
    for (const key of Object.keys(current[id]?.metrics ?? {})) data.metrics[key] ??= 0
  }
  return limits
}
