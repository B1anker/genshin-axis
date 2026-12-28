import React, { useMemo, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  Download,
  Pin,
  ChartNoAxesColumn,
  ArrowLeftRight,
  Gem,
  GanttChart,
  Zap,
  Swords,
  ListOrdered,
  ChartPie,
  Droplets,
  PanelsTopLeft,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { CountUp, nth } from '@/components/common/Motion'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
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
import { HitListView } from '@/components/common/HitListView'
import { ElementIcon } from './PartyArt'
import { TimelineView } from '@/components/timeline/TimelineView'
import { EnergyPanelView } from './EnergyPanels'
import { AuraLogView } from './AuraLogView'
import { CompareView } from './CompareView'
import { abilityName } from '@shared/combat/ability-names.ts'
import { dec, fmt } from '@shared/format.ts'
import { localizeReaction, useLocale, useT } from '@/lib/i18n'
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

function SearchNoteBanner({ data, className = '' }) {
  const t = useT()
  const { optimization: o, firstPass, best: b } = data
  const gain = b.dps - firstPass
  const close = gain < (2 * Math.hypot(o.initial.sd, b.sd)) / Math.sqrt(b.iterations)
  const score =
    gain > 0
      ? t('report.searchImproved', {
          first: fmt(firstPass),
          best: fmt(b.dps),
          close: close ? t('report.searchClose') : '',
        })
      : t('report.searchKept')
  return (
    <div
      className={cn(
        'mo-rise flex flex-wrap items-center gap-x-3.5 gap-y-1 rounded-lg bg-muted px-3.5 py-2 text-[0.8125rem] text-foreground',
        className,
      )}
    >
      <span className="font-semibold">{t('report.searchCount', { count: data.ranking.length })}</span>
      {o.reserveGuard && (
        <span className="rounded-md bg-card/80 px-1.5 py-0.5 text-xs font-medium text-primary border border-border/70">
          {t('report.reserveGuard')}
        </span>
      )}
      <span className="font-medium text-foreground/90">{score}</span>
    </div>
  )
}

function StatsTab({ best, chars }) {
  const [locale] = useLocale()
  const t = useT()
  const totals = {}
  for (const c of best.characters) {
    for (const [key, v] of Object.entries(c.reactions)) {
      totals[key] = (totals[key] ?? 0) + v
    }
  }
  const fields: [string, number, boolean?][] = [
    [t('stat.atk'), 5],
    [t('stat.hp'), 3],
    [t('stat.def'), 2],
    [t('stat.em'), 8],
    [t('stat.cr'), 9, true],
    [t('stat.cd'), 10, true],
    [t('stat.er'), 7, true],
  ]

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h3 className="text-[0.9375rem] font-semibold">{t('report.reactions')}</h3>
        <p className="text-xs text-muted-foreground">{t('report.reactionsDesc', { duration: best.duration })}</p>
        {Object.keys(totals).length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('report.reactionHeader')}</TableHead>
                {chars.map((c) => (
                  <TableHead key={c.id}>{c.name}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {Object.entries(totals)
                .sort(sortDesc)
                .map(([key, v]) => (
                  <TableRow key={key}>
                    <TableCell>
                      {localizeReaction(key, locale) === key
                        ? t('report.otherReaction')
                        : localizeReaction(key, locale)}{' '}
                      · {dec(v)}
                    </TableCell>
                    {best.characters.map((c) => (
                      <TableCell key={c.id}>{c.reactions[key] ? dec(c.reactions[key]) : '—'}</TableCell>
                    ))}
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">{t('report.noReactions')}</p>
        )}
      </div>

      <div className="space-y-2">
        <h3 className="text-[0.9375rem] font-semibold">{t('report.skillsAndPanels')}</h3>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('report.statItem')}</TableHead>
              {chars.map((c) => (
                <TableHead key={c.id}>{c.name}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>{t('report.skillUses')}</TableCell>
              {best.characters.map((c) => (
                <TableCell key={c.id}>{dec(c.actions.skill)}</TableCell>
              ))}
            </TableRow>
            <TableRow>
              <TableCell>{t('report.burstUses')}</TableCell>
              {best.characters.map((c) => (
                <TableCell key={c.id}>{dec(c.actions.burst)}</TableCell>
              ))}
            </TableRow>
            <TableRow>
              <TableCell>{t('report.endEnergy')}</TableCell>
              {best.characters.map((c) => (
                <TableCell key={c.id}>
                  {c.id === 'mavuika'
                    ? t('report.usesFightingSpirit')
                    : c.id === 'skirk'
                      ? t('report.usesSerpentsSubtlety')
                      : dec(c.energy)}
                </TableCell>
              ))}
            </TableRow>
            {fields.map(([label, idx, isPct]) => (
              <TableRow key={label}>
                <TableCell>{label}</TableCell>
                {best.characters.map((c) => (
                  <TableCell key={c.id}>{isPct ? dec(c.snapshot[idx] * 100) + '%' : fmt(c.snapshot[idx])}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">{t('report.snapshotNote')}</p>
      </div>

      <div className="space-y-2">
        <h3 className="text-[0.9375rem] font-semibold">{t('report.damageSources')}</h3>
        <div className="divide-y divide-border rounded-xl border border-border bg-white">
          {best.characters.map((c, i) => (
            <CharacterSourceBreakdown key={c.id} char={chars[i]} charStats={c} />
          ))}
        </div>
      </div>
    </div>
  )
}

function CharacterSourceBreakdown({ char, charStats }) {
  const [locale] = useLocale()
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between px-4 py-3 text-sm font-medium transition-colors hover:bg-muted/50">
        <span>
          {char.name}　<b className="font-semibold text-primary">{fmt(charStats.dps)}</b>
        </span>
        <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </CollapsibleTrigger>
      <CollapsibleContent className="bg-muted/30 px-4 pb-3 space-y-1.5">
        {Object.entries(charStats.sources)
          .sort(sortDesc)
          .map(([k, v]) => {
            const pct = charStats.dps > 0 ? (100 * Number(v)) / charStats.dps : 0
            const elem = sourceElement(k, char.element || 'physical')
            return (
              <div
                key={k}
                className={cn(
                  elem,
                  'grid grid-cols-[minmax(0,1fr)_5rem_3rem_4rem] items-center gap-2 text-[0.8125rem] py-0.5',
                )}
              >
                <span className="truncate">
                  {localizeReaction(k, locale) !== k
                    ? localizeReaction(k, locale)
                    : abilityName(charStats.id, k, undefined)}
                </span>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="lab-share-fill h-full" style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
                <span className="text-right text-xs text-muted-foreground">{pct.toFixed(1)}%</span>
                <strong className="text-right">{fmt(v)}</strong>
              </div>
            )
          })}
      </CollapsibleContent>
    </Collapsible>
  )
}

function RankingTab({ data, chars }) {
  const [locale] = useLocale()
  const t = useT()
  const [copied, setCopied] = useState(false)
  const { ranking: rows, best: b, optimization: o } = data
  const nameOf = (id) => chars.find((c) => c.id === id)?.name ?? id
  const missing = o.traced < o.leaders ? t('rank.missingTrace', { count: o.leaders - o.traced }) : ''
  const refined = data.refined - o.timed
  const strategy = refined ? t('rank.refinedExtra', { count: refined }) : ''
  const recovery = rows.find((r) => r.kind === 'adaptive')
  const original = rows.find((r) => r.kind !== 'adaptive' && r.kind !== 'policy')
  const prior = rows.find((r) => r.kind !== 'policy')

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

  return (
    <div className="space-y-4">
      <h3 className="text-[0.9375rem] font-semibold">{t('rank.title')}</h3>
      <SearchNoteBanner data={data} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t('rank.summary1', {
          initial: o.initialCount,
          strategy,
          timed: o.timed - (o.policy ?? 0),
          missing,
          iters: o.searchIterations ?? b.iterations,
          duration: b.duration,
        })}
        {o.retested && (
          <>
            {' '}
            {t('rank.retestSummary', {
              count: o.retestCount ?? rows.filter((r) => r.retested).length,
              iters: o.retestIterations ?? b.iterations,
            })}
          </>
        )}
      </p>
      {recovery && (
        <p className="text-sm">
          {t('rank.adaptiveSummary', {
            count: o.adaptive,
            adaptiveDps: fmt(recovery.dps),
            origDps: fmt(original.dps),
          })}
        </p>
      )}
      {o.policy > 0 && prior && (
        <p className="text-sm">
          {t('rank.policySummary', { count: o.policy })}
          {b.dps > prior.dps
            ? t('rank.policyImproved', { from: fmt(prior.dps), to: fmt(b.dps) })
            : t('rank.policyKept')}
        </p>
      )}

      {b.dps !== data.firstPass && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('rank.diffHeader')}</TableHead>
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
                  <TableCell>{chars[i].name}</TableCell>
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
      )}

      <div className="space-y-2">
        <h3 className="text-[0.9375rem] font-semibold">{t('rank.rankingHeading')}</h3>
        <p className="text-xs text-muted-foreground">
          {data.close ? t('rank.closeWarning') : ''}
          {o.retested ? t('rank.retestNote') + ' ' : ''}
          {t('rank.rankingNote')}
          {chars.some((c) => c.id === 'danica') && t('rank.danicaNote')}
        </p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('rank.colDriver')}</TableHead>
              <TableHead>{t('rank.colStrategy')}</TableHead>
              <TableHead>{t('rank.colOrder')}</TableHead>
              <TableHead>{t('rank.colAvgDps')}</TableHead>
              <TableHead>{t('rank.colGap')}</TableHead>
              <TableHead>{t('rank.colSd')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="mo-cascade">
            {rows.map((r, i) => (
              <TableRow key={i}>
                <TableCell>{nameOf(r.driver)}</TableCell>
                <TableCell>
                  <span>{r.title}</span>
                  {r.retested && (
                    <Badge variant="secondary" className="ml-1.5 text-[0.625rem]">
                      {t('rank.retestedBadge')}
                    </Badge>
                  )}
                </TableCell>
                <TableCell>{r.order.map(nameOf).join(' → ')}</TableCell>
                <TableCell>
                  <b>{fmt(r.dps)}</b>
                  {r.retested && r.searchDps != null && Math.abs(r.searchDps - r.dps) >= 0.5 && (
                    <small className="block text-[0.6875rem] text-muted-foreground">
                      {t('rank.searchDpsHint', { dps: fmt(r.searchDps) })}
                    </small>
                  )}
                </TableCell>
                <TableCell>
                  {r.dps <= b.dps ? percentage(b.dps - r.dps, b.dps) : '+' + percentage(r.dps - b.dps, b.dps)}
                </TableCell>
                <TableCell>{fmt(r.sd)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[0.9375rem] font-semibold">{t('rank.configHeading')}</h3>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleCopy}>
              {copied ? <Check className="mo-pop size-3.5 text-primary" /> : <Copy className="size-3.5" />}
              {copied ? t('common.copied') : t('rank.copyConfig')}
            </Button>
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download className="size-3.5" />
              {t('rank.exportConfig')}
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {data.engine} · {t('rank.version')} <code title={data.version}>{data.version?.slice(0, 12)}</code>
          {' · '}
          {t('rank.firstSeed')} {data.optimization?.firstSeed}
          {data.optimization?.evalSeed != null && (
            <>
              {' · '}
              {t('rank.evalSeed')} {data.optimization.evalSeed}
            </>
          )}
          {' · '}
          {t('rank.sampleSeed')} {data.sample?.seed}
        </p>
        {data.optimization?.diagnostics?.length > 0 && (
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">{t('rank.diagSummary')}</summary>
            <ul className="mt-1 space-y-1">
              {data.optimization.diagnostics.map((d) => (
                <li key={d.driver}>
                  {chars.find((c) => c.id === d.driver)?.name ?? d.driver} · {d.seed}
                  {d.failed ? t('rank.diagFailed') : !d.traced ? t('rank.diagNoTrace') : ''}
                </li>
              ))}
              <li>{t('rank.diagSample', { dps: fmt(data.sample.dps), total: fmt(data.sample.totalDamage) })}</li>
            </ul>
          </details>
        )}
        <pre className="overflow-auto rounded-xl border border-border bg-muted/60 p-4 text-xs leading-relaxed">
          {data.config}
        </pre>
      </div>
    </div>
  )
}

interface ReportProps {
  data: any
  chars: any[]
  /** Present only when a distinct, up-to-date B can be compared. */
  baseline: any
  currentSnapshot?: any
  fixedSnapshot?: any
  editor?: React.ReactNode
  upgrades?: React.ReactNode
  stale?: boolean
  onReverify?: (() => void) | null
  reverifying?: boolean
  tab?: string
  setTab: (tab: string) => void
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

  return (
    <section className="lab-report">
      <Tabs value={activeTab} onValueChange={setTab} data-back={trail.back || undefined} className="gap-0">
        <div className="lab-reports-wrap">
          <div className="lab-reports-bar">
            <TabsList aria-label={t('report.tabsAria')} className="lab-tabs">
              {primaryTabs.map((key) => {
                const Icon = tabIcons[key]
                return (
                  <TabsTrigger key={key} value={key} title={t(tabNotes[key])}>
                    <Icon aria-hidden="true" />
                    <span>{tabLabels[key]}</span>
                  </TabsTrigger>
                )
              })}
            </TabsList>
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
                          <DropdownMenuItem key={key} onSelect={() => setTab(key)}>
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
          </div>
        </div>
        <div className="lab-tab-body">
          <TabsContent value="upgrades" forceMount hidden={activeTab !== 'upgrades'}>
            {upgrades}
          </TabsContent>
          {!data && <TabsContent value="compare">{editor}</TabsContent>}
        </div>
        {data && (
          <ReportPanels {...props} activeTab={activeTab} tabLabels={tabLabels} traceAvailable={traceAvailable} />
        )}
      </Tabs>
    </section>
  )
}

function ReportPanels({
  data,
  chars,
  baseline,
  currentSnapshot,
  fixedSnapshot,
  editor,
  stale,
  onReverify,
  reverifying,
  tab,
  setTab,
  activeTab,
  tabLabels,
  traceAvailable,
}: ReportProps & { activeTab: string; tabLabels: Record<string, string>; traceAvailable: boolean }) {
  const [jumpReq, setJumpReq] = useState(null)
  const b = data.best
  const totalFrames = b.duration * 60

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
    setTab('timeline')
  }

  return (
    <div className={cn('lab-tab-body', stale && activeTab !== 'compare' && 'opacity-70')}>
      {/* A paired retest replaces the replay, but keeps the selected rotation and its open details. */}
      <TabsContent value="compare" className="space-y-4">
        {baseline ? (
          <CompareView
            chars={chars}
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
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[44fr_56fr]">
            <Card className={cn(primaryElement, 'lab-overview-card lab-score flex flex-col px-4 py-4 sm:px-5')}>
              <span aria-hidden="true">
                <ElementIcon element={primaryElement} className="lab-seal" />
              </span>
              <div className="flex items-center gap-2">
                <h2 className="lab-overview-title text-[1.0625rem] text-foreground">{t('report.trend')}</h2>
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
              {baseline ? (
                <div
                  title={t('report.baselineSummary', { names: baseline.names, dps: fmt(baseline.dps) })}
                  className="mt-2 flex items-center gap-2 rounded bg-muted px-2.5 py-1 text-xs text-foreground"
                >
                  <Pin className="size-3 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0 truncate">
                    {t('report.baselineSummary', { names: baseline.names, dps: fmt(baseline.dps) })}
                  </span>
                </div>
              ) : (
                <div className="mt-1.5 text-xs text-muted-foreground">
                  {t('report.iterSummary', { count: b.iterations, q1: fmt(b.q1), q3: fmt(b.q3) })}
                </div>
              )}
            </Card>

            <Card className="lab-overview-card flex flex-col px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="lab-overview-title text-[1.0625rem] text-foreground">{t('report.contribution')}</h2>
              </div>

              {/* Team elemental share bar */}
              <div aria-hidden="true" className="mt-3 flex h-3 w-full gap-0.5 overflow-hidden rounded-xs">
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
                          'lab-share-row min-h-[2.875rem] px-1.5 py-1.5 text-[0.8125rem] transition-colors hover:bg-muted/45',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Avatar char={c.meta} className="ring-1 ring-[var(--chart-bar-a,var(--bar))]/65 shadow-2xs" />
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
                          <span className="sr-only">{t('report.share')}</span>
                          <div className="h-2 flex-1 overflow-hidden rounded-xs bg-muted">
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
              <SearchNoteBanner data={data} />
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
            onOpenLedgerTab={(targetTab) => setTab(targetTab)}
          />
          <div className="rotation-details space-y-3">
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold">
                  {t('cmd.driverMode', { name: driver.meta.name })} · {b.title}
                </h3>
                {(comparison || focus) && (
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {comparison}
                    {focus}
                  </p>
                )}
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t('report.timelineReplayNote', { reason: b.reason })}
                </p>
              </div>
              {jumpReq?.fromTab && (
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    const prev = jumpReq.fromTab
                    setJumpReq(null)
                    setTab(prev)
                  }}
                >
                  <ArrowLeft className="size-3.5" />
                  {t('common.back')} · {tabLabels[jumpReq.fromTab]}
                </Button>
              )}
            </div>
            <SearchNoteBanner data={data} />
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
            <h3 className="text-base font-semibold">{t('report.tabAura')}</h3>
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
