// Timing evidence is independent of the damage amounts. The observer is
// private: the clip's animation cadence must not affect other rotations.
import { readFileSync, writeFileSync } from 'node:fs'
import { outputDir } from './validation/output.ts'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  configs,
  calibration,
  withPreviousObserver,
  observations,
  runSample,
  align,
  batch,
} from './validate-recording.ts'
import { axisExecutable } from '../lib/node/axis.ts'
import { traceVideo } from './validate-video.ts'
import { critExpectation } from './validate-cross.ts'

const dir = new URL('../examples/validation/recording/', import.meta.url)
const lines = (file) =>
  readFileSync(new URL(file, dir), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'))
const frames = lines('frames.tsv').map(([f, pts, t]) => ({ frame: +f, pts: +pts, t: +t }))
const video = observations()
const round = (x) => Number(x.toFixed(4))
const sum = (xs) => xs.reduce((s, x) => s + x, 0)
const median = (xs) => {
  const a = xs.slice().sort((x, y) => x - y)
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2
}
const span = (start, end) => Math.round((frames[end].pts - frames[start].pts) * 60)
const keyTimes = [10.68, 43.08, 49.53, 49.92, 50.19, 50.67, 51.12, 51.39, 51.51, 52.56, 67.5]
const startN5 = Math.round(frames[1440].t * 60)
function addCancel(script) {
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
  const horn = water.map((f) => Math.round(hydro.find((h) => h.t * 60 > f + 120).t * 60 - f))
  const dances = Object.entries(
    Object.groupBy(
      video.filter((h) => h.id === 'odette'),
      (r) => r.t,
    ),
  )
    .filter(([, hits]) => hits.length === 2)
    .map(([t]) => +t)
    .sort((a, b) => a - b)
  const groups = []
  for (const t of dances) {
    if (!groups.length || t - groups.at(-1).at(-1) > 2.5) groups.push([])
    groups.at(-1).push(t)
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

export function measuredProfile({ dance, openingDelay, hitDelay }, early = 0) {
  return { dance, firstHorn: openingDelay, c6Delay: hitDelay, advance: early }
}

function inspect(binary, script) {
  const { hits, events } = runSample(1, binary, script)
  const { logs } = traceVideo({ config: script, duration: 73.29, seed: 1 }, binary)
  const selected = align(video, hits, undefined, (v, h) => ({ t: v?.t, simT: h?.frame / 60, v, h })).filter(
    (r) => r.v?.id === 'anastasya' && keyTimes.includes(r.t),
  )
  const effects = (key) => logs.filter((l) => l.logs.key === key && Number.isFinite(l.logs.expiry))
  const changes = effects('anastasya-a1-sealed').filter((l) => l.frame < 3200)
  const c2 = effects('anastasya-c2-honor').filter((l) => l.frame < 3100)
  const read = selected.map(({ v, h }) => {
    if (!h) throw Error('关键命中未配对 ' + v.t)
    const calc = h.calc
    return {
      t: v.t,
      ordinal: v.ordinal,
      videoFrame: v.videoFrame,
      observed: v.observed,
      frame: h.frame,
      layers: calc.polestar_stacks ?? null,
      atk: round(calc.total_scaling),
      em: calc.em,
      cd: round(calc.cd),
      talent: calc.talent,
      coefficient: calc.reaction_coefficient ?? null,
      res: calc.res_mod,
      crit: h.crit,
      raw: round(h.damage),
      normal: round(calc.pre_crit_dmg),
      critical: round(calc.pre_crit_dmg * (1 + calc.cd)),
    }
  })
  return {
    read,
    unseal: events.unseal,
    tailEnd: changes[0].logs.expiry,
    c2End: c2.at(-1).logs.expiry,
    pulses: events.pulses,
    weapon: effects('maelstrom-bonus')
      .filter((l) => l.frame > 2550 && l.frame < 3100)
      .map((l) => [l.frame, l.logs.expiry]),
    aura: events.aura.filter((r) => r.frame > 2800 && r.frame < 3010),
    meter: logs
      .filter((l) => l.msg.startsWith('unseal points') && l.frame < 2700)
      .map((l) => [l.frame, l.logs.amt, Number(l.msg.match(/\(([\d.]+)\)/)[1])]),
    cancelStart:
      events.actions.find(([f, id, action]) => f >= startN5 && f < 2504 && id === 2 && action === 'attack')?.[0] ??
      null,
    expectedSeed1: round(sum(Object.values(critExpectation(hits))) / 73.29),
  }
}

export function replayWindows(iterations = 160) {
  const timing = measure()
  const normal = axisExecutable()
  const controls = Object.fromEntries(
    Object.entries(replayInputs).map(([key, script]) => [key, inspect(normal, script)]),
  )
  const before = JSON.parse(readFileSync(new URL('../public/recording.json', import.meta.url), 'utf8'))
  const marks = new Map(before.rows.filter((r) => r.ordinal).map((r) => [r.ordinal, r.before.crit]))
  const trials = withPreviousObserver(
    (bin) =>
      [replayInputs.clock, replayInputs.both].map((script) => {
        // Estimate the RNG contribution along each actual trajectory. Keep
        // energy failures, crit-dependent procs and all contact times intact.
        const expected = []
        const res = batch(iterations, bin, script, marks, ({ hits }) => {
          expected.push(sum(Object.values(critExpectation(hits))) / before.duration)
        })
        const { samples, mean, critical, completeCount, matchedDps, p10, p90 } = res
        const common = res.rows.filter(
          (r) =>
            r.status === 'matched' &&
            before.rows.some(
              (h) => r.ordinal === h.ordinal && h.status === 'matched' && h.before?.status === 'matched',
            ),
        )
        const wape = round(
          (100 * sum(common.map((h) => Math.abs(h.observed - h.compared)))) / sum(common.map((h) => h.observed)),
        )
        const blocked = samples
          .filter((s) => s.bursts !== 'danica/anastasya/anastasya')
          .map(({ seed, bursts }) => {
            const { decisions } = traceVideo({ config: script, duration: 73.29, seed }, bin)
            return { seed, bursts, attempts: decisions.filter((d) => !d.ready && !d.cast) }
          })
        const result = {
          ...inspect(bin, script),
          blocked,
          actions: [...script.matchAll(/wait\((\d+) - f/g)].map((m) => +m[1]),
          samples: samples.map((s, i) => ({ ...s, expected: round(expected[i]) })),
          expectedMean: round(sum(expected) / iterations),
          mean,
          critical,
          completeCount,
          matchedDps,
          p10,
          p90,
          wape,
          count: common.length,
          inferred: res.rows.filter((h) => h.status === 'matched' && h.crit != null).length,
          extra: res.rows.filter((h) => h.status === 'extra').map((h) => h.frame),
          missing: res.rows.filter((h) => h.status === 'missing').map((h) => h.t),
        }
        console.log(result.actions.length, mean, wape, critical.count, completeCount)
        return result
      }),
    {},
    measuredProfile(timing),
  )
  // Check two video frames of sensitivity separately, without replacing any trial.
  const early = withPreviousObserver((bin) => inspect(bin, replayInputs.both), {}, measuredProfile(timing, 4))
  return { timing, controls, fixed: trials[0], motion: trials[1], early }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = join(outputDir(), 'recording-timing.json')
  writeFileSync(target, JSON.stringify(replayWindows()) + '\n')
}
