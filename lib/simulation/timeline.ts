import { recoveryLog } from '../adaptive.ts'
import { annotateHits } from '../aura.ts'
import { effectWindows, sealMeter } from '../effects.ts'
import { energyReport } from '../energy.ts'
import { appliedEffects } from '../hit-effects.ts'
import { parseSample } from '../sample.ts'

/**
 * Turn one raw replay into the sample the UI and the optimizer read.
 * Only the winner needs `details`: its hits carry the full formula sources.
 */
export function readTimeline(raw, team, details) {
  const logs = raw.logs
  const sample: any = parseSample(
    {
      seed: raw.seed,
      logs,
      enemies: raw.replay?.enemies,
      target_details: raw.target_details,
      character_details: raw.character_details,
    },
    details ? team : undefined,
  )
  // Reuse the matched damage rows without building the UI's per-hit formula trees.
  annotateHits(
    sample.hits,
    raw.replay,
    details
      ? undefined
      : (hit, logs) => {
          hit.applied = appliedEffects(logs, hit, team)
        },
  )
  sample.version = raw.version
  sample.dps = raw.dps
  sample.totalDamage = raw.total_damage
  sample.energy = energyReport(raw.replay, team, sample.actions)
  sample.recovery = recoveryLog(raw.logs, team)
  return sample
}

/** The winning replay plus everything the timeline draws around it. */
export function readWinningTimeline(raw, team, duration: number) {
  const sample = readTimeline(raw, team, true)
  const { logs, statMods, decisions: _decisions, ...trace } = raw.replay
  sample.trace = trace
  const archon = team.findIndex((c) => c.id === 'anastasya')
  if (archon >= 0) trace.seal = sealMeter(logs ?? raw.logs, archon)
  sample.effects.push(
    ...effectWindows({ ...raw, active: trace.active, logs: logs ?? raw.logs, statMods }, team, duration * 60),
  )
  sample.effects.sort((a, b) => a.start - b.start)
  return sample
}
