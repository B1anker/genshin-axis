// Timing evidence is independent of the damage amounts.
import { readFileSync } from 'node:fs'
import { configs, calibration, observations } from './validate-recording.ts'

const dir = new URL('../examples/validation/recording/', import.meta.url)
const lines = (file: string) =>
  readFileSync(new URL(file, dir), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'))
const frames = lines('frames.tsv').map(([f, pts, t]) => ({ frame: +f, pts: +pts, t: +t }))
const video = observations()
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0)
const median = (xs: number[]) => {
  const a = xs.slice().sort((x, y) => x - y)
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2
}
const span = (start: number, end: number) => Math.round((frames[end].pts - frames[start].pts) * 60)
const startN5 = Math.round(frames[1440].t * 60)

function addCancel(script: string) {
  // Extra motion, never an implicit fifth hit or a credit on a plain E.
  const next = 'wait(2504 - f());'
  if (script.split(next).length !== 2) throw Error('第二轮六命起手标记已变更')
  return script.replace(next, 'wait(' + startN5 + ' - f()); anastasya attack[cut=0];\n' + next)
}

export const replayInputs = {
  original: configs.team,
  clock: configs.calibrated,
  cancel: addCancel(configs.team),
  both: addCancel(configs.calibrated),
}

// Withhold the middle round when measuring Odette and the horn. A
// paired ordinary + stellar hit at the same time identifies a dance step.
export function measure() {
  const actions = lines('actions.tsv')
  const water = actions.filter((r) => r[4] === '沃雅妮莎' && r[5] === '战技').map((r) => +r[8])
  const hydro = video.filter((h) => h.id === 'vodyanitsa')
  const horn = water.map((f) => Math.round(hydro.find((h) => h.t * 60 > f + 120)!.t * 60 - f))
  const dances = Object.entries(
    Object.groupBy(
      video.filter((h) => h.id === 'odette'),
      (r) => r.t,
    ),
  )
    .filter(([, hits]) => hits?.length === 2)
    .map(([t]) => +t)
    .sort((a, b) => a - b)
  const groups: number[][] = []
  for (const t of dances) {
    if (!groups.length || t - groups.at(-1)!.at(-1)! > 2.5) groups.push([])
    groups.at(-1)!.push(t)
  }
  const intervals = groups.flatMap((g, i) =>
    i === 1 ? [] : g.slice(1).map((t, j) => ({ j, frames: 60 * (t - g[j]) })),
  )
  // Average across quantised 30ms ticks before rounding to 60Hz. Rounding
  // individual intervals first would introduce cumulative phase drift.
  const dance = [0, 1].map((k) => {
    const delays = intervals.filter((r) => r.j % 2 === k).map((r) => r.frames)
    return Math.round(sum(delays) / delays.length)
  })
  const c6 = [
    [477, 516],
    [1449, 1488],
    [2181, 2220],
  ].map(([a, b]) => span(a, b))
  const period = calibration.period
  const anchor = calibration.changes[0].time
  const holdout = calibration.changes
    .filter((r) => [2, 12].includes(r.cycle))
    .map((r) => ({
      cycle: r.cycle,
      observed: r.frame,
      predicted: frames.reduce((best, h) => {
        const expected = anchor + (r.cycle * period) / 1000
        return Math.abs(h.t - expected) < Math.abs(best.t - expected) ? h : best
      }).frame,
    }))
  return {
    period,
    holdout,
    dance,
    horn,
    c6,
    startN5,
    openingDelay: median([horn[0], horn[2]]),
    hitDelay: median(c6.slice(1)),
    cooldownPairs: [
      [1445, 1685],
      [1448, 1688],
      [1452, 1692],
      [1455, 1695],
    ].map(([a, b]) => span(a, b)),
  }
}
