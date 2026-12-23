// Regenerate the source-clip audit. No changes to builds or user rotations.
import { writeFileSync } from 'node:fs'
import { outputDir } from './validation/output.ts'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { axisExecutable } from '../lib/axis.ts'
import { observeVideo, traceVideo } from './validate-video.ts'
import { recorded } from './validation/recorded.ts'
import { cases as ice } from './validation/ice.ts'
import { cases as danica } from './validation/danica.ts'
import { cases as swirl } from './validation/swirl.ts'
import { replay, prior, readRun } from './validation/hit-replay.ts'
import type { Observer } from './validation/probe.ts'
import { hitReport } from './validation/hit-report.ts'

export const variants = {
  now: {},
  prior,
  contacts: { contacts: false },
  guard: { guard: false },
  dance: { dance: false },
  coord: { coord: false },
  snapshot: { snapshot: false },
}
export function controls(binary: Observer = axisExecutable()) {
  const clips = [...ice, ...danica, ...swirl].map((c) => {
    const result = observeVideo({ seed: 730003, ...c }, binary)
    const matched = result.hits.filter((h) => h.status === 'matched')
    const wape =
      (100 * matched.reduce((n, h) => n + Math.abs(h.compared - h.damage), 0)) /
      matched.reduce((n, h) => n + h.damage, 0)
    return {
      id: c.id,
      dps: result.dps,
      matched: matched.length,
      wape,
      actions: result.actions.length,
      frames: result.hits.map((h) => h.frame ?? null),
    }
  })
  const live = readRun(traceVideo(recorded, binary))
  return { clips, recorded: { dps: live.dps, count: live.hits.length } }
}
export function generate() {
  const production = controls()
  const runs: Record<string, any> = {}
  for (const [name, options] of Object.entries(variants)) {
    const result = replay(options)
    // Reject changed cast counts rather than aligning different rotations.
    const casts = result.trace.decisions.filter((d) => d.cast)
    if (![0, 1, 3].every((i) => casts.filter((d) => d.index === i).length === 6))
      throw Error('本次复跑没有重现原片的 18 次 Q，请核对充能或动作锁 ' + name)
    runs[name] = result
    console.log(name, result.hits.length, 'hits', result.dps.toFixed(2), 'DPS')
  }
  return hitReport({ ...runs, raw: runs.now.raw }, production)
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = generate()
  const target = join(outputDir(), 'audit.json')
  writeFileSync(target, JSON.stringify(report) + '\n')
  console.log(
    '匹配',
    report.matchedCount,
    '共同命中',
    report.comparedCount,
    '逐击绝对误差',
    report.beforeWape.toFixed(2),
    '→',
    report.wape.toFixed(2),
    '%',
  )
}
