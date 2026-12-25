import { LocateFixed, Pin, PinOff } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { HintTooltip, ScopeDetail } from './HintTooltip'
import { clock } from './format'
import type { HitEffectMatch } from './hit-effects'
import type { RowMeta } from './rows'
import { fxElementBorder, fxElementTint } from './tones'
import '@/lib/locales/analysis'

/** Name, owner and coverage of one effect row, beside its track. */
export function EffectLabel({
  meta,
  index,
  height,
  f,
  pinned,
  capped,
  narrow,
  focused,
  hovered,
  match,
  hasHit,
  isHitView,
  onHover,
  onFocus,
  onLocate,
  onTogglePin,
}: {
  meta: RowMeta
  index: number
  height: number
  f: number
  pinned?: boolean
  /** No more rows can be pinned. */
  capped?: boolean
  narrow: boolean
  focused: boolean
  hovered: boolean
  /** What this row did for the inspected hit. */
  match?: HitEffectMatch
  hasHit: boolean
  isHitView: boolean
  onHover: (hovered: boolean) => void
  onFocus: () => void
  onLocate: () => void
  onTogglePin: () => void
}) {
  const t = useT()
  const { title, label, cov } = meta
  const active = hovered || focused
  const ledger = meta.kind === 'energy' || meta.kind === 'aura'
  const showValue = (pinned || isHitView) && !ledger
  const countOnly = cov.instantCount > 0 && !cov.uptimePct
  const coverage = !meta.inViewport ? '—' : countOnly ? '×' + cov.instantCount : cov.uptimePct + '%'
  const summary = match
    ? t(match.isSnapshot ? 'timeline.fx.snapshot' : 'timeline.fx.thisHit') + ' ' + match.detail
    : hasHit && showValue
      ? t('timeline.fx.notRecorded')
      : meta.detail
  return (
    <div
      style={{ height }}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      className={cn(
        'fx-row group relative flex items-center pl-1.5 pr-1 transition-colors',
        narrow && showValue && 'fx-stacked',
        'fx-' + meta.kind,
        meta.tone,
        meta.isLit && 'lit',
        index % 2 === 1 && 'bg-foreground/[0.02]',
        match && !active && 'bg-[var(--warning-soft)]/70',
        active && 'bg-primary/12',
        !meta.inViewport && !active && !match && !pinned && 'opacity-50 hover:opacity-100',
      )}
    >
      <i
        aria-hidden="true"
        className={cn(
          'mr-1 h-3.5 w-0.5 shrink-0 rounded-full',
          fxElementBorder[meta.tintKey],
          !active && !match && 'opacity-45',
        )}
      />
      <HintTooltip
        side="top"
        align="start"
        contentClassName="max-w-[18.75rem] space-y-1"
        content={
          <>
            <div className="font-semibold text-white">{title}</div>
            <ScopeDetail scope={meta.scope} detail={summary} />
            {match && (
              <div
                className={cn(
                  'text-[0.6875rem] font-medium leading-snug',
                  match.isSnapshot ? 'text-purple-300' : 'text-amber-300',
                )}
              >
                {t('timeline.fx.hitActive')}
                {match.isSnapshot ? t('timeline.fx.snapshotSuffix') : ''}
                {match.detail ? `：${match.detail}` : ''}
              </div>
            )}
            <div className="border-t border-white/12 pt-1 text-[0.65625rem] text-slate-300/85">
              {t('timeline.fx.clickHint')}
            </div>
          </>
        }
      >
        <button
          type="button"
          aria-pressed={focused}
          onClick={onFocus}
          onDoubleClick={onLocate}
          className="fx-name flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-left text-[0.71875rem]"
        >
          <span
            className={cn(
              'inline-flex size-4 shrink-0 items-center justify-center rounded text-[0.625rem] font-semibold',
              fxElementTint[meta.tintKey],
            )}
          >
            {meta.kindBadge}
          </span>
          <span
            className={cn(
              'min-w-0 truncate',
              meta.isLit || active || match ? 'font-semibold text-foreground' : 'text-muted-foreground',
            )}
          >
            {showValue && meta.kind === 'set' ? label.replace(/ (\d)件$/, '·$1') : label}
          </span>
          {match && ((!showValue && !narrow) || match.isSnapshot) && (
            <span
              className={cn(
                'shrink-0 rounded px-1 py-0.5 text-[0.59375rem] font-semibold leading-none',
                match.isSnapshot
                  ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300'
                  : 'bg-[var(--warning-soft)] text-[var(--warning)]',
              )}
            >
              {t(match.isSnapshot ? 'timeline.fx.snapshot' : 'timeline.fx.thisHit')}
            </span>
          )}
        </button>
      </HintTooltip>
      <div className="hidden shrink-0 items-center group-hover:flex group-focus-within:flex">
        <button
          type="button"
          aria-label={t('timeline.fx.locateAria', { label })}
          title={t('timeline.fx.locateTitle')}
          onClick={onLocate}
          className="inline-grid size-5 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-primary"
        >
          <LocateFixed className="size-3" />
        </button>
      </div>
      {!pinned && (
        <button
          type="button"
          aria-label={t('timeline.fx.pinAria', { label })}
          disabled={capped}
          title={capped ? t('timeline.fx.pinCapTitle') : t('timeline.fx.pinTitle')}
          onClick={onTogglePin}
          className="hidden size-5 shrink-0 place-items-center rounded text-muted-foreground group-hover:grid group-focus-within:grid hover:bg-muted hover:text-primary disabled:opacity-40"
        >
          <Pin className="size-3" />
        </button>
      )}
      {showValue && match ? (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={label + ' · ' + summary}
              title={summary}
              className="fx-hit-value ml-1 max-w-[60%] truncate rounded bg-[var(--warning-soft)] px-1 py-0.5 text-[0.65625rem] leading-tight font-medium text-[var(--warning)] tabular-nums hover:bg-accent"
            >
              {match.details.length > 1
                ? match.details.map((v) => v.replace('攻击力 ', '攻').replace('暴击伤害 ', '暴伤')).join(' ')
                : match.detail || t('timeline.fx.thisHit')}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 space-y-1.5 p-3 text-xs">
            <strong>{title}</strong>
            <div className="text-muted-foreground">
              {t(match.isSnapshot ? 'timeline.fx.snapshotLabel' : 'timeline.fx.hitActive')} · {clock(f)}
            </div>
            {match.details.map((value) => (
              <div key={value} className="font-medium">
                {value}
              </div>
            ))}
          </PopoverContent>
        </Popover>
      ) : pinned && !ledger && hasHit ? (
        <span className="fx-hit-value text-[0.625rem] text-muted-foreground">{t('timeline.fx.notRecorded')}</span>
      ) : (
        !ledger && (
          <span
            className={cn(
              'ml-0.5 hidden rounded px-1 py-0.5 text-[0.65625rem] tabular-nums leading-none sm:inline-block',
              meta.inViewport && !countOnly && cov.uptimePct < 70
                ? 'bg-[var(--warning-soft)] text-[var(--warning)] font-semibold'
                : 'text-muted-foreground',
            )}
          >
            {coverage}
          </span>
        )
      )}
      {pinned && (
        <button
          type="button"
          aria-label={t('timeline.fx.unpinAria', { label })}
          title={t('timeline.fx.unpinTitle')}
          onClick={onTogglePin}
          className="inline-grid size-5 shrink-0 place-items-center rounded text-primary hover:bg-muted"
        >
          <PinOff className="size-3" />
        </button>
      )}
    </div>
  )
}
