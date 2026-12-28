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

/** Progress of the whole run in percent. It never moves back when a stage starts counting from zero. */
export function overallPercent(progress: Progress) {
  if (!progress?.total) return 0
  const part = Math.min(1, progress.done / progress.total)
  const i = stages.indexOf(progress.stage)
  const from = i > 0 ? STAGE_ENDS[stages[i - 1]] : 0
  const to = i < 0 ? 100 : STAGE_ENDS[stages[i]]
  return Math.round(from + (to - from) * part)
}

/** The engine names its stages in Chinese only; other labels come from the page and are already translated. */
export function stageLabel(progress: Progress, t: ReturnType<typeof useT>): string {
  if (stages.includes(progress?.stage)) return t(`cmd.stage.${progress.stage as Stage}`)
  return progress?.label || t('cmd.computing')
}

/** One sentence on what that stage does. */
export function stageHint(progress: Progress, t: ReturnType<typeof useT>): string {
  if (stages.includes(progress?.stage)) return t(`cmd.stageHint.${progress.stage as Stage}`)
  return t('cmd.stageHint.other')
}
