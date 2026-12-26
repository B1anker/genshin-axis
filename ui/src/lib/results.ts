import { buildCompareSnapshot } from '@lib/compare.ts'
import { getLocale, translate } from './i18n/core'

// Planner changes can invalidate a cached winner even with the same Axis build.
export const simulationVersion = 5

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

/** The part of a result worth keeping to compare others against, named after its driver and party unless labelled. */
export function makeBaselineSnapshot(
  result,
  members,
  partyLabel,
  conditionsKey,
  findChar,
  extra: {
    team?: any[]
    db?: any
    state?: any
    label?: string
    verified?: boolean
    fixedScript?: boolean
    source?: 'best' | 'fixed'
  } = {},
) {
  const source = extra.source === 'fixed' && result.fixed ? result.fixed : result.best
  const { driver } = source
  const label =
    extra.label ??
    translate(getLocale(), 'baseline.name', { driver: findChar(driver)?.name ?? driver, party: partyLabel })
  return buildCompareSnapshot(result, members, partyLabel, conditionsKey, findChar, { ...extra, label })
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
