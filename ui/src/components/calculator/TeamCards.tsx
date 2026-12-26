import React, { useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { compactName, GearImage, StatGrid } from '@/components/common/GenshinMedia'
import { localizeElement, useLocale, useT } from '@/lib/i18n'
import '@/lib/locales/compare'
import { cn } from '@/lib/utils'
import { fmt } from '@shared/format.ts'
import { ElementIcon } from './PartyArt'
import { LaneRuler, RotationLane } from './RotationLane'

function MemberPortraitImg({ char }) {
  const [hidden, setHidden] = useState(false)
  if (hidden) return null
  const src = char.image || `/icons/characters/${char.icon}.png`
  return <img className="face" alt="" src={src} onError={() => setHidden(true)} />
}

/** The team as a sheet: one row per member, with their build, their part of the rotation and their damage. */
export function TeamCards({
  db,
  state,
  members,
  starts,
  panelsState,
  panelsExpanded = false,
  result = null,
  stale = false,
  onEdit,
  onSwap,
  onMove,
  onPanel,
  onRetry,
  onTimeline,
  onUpgrade = undefined,
  children,
}: {
  db: any
  state: any
  members: any[]
  starts: boolean[]
  panelsState: any
  panelsExpanded?: boolean
  /** The latest simulation, whose rotation is drawn beside the team. */
  result?: any
  /** The team or its settings changed since `result`. */
  stale?: boolean
  onEdit: (slot: number) => void
  onSwap: (slot: number) => void
  onMove: (from: number, to: number) => void
  onPanel: (slot: number) => void
  onRetry: () => void
  onTimeline?: () => void
  onUpgrade?: (slot: number) => void
  /** Closing row with the team's total. */
  children?: React.ReactNode
}) {
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [locale] = useLocale()
  const t = useT()
  const findSet = (id) => db.sets.find((s) => s.id === id)
  const seconds = result?.best.duration ?? state.duration
  const peak = result ? Math.max(1, ...result.best.characters.map((c) => c.dps)) : 1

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
    <section aria-label={t('card.sectionAria')} className={cn('lab-sheet', stale && 'lab-sheet-stale')}>
      <div className="lab-sheet-head">
        <span>{t('sheet.member')}</span>
        <span className="lab-lane-head">
          <LaneRuler seconds={seconds} />
        </span>
        <span>{t('report.charDps')}</span>
      </div>
      {state.team.map((b, i) => {
        const c = members[i]
        const w = db.weapons.find((x) => x.id === b.weapon)
        const panel = panelsState.panels?.[i]
        const loading = panelsState.status === 'loading'
        const setInfo = setSummaryText(b.sets)
        // A replaced member has no part in the last result.
        const slot = result ? result.best.characters.findIndex((x) => x.id === b.id) : -1
        const share = slot < 0 ? null : result.best.characters[slot]
        return (
          <div
            key={`${b.id}-${i}`}
            draggable
            onDragStart={() => setDragIdx(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragIdx != null && dragIdx !== i) onMove(dragIdx, i)
              setDragIdx(null)
            }}
            onDragEnd={() => setDragIdx(null)}
            className={cn(c.element, 'lab-row', dragIdx === i && 'opacity-50')}
          >
            <div className="lab-member">
              <button
                type="button"
                aria-label={t('card.configAria', { name: c.name })}
                onClick={() => onEdit(i)}
                className="lab-member-edit"
              >
                <ElementIcon element={c.element} className="lab-emblem" />
                <span className="lab-portrait">
                  <MemberPortraitImg char={c} />
                </span>
                <span className="lab-name">
                  <strong title={c.name}>{compactName(c.name)}</strong>
                  <span>
                    {localizeElement(c.element, locale)} Lv.{b.level} · {t('card.consShort', { cons: b.cons })} ·{' '}
                    {b.talents.join('/')}
                  </span>
                  {state.driver === b.id && <em>{t('card.driverBadge')}</em>}
                  {starts[i] && <em>{t('card.zeroBadge')}</em>}
                </span>
                <span className="lab-gear">
                  <span title={t('card.weaponTitle', { name: w?.name ?? '', refine: b.refine })}>
                    <GearImage item={w} />
                    <span>{w?.name}</span> {t('card.refineShort', { refine: b.refine })}
                  </span>
                  <span title={t('card.setTitle', { set: setInfo.text, talents: b.talents.join('/') })}>
                    {setInfo.icons[0] && <GearImage item={setInfo.icons[0]} />}
                    <span>{setInfo.text}</span>
                  </span>
                </span>
              </button>
              <div className="lab-member-actions">
                <button type="button" aria-label={t('card.editBuildAria', { name: c.name })} onClick={() => onEdit(i)}>
                  {t('card.build')}
                </button>
                <button type="button" aria-label={t('card.swapAria', { name: c.name })} onClick={() => onSwap(i)}>
                  {t('card.swap')}
                </button>
                {onUpgrade && (
                  <button
                    type="button"
                    title={t('compare.cardUpgradeAria', { name: c.name })}
                    aria-label={t('compare.cardUpgradeAria', { name: c.name })}
                    onClick={() => onUpgrade(i)}
                  >
                    {t('compare.cardUpgrade')}
                  </button>
                )}
                <button
                  type="button"
                  title={t('card.viewPanel')}
                  disabled={loading && !panel}
                  aria-label={t('card.viewPanelAria', { name: c.name })}
                  onClick={() => {
                    if (panelsState.status === 'error') onRetry()
                    else if (panel || panelsState.status === 'idle') onPanel(i)
                  }}
                >
                  {panelsState.status === 'error' && !panel
                    ? t('card.panelError')
                    : loading && !panel
                      ? t('card.loadingPanel')
                      : t('sheet.panel')}
                </button>
                <span className="lab-move">
                  <button
                    type="button"
                    disabled={i === 0}
                    title={t('card.moveLeftTitle')}
                    aria-label={t('card.moveLeftAria', { name: c.name })}
                    onClick={() => onMove(i, i - 1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    type="button"
                    disabled={i === state.team.length - 1}
                    title={t('card.moveRightTitle')}
                    aria-label={t('card.moveRightAria', { name: c.name })}
                    onClick={() => onMove(i, i + 1)}
                  >
                    <ArrowDown />
                  </button>
                </span>
              </div>
            </div>
            <RotationLane
              sample={slot < 0 ? null : result.sample}
              slot={slot}
              seconds={seconds}
              name={c.name}
              onOpen={onTimeline}
            />
            <div className="lab-row-dps">
              {share && (
                <>
                  <strong>{fmt(share.dps)}</strong>
                  <span>{((100 * share.dps) / result.best.dps).toFixed(1)}%</span>
                  <i style={{ width: `${(100 * share.dps) / peak}%` }} />
                </>
              )}
            </div>
            {panelsExpanded && panel && (
              <div className="lab-stats">
                <StatGrid char={c} panel={panel} className="lab-stats-grid" />
              </div>
            )}
          </div>
        )
      })}
      {children}
    </section>
  )
}
