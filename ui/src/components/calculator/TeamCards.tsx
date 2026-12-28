import React, { useRef, useState } from 'react'
import { ArrowLeft, ArrowLeftRight, ArrowRight, ChevronRight, CircleArrowUp, Loader2, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { compactName, GearImage, portraitSrc, StatGrid } from '@/components/common/GenshinMedia'
import { ElementIcon } from './PartyArt'
import { StudioArt } from './StudioArt'
import { cn } from '@/lib/utils'
import { Fresh } from '@/components/common/Motion'
import { useGlide } from '@/hooks/useGlide'
import { localizeElement, useLocale, useT } from '@/lib/i18n'
import '@/lib/locales/compare'

function MemberPortraitImg({ char }) {
  const [hidden, setHidden] = useState(false)
  if (hidden) return null
  return <img className="face" alt="" src={portraitSrc(char)} onError={() => setHidden(true)} />
}

export function TeamCards({
  db,
  state,
  members,
  starts,
  panelsState,
  panelsExpanded = false,
  running = false,
  result = undefined,
  onEdit,
  onSwap,
  onMove,
  onPanel,
  onRetry,
  onUpgrade = undefined,
}: {
  db: any
  state: any
  members: any[]
  starts: boolean[]
  panelsState: any
  panelsExpanded?: boolean
  /** A simulation is under way: the panel covers the party, which cannot be used meanwhile. */
  running?: boolean
  /** Each new result plays a burst across the lineup. */
  result?: unknown
  onEdit: (slot: number) => void
  onSwap: (slot: number) => void
  onMove: (from: number, to: number) => void
  onPanel: (slot: number) => void
  onRetry: () => void
  onUpgrade?: (slot: number) => void
}) {
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [locale] = useLocale()
  const t = useT()
  const ref = useRef<HTMLElement>(null)
  const keys = state.team.map((b, i) => `${b.id}-${state.team.slice(0, i).filter((m) => m.id === b.id).length}`)
  useGlide(ref, keys.join())
  const findSet = (id) => db.sets.find((s) => s.id === id)

  function setSummaryText(sets) {
    const [a, b] = (sets ?? []).filter(Boolean)
    if (!a) return { text: t('card.noSet'), icons: [] }
    const sA = findSet(a)
    if (a === b) return { text: `${sA?.name ?? a} ×4`, icons: sA ? [sA] : [] }
    if (b) {
      const sB = findSet(b)
      return { text: `${sA?.name ?? a} + ${sB?.name ?? b}`, icons: [sA, sB].filter(Boolean) }
    }
    return { text: `${sA?.name ?? a} ×2`, icons: sA ? [sA] : [] }
  }

  return (
    <section aria-label={t('card.sectionAria')} ref={ref} className="lab-team" inert={running}>
      {state.team.map((b, i) => {
        const c = members[i]
        const w = db.weapons.find((x) => x.id === b.weapon)
        const panel = panelsState.panels?.[i]
        const setInfo = setSummaryText(b.sets)
        const isDriver = state.driver === b.id
        const isZero = starts[i]
        return (
          <div
            // Follows the character, not the slot, so the banner can slide when the party is reordered.
            key={keys[i]}
            draggable
            onDragStart={() => setDragIdx(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragIdx != null && dragIdx !== i) onMove(dragIdx, i)
              setDragIdx(null)
            }}
            onDragEnd={() => setDragIdx(null)}
            className={cn(c.element, 'lab-member group', dragIdx === i && 'opacity-60')}
          >
            <span className="lab-band" aria-hidden="true">
              <StudioArt element={c.element} running={running} burst={result} burstDelay={1.1 + i * 0.14}>
                <MemberPortraitImg key={c.id} char={c} />
                <span className="lab-sheet" />
              </StudioArt>
            </span>
            <button
              type="button"
              aria-label={t('card.configAria', { name: c.name })}
              onClick={() => onEdit(i)}
              className="lab-profile"
            >
              <span className="lab-badges">
                {isDriver && <span>{t('card.driverBadge')}</span>}
                {isZero && <span className="is-zero">{t('card.zeroBadge')}</span>}
              </span>
              <Fresh value={JSON.stringify(b)} className="lab-vision">
                <ElementIcon element={c.element} />
              </Fresh>
              <strong title={c.name}>{compactName(c.name)}</strong>
              <Fresh value={`${b.level}/${b.cons}`} className="lab-level">
                {localizeElement(c.element, locale)} Lv.{b.level} · {t('card.consShort', { cons: b.cons })}
              </Fresh>
              <Fresh
                value={`${b.weapon}/${b.refine}`}
                title={t('card.weaponTitle', { name: w?.name ?? '', refine: b.refine })}
                className="lab-gear"
              >
                <GearImage item={w} />
                <span className="truncate">{w?.name}</span>
                <b>{t('card.refineShort', { refine: b.refine })}</b>
              </Fresh>
              <Fresh
                value={`${b.sets}/${b.talents}`}
                title={t('card.setTitle', { set: setInfo.text, talents: b.talents.join('/') })}
                className="lab-gear"
              >
                {setInfo.icons[0] && <GearImage item={setInfo.icons[0]} />}
                <span className="truncate">{setInfo.text}</span>
                <b>{b.talents.join('/')}</b>
              </Fresh>
            </button>

            <button
              type="button"
              disabled={panelsState.status === 'loading' && !panel}
              aria-label={t('card.viewPanelAria', { name: c.name })}
              onClick={() => {
                if (panelsState.status === 'error') {
                  onRetry()
                } else if (panel || panelsState.status === 'idle') {
                  onPanel(i)
                }
              }}
              className={cn(
                panelsExpanded && panelsState.status !== 'idle' && 'min-h-[7.75rem]',
                'lab-stats',
                panelsState.status === 'loading' && !panel ? 'cursor-wait' : 'cursor-pointer',
              )}
            >
              {!panelsExpanded ? (
                panelsState.status === 'loading' && !panel ? (
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="size-3 animate-spin shrink-0" />
                    <span className="truncate">{t('card.loadingPanel')}</span>
                  </span>
                ) : panelsState.status === 'error' && !panel ? (
                  <span className="block truncate font-medium lab-error">{t('card.panelError')}</span>
                ) : (
                  <span className="flex items-center justify-between font-medium">
                    <span className="flex items-center gap-1.5">
                      {t('card.viewPanel')}
                      {panelsState.status === 'loading' && <Loader2 className="size-3 animate-spin" />}
                    </span>
                    <ChevronRight className="size-3.5 shrink-0" />
                  </span>
                )
              ) : panelsState.status === 'idle' ? (
                <span className="flex items-center justify-between font-medium">
                  {t('card.viewPanel')} <ChevronRight className="size-3.5" />
                </span>
              ) : panelsState.status === 'loading' && !panel ? (
                <span>{t('card.loadingPanel')}</span>
              ) : panelsState.status === 'error' && !panel ? (
                <>
                  <span className="block font-medium lab-error">{t('card.panelError')}</span>
                  <span className="mt-1 block opacity-80">{panelsState.error}</span>
                </>
              ) : panel ? (
                <>
                  <span className="mb-1.5 flex items-center text-xs font-semibold">
                    {t('card.initialPanel')}
                    {panelsState.status === 'loading' && <Loader2 className="ml-1.5 size-3 animate-spin" />}
                    <span className="ml-auto flex items-center gap-0.5 text-[0.6875rem] font-medium">
                      {t('common.details')} <ChevronRight className="size-3.5" />
                    </span>
                  </span>
                  <StatGrid char={c} panel={panel} className="lab-stats-grid" />
                </>
              ) : null}
            </button>

            <div className="lab-team-actions">
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={i === 0}
                title={t('card.moveLeftTitle')}
                aria-label={t('card.moveLeftAria', { name: c.name })}
                onClick={() => onMove(i, i - 1)}
                className="lab-move"
              >
                <ArrowLeft className="size-3" />
              </Button>
              <Button
                variant="ghost"
                size="xs"
                aria-label={t('card.editBuildAria', { name: c.name })}
                onClick={() => onEdit(i)}
                className="lab-act"
              >
                <Pencil className="size-3" />
                {t('card.build')}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                aria-label={t('card.swapAria', { name: c.name })}
                onClick={() => onSwap(i)}
                className="lab-act"
              >
                <ArrowLeftRight className="size-3" />
                {t('card.swap')}
              </Button>
              {onUpgrade && (
                <Button
                  variant="ghost"
                  size="xs"
                  title={t('compare.cardUpgradeAria', { name: c.name })}
                  aria-label={t('compare.cardUpgradeAria', { name: c.name })}
                  onClick={() => onUpgrade(i)}
                  className="lab-act"
                >
                  <CircleArrowUp className="size-3" />
                  {t('compare.cardUpgrade')}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={i === 3}
                title={t('card.moveRightTitle')}
                aria-label={t('card.moveRightAria', { name: c.name })}
                onClick={() => onMove(i, i + 1)}
                className="lab-move"
              >
                <ArrowRight className="size-3" />
              </Button>
            </div>
          </div>
        )
      })}
    </section>
  )
}
