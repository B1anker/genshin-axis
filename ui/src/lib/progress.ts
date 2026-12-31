import type { Simulation } from '@/hooks/useSimulation'
import type { useT } from '@/lib/i18n'

/** Where each search stage ends on the whole bar, by its usual share of the time. Some stages do not run every time. */
const STAGE_ENDS = {
  initial: 24,
  refine: 34,
  observe: 38,
  timing: 60,
  adaptive: 78,
  policy: 84,
  combine: 88,
  retest: 98,
  sample: 100,
}
type Stage = keyof typeof STAGE_ENDS
const stages = Object.keys(STAGE_ENDS) as Stage[]

type Progress = Simulation['progress']
type T = ReturnType<typeof useT>

/** "start" and fixed-script "evaluate" use 0/1 as a placeholder, not a measured trial count. */
export function hasStageCount(progress: Progress) {
  return (
    stages.includes(progress?.stage) &&
    Number.isFinite(progress.total) &&
    progress.total > 0 &&
    Number.isFinite(progress.done) &&
    progress.done >= 0
  )
}

/** Progress of the whole run in percent. It never moves back when a stage starts counting from zero. */
export function overallPercent(progress: Progress) {
  const i = stages.indexOf(progress?.stage)
  if (i < 0) return 0
  const from = i > 0 ? STAGE_ENDS[stages[i - 1]] : 0
  if (!hasStageCount(progress)) return from
  const part = Math.min(1, progress.done / progress.total)
  return Math.round(from + (STAGE_ENDS[stages[i]] - from) * part)
}

export function stageCount(progress: Progress, t: T): string {
  if (!hasStageCount(progress)) return ''
  const key = {
    observe: 'cmd.checkedCount',
    retest: 'cmd.retestedCount',
    sample: 'cmd.replayCount',
  }[progress.stage]
  return t(key ?? 'cmd.triedCount', { done: Math.min(progress.done, progress.total), total: progress.total })
}

export function progressHeading(progress: Progress, t: T, example: boolean, comparing: boolean): string {
  switch (progress?.stage) {
    case 'evaluate':
      return t('cmd.runningFixed')
    case 'retest':
      return t('cmd.runningRetest')
    case 'sample':
      return t('cmd.runningReplay')
    default:
      return t(comparing ? 'cmd.runningB' : example ? 'cmd.runningExample' : 'cmd.runningTeam')
  }
}

/** The engine names its stages in Chinese only; other labels come from the page and are already translated. */
export function stageLabel(progress: Progress, t: T): string {
  if (stages.includes(progress?.stage)) return t(`cmd.stage.${progress.stage as Stage}`)
  return progress?.label || t('cmd.computing')
}

/** One sentence on what that stage does. */
export function stageHint(progress: Progress, t: T): string {
  if (progress?.stage === 'evaluate') return t('cmd.fixedHint')
  if (stages.includes(progress?.stage)) return t(`cmd.stageHint.${progress.stage as Stage}`)
  return t('cmd.stageHint.other')
}
