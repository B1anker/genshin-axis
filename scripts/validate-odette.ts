import { verifiedRust } from './rust-build.ts'
import { traceVideo } from './validate-video.ts'
import { recordings, seed } from './validation/danica-triggers.ts'
import type { Observer } from './validation/probe.ts'

export function firstDanceSteps(binary: Observer = verifiedRust().path) {
  return recordings()
    .filter((c) => c.id === 'old' || c.id === 'new')
    .map((c) => {
      const { logs } = traceVideo({ config: c.config, duration: c.duration, seed }, binary)
      const hits = logs.filter((e: any) => e.event === 'calc')
      const summons = hits.filter((e: any) => e.msg === 'Adagio: Phantom Night Dancers')
      const rounds = summons.map((s: any) => {
        const steps = hits.filter(
          (e: any) =>
            e.char_index === s.char_index &&
            e.frame > s.frame &&
            e.frame <= s.frame + 248 &&
            e.msg.endsWith('Dance Move (Stellar-Conduct)'),
        )
        return steps.map((e: any) => ({
          step: e.msg.split('"')[1],
          frame: e.frame,
          afterSummon: e.frame - s.frame,
          stacks: Math.round((e.logs.reaction_mods['odette-a1-buff'] ?? 0) / 0.15),
        }))
      })
      return { id: c.id, rounds }
    })
}
