import React, { useState } from 'react'
import { ArrowLeft, ArrowLeftRight, ArrowRight, ChevronRight, Loader2, Pencil, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { compactName, GearImage, RarityStars, StatGrid } from '@/components/common/GenshinMedia'
import { StarChart, Vision } from '@/components/common/Ornaments'
import { cn } from '@/lib/utils'
import { localizeElement, useLocale, useT } from '@/lib/i18n'
import '@/lib/locales/compare'

function MemberPortraitImg({ char }) {
  const [hidden, setHidden] = useState(false)
  if (hidden) return null
  const src = char.image || `/icons/characters/${char.icon}.png`
  return (
    <img
      className="face pointer-events-none absolute -right-2 -bottom-2.5 w-[56%] max-w-[10.5rem] transition-transform duration-200 group-hover:scale-105 drop-shadow-[0_0.25rem_0.3125rem_rgba(43,51,65,0.12)]"
      alt=""
      src={src}
      onError={() => setHidden(true)}
    />
  )
}

export function TeamCards({
  db,
  state,
  members,
  starts,
  panelsState,
  panelsExpanded = false,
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
    <section
      aria-label={t('card.sectionAria')}
      className="lab-team grid grid-cols-2 gap-3 min-[880px]:grid-cols-4 lg:gap-4"
    >
      {state.team.map((b, i) => {
        const c = members[i]
        const w = db.weapons.find((x) => x.id === b.weapon)
        const panel = panelsState.panels?.[i]
        const setInfo = setSummaryText(b.sets)
        const isDriver = state.driver === b.id
        const isZero = starts[i]
        return (
          <Card
            key={`${b.id}-${i}`}
            draggable
            onDragStart={() => setDragIdx(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragIdx != null && dragIdx !== i) onMove(dragIdx, i)
              setDragIdx(null)
            }}
            onDragEnd={() => setDragIdx(null)}
            className={cn(
              c.element,
              'overflow-hidden transition-opacity',
              dragIdx === i && 'opacity-60 ring-2 ring-primary/40',
            )}
          >
            <button
              type="button"
              aria-label={t('card.configAria', { name: c.name })}
              onClick={() => onEdit(i)}
              className="portrait-banner group relative block h-[8rem] sm:h-[8.75rem] w-full cursor-pointer overflow-hidden text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <StarChart element={c.element} />
              <MemberPortraitImg char={c} />
              <span className="lab-profile relative z-10 flex h-full flex-col items-start justify-center gap-0.5 pl-3 sm:pl-3.5">
                <span className="lab-level flex flex-wrap items-center gap-1.5 text-[0.6875rem] font-semibold text-[var(--tone)]">
                  <Vision element={c.element} />
                  <span>
                    {localizeElement(c.element, locale)} Lv.{b.level} · {t('card.consShort', { cons: b.cons })}
                  </span>
                  {isDriver && (
                    <span className="rounded bg-[var(--tone)] px-1 text-[0.5625rem] text-white dark:text-[#1d2338]">
                      {t('card.driverBadge')}
                    </span>
                  )}
                  {isZero && (
                    <span className="rounded bg-[var(--danger)] px-1 text-[0.5625rem] text-white">
                      {t('card.zeroBadge')}
                    </span>
                  )}
                </span>
                <strong className="max-w-full truncate leading-snug tracking-wide text-foreground" title={c.name}>
                  {compactName(c.name)}
                </strong>
                <RarityStars item={c} className="lab-rarity" />
                <span
                  title={t('card.weaponTitle', { name: w?.name ?? '', refine: b.refine })}
                  className="flex max-w-full items-center gap-1 text-[0.6875rem] text-muted-foreground"
                >
                  <GearImage item={w} className="!w-[1.25rem] rounded-md" />
                  <span className="truncate">{w?.name}</span>
                  <span className="shrink-0 font-semibold text-foreground/80">
                    {t('card.refineShort', { refine: b.refine })}
                  </span>
                </span>
                <span
                  title={t('card.setTitle', { set: setInfo.text, talents: b.talents.join('/') })}
                  className="flex max-w-full items-center gap-1 text-[0.65625rem] text-muted-foreground"
                >
                  {setInfo.icons[0] && <GearImage item={setInfo.icons[0]} className="!w-[1rem] rounded-sm" />}
                  <span className="truncate">{setInfo.text}</span>
                  <span className="shrink-0 opacity-80">· {b.talents.join('/')}</span>
                </span>
              </span>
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
                'lab-stats block w-full px-3 sm:px-3.5 py-2.5 text-left text-xs transition-colors',
                panelsState.status === 'loading' && !panel
                  ? 'cursor-wait'
                  : 'cursor-pointer hover:bg-[color-mix(in_srgb,var(--pastel),transparent_78%)]',
              )}
            >
              {!panelsExpanded ? (
                panelsState.status === 'loading' && !panel ? (
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Loader2 className="size-3 animate-spin shrink-0" />
                    <span className="truncate">{t('card.loadingPanel')}</span>
                  </span>
                ) : panelsState.status === 'error' && !panel ? (
                  <span className="block truncate font-medium text-destructive">{t('card.panelError')}</span>
                ) : (
                  <span className="flex items-center justify-between font-medium text-[var(--tone)]">
                    <span className="flex items-center gap-1.5">
                      {t('card.viewPanel')}
                      {panelsState.status === 'loading' && (
                        <Loader2 className="size-3 animate-spin text-muted-foreground" />
                      )}
                    </span>
                    <ChevronRight className="size-3.5 shrink-0" />
                  </span>
                )
              ) : panelsState.status === 'idle' ? (
                <span className="flex items-center justify-between font-medium text-[var(--tone)]">
                  {t('card.viewPanel')} <ChevronRight className="size-3.5" />
                </span>
              ) : panelsState.status === 'loading' && !panel ? (
                <span className="text-muted-foreground">{t('card.loadingPanel')}</span>
              ) : panelsState.status === 'error' && !panel ? (
                <>
                  <span className="block font-medium text-destructive">{t('card.panelError')}</span>
                  <span className="mt-1 block text-muted-foreground">{panelsState.error}</span>
                </>
              ) : panel ? (
                <>
                  <span className="mb-1.5 flex items-center text-xs font-semibold text-foreground">
                    {t('card.initialPanel')}
                    {panelsState.status === 'loading' && (
                      <Loader2 className="ml-1.5 size-3 animate-spin text-muted-foreground" />
                    )}
                    <span className="ml-auto flex items-center gap-0.5 text-[0.6875rem] font-medium text-[var(--tone)]">
                      {t('common.details')} <ChevronRight className="size-3.5" />
                    </span>
                  </span>
                  <StatGrid char={c} panel={panel} className="lab-stats-grid" />
                </>
              ) : null}
            </button>

            <div className="lab-team-actions flex items-center gap-1 border-t border-border px-1.5 py-1.5">
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={i === 0}
                title={t('card.moveLeftTitle')}
                aria-label={t('card.moveLeftAria', { name: c.name })}
                onClick={() => onMove(i, i - 1)}
                className="size-6 text-muted-foreground"
              >
                <ArrowLeft className="size-3" />
              </Button>
              <Button
                variant="ghost"
                size="xs"
                aria-label={t('card.editBuildAria', { name: c.name })}
                onClick={() => onEdit(i)}
                className="flex-1 px-1.5 text-xs text-muted-foreground hover:text-[var(--tone)]"
              >
                <Pencil className="size-3" />
                {t('card.build')}
              </Button>
              <span className="h-3.5 w-px bg-border" aria-hidden="true" />
              <Button
                variant="ghost"
                size="xs"
                aria-label={t('card.swapAria', { name: c.name })}
                onClick={() => onSwap(i)}
                className="flex-1 px-1.5 text-xs text-muted-foreground hover:text-[var(--tone)]"
              >
                <ArrowLeftRight className="size-3" />
                {t('card.swap')}
              </Button>
              {onUpgrade && (
                <>
                  <span className="h-3.5 w-px bg-border" aria-hidden="true" />
                  <Button
                    variant="ghost"
                    size="xs"
                    title={t('compare.cardUpgradeAria', { name: c.name })}
                    aria-label={t('compare.cardUpgradeAria', { name: c.name })}
                    onClick={() => onUpgrade(i)}
                    className="flex-1 px-1.5 text-xs text-muted-foreground hover:text-primary"
                  >
                    <Sparkles className="size-3" />
                    {t('compare.cardUpgrade')}
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={i === 3}
                title={t('card.moveRightTitle')}
                aria-label={t('card.moveRightAria', { name: c.name })}
                onClick={() => onMove(i, i + 1)}
                className="size-6 text-muted-foreground"
              >
                <ArrowRight className="size-3" />
              </Button>
            </div>
          </Card>
        )
      })}
    </section>
  )
}
