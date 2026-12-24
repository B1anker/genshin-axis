import React, { useMemo, useState } from 'react'
import { ArrowLeft, Check, ChevronDown, Copy, Download, Ellipsis, Pin } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Avatar } from '@/components/common/GenshinMedia'
import { HitListView } from '@/components/common/HitListView'
import { TimelineView } from './TimelineView'
import { EnergyPanelView } from './EnergyPanels'
import { AuraLogView } from './AuraLogView'
import { abilityName } from '@public/ability-names.ts'
import { dec, fmt } from '@public/ui.ts'
import { localizeReaction, useLocale, useT } from '@/lib/i18n'
import '@/lib/locales/dialogs'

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

function aggregateSeconds(damageArr, duration, bucketFrames) {
  if (!Array.isArray(damageArr) || !duration) return null
  const arr = Array(duration).fill(0)
  damageArr.forEach((v, i) => {
    arr[Math.min(arr.length - 1, Math.floor((i * (bucketFrames || 60)) / 60))] += v
  })
  return arr
}

export function DpsAreaChart({ best, baseline = null, onJumpSecond = null, compact = false }) {
  const [locale] = useLocale()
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
  const toPoints = (arr) => arr.map((v, i) => [(i * 600) / Math.max(1, arr.length - 1), 104 - (100 * v) / max])
  const points = toPoints(damage)
  const path = 'M' + points.map((p) => p.join(',')).join(' L')
  const basePath = baseDamage
    ? 'M' +
      toPoints(baseDamage)
        .map((p) => p.join(','))
        .join(' L')
    : ''

  const gradientId = React.useId()
  const chart = (
    <svg
      viewBox="0 0 600 108"
      preserveAspectRatio="none"
      role="img"
      aria-label={t('report.chartAria', { max: fmt(max) })}
      className={compact ? 'lab-spark' : 'block h-[5.4375rem] w-full overflow-visible'}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="var(--primary)" stopOpacity={compact ? '.24' : '.22'} />
          <stop offset="1" stopColor="var(--primary)" stopOpacity=".02" />
        </linearGradient>
      </defs>
      {!compact &&
        [4, 54, 104].map((y) => (
          <path key={y} d={`M0 ${y}h600`} stroke="var(--border)" strokeOpacity="0.8" strokeDasharray="4 4" />
        ))}
      <path d={`${path}L600 104H0Z`} fill={`url(#${gradientId})`} />
      {basePath && (
        <path
          d={basePath}
          fill="none"
          stroke="var(--warning)"
          strokeWidth="1.6"
          strokeDasharray="5 3"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      )}
      <path
        d={path}
        fill="none"
        stroke="var(--primary)"
        strokeWidth={compact ? 1.5 : 2}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  )
  if (compact) return chart
  return (
    <div className="mt-2">
      <div className="flex items-center justify-between text-[0.6875rem] text-muted-foreground">
        <span>{t('report.chartHeader', { max: fmt(max) })}</span>
        <span className="flex items-center gap-2">
          {basePath && <span className="text-[var(--warning)]">{t('report.baselineLegend')}</span>}
          {onJumpSecond && <span>{t('report.clickToTimeline')}</span>}
        </span>
      </div>
      <div
        className={cn('relative mt-1 h-[6.625rem] select-none', onJumpSecond && 'cursor-pointer')}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const x = (e.clientX - rect.left) / rect.width
          const idx = Math.max(0, Math.min(points.length - 1, Math.round(x * (points.length - 1))))
          setHoverIdx(idx)
        }}
        onPointerLeave={() => setHoverIdx(null)}
        onClick={() => {
          if (hoverIdx != null && onJumpSecond) onJumpSecond(hoverIdx)
        }}
      >
        {chart}
        <div className="flex justify-between text-[0.6875rem] text-muted-foreground">
          {[0, 0.25, 0.5, 0.75, 1].map((n) => (
            <span key={n}>{dec(n * best.duration)}s</span>
          ))}
        </div>
        {hoverIdx != null && (
          <>
            <div
              className="pointer-events-none absolute top-0 h-[5.4375rem] border-r border-dashed border-primary/60"
              style={{ left: points[hoverIdx][0] / 6 + '%' }}
            />
            <div
              className="pointer-events-none absolute -top-2 z-10 rounded-md bg-foreground/95 px-2 py-1 text-xs text-background shadow-md whitespace-nowrap"
              style={{
                left: `clamp(0px, calc(${points[hoverIdx][0] / 6}% - 3.625rem), calc(100% - 10.9375rem))`,
              }}
            >
              {hoverIdx}–{hoverIdx + 1}s · {fmt(damage[hoverIdx])}
              {baseDamage ? t('report.baselineTooltip', { val: fmt(baseDamage[hoverIdx]) }) : ''}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function SearchNoteBanner({ data }) {
  const [locale] = useLocale()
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
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-[var(--info-border)]/70 bg-[var(--info-soft)] px-3.5 py-2 text-[0.8125rem] font-medium text-primary">
      <span>{t('report.searchCount', { count: data.ranking.length })}</span>
      {o.reserveGuard && <span>{t('report.reserveGuard')}</span>}
      <span className="text-foreground">{score}</span>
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
            return (
              <div
                key={k}
                className="grid grid-cols-[minmax(0,1fr)_5rem_3rem_4rem] items-center gap-2 text-[0.8125rem] py-0.5"
              >
                <span className="truncate">
                  {localizeReaction(k, locale) !== k
                    ? localizeReaction(k, locale)
                    : abilityName(charStats.id, k, undefined)}
                </span>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.min(100, pct)}%` }} />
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
          iters: b.iterations,
          duration: b.duration,
        })}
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
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={i}>
                <TableCell>{nameOf(r.driver)}</TableCell>
                <TableCell>{r.title}</TableCell>
                <TableCell>{r.order.map(nameOf).join(' → ')}</TableCell>
                <TableCell>
                  <b>{fmt(r.dps)}</b>
                </TableCell>
                <TableCell>{percentage(b.dps - r.dps, b.dps)}</TableCell>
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
              {copied ? <Check className="size-3.5 text-primary" /> : <Copy className="size-3.5" />}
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
          {t('rank.firstSeed')} {data.optimization?.firstSeed} · {t('rank.sampleSeed')} {data.sample?.seed}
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

export function ReportView({ data, chars, baseline, onToggleBaseline, tab, setTab }) {
  const [jumpReq, setJumpReq] = useState(null)
  const b = data.best
  const totalFrames = b.duration * 60
  const traceAvailable = !data.sample?.trace?.warning && data.sample?.trace?.frames === totalFrames

  const ranked = useMemo(
    () => b.characters.map((c, i) => ({ ...c, meta: chars[i] })).sort((x, y) => y.dps - x.dps),
    [b.characters, chars],
  )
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

  const tabLabels = {
    overview: t('report.tabOverview'),
    timeline: t('report.tabTimeline'),
    energy: t('report.tabEnergy'),
    aura: t('report.tabAura'),
    stats: t('report.tabStats'),
    ranking: t('report.tabRanking'),
    hits: t('report.tabHits'),
  }

  const activeTab = !traceAvailable && (tab === 'aura' || tab === 'energy') ? 'timeline' : tab
  const otherTabs = ['overview', 'ranking', 'stats', ...(traceAvailable ? ['aura'] : [])]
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
    <section className="lab-report">
      <Tabs value={activeTab} onValueChange={setTab} className="gap-0">
        <div className="lab-reports-wrap">
          <div className="lab-reports-bar">
            <TabsList aria-label={t('report.tabsAria')} className="lab-tabs">
              {['timeline', ...(traceAvailable ? ['energy'] : []), 'hits'].map((key) => (
                <TabsTrigger key={key} value={key}>
                  {activeTab === key && <img src="/lab-star.webp" alt="" />}
                  {tabLabels[key]}
                </TabsTrigger>
              ))}
              {otherTabs.includes(tab) && <TabsTrigger value={tab}>{tabLabels[tab]}</TabsTrigger>}
            </TabsList>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="lab-more"
                  aria-label={t('report.moreAnalysis')}
                  title={t('report.moreAnalysis')}
                >
                  <Ellipsis />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {otherTabs.map((key) => (
                  <DropdownMenuItem key={key} onSelect={() => setTab(key)}>
                    {tabLabels[key]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="lab-tab-body" key={replay.key}>
          <TabsContent value="overview" className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-[43fr_57fr]">
              <Card className="px-5 py-4.5">
                <div className="flex items-center gap-2">
                  <h2 className="text-[1.0625rem] font-semibold">{t('cmd.avgDps')}</h2>
                  <Button
                    variant={baseline ? 'secondary' : 'outline'}
                    size="xs"
                    onClick={onToggleBaseline}
                    className="ml-auto text-xs"
                  >
                    <Pin className="size-3.5" />
                    {baseline ? t('report.unpinBaseline') : t('report.pinBaseline')}
                  </Button>
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                  <div>
                    <strong className="text-[2.125rem] sm:text-[2.5rem] font-bold leading-tight tracking-tight text-primary">
                      {fmt(b.dps)}
                    </strong>
                    {diff !== null && (
                      <span
                        className={cn(
                          'ml-1.5 align-super text-xs font-semibold',
                          diff < 0 ? 'text-[var(--danger)]' : 'text-[var(--positive)]',
                        )}
                      >
                        {diff > 0 ? '+' : ''}
                        {(diff * 100).toFixed(1)}%
                      </span>
                    )}
                  </div>
                  <div className="ml-auto text-xs text-muted-foreground">
                    {t('report.totalDamage')} <b className="ml-1 text-[0.9375rem] text-foreground">{fmt(b.total)}</b>
                  </div>
                </div>
                <div className="text-xs text-muted-foreground">
                  {baseline
                    ? t('report.baselineSummary', { names: baseline.names, dps: fmt(baseline.dps) })
                    : t('report.iterSummary', { count: b.iterations, q1: fmt(b.q1), q3: fmt(b.q3) })}
                </div>
                <DpsAreaChart
                  best={b}
                  baseline={baseline}
                  onJumpSecond={(sec) => jumpToTimeline(sec * 60, 'all', null)}
                />
              </Card>

              <Card className="px-5 py-4.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[1.0625rem] font-semibold">{t('report.contribution')}</h2>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {t('cmd.driverMode', { name: driver.meta.name })} · {b.title}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <div className="min-w-[20.625rem]">
                    <div className="mt-2.5 grid grid-cols-[1.35fr_.75fr_1.4fr_.85fr] items-center gap-2.5 text-xs text-muted-foreground h-7">
                      <span>{t('card.driverBadge')}</span>
                      <span className="text-right">{t('report.fieldTime')}</span>
                      <span>{t('report.share')}</span>
                      <span className="text-right">{t('report.charDps')}</span>
                    </div>
                    {ranked.map((c) => {
                      const share = percentage(c.dps, b.dps)
                      const baseChar = baselineCharMap.get(c.id)
                      const charDiff = baseChar?.dps > 0 ? c.dps / baseChar.dps - 1 : null
                      return (
                        <div
                          key={c.id}
                          className={cn(
                            c.meta.element,
                            'grid grid-cols-[1.35fr_.75fr_1.4fr_.85fr] items-center gap-2.5 min-h-11 py-1 text-[0.8125rem]',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <Avatar char={c.meta} />
                            <strong className="truncate leading-snug">{c.meta.name}</strong>
                          </div>
                          <span className="text-right text-xs sm:text-[0.8125rem]">
                            {c.field.toFixed(1)}s
                            {baseChar != null && Math.abs(c.field - baseChar.field) >= 0.3 && (
                              <small className="block text-[0.625rem] text-muted-foreground">
                                {c.field - baseChar.field > 0 ? '+' : ''}
                                {(c.field - baseChar.field).toFixed(1)}s
                              </small>
                            )}
                          </span>
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                              <i className="block h-full rounded-full bg-[var(--bar)]" style={{ width: share }} />
                            </div>
                            <b className="min-w-10 text-right text-xs font-medium">{share}</b>
                          </div>
                          <strong className="text-right font-semibold leading-tight">
                            {fmt(c.dps)}
                            {charDiff !== null && Math.abs(charDiff) >= 0.005 && (
                              <small
                                className={cn(
                                  'block text-[0.625rem] font-medium',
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
        </div>
      </Tabs>
    </section>
  )
}
