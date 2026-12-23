// Offline hypothesis only. A hit can fire after the first poll at or after
// hit + 1500 ms. Integrate over phase, never fit one phase per recording.
// All times here use tenths of milliseconds. A HUD bin is half-open.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Contact, Recording } from './danica-triggers.ts'

type Event = Pick<Contact, 'hit' | 'response'>
export function polling(rows: Event[], period: number, width = 300, allowed?: Set<number>) {
  if (!Number.isInteger(period) || !Number.isInteger(width) || width < 1 || width >= period) throw Error('时间区间无效')
  const prefix = new Float64Array(rows.length + 1)
  const yes = new Float64Array(rows.length)
  let phases = 0
  prefix[0] = period
  for (let phase = 0; phase < period; phase++) {
    // In a bin shorter than a poll period, the next unlock time takes
    // at most two values. Preserve the shared timestamp across transitions.
    let ready = 0,
      early = 1,
      late = 0
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      const start = r.hit * 100 - Math.floor(width / 2),
        end = start + width
      const a = Math.max(start, ready),
        b = Math.max(start, ready + period)
      const eligible = (early * Math.max(0, end - a) + late * Math.max(0, end - b)) / width
      yes[i] += eligible
      if (r.response === null) {
        early *= Math.min(width, a - start) / width
        late *= Math.min(width, b - start) / width
      } else {
        const next = phase + Math.ceil((start + 15000 - phase) / period) * period
        const split = Math.min(end, next - 15000 + 1)
        const first = (early * Math.max(0, split - a) + late * Math.max(0, split - b)) / width
        late = (early * Math.max(0, end - Math.max(a, split)) + late * Math.max(0, end - Math.max(b, split))) / width
        early = first
        ready = next
      }
      prefix[i + 1] += early + late
      if (early + late === 0) break
    }
    if (early + late > 0) {
      phases++
      allowed?.add(phase)
    }
  }
  const predictions = rows.map((r, i) => {
    // This uses only the prefix BEFORE i. A zero likelihood invalidates
    // the hypothesis, so never reset the clock to rescue the remaining row.
    const p = prefix[i] ? yes[i] / prefix[i] : null
    return { hit: r.hit, p, wrong: p === null ? null : p >= 0.5 !== (r.response !== null) }
  })
  return {
    periodMs: period / 10,
    likelihood: prefix.at(-1) / period,
    phases,
    predictions,
    firstImpossible: rows.find((_, i) => prefix[i + 1] === 0)?.hit ?? null,
  }
}

export function clockCheck(cases: Recording[]) {
  const fit = cases.filter((c) => c.split === 'fit')
  // Exploratory sensitivity grid around 400 ms, not proof of a
  // unique period. Neither the check set nor the independent probes tune it.
  const grid = Array.from({ length: 71 }, (_, i) => {
    const period = 3950 + i
    return { period, likelihood: fit.reduce((v, c) => v * polling(c.rows, period).likelihood, 1) }
  })
  const period = grid.reduce((a, b) => (a.likelihood >= b.likelihood ? a : b)).period
  const evaluations = cases.map((c) => {
    const run = polling(c.rows, period)
    return {
      id: c.id,
      split: c.split,
      ...run,
      errors: run.predictions.filter((p) => p.wrong).length,
      exact: polling(c.rows, period, 1).firstImpossible,
      nominal400: polling(c.rows, 4000).firstImpossible,
    }
  })
  return { period, grid, evaluations }
}

// For each segment the first response is given. Branch over every possible
// driver in the response window. Never select a driver by the simulated damage.
function segments(hits: number[], responses: number[], lo: number, hi: number) {
  const times = [...new Set(hits)].sort((a, b) => a - b)
  let paths: number[][] = [[]]
  for (const co of responses) {
    const options = times.filter((t) => lo * 100 <= (co - t) * 60 && (co - t) * 60 <= hi * 100)
    paths = paths.flatMap((path) => options.map((t) => [...path, t]))
  }
  return paths.map((path) => {
    const labels = new Map(path.map((t, i) => [t, responses[i]]))
    return times.filter((t) => t >= path[0]).map((hit) => ({ hit, response: labels.get(hit) ?? null }))
  })
}

