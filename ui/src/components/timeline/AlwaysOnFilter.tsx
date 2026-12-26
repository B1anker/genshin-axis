import { ChevronDown } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { HintTooltip, ScopeDetail } from './HintTooltip'
import type { HitEffectMatch } from './hit-effects'
import type { RowMeta } from './rows'
import { fxElementTint } from './tones'
import '@/lib/locales/analysis'

/** Folds away the effects that never drop, and lists them on request. */
export function AlwaysOnFilter({
  rows,
  hidden,
  activeKeys,
  matches,
  onHiddenChange,
  onHoverRow,
  onFocusRow,
}: {
  rows: RowMeta[]
  hidden: boolean
  /** Hovered and focused rows. */
  activeKeys: string[]
  matches: Map<string, HitEffectMatch>
  onHiddenChange: (hidden: boolean) => void
  onHoverRow: (rowKey: string | null) => void
  onFocusRow: (rowKey: string) => void
}) {
  const t = useT()
  return (
    <div className="inline-flex items-center gap-1">
      <button
        type="button"
        aria-pressed={hidden}
        onClick={() => onHiddenChange(!hidden)}
        className={cn(
          'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors',
          hidden
            ? 'bg-accent text-accent-foreground'
            : 'bg-foreground/[0.05] text-muted-foreground hover:text-foreground',
        )}
      >
        <span className={cn('size-1.5 rounded-full', hidden ? 'bg-primary' : 'bg-muted-foreground/50')} />
        {t('timeline.always.hide')}
      </button>
      {hidden && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[0.6875rem] font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary"
            >
              {t('timeline.always.chip', { count: rows.length })}
              <ChevronDown className="size-3 text-muted-foreground" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-80 space-y-2 p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">
                {t('timeline.always.popoverTitle', { count: rows.length })}
              </span>
              <button
                type="button"
                onClick={() => onHiddenChange(false)}
                className="text-[0.6875rem] font-medium text-primary hover:underline"
              >
                {t('timeline.always.expand')}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {rows.map((meta) => {
                const isActive = activeKeys.includes(meta.rowKey)
                const isMatched = matches.has(meta.rowKey)
                return (
                  <HintTooltip
                    key={meta.rowKey}
                    contentClassName="max-w-[17.5rem] space-y-0.5"
                    content={
                      <>
                        <div className="font-semibold text-white">{meta.title}</div>
                        <ScopeDetail scope={meta.scope} detail={matches.get(meta.rowKey)?.detail || meta.detail} />
                      </>
                    }
                  >
                    <button
                      type="button"
                      onMouseEnter={() => onHoverRow(meta.rowKey)}
                      onMouseLeave={() => onHoverRow(null)}
                      onClick={() => onFocusRow(meta.rowKey)}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[0.6875rem] transition-colors',
                        isActive
                          ? 'border-primary bg-accent font-medium text-accent-foreground'
                          : isMatched
                            ? 'border-[var(--warning-border)] bg-[var(--warning-soft)] text-foreground'
                            : 'border-border bg-card text-foreground hover:border-primary/50',
                      )}
                    >
                      <span
                        className={cn(
                          'inline-flex size-4 items-center justify-center rounded text-[0.59375rem] font-semibold',
                          fxElementTint[meta.tintKey],
                        )}
                      >
                        {meta.kindBadge}
                      </span>
                      <span>{meta.label}</span>
                    </button>
                  </HintTooltip>
                )
              })}
            </div>
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
