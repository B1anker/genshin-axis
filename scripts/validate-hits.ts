import { axisExecutable } from '../lib/node/axis.ts'
import { observeVideo, traceVideo } from './validate-video.ts'
import { recorded } from './validation/recorded.ts'
import { cases as ice } from './validation/ice.ts'
import { cases as danica } from './validation/danica.ts'
import { cases as swirl } from './validation/swirl.ts'
import { readRun } from './validation/hit-replay.ts'

export function controls() {
  const binary = axisExecutable()
  const clips = [...ice, ...danica, ...swirl].map((c) => {
    const result = observeVideo({ seed: 730003, ...c }, binary)
    const matched = result.hits.filter((h: any) => h.status === 'matched')
    const wape =
      (100 * matched.reduce((n: number, h: any) => n + Math.abs(h.compared - h.damage), 0)) /
      matched.reduce((n: number, h: any) => n + h.damage, 0)
    return {
      id: c.id,
      dps: result.dps,
      matched: matched.length,
      wape,
      actions: result.actions.length,
      frames: result.hits.map((h: any) => h.frame ?? null),
    }
  })
  const live = readRun(traceVideo(recorded, binary))
  return { clips, recorded: { dps: live.dps, count: live.hits.length } }
}
