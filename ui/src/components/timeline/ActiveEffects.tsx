import { Pin, X } from 'lucide-react'
import { compactName } from '@/components/common/GenshinMedia'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { formatEffectDetail } from '@shared/combat/effect-labels.ts'
import { EnemyStatus } from './EnemyStatus'
import { HintTooltip, ScopeDetail } from './HintTooltip'
import { clamp, clock } from './format'
import type { HitEffectMatch } from './hit-effects'
import { rowKeyOf } from './rows'
import { elementSlot, fxElementBorder, fxElementTint, typeKeys } from './tones'
import '@/lib/locales/analysis'

/** One running effect: who has it, since when and for how much longer. */
function EffectCard({
  list,
  chars,
  f,
  energyEvents,
  focused,
  hovered,
  matched,
  onHover,
  onFocus,
}: {
  /** The same effect on each of its recipients. */
  list: any[]
  chars: any[]
  f: number
  energyEvents: any[]
  focused: boolean
  hovered: boolean
  matched: boolean
  onHover: (hovered: boolean) => void
  onFocus: () => void
}) {
  const t = useT()
  const e = list[0]
  const tone =
    e.kind === 'aura' && elementSlot[e.key] ? e.key : e.source != null ? (chars[e.source]?.element ?? 'team') : 'team'
  const tintKey = fxElementTint[tone] ? tone : 'team'
  const effectNames = new Set(
    list
      .map((item: any) => {
        const by = item.source == null ? '' : chars[item.source]?.name
        const dst = item.recipient != null && item.recipient !== item.source ? chars[item.recipient]?.name : ''
        return [by, dst, item.target != null ? t('analysis.target', { id: item.target }) : '']
          .filter(Boolean)
          .join(' → ')
      })
      .filter(Boolean),
  )
  const who =
    e.target == null && list.length >= 4 && new Set(list.map((x: any) => x.recipient)).size === 4
      ? (e.source != null ? chars[e.source].name + ' → ' : '') + t('timeline.scope.fullTeam')
      : [...effectNames].join(t('timeline.scope.listSep'))
  const isInstant = e.end - e.start <= 1
  const timeStr = isInstant ? t('timeline.live.instant') : `${clock(e.start)} – ${clock(e.end)}`
  const remainingSec = isInstant ? null : Math.max(0, (e.end - f) / 60).toFixed(2)
  const progressPct = isInstant ? 100 : clamp(((f - e.start) / Math.max(1, e.end - e.start)) * 100, 0, 100)
  const detailText = e.detail ? formatEffectDetail(e, energyEvents) : ''
  return (
    <button
      type="button"
      aria-pressed={focused}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      onClick={onFocus}
      className={cn(
        'group relative flex w-full cursor-pointer flex-col justify-between gap-1.5 overflow-hidden rounded-lg border px-2.5 pt-2 pb-2.5 text-left leading-snug transition-all',
        focused
          ? 'border-primary bg-[var(--info-soft)]/80 ring-1 ring-primary/35'
          : hovered
            ? 'border-primary/60 bg-accent/55'
            : matched
              ? 'border-[var(--warning-border)] bg-[var(--warning-soft)]/55 hover:border-primary/50'
              : 'border-border/85 bg-background/65 hover:border-primary/45 hover:bg-card',
      )}
    >
      <div className="flex items-start gap-2">
        <span
          className={cn(
            'mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded text-[0.6875rem] font-semibold',
            fxElementTint[tintKey],
          )}
        >
          {t(
            ['skill', 'set', 'weapon', 'team', 'energy', 'aura'].includes(e.kind)
              ? `timeline.badge.${e.kind}`
              : 'timeline.badge.effect',
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-semibold text-foreground">{e.label}</span>
            {matched && (
              <span className="shrink-0 rounded bg-[var(--warning-soft)] px-1 py-0.5 text-[0.59375rem] font-semibold text-[var(--warning)]">
                {t('timeline.fx.hitActive')}
              </span>
            )}
            {focused && <Pin className="ml-auto size-3 shrink-0 text-primary" />}
          </div>
          {detailText && <div className="mt-0.5 truncate text-[0.71875rem] font-medium text-primary">{detailText}</div>}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pl-7 text-[0.6875rem] tabular-nums text-muted-foreground">
        <span className="truncate">{who}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          <span>{timeStr}</span>
          {remainingSec != null && (
            <span className="rounded bg-muted px-1 py-0.25 text-[0.625rem] font-semibold text-foreground/80">
              {t('timeline.live.remaining', { time: remainingSec })}
            </span>
          )}
        </span>
      </div>
      {!isInstant && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-[0.1875rem] bg-muted/80">
          <span
            className={cn('block h-full opacity-70 transition-[width]', fxElementBorder[tintKey])}
            style={{ width: `${100 - progressPct}%` }}
          />
        </span>
      )}
    </button>
  )
}

/** Enemy status and every effect that is running at one frame. */
export function ActiveEffects({
  trace,
  available,
  chars,
  f,
  hitsAtFrame,
  energyEvents,
  effects,
  alwaysEffects,
  isLedgerLens,
  scopes,
  matches,
  hoveredRowKey,
  focusedRowKey,
  focusedChar,
  kindFilter,
  setKindFilter,
  onFocusChar,
  onHoverRow,
  onFocusRow,
}: {
  trace: any
  available: boolean
  chars: any[]
  f: number
  hitsAtFrame: any[] | undefined
  energyEvents: any[]
  /** Everything running, see groupActiveEffects. */
  effects: any[][]
  /** Those of them that last the whole fight. */
  alwaysEffects: any[][]
  isLedgerLens: boolean
  scopes: Map<string, string>
  matches: Map<string, HitEffectMatch>
  hoveredRowKey: string | null
  focusedRowKey: string | null
  focusedChar: number | null
  kindFilter: string
  setKindFilter: (kind: string) => void
  onFocusChar: (index: number | null) => void
  onHoverRow: (rowKey: string | null) => void
  onFocusRow: (rowKey: string) => void
}) {
  const t = useT()
  const total = effects.length
  const dynamicEffects = effects.filter((list) => !alwaysEffects.includes(list))
  const matchesPanelChar = (list: any[]) => {
    if (focusedChar == null) return true
    return list.some(
      (item: any) =>
        item.source === focusedChar ||
        item.recipient === focusedChar ||
        (item.recipient == null && item.target != null),
    )
  }
  const charFilteredAll = effects.filter(matchesPanelChar)
  const kindCounts = charFilteredAll.reduce<Record<string, number>>((acc, list) => {
    const k = list[0].kind
    acc[k] = (acc[k] ?? 0) + 1
    return acc
  }, {})
  const kindEntries = Object.entries(kindCounts)
  const effectiveKind = kindFilter !== 'all' && kindCounts[kindFilter] ? kindFilter : 'all'
  const matchesKind = (list: any[]) => effectiveKind === 'all' || list[0].kind === effectiveKind
  const visibleDynamicEffects = dynamicEffects.filter((list) => matchesPanelChar(list) && matchesKind(list))
  const visibleAlwaysEffects = alwaysEffects.filter((list) => matchesPanelChar(list) && matchesKind(list))
  const totalVisibleEffects = visibleDynamicEffects.length + visibleAlwaysEffects.length
  return (
    <section className="flex min-w-0 flex-col space-y-3 rounded-xl border border-border bg-card p-4 text-xs shadow-[0_1px_2px_rgba(48,57,84,0.04)]">
      {available && <EnemyStatus trace={trace} f={f} hits={hitsAtFrame} />}

      {/* Current Frame Active Effects */}
      <div className="flex flex-1 flex-col space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <strong className="text-[0.875rem] font-semibold text-foreground">{t('timeline.live.activeEffects')}</strong>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[0.6875rem] font-semibold tabular-nums text-muted-foreground">
            {totalVisibleEffects}
            {focusedChar != null && totalVisibleEffects !== total ? ` / ${total}` : ''}
          </span>
          {focusedChar != null && (
            <button
              type="button"
              onClick={() => onFocusChar(null)}
              className={cn(
                chars[focusedChar]?.element,
                'inline-flex items-center gap-1 rounded-full bg-[var(--pastel)] px-2 py-0.5 text-[0.6875rem] font-semibold text-[var(--tone)] transition-opacity hover:opacity-85',
              )}
            >
              {compactName(chars[focusedChar]?.name)}
              <X className="size-3" />
            </button>
          )}
          {kindEntries.length > 0 && (
            <span className="ml-auto flex flex-wrap items-center gap-1">
              {kindEntries.length > 1 && (
                <button
                  type="button"
                  aria-pressed={effectiveKind === 'all'}
                  onClick={() => setKindFilter('all')}
                  className={cn(
                    'cursor-pointer rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors',
                    effectiveKind === 'all'
                      ? 'bg-[var(--info-soft)] font-semibold text-primary'
                      : 'bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t('timeline.type.all')} {charFilteredAll.length}
                </button>
              )}
              {kindEntries.map(([k, count]) => {
                const label = t(
                  `timeline.type.${k === 'energy' || k === 'aura' || (typeKeys as readonly string[]).includes(k) ? k : 'all'}`,
                )
                if (kindEntries.length === 1) {
                  return (
                    <span
                      key={k}
                      className="rounded-md bg-muted px-2 py-0.5 text-[0.6875rem] font-medium tabular-nums text-muted-foreground"
                    >
                      {label} {count}
                    </span>
                  )
                }
                const active = effectiveKind === k
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setKindFilter(active ? 'all' : k)}
                    className={cn(
                      'cursor-pointer rounded-md px-2 py-0.5 text-[0.6875rem] font-medium tabular-nums transition-colors',
                      active
                        ? 'bg-[var(--info-soft)] font-semibold text-primary'
                        : 'bg-muted text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label} {count}
                  </button>
                )
              })}
            </span>
          )}
        </div>

        {totalVisibleEffects === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border px-3 py-6 text-center text-muted-foreground">
            {focusedChar != null && total > 0 ? t('timeline.live.noEffectsForChar') : t('timeline.live.noEffects')}
          </div>
        ) : (
          <>
            {visibleDynamicEffects.length > 0 && (
              <div className="space-y-1.5">
                {!isLedgerLens && visibleAlwaysEffects.length > 0 && (
                  <div className="text-[0.6875rem] font-medium text-muted-foreground">
                    {t('timeline.live.dynamicEffects', { count: visibleDynamicEffects.length })}
                  </div>
                )}
                <div
                  className={cn(
                    'grid max-h-[26rem] gap-2 overflow-y-auto pr-0.5 thin-scrollbar',
                    visibleDynamicEffects.length >= 2 ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1',
                  )}
                >
                  {visibleDynamicEffects.map((list, i) => {
                    const rowKey = rowKeyOf(list[0])
                    return (
                      <EffectCard
                        key={i}
                        list={list}
                        chars={chars}
                        f={f}
                        energyEvents={energyEvents}
                        focused={focusedRowKey === rowKey}
                        hovered={hoveredRowKey === rowKey}
                        matched={!isLedgerLens && matches.has(rowKey)}
                        onHover={(on) => onHoverRow(on ? rowKey : null)}
                        onFocus={() => onFocusRow(rowKey)}
                      />
                    )
                  })}
                </div>
              </div>
            )}

            {visibleAlwaysEffects.length > 0 && (
              <div className="space-y-1.5 border-t border-border/70 pt-2.5">
                <div className="text-[0.6875rem] font-medium text-muted-foreground">
                  {t('timeline.live.alwaysSummary', { count: visibleAlwaysEffects.length })}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {visibleAlwaysEffects.map((list, i) => {
                    const e = list[0]
                    const rowKey = rowKeyOf(e)
                    const tone = e.source != null ? (chars[e.source]?.element ?? 'team') : 'team'
                    const tintKey = fxElementTint[tone] ? tone : 'team'
                    const isActive = hoveredRowKey === rowKey || focusedRowKey === rowKey
                    const scope = scopes.get(rowKey) ?? ''
                    return (
                      <HintTooltip
                        key={i}
                        contentClassName="max-w-[17.5rem] space-y-0.5"
                        content={
                          <>
                            <div className="font-semibold text-white">{e.label}</div>
                            <ScopeDetail scope={scope} detail={formatEffectDetail(e, energyEvents)} />
                          </>
                        }
                      >
                        <button
                          type="button"
                          onMouseEnter={() => onHoverRow(rowKey)}
                          onMouseLeave={() => onHoverRow(null)}
                          onClick={() => onFocusRow(rowKey)}
                          className={cn(
                            'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[0.71875rem] transition-colors',
                            fxElementTint[tintKey],
                            isActive
                              ? 'border-primary font-semibold ring-1 ring-primary/40'
                              : 'border-transparent hover:border-primary/40',
                          )}
                        >
                          <span>{e.label}</span>
                        </button>
                      </HintTooltip>
                    )
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
