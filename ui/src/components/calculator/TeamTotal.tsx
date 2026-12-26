import { useMemo } from 'react'
import { ElementProgress } from '@/components/common/Ornaments'
import type { Simulation } from '@/hooks/useSimulation'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { fmt } from '@shared/format.ts'
import { DpsAreaChart, dominantDamageElement } from './ReportView'

function DpsDiff({ diff }: { diff: number }) {
  const same = Math.abs(diff) < 0.0005
  return (
    <em
      className={cn(
        'lab-dps-diff',
        same ? 'text-muted-foreground' : diff < 0 ? 'text-[var(--danger)]' : 'text-[var(--positive)]',
      )}
    >
      {diff > 0.0005 ? '+' : ''}
      {(diff * 100).toFixed(1)}%
    </em>
  )
}

/** Last row of the sheet: the team's DPS over time, or how far the search has got. */
export function TeamTotal({
  simulation,
  team,
  iterations,
  duration,
  baselineDps,
  onReport,
}: {
  simulation: Simulation
  /** Characters now in the team. */
  team: string[]
  iterations: number
  duration: number
  /** DPS of the pinned baseline. */
  baselineDps?: number
  onReport: () => void
}) {
  const t = useT()
  const { result, members, status, progress, isStale } = simulation
  const element = useMemo(() => (result ? dominantDamageElement(result.best, members) : ''), [result, members])
  if (status === 'running') {
    const label = progress?.label || t('cmd.computing')
    const percent = progress?.total ? Math.min(100, Math.round((100 * progress.done) / progress.total)) : 0
    return (
      <div className="lab-total lab-running" title={t('cmd.progressHint', { iterations, duration })}>
        <span className="lab-total-label" role="status">
          {label}
          {progress?.total > 0 && ` ${progress.done}/${progress.total}`}
        </span>
        <ElementProgress percent={percent} label={label} />
        <span className="lab-total-dps">
          {progress?.bestDps != null && <small>{t('cmd.bestSoFar')}</small>}
          <strong>{progress?.bestDps != null ? fmt(progress.bestDps) : '—'}</strong>
        </span>
      </div>
    )
  }
  // The total of an entirely different team says nothing about this one.
  if (!result || !members.some((c) => team.includes(c.id)))
    return <p className="lab-total lab-total-empty">{t('sheet.empty')}</p>
  return (
    <div className="lab-total">
      <span className="lab-total-label">
        {isStale ? t('cmd.lastDps') : t('cmd.avgDps')}
        {baselineDps > 0 && <DpsDiff diff={result.best.dps / baselineDps - 1} />}
      </span>
      <DpsAreaChart best={result.best} element={element} compact />
      <button type="button" className="lab-total-dps" title={t('cmd.viewContrib')} onClick={onReport}>
        <strong>{fmt(result.best.dps)}</strong>
      </button>
    </div>
  )
}
