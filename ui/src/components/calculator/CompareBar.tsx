import { Pin, PinOff, RotateCcw, Scale, Sparkles, Zap } from 'lucide-react'
import type { CompareSnapshot, ConfigDiffItem } from '@lib/compare.ts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n'
import '@/lib/locales/compare'
import { cn } from '@/lib/utils'
import { fmt } from '@shared/format.ts'
import { formatConfigChange } from './CompareView'

const signedPct = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`

const deltaTone = (v: number) =>
  Math.abs(v) < 0.0005
    ? 'border-border bg-muted text-muted-foreground'
    : v > 0
      ? 'border-[var(--positive)]/35 bg-[var(--positive-soft)] text-[var(--positive)]'
      : 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]'

function PendingChanges({ changes }: { changes: ConfigDiffItem[] }) {
  const t = useT()
  return (
    <div className="flex flex-wrap items-center gap-1">
      {changes.slice(0, 3).map((item) =>
        item.changes.slice(0, 2).map((change, idx) => (
          <span
            key={`${item.charId}-${idx}`}
            className="inline-flex items-center gap-1 rounded border border-[var(--info-border)] bg-[var(--info-soft)] px-1.5 py-0.5 text-[0.6875rem] text-primary"
          >
            <b>{item.charName}</b>
            <span>{formatConfigChange(change, t)}</span>
          </span>
        )),
      )}
    </div>
  )
}

/** The pinned baseline A, how the current team differs from it, and ways to compare the two. */
export function CompareBar({
  baseline,
  changes,
  dualDiff = null,
  running,
  retesting,
  isStale,
  onPin,
  onUnpin,
  onLoad,
  onFixedCompare,
  onUpgrade,
}: {
  baseline: CompareSnapshot | null
  /** Build changes since the baseline. */
  changes: ConfigDiffItem[]
  /** Dual-metric percentages for a fresh result against `baseline`. */
  dualDiff?: { fixedPct: number; bestPct: number; sameAsFixed: boolean } | null
  running: boolean
  retesting: boolean
  isStale: boolean
  /** Null while there is no up-to-date result to pin. */
  onPin: (() => void) | null
  onUnpin: () => void
  /** Null for older baselines, which did not keep their team. */
  onLoad: (() => void) | null
  /** Null unless the baseline's script suits the current team. */
  onFixedCompare: (() => void) | null
  onUpgrade: () => void
}) {
  const t = useT()
  const busy = running || retesting
  const upgrade = (
    <Button size="xs" variant="outline" disabled={busy} onClick={onUpgrade}>
      <Sparkles className="size-3" />
      {t('compare.upgradeBtn')}
    </Button>
  )
  return (
    <div className="lab-compare-wrap">
      <div className="lab-compare-bar">
        {baseline ? (
          <>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
              <Badge variant="secondary" className="shrink-0 gap-1 font-semibold text-primary">
                <Scale className="size-3" />
                {t('compare.baselineLabel')}
              </Badge>
              <strong className="tabular-nums text-sm text-foreground">{fmt(baseline.dps)} DPS</strong>
              {!isStale && dualDiff && (
                <div className="inline-flex flex-wrap items-center gap-1 tabular-nums">
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full border px-2 py-0.5 text-[0.6875rem] font-semibold',
                      deltaTone(dualDiff.fixedPct),
                    )}
                  >
                    {t('compare.barFixedTag', { pct: signedPct(dualDiff.fixedPct) })}
                  </span>
                  {!dualDiff.sameAsFixed && (
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full border px-2 py-0.5 text-[0.6875rem] font-semibold',
                        deltaTone(dualDiff.bestPct),
                      )}
                    >
                      {t('compare.barBestTag', { pct: signedPct(dualDiff.bestPct) })}
                    </span>
                  )}
                </div>
              )}
              <span className="truncate text-muted-foreground max-w-[20rem]" title={baseline.names}>
                {baseline.names}
              </span>
              {changes.length > 0 ? (
                <PendingChanges changes={changes} />
              ) : (
                isStale && <span className="text-[0.6875rem] text-muted-foreground">{t('compare.pendingDiff')}</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {onFixedCompare && (
                <Button
                  size="xs"
                  variant={isStale ? 'default' : 'outline'}
                  disabled={busy}
                  title={t('compare.fixedCompareTitle')}
                  onClick={onFixedCompare}
                >
                  <Zap className="size-3" />
                  {t('compare.fixedCompare')}
                </Button>
              )}
              {upgrade}
              {onLoad && (
                <Button size="xs" variant="ghost" disabled={busy} onClick={onLoad}>
                  <RotateCcw className="size-3" />
                  {t('compare.loadA')}
                </Button>
              )}
              <Button
                size="xs"
                variant="ghost"
                disabled={retesting}
                onClick={onUnpin}
                className="text-muted-foreground hover:text-destructive"
              >
                <PinOff className="size-3" />
                {t('compare.unpinA')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
              <Scale className="size-3.5 shrink-0 text-primary" />
              <span className="truncate">{t('compare.emptyTitle')}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {onPin && (
                <Button size="xs" variant="outline" disabled={busy} onClick={onPin}>
                  <Pin className="size-3" />
                  {t('compare.pinAsA')}
                </Button>
              )}
              {upgrade}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
