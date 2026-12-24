import { getLocale, translate } from './i18n/core'

// Planner changes can invalidate a cached winner even with the same Axis build.
export const simulationVersion = 4

/** Whether a result kept for this browser tab still answers the current team. */
export function isLastSimCompatible(cached: any, expectedStateKey: string, expectedBuildId = '') {
  if (!cached || cached.version !== simulationVersion || cached.stateKey !== expectedStateKey || !cached.result) {
    return false
  }
  return (
    !!expectedBuildId &&
    cached.result.buildId === expectedBuildId &&
    (cached.buildId ?? expectedBuildId) === expectedBuildId &&
    (cached.engineId ?? 'axis') === 'axis' &&
    cached.result.engineId === 'axis'
  )
}

/** The part of a result worth keeping to compare later ones against. */
export function makeBaselineSnapshot(result, members, partyLabel, conditionsKey, findChar) {
  const b = result.best
  return {
    names: translate(getLocale(), 'baseline.name', {
      driver: findChar(b.driver)?.name ?? b.driver,
      party: partyLabel,
    }),
    dps: b.dps,
    total: b.total,
    q1: b.q1,
    q3: b.q3,
    duration: b.duration,
    bucketFrames: b.bucketFrames,
    damage: b.damage,
    characters: b.characters.map((c, idx) => ({
      id: c.id,
      name: members[idx]?.name ?? c.id,
      dps: c.dps,
      field: c.field,
      burst: c.actions?.burst ?? 0,
      reactions: c.reactions,
    })),
    conditions: conditionsKey,
    engine: result.engine,
    engineId: result.engineId,
    buildId: result.buildId,
  }
}

export function hasBaselineEngineMismatch(baseline: any, result: any): boolean {
  if (!baseline || !result) return false
  if (baseline.engineId && result.engineId) {
    if (baseline.engineId !== result.engineId) return true
    if (baseline.buildId && result.buildId && baseline.buildId !== result.buildId) return true
    return false
  }
  return Boolean(baseline.engine && baseline.engine !== result.engine)
}
