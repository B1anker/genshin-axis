import { Loader2 } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { useCountUp } from '@/hooks/useCountUp'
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

/** The leading DPS runs up to each new best and flashes. Screen readers only get the final number. */
function BestSoFar({ dps }: { dps: number }) {
  const t = useT()
  const shown = useCountUp(dps, 500)
  return (
    <Badge className="lab-best ml-auto tabular-nums">
      <i key={dps} aria-hidden="true" />
      <span aria-hidden="true">{t('cmd.bestSoFar', { dps: fmt(shown) })}</span>
      <span className="sr-only">{t('cmd.bestSoFar', { dps: fmt(dps) })}</span>
    </Badge>
  )
}

/** Live progress, errors and notes about the result below. */
export function SimulationStatus({
  simulation,
  storageNotice,
  baseline,
  conditionsKey,
  iterations,
  duration,
  findChar,
}: {
  simulation: Simulation
  storageNotice: string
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
  const percent = progress?.total ? Math.min(100, Math.round((100 * progress.done) / progress.total)) : 0
  return (
    <div role="status" aria-live="polite" className="lab-notices space-y-3">
      {storageNotice && <Alert variant="destructive">{storageNotice}</Alert>}
      {status === 'running' && (
        <Card className="lab-progress mb-4 px-5 py-4 space-y-2.5 border-primary/35">
          <div className="flex flex-wrap items-center gap-2.5 text-sm font-medium text-primary">
            <Loader2 className="size-4 animate-spin shrink-0" />
            <span key={progress?.stage} className="lab-progress-stage">
              {progress?.label || t('cmd.computing')}
            </span>
            {progress?.total > 0 && (
              <span className="text-xs text-muted-foreground tabular-nums">
                ({progress.done} / {progress.total})
              </span>
            )}
            {progress?.bestDps != null && <BestSoFar dps={progress.bestDps} />}
            {progress?.elapsedMs != null && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {(progress.elapsedMs / 1000).toFixed(1)}s
              </span>
            )}
          </div>
          <div
            role="progressbar"
            aria-label={progress?.label || t('cmd.computing')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-1.5 w-full rounded-full bg-muted"
          >
            {/* Each stage counts from zero, so it gets a new bar instead of sliding the last one back. */}
            <div key={progress?.stage} className="lab-progress-fill" style={{ width: `${Math.max(5, percent)}%` }} />
          </div>
          <div className="text-xs text-muted-foreground">
            {t('cmd.progressHint', { iterations: iterations, duration: duration })}
          </div>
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
