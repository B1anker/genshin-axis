import React, { useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ChevronRight,
  CircleArrowUp,
  Ellipsis,
  Loader2,
  PanelTop,
  Pencil,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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
  covered = running,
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
  /** A simulation is under way. */
  running?: boolean
  /** Whether the progress panel currently covers the party cards. */
  covered?: boolean
  /** Each new result plays a burst across the lineup. */
  result?: unknown
  onEdit: (slot: number) => void
  onSwap: (slot: number) => void
  onMove: (from: number, to: number) => void
  onPanel: (slot: number) => void
  onRetry: () => void
  onUpgrade?: (slot: number) => void
}) {
  const upgradeAfterClose = useRef<number | null>(null)
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [locale] = useLocale()
  const t = useT()
  const ref = useRef<HTMLElement>(null)
  const keys = state.team.map((b, i) => `${b.id}-${state.team.slice(0, i).filter((m) => m.id === b.id).length}`)
  useGlide(ref, keys.join())
  const findSet = (id) => db.sets.find((s) => s.id === id)

  function setSummary(sets) {
    const [a, b] = (sets ?? []).filter(Boolean)
    if (!a)
      return { kind: 'none' as const, names: [] as string[], suffix: '', text: t('card.noSet'), icons: [] as any[] }
    const sA = findSet(a)
    const nameA = sA?.name ?? a
    if (a === b) {
      return { kind: 'four' as const, names: [nameA], suffix: '×4', text: `${nameA} ×4`, icons: sA ? [sA] : [] }
    }
    if (b) {
      const sB = findSet(b)
      const nameB = sB?.name ?? b
      return {
        kind: 'twoPlusTwo' as const,
        names: [nameA, nameB],
        suffix: '2+2',
        text: `${nameA} + ${nameB}`,
        icons: [sA, sB].filter(Boolean),
      }
    }
    return { kind: 'two' as const, names: [nameA], suffix: '×2', text: `${nameA} ×2`, icons: sA ? [sA] : [] }
  }

  return (
    <section aria-label={t('card.sectionAria')} ref={ref} className="lab-team" inert={covered}>
      {state.team.map((b, i) => {
        const c = members[i]
        const w = db.weapons.find((x) => x.id === b.weapon)
        const panel = panelsState.panels?.[i]
        const setInfo = setSummary(b.sets)
        const loading = panelsState.status === 'loading' && !panel
        const retry = panelsState.status === 'error'
        const viewPanel = () => {
          if (retry) onRetry()
          else if (panel || panelsState.status === 'idle') onPanel(i)
        }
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
                {setInfo.icons.length === 2 ? (
                  <span className="lab-gear-pair" aria-hidden="true">
                    <GearImage item={setInfo.icons[0]} />
                    <GearImage item={setInfo.icons[1]} />
                  </span>
                ) : (
                  setInfo.icons[0] && <GearImage item={setInfo.icons[0]} />
                )}
                {setInfo.kind === 'none' ? (
                  <span className="min-w-0 flex-1 truncate">{setInfo.text}</span>
                ) : setInfo.kind === 'twoPlusTwo' ? (
                  <span className="lab-gear-set">
                    <span className="min-w-0 truncate">{setInfo.names[0]}</span>
                    <span className="shrink-0 text-[var(--stage-ink-soft)]">+</span>
                    <span className="min-w-0 truncate">{setInfo.names[1]}</span>
                    <span className="lab-gear-count">{setInfo.suffix}</span>
                  </span>
                ) : (
                  <span className="lab-gear-set">
                    <span className="min-w-0 truncate">{setInfo.names[0]}</span>
                    <span className="lab-gear-count">{setInfo.suffix}</span>
                  </span>
                )}
                <b>{b.talents.join('/')}</b>
              </Fresh>
            </button>

            {panelsExpanded && (
              <button
                type="button"
                disabled={loading}
                aria-label={t('card.viewPanelAria', { name: c.name })}
                onClick={viewPanel}
                className={cn('lab-stats', panelsState.status !== 'idle' && 'min-h-[7.75rem]')}
              >
                {loading ? (
                  <span>{t('card.loadingPanel')}</span>
                ) : retry ? (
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
                ) : (
                  t('card.viewPanel')
                )}
              </button>
            )}

            <div className="lab-team-actions">
              <Button
                variant="ghost"
                size="xs"
                aria-label={t('card.editBuildAria', { name: c.name })}
                onClick={() => onEdit(i)}
                className="lab-act"
              >
                <Pencil />
                {t('card.build')}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                aria-label={t('card.swapAria', { name: c.name })}
                onClick={() => onSwap(i)}
                className="lab-act"
              >
                <ArrowLeftRight />
                {t('card.swap')}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="lab-member-more"
                    aria-label={t('card.more', { name: c.name })}
                    title={[
                      t('card.viewPanel'),
                      onUpgrade && t('report.tabUpgrades'),
                      t('card.moveLeftTitle'),
                      t('card.moveRightTitle'),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  >
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className={cn('lab-menu', c.element)}
                  onCloseAutoFocus={(event) => {
                    // Let the report take focus after the menu releases its scroll lock.
                    if (upgradeAfterClose.current !== i) return
                    upgradeAfterClose.current = null
                    event.preventDefault()
                    onUpgrade?.(i)
                  }}
                >
                  <DropdownMenuLabel>{c.name}</DropdownMenuLabel>
                  <DropdownMenuItem disabled={loading} onSelect={viewPanel}>
                    <PanelTop />
                    {t(loading ? 'card.loadingPanel' : retry ? 'card.panelError' : 'card.viewPanel')}
                  </DropdownMenuItem>
                  {onUpgrade && (
                    <DropdownMenuItem
                      aria-label={t('compare.cardUpgradeAria', { name: c.name })}
                      onSelect={() => {
                        upgradeAfterClose.current = i
                      }}
                    >
                      <CircleArrowUp />
                      {t('report.tabUpgrades')}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={i === 0}
                    aria-label={t('card.moveLeftAria', { name: c.name })}
                    onSelect={() => onMove(i, i - 1)}
                  >
                    <ArrowLeft />
                    {t('card.moveLeftTitle')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={i === state.team.length - 1}
                    aria-label={t('card.moveRightAria', { name: c.name })}
                    onSelect={() => onMove(i, i + 1)}
                  >
                    <ArrowRight />
                    {t('card.moveRightTitle')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        )
      })}
    </section>
  )
}
