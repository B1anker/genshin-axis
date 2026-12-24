import React from 'react'
import { X } from 'lucide-react'
import { compactName } from '@/components/common/GenshinMedia'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { HintTooltip } from './HintTooltip'
import { typeKeys } from './tones'
import '@/lib/locales/analysis'

export type LensMode = 'buff' | 'energy' | 'aura'
export type CabinMode = 'collapsed' | 'compact' | 'expanded'
export type SortMode = 'char' | 'time' | 'uptime'

/** Chooses what the rows below the lanes show, and how much room they get. */
export function LensBar({
  available,
  activeLens,
  isHitView,
  mode,
  owner,
  activeLabels,
  enemyAura,
  kind,
  counts,
  sortMode,
  alwaysRows,
  hasHit,
  matchCount,
  visibleMatches,
  pinnedInScope,
  rowCount,
  inViewCount,
  onLens,
  onHitView,
  onKind,
  onSort,
  onMode,
  onClearOwner,
}: {
  available: boolean
  activeLens: LensMode
  isHitView: boolean
  mode: CabinMode
  /** Name of the character the rows are filtered to. */
  owner?: string
  /** Labels of what is active now, shown while the rows are folded. */
  activeLabels: string[]
  enemyAura: string
  kind: string
  counts: Record<string, number>
  sortMode: SortMode
  alwaysRows: React.ReactNode
  hasHit: boolean
  matchCount: number
  /** Matching rows that are on screen. */
  visibleMatches: number
  pinnedInScope: number
  rowCount: number
  inViewCount: number
  onLens: (lens: LensMode) => void
  onHitView: (on: boolean) => void
  onKind: (kind: string) => void
  onSort: (mode: SortMode) => void
  onMode: (mode: CabinMode) => void
  onClearOwner: () => void
}) {
  const t = useT()
  const isLedgerLens = activeLens !== 'buff'
  const kinds = (['all', ...typeKeys] as const)
    .filter((k) => k === 'all' || k === kind || counts[k])
    .map((k) => [k, t(`timeline.type.${k}`)] as const)
  return (
    <div className="fx-tabs flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-border bg-muted/45 px-2.5 py-1 text-xs">
      {/* Level 1: Diagnostic Lens */}
      <div
        role="group"
        aria-label={t('timeline.lens.aria')}
        className="inline-flex shrink-0 items-center rounded-lg border border-border/80 bg-background/80 p-0.5"
      >
        {[
          ['buff', t('timeline.lens.buff')] as [LensMode, string],
          ...(available
            ? ([
                ['energy', t('timeline.lens.energy')],
                ['aura', t('timeline.lens.aura')],
              ] as [LensMode, string][])
            : []),
        ].map(([k, label]) => {
          const active = activeLens === k
          return (
            <button
              key={k}
              type="button"
              aria-pressed={active}
              onClick={() => onLens(k)}
              className={cn(
                'cursor-pointer rounded-md px-2 py-0.5 text-[0.71875rem] transition-colors',
                active
                  ? 'bg-accent font-semibold text-accent-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          )
        })}
      </div>

      {owner && (
        <button
          type="button"
          aria-label={t('timeline.charFilter.clearAria', { name: owner })}
          onClick={onClearOwner}
          className="inline-flex shrink-0 items-center gap-0.5 rounded bg-accent px-1.5 py-0.5 text-[0.6875rem] font-medium text-accent-foreground hover:brightness-95"
        >
          {compactName(owner)}
          <X className="size-3" />
        </button>
      )}
      {mode === 'collapsed' ? (
        <button
          type="button"
          onClick={() => onMode('compact')}
          className="flex min-w-0 flex-1 items-center gap-2 truncate text-left text-[0.71875rem] text-muted-foreground hover:text-foreground"
        >
          <span className="shrink-0 font-medium text-foreground">
            {t('timeline.collapsed.dynamicCount', { count: activeLabels.length })}
          </span>
          {activeLabels.slice(0, 3).map((label, idx) => (
            <span
              key={idx}
              className="hidden truncate rounded bg-card px-1.5 py-0.5 text-[0.6875rem] text-foreground/85 ring-1 ring-border sm:inline-block"
            >
              {label}
            </span>
          ))}
          {enemyAura && enemyAura !== '无' && (
            <span className="hidden shrink-0 rounded bg-accent px-1.5 py-0.5 text-[0.6875rem] font-medium text-accent-foreground md:inline-block">
              {t('timeline.collapsed.aura', { aura: enemyAura })}
            </span>
          )}
        </button>
      ) : (
        <>
          {/* Level 2: Buff Sub-Filters */}
          {activeLens === 'buff' && (
            <div className="flex flex-wrap items-center gap-1">
              <div
                role="group"
                aria-label={t('timeline.buffScope.aria')}
                className="inline-flex items-center rounded-lg border border-border/80 bg-background/80 p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={!isHitView}
                  onClick={() => onHitView(false)}
                  className={cn(
                    'rounded-md px-2 py-0.5 text-[0.71875rem]',
                    !isHitView
                      ? 'bg-accent font-semibold text-accent-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t('timeline.buffScope.overview')}
                </button>
                <HintTooltip content={t('timeline.buffScope.thisHitTip')}>
                  <button
                    type="button"
                    aria-pressed={isHitView}
                    onClick={() => onHitView(true)}
                    className={cn(
                      'rounded-md px-2 py-0.5 text-[0.71875rem] tabular-nums',
                      isHitView
                        ? 'bg-[var(--warning-soft)] font-semibold text-[var(--warning)]'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t('timeline.buffScope.thisHitCount', { count: matchCount })}
                    {!isHitView && matchCount > visibleMatches && (
                      <span className="text-[var(--warning)]">
                        {t('timeline.buffScope.visibleCount', { count: visibleMatches })}
                      </span>
                    )}
                  </button>
                </HintTooltip>
              </div>
              <div role="group" aria-label={t('timeline.buffKind.aria')} className="inline-flex flex-wrap items-center">
                {kinds.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={kind === k}
                    aria-label={label + ' ' + (counts[k] ?? 0)}
                    onClick={() => onKind(k)}
                    className={cn(
                      'cursor-pointer rounded-md px-2 py-0.5 text-[0.71875rem] transition-colors',
                      kind === k
                        ? 'bg-accent font-semibold text-accent-foreground'
                        : 'text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground',
                    )}
                  >
                    {label}
                    <span className="ml-1 tabular-nums opacity-75">{counts[k] ?? 0}</span>
                  </button>
                ))}
              </div>
              {!isHitView && (
                <HintTooltip content={t('timeline.sort.tip')}>
                  <button
                    type="button"
                    onClick={() => onSort(sortMode === 'char' ? 'uptime' : sortMode === 'uptime' ? 'time' : 'char')}
                    className="cursor-pointer rounded-md border border-border/80 bg-card px-2 py-0.5 text-[0.6875rem] text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {t('timeline.sort.label', { mode: t(`timeline.sort.${sortMode}`) })}
                  </button>
                </HintTooltip>
              )}

              {alwaysRows}
            </div>
          )}

          {isLedgerLens && (
            <span className="text-[0.6875rem] text-muted-foreground">
              {activeLens === 'energy' ? t('timeline.ledger.energyHint') : t('timeline.ledger.auraHint')}
              {hasHit && (
                <button
                  type="button"
                  className="ml-2 font-medium text-primary hover:underline"
                  onClick={() => onHitView(true)}
                >
                  {t('timeline.ledger.viewHit', { count: matchCount })}
                </button>
              )}
            </span>
          )}
        </>
      )}

      {/* Right: Row Counter + 3-State Height Mode Switch */}
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {mode !== 'collapsed' && (
          <span className="hidden text-[0.6875rem] tabular-nums text-muted-foreground md:inline">
            {pinnedInScope > 0 && t('timeline.rows.pinnedPrefix', { count: pinnedInScope })}
            {inViewCount < rowCount
              ? t('timeline.rows.filtered', { active: inViewCount, total: rowCount })
              : t('timeline.rows.total', { total: rowCount })}
          </span>
        )}
        <div
          role="group"
          aria-label={t('timeline.cabin.aria')}
          className="inline-flex items-center rounded-lg border border-border/80 bg-background/80 p-0.5"
        >
          {(['collapsed', 'compact', 'expanded'] as const).map((next) => (
            <button
              key={next}
              type="button"
              aria-pressed={mode === next}
              onClick={() => onMode(next)}
              className={cn(
                'cursor-pointer rounded-md px-2 py-0.5 text-[0.6875rem] transition-colors',
                mode === next
                  ? 'bg-accent font-semibold text-accent-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`timeline.cabin.${next}`)}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
