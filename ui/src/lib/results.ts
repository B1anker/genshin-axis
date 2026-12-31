import { buildCompareSnapshot } from '@lib/compare.ts'
import type { TeamState } from '@shared/team/settings.ts'
import { conditionsOf } from '@shared/team/state.ts'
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

/** Only a fresh result for a different team or settings can support a verdict. */
export function comparisonPhase(reference: { state?: TeamState } | null, state: TeamState, fresh: boolean) {
  if (!reference) return null
  if (reference.state && JSON.stringify(reference.state) === JSON.stringify(state)) return 'unchanged'
  return fresh ? 'ready' : 'pending'
}

/** Never suggest a DPS gain across different battle conditions or override an explicit A. */
export function canComparePrevious(previous: TeamState | undefined, state: TeamState, pinned: boolean, fresh: boolean) {
  return !!previous && fresh && !pinned && conditionsOf(previous) === conditionsOf(state)
}

/** Explain which result is still on screen without attributing unrelated changes to one character. */
export function staleReason(
  before: TeamState,
  after: TeamState,
  name: (id: string) => string,
  t: (key: string, vars?: Record<string, string | number>) => string,
) {
  const changed = before.team.flatMap((member, i) =>
    JSON.stringify(member) === JSON.stringify(after.team[i]) ? [] : [i],
  )
  if (changed.length === 1) {
    const old = before.team[changed[0]]
    const next = after.team[changed[0]]
    if (old.id !== next.id) return t('cmd.staleSwap', { before: name(old.id), after: name(next.id) })
    if (old.cons !== next.cons) return t('cmd.staleCons', { name: name(old.id), cons: old.cons })
    return t('cmd.staleBuild', { name: name(old.id) })
  }
  return t(changed.length ? 'cmd.staleTeam' : 'cmd.staleSettings')
}

/** Imported empty artifact slots are zero-filled. Check the actual build so edits and undo stay accurate. */
export function emptyArtifactSlots(team: TeamState['team']) {
  return team.reduce(
    (sum, member) =>
      sum + member.pieces.filter((piece) => piece.value === 0 && piece.subs.every(([, value]) => value === 0)).length,
    0,
  )
}

/** The overview displays the final retest, which can use more trials than the search. */
export function fixedUpgradeInput(state: TeamState, result: any) {
  const firstSeed = result.optimization?.evalSeed ?? result.optimization?.firstSeed
  return {
    ...state,
    iterations: result.best.iterations ?? state.iterations,
    ...(firstSeed != null ? { firstSeed } : {}),
  }
}
