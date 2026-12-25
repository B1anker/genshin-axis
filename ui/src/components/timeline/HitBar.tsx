import { ChevronDown } from 'lucide-react'
import { FrameHitPicker } from '@/components/calculator/HitBreakdownCard'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { getLocale, localizeReaction, useT } from '@/lib/i18n'
import { fmt } from '@shared/format.ts'
import { reactions } from '@shared/labels.ts'
import { hitActionLabel } from './hit-effects'
import '@/lib/locales/analysis'

/** The hit whose effects are being inspected. */
export function HitBar({
  f,
  hit,
  hits,
  selectedHit,
  chars,
  names,
  onField,
  matchCount,
  unmatched,
  onSelectHit,
}: {
  f: number
  hit: any
  hits: any[]
  selectedHit: number
  chars: any[]
  names: string[]
  onField: number | null | undefined
  matchCount: number
  /** Bonuses the hit recorded that no row accounts for. */
  unmatched: any[]
  onSelectHit: (hit: any) => void
}) {
  const t = useT()
  const locale = getLocale()
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border/60 bg-[var(--warning-soft)]/50 px-3 py-1 text-[0.71875rem]">
      <span className="text-muted-foreground">
        F{f}
        {onField != null && onField !== hit.index && t('timeline.hitBar.onField', { name: names[onField] })}
      </span>
      <strong>
        {hit.shared ? t('analysis.shared') : names[hit.index]}
        {' · '}
        {reactions[hit.reaction] ? localizeReaction(hit.reaction, locale) : hitActionLabel(hit, chars[hit.index])}
      </strong>
      {hits.length > 1 ? (
        <FrameHitPicker hits={hits} selectedHit={selectedHit} chars={chars} names={names} onSelectHit={onSelectHit} />
      ) : (
        <span className="font-semibold text-primary tabular-nums">{fmt(hit.damage)}</span>
      )}
      {unmatched.length > 0 && (unmatched.length > 1 || matchCount > 0) && (
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className="ml-auto inline-flex items-center gap-0.5 text-primary hover:underline">
              {t('timeline.hitBar.unmatched', { count: unmatched.length })}
              <ChevronDown className="size-3" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 space-y-1.5 p-3 text-xs">
            <strong>{t('timeline.hitBar.unmatchedTitle')}</strong>
            {unmatched.map((mod, i) => (
              <div key={i} className="flex items-center justify-between gap-2">
                <span>
                  {mod.source != null && names[mod.source] + ' · '}
                  {mod.label}
                </span>
                <span className="text-right text-muted-foreground">{mod.detail}</span>
              </div>
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
