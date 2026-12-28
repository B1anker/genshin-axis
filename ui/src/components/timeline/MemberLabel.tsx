import { Snowflake } from 'lucide-react'
import { ElementIcon } from '@/components/calculator/PartyArt'
import { Avatar, compactName } from '@/components/common/GenshinMedia'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { fmt } from '@shared/format.ts'
import { FrostSealFrame } from './FrostSealFrame'
import { HintTooltip } from './HintTooltip'
import { clock } from './format'
import '@/lib/locales/analysis'

/** A character beside their lane. Clicking filters the rows below to them. */
export function MemberLabel({
  char,
  share,
  damage,
  seal,
  selfSealed,
  meter,
  selected,
  onToggle,
}: {
  char: any
  share?: number
  /** Damage dealt so far, in place of the share during playback. */
  damage?: number
  seal: any
  selfSealed: boolean
  meter: { progress: number; total: number } | null
  selected: boolean
  onToggle: () => void
}) {
  const t = useT()
  return (
    <>
      {seal && <FrostSealFrame label={t(selfSealed ? 'timeline.seal.self' : 'timeline.seal.other')} />}
      <HintTooltip
        side="top"
        align="start"
        contentClassName="max-w-[17.5rem] space-y-1"
        content={
          <>
            {seal && (
              <div className="font-medium text-sky-200">
                {t(selfSealed ? 'timeline.seal.self' : 'timeline.seal.other')}（{clock(seal.start)} – {clock(seal.end)}
                {meter
                  ? t('timeline.seal.tooltipProgress', {
                      progress: meter.progress,
                      total: meter.total,
                    })
                  : ''}
                ）
              </div>
            )}
            <div className="text-[0.6875rem] text-slate-200">
              {t('timeline.char.filterTip', {
                name: char.name,
                cancel: selected ? t('timeline.char.filterCancel') : '',
              })}
            </div>
          </>
        }
      >
        <button
          type="button"
          aria-pressed={selected}
          onClick={onToggle}
          className="rotation-member-label relative cursor-pointer"
        >
          <Avatar char={char} className={cn('rotation-face', seal && 'rotation-face-sealed')} />
          <div className="rotation-member-info min-w-0 flex-1">
            <strong className="flex items-center gap-1 truncate">
              <span className="truncate">{compactName(char.name)}</span>
              {selected && (
                <span className="rotation-filter-badge shrink-0 rounded bg-primary/15 px-1 text-[0.625rem] font-sans font-semibold text-primary">
                  {t('timeline.char.filterBadge')}
                </span>
              )}
            </strong>
            <span className="rotation-share">
              <ElementIcon element={char.element} className="rotation-element" />
              {damage != null ? fmt(damage) : share != null && `${share.toFixed(1)}%`}
            </span>
          </div>
          {seal && <Snowflake aria-hidden="true" className="rotation-snow" strokeWidth={1.6} />}
        </button>
      </HintTooltip>
    </>
  )
}
