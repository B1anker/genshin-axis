import { Loader2 } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import type { Simulation } from '@/hooks/useSimulation'
import { useLocale, useT } from '@/lib/i18n'
import { hasBaselineEngineMismatch } from '@/lib/results'
import { fmt } from '@shared/format.ts'

/** Caveats to read a finished result with. */
function useResultNotices(result: any, baseline: any, conditionsKey: string, findChar: (id: string) => any) {
  const [locale] = useLocale()
  const t = useT()
  if (!result) return []
  const msgs = []
  if (result.failed.length) {
    msgs.push(
      t('notice.failedCandidates', {
        count: result.failed.length,
        details: result.failed
          .map((x) => `${findChar(x.driver)?.name ?? x.driver} · ${x.title} ${x.error}`)
          .join(' / '),
      }),
    )
  }
  if (result.best.incomplete.length) {
    msgs.push(
      t('notice.incompleteChars', {
        names: result.best.incomplete.map((id) => findChar(id)?.name || id).join(locale === 'en' ? ', ' : '、'),
      }),
    )
  }
  if (baseline && baseline.conditions && baseline.conditions !== conditionsKey) {
    msgs.push(t('notice.diffConditions'))
  }
  if (hasBaselineEngineMismatch(baseline, result)) {
    const baseLabel = baseline.engine || baseline.engineId || t('notice.legacyEngine')
    msgs.push(t('notice.engineMismatch', { base: baseLabel, current: result.engine }))
  }
  return msgs
}

/** Keep the progress next to the action that started this run. */
export function SimulationProgress({
  progress,
  iterations,
  duration,
}: {
  progress: Simulation['progress']
  iterations: number
  duration: number
}) {
  const t = useT()
  const percent = progress?.total ? Math.min(100, Math.round((100 * progress.done) / progress.total)) : 0
  return (
    <div className="lab-progress space-y-2.5" role="status">
      <div className="flex flex-wrap items-center gap-2.5 text-sm font-medium text-primary">
        <Loader2 className="size-4 animate-spin shrink-0" />
        <span>{progress?.label || t('cmd.computing')}</span>
        {progress?.total > 0 && (
          <span className="text-xs text-muted-foreground">
            ({progress.done} / {progress.total})
          </span>
        )}
        {progress?.bestDps != null && (
          <Badge className="ml-auto">{t('cmd.bestSoFar', { dps: fmt(progress.bestDps) })}</Badge>
        )}
        {progress?.elapsedMs != null && (
          <span className="text-xs text-muted-foreground">{(progress.elapsedMs / 1000).toFixed(1)}s</span>
        )}
      </div>
      <div
        role="progressbar"
        aria-label={progress?.label || t('cmd.computing')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary transition-all duration-200"
          style={{ width: `${Math.max(5, percent)}%` }}
        />
      </div>
      <div className="text-xs text-muted-foreground">
        {t('cmd.progressHint', { iterations: iterations, duration: duration })}
      </div>
    </div>
  )
}

/** Live progress, errors and notes about the result below. */
export function SimulationStatus({
  simulation,
  storageNotice,
  showProgress = true,
  baseline,
  conditionsKey,
  iterations,
  duration,
  findChar,
}: {
  simulation: Simulation
  storageNotice: string
  showProgress?: boolean
  baseline: any
  conditionsKey: string
  iterations: number
  duration: number
  findChar: (id: string) => any
}) {
  const t = useT()
  const { status, progress, error, result, isStale } = simulation
  const settled = status === 'idle' && !isStale ? result : null
  const notices = useResultNotices(settled, baseline, conditionsKey, findChar)
  return (
    <div className="lab-notices space-y-3">
      {storageNotice && <Alert variant="destructive">{storageNotice}</Alert>}
      {showProgress && status === 'running' && (
        <Card className="mb-4 px-5 py-4 space-y-2.5 border-primary/35">
          <SimulationProgress progress={progress} iterations={iterations} duration={duration} />
        </Card>
      )}

      {status === 'error' && (
        <Alert variant="destructive" className="mb-4">
          {t('cmd.simError', { error: error })}
        </Alert>
      )}

      {notices.length > 0 && (
        <Alert variant="warning" className="mb-4">
          {notices.join(' ')}
        </Alert>
      )}
    </div>
  )
}
