import React, { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowLeftRight,
  ChartNoAxesColumn,
  ChartPie,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Crown,
  Download,
  Droplets,
  GanttChart,
  Gem,
  ListOrdered,
  PanelsTopLeft,
  Pin,
  Swords,
  Zap,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { CountUp, nth } from '@/components/common/Motion'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { ReportBar, useSteadyTabs } from './ReportBar'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { Avatar } from '@/components/common/GenshinMedia'
import { Empty, Hint, Who } from '@/components/common/Themed'
import { HitListView } from '@/components/common/HitListView'
import { ElementIcon } from './PartyArt'
import { TimelineView } from '@/components/timeline/TimelineView'
import { EnergyPanelView } from './EnergyPanels'
import { AuraLogView } from './AuraLogView'
import { CompareView } from './CompareView'
import { OpeningRotation } from './OpeningRotation'
import { abilityName } from '@shared/combat/ability-names.ts'
import { dec, fmt } from '@shared/format.ts'
import { gameText, localizeReaction, useLocale, useT } from '@/lib/i18n'
import '@/lib/locales/dialogs'
import '@/lib/locales/compare'
import { buildCompareSnapshot } from '@lib/compare.ts'

const warningNames = {
  swap_cd: '切人冷却',
  burst_cd: '爆发冷却',
  skill_cd: '战技冷却',
  insufficient_stamina: '体力不足',
  insufficient_energy: '能量不足',
  incomplete_characters: '角色机制不完整',
}
const sortDesc = (a, b) => b[1] - a[1]
const percentage = (n, total) => (total ? ((100 * n) / total).toFixed(1) + '%' : '0%')

const reactionElements: Record<string, string> = {
  bloom: 'dendro',
  bountifulcore: 'dendro',
  hyperbloom: 'dendro',
  lunarbloom: 'dendro',
  burgeon: 'pyro',
  burning: 'pyro',
  overload: 'pyro',
  electrocharged: 'electro',
  lunarcharged: 'electro',
  superconduct: 'cryo',
  'stellar-conduct': 'cryo',
  'stellar-swirl': 'anemo',
  lunarcrystallize: 'geo',
  shatter: 'physical',
}

function sourceElement(key: string, fallback: string) {
  if (key.startsWith('swirl-')) return key.slice(6)
  if (Object.hasOwn(reactionElements, key)) return reactionElements[key]
  return fallback
}

export function dominantDamageElement(best: any, chars: any[]): string {
  const totals: Record<string, number> = {}
  const list = best?.characters ?? []
  for (let i = 0; i < list.length; i++) {
    const c = list[i]
    const charElem = chars[i]?.element || 'physical'
    const entries = c?.sources ? Object.entries(c.sources) : []
    if (entries.length) {
      for (const [key, val] of entries) {
        const dmg = Number(val) || 0
        if (dmg <= 0) continue
        const elem = sourceElement(key, charElem)
        totals[elem] = (totals[elem] ?? 0) + dmg
      }
    } else if (c?.dps > 0) {
      totals[charElem] = (totals[charElem] ?? 0) + c.dps
    }
  }
  let topElem = chars?.[0]?.element || 'physical'
  let topVal = -1
  for (const [elem, val] of Object.entries(totals)) {
    if (val > topVal) {
      topVal = val
      topElem = elem
    }
  }
  return topElem
}

function aggregateSeconds(damageArr, duration, bucketFrames) {
  if (!Array.isArray(damageArr) || !duration) return null
  const arr = Array(duration).fill(0)
  damageArr.forEach((v, i) => {
    arr[Math.min(arr.length - 1, Math.floor((i * (bucketFrames || 60)) / 60))] += v
  })
  return arr
}

/** What each tab answers. */
const tabIcons = {
  overview: ChartNoAxesColumn,
  compare: ArrowLeftRight,
  upgrades: Gem,
  timeline: GanttChart,
  energy: Zap,
  hits: Swords,
  ranking: ListOrdered,
  stats: ChartPie,
  aura: Droplets,
}
const tabNotes = {
  compare: 'report.note.compare',
  upgrades: 'report.note.upgrades',
  overview: 'report.note.overview',
  timeline: 'report.note.timeline',
  energy: 'report.note.energy',
  hits: 'report.note.hits',
  ranking: 'report.note.ranking',
  stats: 'report.note.stats',
  aura: 'report.note.aura',
}

export function DpsAreaChart({ best, baseline = null, element = '', onJumpSecond = null, compact = false }) {
  const t = useT()
  const [hoverIdx, setHoverIdx] = useState(null)
  const damage = useMemo(() => aggregateSeconds(best.damage, best.duration, best.bucketFrames) ?? [], [best])
  const baseDamage = useMemo(
    () =>
      baseline?.damage && baseline.duration === best.duration
        ? aggregateSeconds(baseline.damage, baseline.duration, baseline.bucketFrames)
        : null,
    [baseline, best.duration],
  )

  const max = Math.max(...damage, ...(baseDamage ?? []), 1)
  const peakIdx = damage.reduce((bestIdx, v, idx, arr) => (v > arr[bestIdx] ? idx : bestIdx), 0)
  const toPoints = (arr) => arr.map((v, i) => [(i * 600) / Math.max(1, arr.length - 1), 102 - (94 * v) / max])
  const points = toPoints(damage)
  const path = 'M' + points.map((p) => p.join(',')).join(' L')
  const basePath = baseDamage
    ? 'M' +
      toPoints(baseDamage)
        .map((p) => p.join(','))
        .join(' L')
    : ''

  const chart = (
    <svg
      viewBox="0 0 600 108"
      preserveAspectRatio="none"
      role="img"
      aria-label={t('report.chartAria', { max: fmt(max) })}
      className={cn(
        element,
        'lab-damage-graph',
        compact ? 'lab-spark' : 'block h-[var(--plot-height)] w-full overflow-visible',
      )}
    >
      {!compact &&
        [8, 55, 102].map((y, idx) => (
          <path
            key={y}
            d={`M0 ${y}h600`}
            stroke="var(--border)"
            strokeOpacity={idx === 2 ? '0.95' : '0.65'}
            strokeDasharray={idx === 2 ? undefined : '3 4'}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      <path d={`${path}L600 102H0Z`} fill="var(--chart-fill, var(--primary))" fillOpacity={compact ? 0.24 : 0.2} />
      {basePath && (
        <path
          d={basePath}
          fill="none"
          stroke="var(--muted-foreground)"
          strokeOpacity="0.72"
          strokeWidth="1.6"
          strokeDasharray="4 3"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      )}
      <path
        d={path}
        fill="none"
        stroke="var(--chart-line, var(--primary))"
        strokeWidth={compact ? 1.65 : 2.15}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  )
  if (compact) return chart
  const peakPoint = points[peakIdx]
  const activePoint = hoverIdx != null ? points[hoverIdx] : null
  const secondAt = (e: React.MouseEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect()
    const fraction = Math.min(1, Math.max(0, (e.clientX - left) / width))
    return Math.round(fraction * (points.length - 1))
  }
  return (
    <div className={cn(element, 'lab-chart-frame mt-3 pt-1')}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground/80">
          {element && <ElementIcon element={element} className="size-3" />}
          {t('report.chartHeader', { max: fmt(max) })}
        </span>
        <span className="flex items-center gap-2.5">
          {basePath && (
            <>
              <span className="inline-flex items-center gap-1 font-medium text-[var(--chart-ink,var(--primary))]">
                <i className="inline-block h-[2px] w-3 rounded-full bg-[var(--chart-line,var(--primary))]" />
                {t('report.currentLegend')}
              </span>
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <i className="inline-block w-3 border-t-2 border-dashed border-muted-foreground/75" />
                {t('report.baselineLegend')}
              </span>
            </>
          )}
          {onJumpSecond && (
            <button
              type="button"
              className="lab-timeline-link"
              title={t('report.clickToTimeline')}
              onClick={() => onJumpSecond(0)}
            >
              <GanttChart />
              {t('report.tabTimeline')}
            </button>
          )}
        </span>
      </div>
      <div
        className={cn('relative mt-1.5 select-none', onJumpSecond && 'cursor-pointer')}
        onPointerMove={(e) => setHoverIdx(secondAt(e))}
        onPointerLeave={() => setHoverIdx(null)}
        onClick={(e) => onJumpSecond?.(secondAt(e))}
      >
        {chart}
        <span aria-hidden="true" className="mo-scan" />
        {peakPoint && hoverIdx == null && (
          <span
            aria-hidden="true"
            className="mo-peak pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-card bg-[var(--chart-line,var(--primary))] shadow-2xs"
            style={{
              left: `${peakPoint[0] / 6}%`,
              top: `calc(var(--plot-height) * ${peakPoint[1] / 108})`,
            }}
          />
        )}
        <div className="mt-1 flex justify-between text-[0.6875rem] text-muted-foreground/90">
          {[0, 0.25, 0.5, 0.75, 1].map((n) => (
            <span key={n}>{dec(n * best.duration)}s</span>
          ))}
        </div>
        {hoverIdx != null && activePoint && (
          <>
            <div
              className="pointer-events-none absolute top-0 h-[var(--plot-height)] border-r border-dashed border-[var(--chart-line,var(--primary))]/75"
              style={{ left: activePoint[0] / 6 + '%' }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-[var(--chart-line,var(--primary))] shadow-xs"
              style={{
                left: `${activePoint[0] / 6}%`,
                top: `calc(var(--plot-height) * ${activePoint[1] / 108})`,
              }}
            />
            <div
              className="pointer-events-none absolute -top-2 z-10 rounded-lg border border-border bg-popover px-2.5 py-1 text-xs font-medium text-popover-foreground shadow-md whitespace-nowrap"
              style={{
                left: `clamp(0px, calc(${activePoint[0] / 6}% - 3.625rem), calc(100% - 11.5rem))`,
              }}
            >
              <span className="text-muted-foreground">
                {hoverIdx}–{hoverIdx + 1}s
              </span>{' '}
              · <b className="text-[var(--chart-ink,var(--foreground))]">{fmt(damage[hoverIdx])}</b>
              {baseDamage ? (
                <span className="text-muted-foreground">
                  {t('report.baselineTooltip', { val: fmt(baseDamage[hoverIdx]) })}
                </span>
              ) : (
                ''
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function SearchNote({ data }) {
  const t = useT()
  const { optimization: o, firstPass, best: b } = data
  const gain = b.dps - firstPass
  const close = gain < (2 * Math.hypot(o.initial.sd, b.sd)) / Math.sqrt(b.iterations)
  return (
    <div className="lab-search mo-rise">
      <b>{t('report.searchCount', { count: data.ranking.length })}</b>
      <span className="font-medium">
        {gain > 0
          ? t('report.searchImproved', {
              first: fmt(firstPass),
              best: fmt(b.dps),
              close: close ? t('report.searchClose') : '',
            })
          : t('report.searchKept')}
      </span>
      {o.reserveGuard && <Badge variant="secondary">{t('report.reserveGuard')}</Badge>}
    </div>
  )
}

/** A figure for one character, with a bar that places it among the team's. */
function Figure({ value, all, element, format }) {
  const max = Math.max(...all)
  return (
    <span className={cn(element, 'lab-figure', value > 0 && value === max && 'is-top')}>
      {format(value)}
      <i aria-hidden="true">
        <i style={{ width: percentage(value, max) }} />
      </i>
    </span>
  )
}

function StatsTab({ best, chars }) {
  const [locale] = useLocale()
  const t = useT()
  const totals: Record<string, number> = {}
  for (const c of best.characters) {
    for (const [key, v] of Object.entries(c.reactions)) totals[key] = (totals[key] ?? 0) + Number(v)
  }
  const special = { mavuika: t('report.usesFightingSpirit'), skirk: t('report.usesSerpentsSubtlety') }
  const rate = (v: number) => dec(v * 100) + '%'
  const rows: [string, (c: any) => number, (v: number) => React.ReactNode][] = [
    [t('report.skillUses'), (c) => c.actions.skill, dec],
    [t('report.burstUses'), (c) => c.actions.burst, dec],
    [t('report.endEnergy'), (c) => (special[c.id] ? 0 : c.energy), dec],
    [t('stat.atk'), (c) => c.snapshot[5], fmt],
    [t('stat.hp'), (c) => c.snapshot[3], fmt],
    [t('stat.def'), (c) => c.snapshot[2], fmt],
    [t('stat.em'), (c) => c.snapshot[8], fmt],
    [t('stat.cr'), (c) => c.snapshot[9], rate],
    [t('stat.cd'), (c) => c.snapshot[10], rate],
    [t('stat.er'), (c) => c.snapshot[7], rate],
  ]

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="lab-title">
          {t('report.reactions')}
          <small>{t('report.reactionsDesc', { duration: best.duration })}</small>
        </h3>
        {Object.keys(totals).length ? (
          <div className="lab-reactions">
            {Object.entries(totals)
              .sort(sortDesc)
              .map(([key, total]) => {
                const name = localizeReaction(key, locale)
                const element = sourceElement(key, 'physical')
                return (
                  <div key={key} className={element}>
                    <strong>
                      <ElementIcon element={element} />
                      {name === key ? t('report.otherReaction') : name}
                    </strong>
                    <em>{dec(total)}</em>
                    <div className="lab-reaction-parts">
                      {best.characters.map((c, i) =>
                        c.reactions[key] ? (
                          <span
                            key={c.id}
                            title={`${chars[i].name} · ${dec(c.reactions[key])}`}
                            className={chars[i].element}
                            style={{ ...nth(i), flexGrow: c.reactions[key] }}
                          >
                            <Avatar char={chars[i]} />
                            {dec(c.reactions[key])}
                          </span>
                        ) : null,
                      )}
                    </div>
                  </div>
                )
              })}
          </div>
        ) : (
          <Empty icon={Droplets}>{t('report.noReactions')}</Empty>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="lab-title">
          {t('report.skillsAndPanels')}
          <Hint label={t('common.details')}>{t('report.snapshotNote')}</Hint>
        </h3>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('report.statItem')}</TableHead>
              {chars.map((c) => (
                <TableHead key={c.id}>
                  <Who char={c} />
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(([label, valueOf, format], row) => {
              const all = best.characters.map(valueOf)
              return (
                <TableRow key={label} style={nth(row)}>
                  <TableCell>{label}</TableCell>
                  {best.characters.map((c, i) => (
                    <TableCell key={c.id}>
                      {row === 2 && special[c.id] ? (
                        <span className="text-xs text-muted-foreground">{special[c.id]}</span>
                      ) : (
                        <Figure value={all[i]} all={all} element={chars[i].element} format={format} />
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </section>

      <section className="space-y-3">
        <h3 className="lab-title">{t('report.damageSources')}</h3>
        <div className="lab-sources">
          {best.characters.map((c, i) => (
            <CharacterSources key={c.id} char={chars[i]} charStats={c} />
          ))}
        </div>
      </section>
    </div>
  )
}

const shownSources = 4

function CharacterSources({ char, charStats }) {
  const [locale] = useLocale()
  const t = useT()
  const [open, setOpen] = useState(false)
  const sources = Object.entries(charStats.sources).sort(sortDesc)
  const hidden = sources.length - shownSources
  return (
    <article className={cn(char.element, 'lab-source')}>
      <header>
        <Who char={char} />
        <strong>
          <CountUp value={charStats.dps} />
        </strong>
      </header>
      {(open ? sources : sources.slice(0, shownSources)).map(([key, dps], i) => {
        const share = percentage(dps, charStats.dps)
        const reaction = localizeReaction(key, locale)
        const name = reaction !== key ? reaction : gameText(abilityName(charStats.id, key, undefined), locale)
        return (
          <div key={key} className={cn(sourceElement(key, char.element || 'physical'), 'lab-source-row')}>
            <span className="truncate" title={name}>
              {name}
            </span>
            <span>
              <i className="lab-share-fill block h-full" style={{ ...nth(i % shownSources), width: share }} />
            </span>
            <small>{share}</small>
            <b>{fmt(dps)}</b>
          </div>
        )
      })}
      {hidden > 0 && (
        <button type="button" className="lab-more-rows" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t('common.showLess') : t('common.showMore', { count: hidden })}
          <ChevronDown className="lab-caret" />
        </button>
      )}
    </article>
  )
}

const shownRanks = 12

function RankingTab({ data, chars }) {
  const [locale] = useLocale()
  const t = useT()
  const [copied, setCopied] = useState(false)
  const [open, setOpen] = useState(false)
  const { ranking: rows, best: b, optimization: o } = data
  const charOf = (id) => chars.find((c) => c.id === id)
  const missing = o.traced < o.leaders ? t('rank.missingTrace', { count: o.leaders - o.traced }) : ''
  const refined = data.refined - o.timed
  const strategy = refined ? t('rank.refinedExtra', { count: refined }) : ''
  const recovery = rows.find((r) => r.kind === 'adaptive')
  const original = rows.find((r) => r.kind !== 'adaptive' && r.kind !== 'policy')
  const prior = rows.find((r) => r.kind !== 'policy')
  const drivers = new Set(rows.map((r) => r.driver)).size
  const lowest = Math.min(...rows.map((r) => r.dps))

  const pair = (a, c) =>
    dec(a) === dec(c) ? (
      dec(c)
    ) : (
      <>
        {dec(a)} → <b className="text-primary">{dec(c)}</b>
      </>
    )

  function handleExport() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([data.config], { type: 'text/plain' }))
    link.download = 'axis-team.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(data.config)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* ignore */
    }
  }

  const visibleRows = open ? rows : rows.slice(0, shownRanks)
  const hasRetestedRows = visibleRows.some((r) => r.retested)
  const firstUnretestedIdx = hasRetestedRows ? visibleRows.findIndex((r) => !r.retested) : -1

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="lab-title">
          {t(o.retested ? 'rank.rankingHeadingRetested' : 'rank.rankingHeading')}
          <Hint label={t('common.details')}>
            {data.close ? t('rank.closeWarning') : ''}
            {o.retested ? t('rank.retestNote') + ' ' : ''}
            {t('rank.rankingNote')}
            {chars.some((c) => c.id === 'danica') && t('rank.danicaNote')}
          </Hint>
        </h3>
        <SearchNote data={data} />
        <div className="lab-ranks">
          <div className="lab-rank is-head">
            <span />
            <span>{t('rank.colStrategy')}</span>
            <span>{t('rank.colOrder')}</span>
            <span>{t('rank.colAvgDps')}</span>
            <span>{t('rank.colGap')}</span>
            <span>{t('rank.colSd')}</span>
          </div>
          <ol className="mo-cascade">
            {visibleRows.map((r, i) => {
              const [plan, ...tweaks] = gameText(r.title, locale).split(' · ')
              const order = drivers > 1 ? [r.driver, ...r.order] : r.order
              return (
                <React.Fragment key={i}>
                  {i === firstUnretestedIdx && (
                    <li role="presentation" className="lab-rank-divider">
                      {t('rank.unretestedDivider')}
                    </li>
                  )}
                  <li className={cn('lab-rank', i < 3 && 'is-podium', i === 0 && 'is-best', i === 2 && 'is-third')}>
                    <em>{i + 1}</em>
                    <div className="lab-rank-plan">
                      <b>{plan}</b>
                      {tweaks.map((tweak, j) => (
                        <span key={j}>{tweak}</span>
                      ))}
                      {r.retested && (
                        <span className="is-checked">
                          <Check aria-hidden="true" />
                          {t('rank.retestedBadge')}
                        </span>
                      )}
                    </div>
                    <div className="lab-rank-order" title={order.map((id) => charOf(id)?.name ?? id).join(' → ')}>
                      {order.map((id, j) => (
                        <React.Fragment key={id}>
                          {j > 0 && <ChevronRight aria-hidden="true" />}
                          <Avatar char={charOf(id)} />
                        </React.Fragment>
                      ))}
                    </div>
                    <div className="lab-rank-dps">
                      <span>
                        <b>{fmt(r.dps)}</b>
                        {r.retested && r.searchDps != null && Math.abs(r.searchDps - r.dps) >= 0.5 && (
                          <small>{t('rank.searchDpsHint', { dps: fmt(r.searchDps) })}</small>
                        )}
                      </span>
                      {/* From just under the lowest result: from zero, every bar would look the same. */}
                      <i aria-hidden="true">
                        <i style={{ ...nth(i), width: percentage(r.dps - lowest * 0.97, b.dps - lowest * 0.97) }} />
                      </i>
                    </div>
                    <span>
                      {r.dps <= b.dps ? percentage(b.dps - r.dps, b.dps) : '+' + percentage(r.dps - b.dps, b.dps)}
                    </span>
                    <span className="text-muted-foreground">{fmt(r.sd)}</span>
                  </li>
                </React.Fragment>
              )
            })}
          </ol>
          {rows.length > shownRanks && (
            <button type="button" className="lab-more-rows" aria-expanded={open} onClick={() => setOpen(!open)}>
              {open ? t('common.showLess') : t('common.showMore', { count: rows.length - shownRanks })}
              <ChevronDown className="lab-caret" />
            </button>
          )}
        </div>
      </section>

      {b.dps !== data.firstPass && (
        <section className="space-y-3">
          <h3 className="lab-title">{t('rank.diffHeader')}</h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('report.colChar')}</TableHead>
                <TableHead>{t('rank.eCount')}</TableHead>
                <TableHead>{t('rank.qCount')}</TableHead>
                <TableHead className="text-left whitespace-normal">{t('rank.avgTriggers')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {b.characters.map((c, i) => {
                const prev = o.initial.characters[i]
                const keys = [...new Set([...Object.keys(prev.reactions), ...Object.keys(c.reactions)])]
                return (
                  <TableRow key={c.id}>
                    <TableCell>
                      <Who char={chars[i]} />
                    </TableCell>
                    <TableCell>{pair(prev.actions.skill, c.actions.skill)}</TableCell>
                    <TableCell>{pair(prev.actions.burst, c.actions.burst)}</TableCell>
                    <TableCell className="text-left whitespace-normal">
                      {keys.length
                        ? keys.map((k) => (
                            <span key={k} className="mr-3.5 inline-block whitespace-nowrap">
                              {localizeReaction(k, locale)} {pair(prev.reactions[k], c.reactions[k])}
                            </span>
                          ))
                        : '—'}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </section>
      )}

      <details className="lab-fold">
        <summary>
          <ListOrdered />
          {t('rank.howSearched')}
          <ChevronDown className="lab-caret" />
        </summary>
        <div className="max-w-4xl space-y-2 pb-2 text-[0.8125rem] leading-relaxed text-muted-foreground">
          <p>
            {t('rank.summary1', {
              initial: o.initialCount,
              strategy,
              timed: o.timed - (o.policy ?? 0),
              missing,
              iters: o.searchIterations ?? b.iterations,
              duration: b.duration,
            })}{' '}
            {o.retested &&
              t('rank.retestSummary', {
                count: o.retestCount ?? rows.filter((r) => r.retested).length,
                iters: o.retestIterations ?? b.iterations,
              })}
          </p>
          {recovery && (
            <p>
              {t('rank.adaptiveSummary', {
                count: o.adaptive,
                adaptiveDps: fmt(recovery.dps),
                origDps: fmt(original.dps),
              })}
            </p>
          )}
          {o.policy > 0 && prior && (
            <p>
              {t('rank.policySummary', { count: o.policy })}
              {b.dps > prior.dps
                ? t('rank.policyImproved', { from: fmt(prior.dps), to: fmt(b.dps) })
                : t('rank.policyKept')}
            </p>
          )}
        </div>
      </details>

      <details className="lab-fold">
        <summary>
          <Download />
          {t('rank.configHeading')}
          <ChevronDown className="lab-caret" />
        </summary>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleCopy}>
              {copied ? <Check className="mo-pop size-3.5 text-primary" /> : <Copy className="size-3.5" />}
              {copied ? t('common.copied') : t('rank.copyConfig')}
            </Button>
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download className="size-3.5" />
              {t('rank.exportConfig')}
            </Button>
            <p className="ml-auto text-xs text-muted-foreground">
              {data.engine} · {t('rank.version')} <code title={data.version}>{data.version?.slice(0, 12)}</code>
              {' · '}
              {t('rank.firstSeed')} {data.optimization?.firstSeed}
              {data.optimization?.evalSeed != null && ` · ${t('rank.evalSeed')} ${data.optimization.evalSeed}`}
              {' · '}
              {t('rank.sampleSeed')} {data.sample?.seed}
            </p>
          </div>
          {data.optimization?.diagnostics?.length > 0 && (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {data.optimization.diagnostics.map((d) => (
                <li key={d.driver}>
                  {charOf(d.driver)?.name ?? d.driver} · {d.seed}
                  {d.failed ? t('rank.diagFailed') : !d.traced ? t('rank.diagNoTrace') : ''}
                </li>
              ))}
              <li>{t('rank.diagSample', { dps: fmt(data.sample.dps), total: fmt(data.sample.totalDamage) })}</li>
            </ul>
          )}
          <pre className="max-h-[32rem] overflow-auto rounded-xl border border-border bg-card p-4 text-xs leading-relaxed thin-scrollbar">
            {data.config}
          </pre>
        </div>
      </details>
    </div>
  )
}

interface ReportProps {
  data: any
  chars: any[]
  /** Every known character, for teams other than the current one. */
  catalog?: any[]
  /** Present only when a distinct, up-to-date B can be compared. */
  baseline: any
  currentSnapshot?: any
  fixedSnapshot?: any
  editor?: React.ReactNode
  upgrades?: React.ReactNode
  stale?: boolean
  staleLabel?: string
  comparingPrevious?: boolean
  onRefresh?: () => void
  refreshLabel?: string
  onReverify?: (() => void) | null
  reverifying?: boolean
  tab?: string
  /** Changes the tab where it is. */
  setTab: (tab: string) => void
  /** Changes the tab and brings it into view. */
  openTab?: (tab: string) => void
}

export function ReportView(props: ReportProps) {
  const { data, tab = 'overview', setTab, editor, upgrades } = props
  const t = useT()
  const traceAvailable =
    !!data && !data.sample?.trace?.warning && data.sample?.trace?.frames === data.best.duration * 60
  const tabLabels = {
    overview: t('report.tabOverview'),
    compare: t('report.tabCompare'),
    upgrades: t('report.tabUpgrades'),
    timeline: t('report.tabTimeline'),
    energy: t('report.tabEnergy'),
    aura: t('report.tabAura'),
    stats: t('report.tabStats'),
    ranking: t('report.tabRanking'),
    hits: t('report.tabHits'),
  }

  const activeTab = !traceAvailable && (tab === 'aura' || tab === 'energy') ? 'overview' : tab
  const primaryTabs = [...(data ? ['overview'] : []), ...(editor || data ? ['compare'] : []), 'upgrades']
  const groups = [
    { title: t('report.replayGroup'), views: ['timeline', 'hits', ...(traceAvailable ? ['energy', 'aura'] : [])] },
    { title: t('report.resultsGroup'), views: ['ranking', 'stats'] },
  ]
  // Keep the active analysis in the tab list so its panel and keyboard navigation stay linked.
  if (data && groups.some(({ views }) => views.includes(activeTab))) primaryTabs.push(activeTab)
  // Panels come in from the side their tab is on.
  const [trail, setTrail] = useState({ tab: activeTab, back: false })
  if (trail.tab !== activeTab) {
    const place = (key: string) =>
      ['overview', 'compare', 'upgrades', ...groups.flatMap(({ views }) => views)].indexOf(key)
    setTrail({ tab: activeTab, back: place(activeTab) < place(trail.tab) })
  }

  const { report, hold } = useSteadyTabs(activeTab)

  return (
    <section ref={report} className="lab-report">
      <Tabs
        value={activeTab}
        onValueChange={(key) => {
          hold()
          setTab(key)
        }}
        data-back={trail.back || undefined}
        className="gap-0"
      >
        <ReportBar
          tabs={primaryTabs.map((key) => ({ key, label: tabLabels[key], note: t(tabNotes[key]), icon: tabIcons[key] }))}
          active={activeTab}
          chars={props.chars}
          dps={props.stale ? undefined : data?.best.dps}
          notice={
            props.stale &&
            activeTab !== 'compare' &&
            activeTab !== 'upgrades' && (
              <div className="lab-stale">
                <span role="status">{props.staleLabel || t('cmd.staleHint')}</span>
                {props.onRefresh && (
                  <button type="button" onClick={props.onRefresh}>
                    {props.refreshLabel || t('cmd.rerunSim')}
                  </button>
                )}
              </div>
            )
          }
        >
          {data && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="lab-more">
                  <PanelsTopLeft />
                  {t('report.moreAnalysis')}
                  <ChevronDown className="lab-caret" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="lab-menu lab-analysis-menu" collisionPadding={10}>
                {groups.map(({ title, views }, index) => (
                  <React.Fragment key={title}>
                    {index > 0 && <DropdownMenuSeparator />}
                    <DropdownMenuLabel>{title}</DropdownMenuLabel>
                    {views.map((key) => {
                      const Icon = tabIcons[key]
                      return (
                        <DropdownMenuItem
                          key={key}
                          onSelect={() => {
                            hold()
                            setTab(key)
                          }}
                        >
                          <Icon />
                          <div className="flex flex-1 flex-wrap items-center justify-between gap-x-3">
                            <b className="font-semibold">{tabLabels[key]}</b>
                            <div className="text-xs text-muted-foreground">{t(tabNotes[key])}</div>
                          </div>
                          {activeTab === key && <Check />}
                        </DropdownMenuItem>
                      )
                    })}
                  </React.Fragment>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </ReportBar>
        <div className="lab-panels">
          <div className="lab-tab-body">
            <TabsContent value="upgrades" forceMount hidden={activeTab !== 'upgrades'}>
              {upgrades}
            </TabsContent>
            {!data && <TabsContent value="compare">{editor}</TabsContent>}
          </div>
          {data && (
            <ReportPanels {...props} activeTab={activeTab} tabLabels={tabLabels} traceAvailable={traceAvailable} />
          )}
        </div>
      </Tabs>
    </section>
  )
}

function ReportPanels({
  data,
  chars,
  catalog = chars,
  baseline,
  comparingPrevious,
  currentSnapshot,
  fixedSnapshot,
  editor,
  stale,
  onReverify,
  reverifying,
  tab,
  setTab,
  openTab = setTab,
  activeTab,
  tabLabels,
  traceAvailable,
}: ReportProps & { activeTab: string; tabLabels: Record<string, string>; traceAvailable: boolean }) {
  const [jumpReq, setJumpReq] = useState(null)
  const b = data.best
  const totalFrames = b.duration * 60
  const searched = !data.fixedScript && b.kind !== 'fixed'
  const searchRuns = searched && data.optimization?.retested && data.optimization.searchIterations

  const resolvedCurrentSnapshot = useMemo(
    () =>
      currentSnapshot ??
      buildCompareSnapshot(data, chars, chars.map((c) => c.name).join(' / '), '', (id) =>
        chars.find((c) => c.id === id),
      ),
    [currentSnapshot, data, chars],
  )

  const ranked = useMemo(
    () => b.characters.map((c, i) => ({ ...c, meta: chars[i] })).sort((x, y) => y.dps - x.dps),
    [b.characters, chars],
  )
  const primaryElement = useMemo(() => dominantDamageElement(b, chars), [b, chars])
  const baselineCharMap = useMemo(
    () => new Map<string, any>((baseline?.characters ?? []).map((c) => [c.id, c])),
    [baseline],
  )
  const driver = ranked.find((c) => c.id === b.driver)
  const diff = baseline?.dps ? b.dps / baseline.dps - 1 : null

  const rival = data.ranking.find((r) => r.driver !== b.driver)
  const carry = ranked[0]
  const high = carry.meta
  const rivalDiff = rival ? b.dps - rival.dps : 0
  const similar = rival && rivalDiff < (2 * Math.hypot(rival.sd, b.sd)) / Math.sqrt(b.iterations)
  const [locale] = useLocale()
  const t = useT()
  const meanSummary = searchRuns
    ? t('cmd.searchRuns', { count: searchRuns }) + ' · ' + t('report.retestMean', { count: b.iterations })
    : t('report.iterSummary', { count: b.iterations })
  const comparison = rival
    ? t('report.rivalCompare', {
        name: chars.find((c) => c.id === rival.driver).name,
        diff: fmt(rivalDiff),
        similar: similar ? t('report.rivalSimilar') : '',
      })
    : ''
  const focus =
    high.id !== driver.id ? t('report.carryShare', { name: high.name, share: percentage(carry.dps, b.dps) }) : ''
  const warns = Object.keys(b.warnings)
    .filter((k) => b.warnings[k] === true)
    .map((k) => {
      const key = `report.warn.${k}` as const
      return warningNames[k] ? t(key as any) : k
    })

  const showTimeline = activeTab === 'timeline'
  // Keep the timeline's state and scroll position after its first visit. A fresh
  // simulation can reuse the previous seed, so reset by sample identity.
  const [replay, setReplay] = useState({ sample: data.sample, key: 0, visited: showTimeline })
  if (replay.sample !== data.sample) {
    setReplay({ sample: data.sample, key: replay.key + 1, visited: showTimeline })
    setJumpReq(null)
  } else if (showTimeline && !replay.visited) {
    setReplay({ ...replay, visited: true })
  }

  function jumpToTimeline(frame, filter = 'all', fromTab = tab, hit = null) {
    setJumpReq({ frame, filter, hit, fromTab: fromTab !== 'timeline' ? fromTab : null, nonce: Date.now() })
    openTab('timeline')
  }

  return (
    <div className={cn('lab-tab-body', stale && activeTab !== 'compare' && 'opacity-70')}>
      {/* A paired retest replaces the replay, but keeps the selected rotation and its open details. */}
      <TabsContent value="compare" className="space-y-4">
        {baseline ? (
          <CompareView
            comparingPrevious={comparingPrevious}
            chars={chars}
            catalog={catalog}
            baseline={baseline}
            currentSnapshot={resolvedCurrentSnapshot}
            fixedSnapshot={fixedSnapshot}
            editor={editor}
            onReverify={onReverify}
            reverifying={reverifying}
            chart={
              <DpsAreaChart
                best={b}
                baseline={baseline}
                element={primaryElement}
                onJumpSecond={(sec) => jumpToTimeline(sec * 60, 'all', 'compare')}
              />
            }
            fixedChart={
              data.fixed ? <DpsAreaChart best={data.fixed} baseline={baseline} element={primaryElement} /> : undefined
            }
          />
        ) : (
          editor
        )}
      </TabsContent>
      <React.Fragment key={replay.key}>
        <TabsContent value="overview" className="space-y-3">
          <OpeningRotation
            chars={chars}
            actions={data.sample?.actions ?? []}
            totalFrames={totalFrames}
            onJump={(frame) => jumpToTimeline(frame, 'all', 'overview')}
          />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[44fr_56fr]">
            <Card className={cn(primaryElement, 'lab-overview-card lab-score flex flex-col px-4 py-4 sm:px-5')}>
              <span aria-hidden="true">
                <ElementIcon element={primaryElement} className="lab-seal" />
              </span>
              <div className="flex items-center gap-2">
                <h2 className="lab-title">{t('report.trend')}</h2>
                <div className="ml-auto inline-flex items-baseline gap-1.5 text-xs text-muted-foreground">
                  <span>{t('report.totalDamage')}</span>
                  <b className="font-semibold text-foreground">
                    <CountUp value={b.total} ms={1000} />
                  </b>
                </div>
              </div>
              <DpsAreaChart
                best={b}
                baseline={baseline}
                element={primaryElement}
                onJumpSecond={(sec) => jumpToTimeline(sec * 60, 'all', null)}
              />
              <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-3 text-xs text-muted-foreground">
                <span>{t(stale ? 'cmd.lastDps' : 'cmd.avgDps')}</span>
                <strong className="text-base tabular-nums text-foreground">
                  <CountUp value={b.dps} ms={1000} />
                </strong>
                {diff !== null && (
                  <span
                    className={cn(
                      'inline-flex items-center rounded border px-2 py-0.5 text-xs font-semibold leading-none',
                      Math.abs(diff) < 0.0005
                        ? 'border-border bg-muted text-muted-foreground'
                        : diff < 0
                          ? 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]'
                          : 'border-[var(--positive)]/30 bg-[var(--positive-soft)] text-[var(--positive)]',
                    )}
                  >
                    {diff > 0.0005 ? '+' : ''}
                    {(diff * 100).toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span>{meanSummary}</span>
                {!baseline && <span>{t('report.middleHalf', { q1: fmt(b.q1), q3: fmt(b.q3) })}</span>}
              </div>
              {baseline && (
                <div
                  title={t('report.baselineSummary', { names: baseline.names, dps: fmt(baseline.dps) })}
                  className="mt-2 flex items-center gap-2 rounded bg-muted px-2.5 py-1 text-xs text-foreground"
                >
                  <Pin className="size-3 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0 truncate">
                    {t('report.baselineSummary', { names: baseline.names, dps: fmt(baseline.dps) })}
                  </span>
                </div>
              )}
            </Card>

            <Card className="lab-overview-card flex flex-col px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="lab-title">{t('report.contribution')}</h2>
              </div>

              {/* Team elemental share bar */}
              <div aria-hidden="true" className="hud-meter is-team mt-3 flex h-3.5 w-full gap-0.5">
                {ranked.map((c, i) => {
                  const pct = b.dps > 0 ? (100 * c.dps) / b.dps : 0
                  if (pct <= 0) return null
                  return (
                    <span
                      key={c.id}
                      title={`${c.meta.name} · ${pct.toFixed(1)}%`}
                      className={cn(c.meta.element, 'lab-share-fill block h-full')}
                      style={{ ...nth(i), width: `${pct}%` }}
                    />
                  )
                })}
              </div>

              <div className="lab-shares mt-2.5">
                <div className="lab-share-row lab-share-head border-b border-border/75 px-1.5 pb-1.5 text-[0.6875rem] font-medium text-muted-foreground">
                  <span>{t('report.colChar')}</span>
                  <span className="text-right">{t('report.fieldTime')}</span>
                  <span>{t('report.share')}</span>
                  <span className="text-right">{t('report.charDps')}</span>
                </div>
                <div className="mo-cascade divide-y divide-border/50">
                  {ranked.map((c, i) => {
                    const share = percentage(c.dps, b.dps)
                    const baseChar = baselineCharMap.get(c.id)
                    const charDiff = baseChar?.dps > 0 ? c.dps / baseChar.dps - 1 : null
                    const isRowDriver = c.id === b.driver
                    return (
                      <div
                        key={c.id}
                        className={cn(
                          c.meta.element,
                          'lab-share-row hud-share min-h-[3.25rem] px-1.5 py-1.5 text-[0.8125rem]',
                          i === 0 && 'is-first',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="relative shrink-0">
                            <Avatar
                              char={c.meta}
                              className="ring-1 ring-[var(--chart-bar-a,var(--bar))]/65 shadow-2xs"
                            />
                            {i === 0 && <Crown aria-hidden="true" className="hud-crown" />}
                          </span>
                          <div className="min-w-0 flex items-center gap-1.5">
                            <ElementIcon element={c.meta.element} className="size-3.5" />
                            <strong className="truncate font-semibold leading-snug text-foreground">
                              {c.meta.name}
                            </strong>
                            {isRowDriver && (
                              <span className="shrink-0 rounded bg-[var(--pastel)] px-1.5 py-0.5 text-[0.625rem] font-semibold leading-none text-[var(--chart-ink,var(--tone))]">
                                {t('card.driverBadge')}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="text-right text-xs sm:text-[0.8125rem] text-muted-foreground">
                          <b className="font-medium text-foreground/90">{c.field.toFixed(1)}s</b>
                          {baseChar != null && Math.abs(c.field - baseChar.field) >= 0.3 && (
                            <small className="block text-[0.625rem] text-muted-foreground">
                              {c.field - baseChar.field > 0 ? '+' : ''}
                              {(c.field - baseChar.field).toFixed(1)}s
                            </small>
                          )}
                        </span>
                        <div className="flex items-center gap-2.5">
                          <span className="sr-only text-xs text-muted-foreground @max-[34rem]:not-sr-only">
                            {t('report.share')}
                          </span>
                          <div className="hud-meter h-2.5 flex-1">
                            <i className="lab-share-fill block h-full" style={{ ...nth(i + 2), width: share }} />
                          </div>
                          <b className="min-w-10 text-right text-xs font-semibold text-[var(--chart-ink,var(--tone))]">
                            {share}
                          </b>
                        </div>
                        <strong className="text-right font-bold leading-tight text-foreground">
                          <CountUp value={c.dps} ms={900} />
                          {charDiff !== null && Math.abs(charDiff) >= 0.005 && (
                            <small
                              className={cn(
                                'block text-[0.625rem] font-semibold',
                                charDiff < 0 ? 'text-[var(--danger)]' : 'text-[var(--positive)]',
                              )}
                            >
                              {charDiff > 0 ? '+' : ''}
                              {(charDiff * 100).toFixed(1)}%
                            </small>
                          )}
                        </strong>
                      </div>
                    )
                  })}
                </div>
              </div>
            </Card>
          </div>
          <details className="lab-fold">
            <summary>
              <GanttChart />
              {t('report.rotationDetails')}
              <ChevronDown className="lab-caret" />
            </summary>
            <div className="space-y-1.5">
              <p className="text-sm font-medium">
                {t('cmd.driverMode', { name: driver.meta.name })} · {b.title}
              </p>
              {searched && <SearchNote data={data} />}
              {(comparison || focus || warns.length > 0) && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 px-1 text-xs text-muted-foreground">
                  {(comparison || focus) && (
                    <span>
                      {comparison}
                      {focus}
                    </span>
                  )}
                  {warns.length > 0 && (
                    <span>{t('report.waitNote', { warns: warns.join(locale === 'en' ? ', ' : '、') })}</span>
                  )}
                </div>
              )}
            </div>
          </details>
        </TabsContent>
        <TabsContent
          value="timeline"
          className="lab-timeline"
          forceMount={replay.visited || undefined}
          hidden={!showTimeline}
        >
          <TimelineView
            sample={data.sample}
            shares={Object.fromEntries(ranked.map((c) => [c.id, b.dps ? (100 * c.dps) / b.dps : 0]))}
            chars={chars}
            seconds={b.duration}
            embedLedgers={false}
            jumpRequest={jumpReq}
            onOpenLedgerTab={(targetTab) => openTab(targetTab)}
          />
          <div className="rotation-details space-y-3">
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-0 flex-1">
                <h3 className="lab-title">
                  {t('cmd.driverMode', { name: driver.meta.name })} · {b.title}
                </h3>
                {(comparison || focus) && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {comparison}
                    {focus}
                  </p>
                )}
                <p className="text-xs text-muted-foreground mt-0.5">{t('report.timelineReplayNote')}</p>
              </div>
              {jumpReq?.fromTab && (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    const prev = jumpReq.fromTab
                    setJumpReq(null)
                    openTab(prev)
                  }}
                >
                  <ArrowLeft className="size-3.5" />
                  {t('common.back')} · {tabLabels[jumpReq.fromTab]}
                </Button>
              )}
            </div>
            {warns.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {t('report.waitNote', { warns: warns.join(locale === 'en' ? ', ' : '、') })}
              </p>
            )}
          </div>
        </TabsContent>

        {traceAvailable && (
          <TabsContent value="energy">
            <EnergyPanelView
              sample={data.sample}
              chars={chars}
              standalone
              onJump={(frame) => jumpToTimeline(frame, 'energy', 'energy')}
            />
          </TabsContent>
        )}

        {traceAvailable && (
          <TabsContent value="aura" className="space-y-3">
            <AuraLogView
              hits={data.sample.hits}
              chars={chars}
              totalFrames={totalFrames}
              onJump={(frame, hit) => jumpToTimeline(frame, 'aura', 'aura', hit)}
              actions={data.sample.actions}
            />
          </TabsContent>
        )}

        <TabsContent value="stats">
          <StatsTab best={b} chars={chars} />
        </TabsContent>

        <TabsContent value="ranking">
          <RankingTab data={data} chars={chars} />
        </TabsContent>

        <TabsContent value="hits">
          <HitListView
            sample={data.sample}
            names={chars.map((c) => c.name)}
            chars={chars}
            onJumpToFrame={(frame, hit) => jumpToTimeline(frame, 'all', 'hits', hit)}
          />
        </TabsContent>
      </React.Fragment>
    </div>
  )
}
