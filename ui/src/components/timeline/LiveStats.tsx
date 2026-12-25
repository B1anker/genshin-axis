import { useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { compactName } from '@/components/common/GenshinMedia'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { getLocale, localizeElement, useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { reactionRows } from '@shared/combat/hit-labels.ts'
import { actionTitle, atFrame } from '@shared/combat/timeline.ts'
import { dec, fmt } from '@shared/format.ts'
import { BurstStatus } from './BurstStatus'
import { clock, pct } from './format'
import { elementSlot } from './tones'
import '@/lib/locales/analysis'

function LiveStatRow({
  label,
  k,
  rate,
  group,
  chars,
  activeIndex,
  panelCharFocus,
  initialPlayers,
  currentPlayers,
}: any) {
  const t = useT()
  const locale = getLocale()
  const getVal = (p: any, i: number) =>
    group
      ? p.reactions?.[k]
      : k === 'own'
        ? p.stats[elementSlot[chars[i].element]]
        : typeof k === 'number'
          ? p.stats[k]
          : p[k]
  const formatVal = (v: number) => (rate ? pct(v) : k === 'energy' ? dec(v).toString() : fmt(v))

  const title = t(group === 'stellar' ? 'timeline.live.stellarBonus' : 'timeline.live.lunarBonus')
  const category = k && group && k !== 'stellar-conduct-coefficient'
  return (
    <div
      className={cn(
        'grid min-h-6.5 grid-cols-[7.2em_repeat(4,minmax(0,1fr))] items-center gap-1 border-b border-border/45 px-2 text-right transition-colors hover:bg-muted/45',
        group && 'bg-accent/30',
      )}
    >
      <span className={cn('text-left leading-tight', group ? 'py-1 text-primary' : 'text-muted-foreground')}>
        {category && <small className="block text-[0.625rem] font-semibold">{title}</small>}
        {label}
      </span>
      {chars.map((c: any, i: number) => {
        const cur = currentPlayers[i]
        const baseP = initialPlayers[i]
        const colTint =
          panelCharFocus === i
            ? 'bg-[var(--info-soft)]/55'
            : i === activeIndex
              ? `${c.element} bg-[var(--pastel)]/25`
              : ''
        if (!cur || !baseP) {
          return (
            <b key={c.id} className={cn('rounded-sm px-1.5 py-0.5 font-medium text-muted-foreground/70', colTint)}>
              —
            </b>
          )
        }
        const v = getVal(cur, i)
        const base = getVal(baseP, i)
        if (!Number.isFinite(v)) {
          return (
            <b
              key={c.id}
              title={t('timeline.live.notInvolved')}
              className={cn('rounded-sm px-1.5 py-0.5 font-medium text-muted-foreground/70', colTint)}
            >
              —
            </b>
          )
        }
        if (k === 'stellar-conduct-coefficient') {
          const stacks = cur.reactions.stacks
          return (
            <b
              key={c.id}
              title={t('timeline.live.stellarCoeffTip', { name: c.name })}
              className={cn('rounded-sm px-1.5 py-0.5 font-medium tabular-nums', colTint)}
            >
              {(stacks == null ? '' : t('timeline.live.stacks', { count: stacks })) + '×' + Number(v.toFixed(2))}
            </b>
          )
        }
        const delta = v - base
        const displayed = formatVal(v)
        const changed = Number.isFinite(base) && displayed !== formatVal(base)
        const deltaStr = changed ? `${delta > 0 ? '+' : '−'}${formatVal(Math.abs(delta))}` : ''
        const cls = changed
          ? delta > 0
            ? 'font-semibold text-[var(--positive)]'
            : 'font-semibold text-[var(--warning)]'
          : 'font-medium text-foreground'
        const tip =
          t('timeline.live.statTipBase', { name: c.name, label, value: displayed }) +
          (Number.isFinite(base) ? t('timeline.live.statTipOpening', { base: formatVal(base) }) : '') +
          (changed
            ? t('timeline.live.statTipDelta', { sign: delta > 0 ? '+' : '−', delta: formatVal(Math.abs(delta)) })
            : '')
        return (
          <b
            key={c.id}
            title={tip}
            className={cn('rounded-sm px-1.5 py-0.5 whitespace-nowrap tabular-nums', colTint, cls)}
          >
            {k === 'own' ? `${localizeElement(c.element, locale)} ${displayed}` : displayed}
            {changed && (
              <small className="ml-1 hidden text-[0.625rem] font-medium opacity-80 xl:inline">({deltaStr})</small>
            )}
          </b>
        )
      })}
    </div>
  )
}

/** In-combat stats of the whole team at one frame, next to their opening values. */
export function LiveStats({
  sample,
  available,
  chars,
  seals,
  f,
  limit,
  activeIndex,
  action,
  highlightedOwner,
  focusedChar,
  onFocusChar,
  onInspectFrame,
}: {
  sample: any
  available: boolean
  chars: any[]
  seals: any[]
  f: number
  limit: number
  activeIndex: number
  /** The latest action, for the badge of who is on field. */
  action: any
  /** Owner of the row the pointer is on. */
  highlightedOwner: number | null
  focusedChar: number | null
  onFocusChar: (index: number | null) => void
  onInspectFrame: (frame: number) => void
}) {
  const t = useT()
  const locale = getLocale()
  const { trace, energy } = sample
  const [moreStatsOpen, setMoreStatsOpen] = useState(false)
  const activeCharMeta = activeIndex != null ? chars[activeIndex] : null

  // Keep reaction bonuses in use on top and tuck the unused ones away.
  const reactionBonusRows = useMemo(() => (available ? reactionRows(sample) : []), [available, sample])
  const liveStatMeta = useMemo(() => {
    if (!available) return { main: [], more: [] }
    const activeReactionRows = reactionBonusRows.filter(([, k]) => k != null)
    const unusedReactionRows = reactionBonusRows.filter(([, k]) => k == null)
    const fields = reactionBonusRows.some(([, k]) => k === 'stellar-conduct')
      ? [[t('timeline.live.stellarField'), 'stellar-conduct-coefficient', false, 'stellar']]
      : []
    const main = [
      [t('timeline.live.atk'), 5],
      [t('timeline.live.em'), 8],
      [t('timeline.live.cr'), 9, true],
      [t('timeline.live.cd'), 10, true],
      [t('timeline.live.ownElemDmg'), 'own', true],
      [t('timeline.live.allDmg'), 21, true],
      ...fields,
      ...activeReactionRows,
      [t('timeline.live.er'), 7, true],
      [t('timeline.live.curHp'), 'hp'],
    ]
    const more = [
      [t('timeline.live.maxHp'), 3],
      [t('timeline.live.def'), 2],
      [t('timeline.live.hb'), 11, true],
      [t('timeline.live.atkSpd'), 20, true],
      ...unusedReactionRows,
      ...Object.entries(elementSlot).map(([e, i]) => [
        t('timeline.live.elemDmgBonus', { elem: localizeElement(e, locale) }),
        i,
        true,
      ]),
    ]
    return { main, more }
  }, [available, reactionBonusRows, locale, t])

  const initialPlayers = useMemo(() => (available ? trace.players.map((s: any) => s[0].data) : []), [available, trace])
  const currentPlayers = useMemo(
    () => (available ? trace.players.map((s: any) => atFrame(s, f)) : []),
    [available, trace, f],
  )
  return (
    <aside className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4 text-xs shadow-[0_1px_2px_rgba(48,57,84,0.04)]">
      <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-border/70 pb-2.5">
        <strong className="text-[0.9375rem] font-semibold text-foreground">{t('timeline.live.title')}</strong>
        <div className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-muted/55 px-1.5 py-0.5">
          <button
            type="button"
            disabled={f <= 0}
            aria-label={t('timeline.prevFrameAria')}
            title={t('timeline.prevFrameAria')}
            onClick={() => onInspectFrame(f - 1)}
            className="inline-grid size-5 place-items-center rounded text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-35"
          >
            <ChevronLeft className="size-3.5" />
          </button>
          <b className="px-1 text-[0.75rem] tabular-nums text-primary">
            {clock(f)} · {t('analysis.frame', { frame: f })}
          </b>
          <button
            type="button"
            disabled={f >= limit}
            aria-label={t('timeline.nextFrameAria')}
            title={t('timeline.nextFrameAria')}
            onClick={() => onInspectFrame(f + 1)}
            className="inline-grid size-5 place-items-center rounded text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-35"
          >
            <ChevronRight className="size-3.5" />
          </button>
        </div>
        {activeCharMeta && (
          <span
            className={cn(
              activeCharMeta.element,
              'ml-auto inline-flex items-center gap-1.5 rounded-full bg-muted/75 px-2.5 py-1 text-[0.71875rem] text-muted-foreground',
            )}
          >
            <i className="size-1.5 rounded-full bg-[var(--bar)]" aria-hidden="true" />
            <b className="font-semibold text-[var(--tone)]">{compactName(activeCharMeta.name)}</b>
            <span className="tabular-nums">
              {action ? `${clock(action.frame)} ${actionTitle(action, chars)}` : t('timeline.live.opening')}
            </span>
          </span>
        )}
      </div>

      {available ? (
        <div className="flex flex-1 flex-col space-y-0.5">
          <div className="grid grid-cols-[7.2em_repeat(4,minmax(0,1fr))] items-center gap-1 rounded-lg bg-muted/80 px-2 py-1.5 text-center font-semibold">
            <span className="text-left text-[0.71875rem] font-medium text-muted-foreground">
              {t('timeline.live.charCol')}
            </span>
            {chars.map((c, i) => {
              const isOnField = i === activeIndex
              const isColFiltered = focusedChar === i
              const isOwnerLit = highlightedOwner === i
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={isColFiltered}
                  title={t('timeline.live.filterCharTip')}
                  onClick={() => onFocusChar(focusedChar === i ? null : i)}
                  className={cn(
                    c.element,
                    'inline-flex min-w-0 cursor-pointer items-center justify-center gap-1 rounded-md px-1.5 py-1 leading-tight transition-all',
                    isOnField
                      ? 'bg-[var(--pastel)] text-[var(--tone)] ring-1 ring-[var(--bar)]/75'
                      : 'text-[var(--tone)] hover:bg-card/80',
                    isColFiltered && 'ring-2 ring-primary ring-offset-1 ring-offset-card',
                    !isColFiltered && isOwnerLit && 'ring-1 ring-primary/70',
                  )}
                >
                  {isOnField && <i className="size-1.5 shrink-0 rounded-full bg-[var(--tone)]" aria-hidden="true" />}
                  <span className="truncate">{compactName(c.name)}</span>
                </button>
              )
            })}
          </div>

          {liveStatMeta.main.map(([label, k, rate, group], idx) => (
            <LiveStatRow
              key={idx}
              label={label}
              k={k}
              rate={rate}
              group={group}
              chars={chars}
              activeIndex={activeIndex}
              panelCharFocus={focusedChar}
              initialPlayers={initialPlayers}
              currentPlayers={currentPlayers}
            />
          ))}

          {energy && (
            <BurstStatus
              trace={trace}
              energy={energy}
              chars={chars}
              seals={seals}
              f={f}
              activeIndex={activeIndex}
              focusedChar={focusedChar}
            />
          )}

          <Collapsible open={moreStatsOpen} onOpenChange={setMoreStatsOpen} className="pt-2">
            <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-primary hover:bg-[var(--info-soft)]">
              <ChevronDown className={cn('size-3.5 transition-transform', moreStatsOpen && 'rotate-180')} />
              {t('timeline.live.moreStats')}
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-1">
              {liveStatMeta.more.map(([label, k, rate, group], idx) => (
                <LiveStatRow
                  key={idx}
                  label={label}
                  k={k}
                  rate={rate}
                  group={group}
                  chars={chars}
                  activeIndex={activeIndex}
                  panelCharFocus={focusedChar}
                  initialPlayers={initialPlayers}
                  currentPlayers={currentPlayers}
                />
              ))}
            </CollapsibleContent>
          </Collapsible>

          <div
            className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-2.5 text-[0.6875rem] leading-relaxed text-muted-foreground"
            title={t('timeline.live.legendTitle')}
          >
            <span>
              <i className="not-italic font-semibold text-[var(--positive)]">{t('timeline.live.up')}</i> /{' '}
              <em className="not-italic font-semibold text-[var(--warning)]">{t('timeline.live.down')}</em>
              {t('timeline.live.legendSuffix')}
            </span>
            {focusedChar != null && (
              <button
                type="button"
                onClick={() => onFocusChar(null)}
                className="ml-auto inline-flex items-center gap-1 rounded-full border border-[var(--info-border)] bg-[var(--info-soft)] px-2 py-0.5 text-[0.6875rem] font-medium text-primary hover:bg-accent"
              >
                {compactName(chars[focusedChar]?.name)} · {t('timeline.live.clearCharFilter')}
                <X className="size-3" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning)]">
          {trace.warning ?? t('timeline.live.missingPanel')}
        </div>
      )}
    </aside>
  )
}
