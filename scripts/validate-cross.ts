// Cross-clip HUD label and crit expectation helpers.
import { readFileSync } from 'node:fs'
import { observations } from './validation/observations.ts'
import { fields } from './validation/hud.ts'
import { calibration, observations as personal } from './validate-recording.ts'

const load = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split('\t'))
const code: Record<string, string> = { i: 'anastasya', a: 'alyosha', o: 'odette', d: 'danica' }
export const units = load('validation/ice-units.tsv')
  .slice(1)
  .map(([n, t, c, u, frame, row], i) => {
    const hit = observations[i]
    if (+n !== i + 1 || +t !== hit.t || code[c] !== hit.id || !['0', '1'].includes(u) || !(+frame >= 0 && +row > 0))
      throw Error('附着标注错位 ' + n)
    return { ordinal: +n, t: +t, id: code[c], applied: +u, videoFrame: +frame, logRow: +row }
  })
export const reactions = load('validation/ice-stellar.tsv').map(([frame, row, t, c]) => ({
  frame: +frame,
  row: +row,
  t: +t,
  id: code[c],
}))

// Independently count the visible applications in each *completed* window.
// Work in integer ms. A tied contact is attributed to the closing window.
export function windows(ms: number) {
  const first = Math.round(reactions[0].t * 1000)
  return fields({ logs: [] })
    .slice(1)
    .map(({ observed, videoFrame }, i) => {
      const end = first + ms * (i + 1)
      const count = units.filter(
        (r) => r.applied && Math.round(r.t * 1000) > end - ms && Math.round(r.t * 1000) <= end,
      ).length
      return { videoFrame, observed, count, predicted: Math.min(12, 1 + count) }
    })
}

const events = load('../examples/validation/recording/reactions.tsv').slice(1)
const times = [...new Set(events.filter((r) => r[4] === '星超导').map((r) => Number(r[2])))]
const measured = personal()
const labels = load('../examples/validation/recording/units.tsv')
  .slice(1)
  .map(([n, t, id, applied, frame, row], i) => {
    if (+n !== i + 1 || +t !== measured[i].t || id !== measured[i].id || !['0', '1'].includes(applied))
      throw Error('原片标注错位 ' + n)
    return { ordinal: +n, t: +t, id, applied: +applied, videoFrame: +frame, logRow: +row }
  })

export function clipWindows(ms: number) {
  const first = Math.round(times[0] * 1000)
  return calibration.changes.slice(1).map(({ cycle, layers, frame }) => {
    const end = first + ms * cycle
    const count = labels.filter(
      (r) => r.applied && Math.round(r.t * 1000) > end - ms && Math.round(r.t * 1000) <= end,
    ).length
    return { frame, observed: layers, count, predicted: Math.min(12, 1 + count) }
  })
}

// Count log rows without interpreting two labels as two damaging hits.
export function freezeLabels() {
  return times
    .filter((t) => events.some((r) => +r[2] === t && r[3] === 'danica' && r[4] === '星超导'))
    .flatMap((t) => {
      const f = events
        .filter((r) => +r[2] < t && r[4] === '冻结')
        .map((r) => +r[2])
        .at(-1)
      if (!f || events.some((r) => +r[2] > f && +r[2] < t && ['碎冰', '星超导'].includes(r[4]))) return []
      const ice = labels.filter((r) => r.t > f && r.t < t && r.applied && ['odette', 'anastasya'].includes(r.id))
      return [
        {
          t,
          freeze: f,
          ice: ice.map((h) => h.t),
          lines: events.filter((r) => +r[2] === t && r[3] === 'danica' && r[4] === '星超导').length,
        },
      ]
    })
}

// Independent of the video tiers. Evaluate conditional crit expectation
// on each actual trajectory, retaining all misses, extras and proc effects.
export function critExpectation(hits: any[]) {
  const totals = { c6: 0, burst: 0, normal: 0, doom: 0, rest: 0 }
  for (const h of hits) {
    const { cr, cd } = h.calc ?? {}
    if (typeof h.crit !== 'boolean' || !Number.isFinite(cr) || !Number.isFinite(cd))
      throw Error('逐击双暴字段不完整 ' + h.frame)
    const base = h.damage / (h.crit ? 1 + cd : 1)
    let key: keyof typeof totals = 'rest'
    if (h.id === 'anastasya' && h.ability.endsWith('(Stellar-Conduct)')) {
      if (h.ability.includes('(C6)')) key = 'c6'
      else if (h.ability.startsWith('The Evernight')) key = 'burst'
      else if (h.ability.startsWith('Normal')) key = 'normal'
      else if (h.ability.startsWith('Doom')) key = 'doom'
    }
    totals[key] += base * (1 + Math.max(0, Math.min(1, cr)) * cd)
  }
  return totals
}
