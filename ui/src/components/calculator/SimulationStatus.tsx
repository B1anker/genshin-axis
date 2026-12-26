import { Alert } from '@/components/ui/alert'
import type { Simulation } from '@/hooks/useSimulation'
import { useLocale, useT } from '@/lib/i18n'
import { hasBaselineEngineMismatch } from '@/lib/results'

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

/** Errors and notes about the result below. */
export function SimulationStatus({
  simulation,
  storageNotice,
  baseline,
  conditionsKey,
  findChar,
}: {
  simulation: Simulation
  storageNotice: string
  baseline: any
  conditionsKey: string
  findChar: (id: string) => any
}) {
  const t = useT()
  const { status, error, result, isStale } = simulation
  const settled = status === 'idle' && !isStale ? result : null
  const notices = useResultNotices(settled, baseline, conditionsKey, findChar)
  return (
    <div role="status" aria-live="polite" className="lab-notices space-y-3">
      {storageNotice && <Alert variant="destructive">{storageNotice}</Alert>}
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