const read = (path: string) =>
  readFileSync(join(import.meta.dir, path), 'utf8')
    .trim()
    .split(/\r?\n/)
const sec = (s: string) => Math.round(Number(s) * 100)
export function clockInputs() {
  const p1 = read('ice-hits.tsv').map((s) => s.split('\t'))
  const active = p1
    .filter(
      ([, t, id, , skill]) =>
        id === 'i' || (id === 'o' && (/Adagio|Coda/.test(skill) || t === '46.62')) || (id === 'a' && skill === 'Skill'),
    )
    .map((r) => sec(r[1]))
  const co = p1.filter((r) => r[4] === 'Skill (Coordinated)').map((r) => sec(r[1]))
  const shots = read('../../examples/validation/field-controls/sandrone-field.tsv')
    .map((s) => s.split('\t'))
    .filter((r) => r[1] === 'sandrone' && /^(Sweeping Fire|Condensed Beam)/.test(r[2]))
    .map((r) => sec(r[0]))
  const windows = read('../../examples/validation/field/sandrone-coords.csv')
    .slice(1)
    .map((s) => s.split(','))
  const sand = Object.values(Object.groupBy(windows, (r) => r[0])).map((group) => {
    const [, start, end] = group[0]
    return { hits: shots.filter((t) => t >= sec(start) && t <= sec(end)), co: group.map((r) => sec(r[3])) }
  })
  // Observed cast/entry hits. This split tests the most generous possible
  // reset (arbitrary phase per segment), then intersects using ONE phase.
  // Extend the first sweep back to the preceding on-field tap (HUD 6.00,
  // response 6.15). The intervening Prism Shot at 7.59 then matters too.
  const lead = read('../../examples/validation/field-controls/sandrone-field.tsv')
    .map((s) => s.split('\t'))
    .filter((r) => r[1] === 'sandrone' || r[2] === 'Skill (Tap)')
    .map((r) => sec(r[0]))
    .filter((t) => t >= 600 && t < sand[0].hits[0])
  return { active, co, starts: [135, 831, 2931, 5016, 6903, 8919, 10863], sand, lead, leadResponse: 615 }
}

export function stressClock(period: number, input = clockInputs()) {
  const { active, co, starts, sand } = input
  const rounds = sand.map((w) => segments(w.hits, w.co, 4, 16))
  const paths = rounds.reduce((all, group) => all.flatMap((prev) => group.map((g) => prev.concat(g))), [
    [],
  ] as Event[][])
  const viable = paths.filter((rows) => polling(rows, period).phases > 0)
  const extended = segments([...input.lead, ...sand[0].hits], [input.leadResponse, ...sand[0].co], 4, 16)
  const withTap = extended.filter((g) => polling([...g, ...rounds[2][0]], period).phases > 0)
  const p1 = [
    [4, 16],
    [3, 20],
  ].map(([lo, hi]) => {
    let common = new Set(Array.from({ length: period }, (_, i) => i))
    let relative = new Set(common)
    const groups = starts.map((start, i) => {
      const inside = (x: number) => x >= start && x < (starts[i + 1] ?? Infinity)
      const variants = segments(active.filter(inside), co.filter(inside), lo, hi)
      const possible = new Set<number>()
      for (const rows of variants) polling(rows, period, 300, possible)
      common = new Set([...common].filter((p) => possible.has(p)))
      // Even allow the entry hit itself to be rounded to the 30 ms HUD bin.
      relative = new Set(
        [...relative].filter((offset) => {
          for (let dt = -150; dt <= 150; dt++) if (possible.has((start * 100 + dt + offset) % period)) return true
          return false
        }),
      )
      return { start, variants: variants.length, phases: possible.size, common: common.size, relative: relative.size }
    })
    return { lo, hi, groups, common: common.size, relative: relative.size }
  })
  return {
    sandrone: {
      rounds: rounds.length,
      variants: paths.length,
      feasible: viable.length,
      withTapAndThirdRound: withTap.length,
    },
    p1,
  }
}
