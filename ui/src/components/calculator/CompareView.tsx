import React, { useMemo, useState } from 'react'
import { Activity, ChevronDown, Loader2, RefreshCw, AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CountUp, nth, Sparks } from '@/components/common/Motion'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Alert } from '@/components/ui/alert'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Avatar } from '@/components/common/GenshinMedia'
import { localizeReaction, useLocale, useT } from '@/lib/i18n'
import '@/lib/locales/compare'
import {
  buildDualComparison,
  type AttributionDetail,
  type AttributionFactor,
  type CharacterDiffRow,
  type CompareSnapshot,
  type ConfigDiffItem,
  type SignificanceStatus,
} from '@lib/compare.ts'
import { dec, fmt } from '@shared/format.ts'

const signedPct = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`
const signedDps = (v: number) => `${v > 0 ? '+' : ''}${fmt(Math.round(v))}`

export function significanceBadgeStyle(status: SignificanceStatus) {
  switch (status) {
    case 'significant_up':
      return 'border-[var(--positive)]/40 bg-[var(--positive-soft)] text-[var(--positive)]'
    case 'significant_down':
      return 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]'
    case 'marginal_up':
    case 'marginal_down':
      return 'border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning)]'
    case 'tie':
      return 'border-border bg-muted text-muted-foreground'
    default:
      return 'border-border bg-muted/70 text-muted-foreground'
  }
}

function formatSetsText(sets: string[] | undefined, names: string[] | undefined, noSetLabel: string) {
  const active = (sets ?? []).filter(Boolean)
  if (!active.length) return noSetLabel
  const n0 = names?.[0] || active[0]
  if (active.length === 2 && active[0] === active[1]) return `${n0} ×4`
  if (active.length >= 2) return `${n0} + ${names?.[1] || active[1]}`
  return `${n0} ×2`
}

export function formatConfigChange(
  change: ConfigDiffItem['changes'][number],
  t: (k: string, vars?: Record<string, string | number>) => string,
) {
  switch (change.kind) {
    case 'cons':
      return t('compare.diff.cons', {
        before: t('card.consShort', { cons: change.beforeNum ?? 0 }),
        after: t('card.consShort', { cons: change.afterNum ?? 0 }),
      })
    case 'weapon':
      return t('compare.diff.weapon', {
        before: change.before ?? '',
        beforeR: change.beforeRefine ?? 1,
        after: change.after ?? '',
        afterR: change.afterRefine ?? 1,
      })
    case 'refine':
      return t('compare.diff.refine', {
        weapon: change.before ?? '',
        before: change.beforeNum ?? 1,
        after: change.afterNum ?? 1,
      })
    case 'sets':
      return t('compare.diff.sets', {
        before: formatSetsText(change.beforeSets, change.beforeSetNames, t('card.noSet')),
        after: formatSetsText(change.afterSets, change.afterSetNames, t('card.noSet')),
      })
    case 'level':
      return t('compare.diff.level', { before: change.before ?? '', after: change.after ?? '' })
    case 'talents':
      return t('compare.diff.talents', { before: change.before ?? '', after: change.after ?? '' })
    case 'artifacts':
      return t('compare.diff.artifacts')
    case 'added':
      return t('compare.diff.added')
    case 'removed':
      return t('compare.diff.removed')
    default:
      return ''
  }
}

function DetailChip({
  detail,
  locale,
  t,
}: {
  detail: AttributionDetail
  locale: any
  t: (k: string, vars?: Record<string, string | number>) => string
}) {
  let title = detail.label
  let text = detail.detail

  if (detail.kind === 'reaction' && detail.reactionKey) {
    title = localizeReaction(detail.reactionKey, locale)
  } else if (detail.kind === 'burst') {
    const extra =
      (detail.afterNum ?? 0) < (detail.beforeNum ?? 0) &&
      (detail.energyShortAfter ?? 0) > (detail.energyShortBefore ?? 0)
        ? ' · ' +
          t('compare.energySkipMore', {
            count: detail.energyShortAfter ?? 0,
            deficit: detail.avgDeficit ?? 0,
          })
        : (detail.afterNum ?? 0) > (detail.beforeNum ?? 0) &&
            (detail.energyShortBefore ?? 0) > (detail.energyShortAfter ?? 0)
          ? ' · ' +
            t('compare.energySkipLess', {
              before: detail.energyShortBefore ?? 0,
              after: detail.energyShortAfter ?? 0,
            })
          : ''
    text = detail.detail + extra
  } else if (detail.kind === 'source') {
    const zoneLabel = detail.zone ? t(`compare.zone.${detail.zone}`) : ''
    if (zoneLabel) title = `${zoneLabel} · ${detail.label}`
    const covBefore = Math.round(detail.beforeCoverage ?? 0)
    const covAfter = Math.round(detail.afterCoverage ?? 0)
    if (Math.abs(covAfter - covBefore) >= 8) {
      text = `${detail.detail} · ${t('compare.coverageNote', { before: covBefore, after: covAfter })}`
    }
  }

  return (
    <span className="hud-note">
      <strong className="font-medium text-foreground">{title}</strong>
      <span className="text-muted-foreground">{text}</span>
    </span>
  )
}

function FactorRow({ factor, maxAbs, index }: { factor: AttributionFactor; maxAbs: number; index: number }) {
  const t = useT()
  const [locale] = useLocale()
  const [expanded, setExpanded] = useState(false)
  const positive = factor.deltaDps > 0
  const muted = factor.key === 'variance' || Math.abs(factor.deltaDps) < 1
  const expandable = factor.details.length > 0
  const label = t(`compare.factor.${factor.key}`)

  return (
    <div>
      <button
        type="button"
        aria-expanded={expandable ? expanded : undefined}
        disabled={!expandable}
        onClick={() => setExpanded(!expanded)}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-md py-2.5 text-left text-[0.8125rem] enabled:hover:bg-muted/50 sm:grid-cols-[10rem_minmax(0,1fr)_10rem]"
      >
        <span className={cn('flex items-center gap-1 font-medium', muted && 'text-muted-foreground')}>
          {label}
          {expandable && (
            <ChevronDown
              className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')}
            />
          )}
        </span>
        <span
          aria-hidden="true"
          className="hud-tug relative col-span-2 row-start-2 h-2.5 sm:col-span-1 sm:row-start-auto"
        >
          <span className="absolute left-1/2 -inset-y-0.5 border-l border-border" />
          <span
            className={cn(
              'mo-grow absolute inset-y-0',
              positive ? 'left-1/2' : 'is-left right-1/2',
              muted ? 'bg-muted-foreground/40' : positive ? 'bg-[var(--positive)]' : 'bg-[var(--danger)]',
            )}
            style={{ ...nth(index), width: `${(50 * Math.abs(factor.deltaDps)) / maxAbs}%` }}
          />
        </span>
        <span className="flex items-baseline justify-end gap-1 text-right tabular-nums">
          <strong
            className={cn(
              'font-semibold',
              muted ? 'text-muted-foreground' : positive ? 'text-[var(--positive)]' : 'text-[var(--danger)]',
            )}
          >
            {signedDps(factor.deltaDps)} DPS
          </strong>
          <span className="min-w-[3rem] text-[0.6875rem] text-muted-foreground">{signedPct(factor.deltaPct)}</span>
        </span>
      </button>
      {expanded && expandable && (
        <div className="mo-cascade flex flex-wrap gap-1.5 pb-3">
          {factor.details.map((d, idx) => (
            <DetailChip key={idx} detail={d} locale={locale} t={t} />
          ))}
        </div>
      )}
    </div>
  )
}

function BuildChanges({ diffs, charMetaMap }: { diffs: ConfigDiffItem[]; charMetaMap: Map<string, any> }) {
  const t = useT()
  const count = diffs.reduce((total, item) => total + item.changes.length, 0)
  if (!count) return null
  const changes = (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {diffs.map((item) => (
        <div key={item.charId} className="flex min-w-0 items-center gap-2">
          <Avatar char={charMetaMap.get(item.charId)} className="size-8 shrink-0" />
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <strong className="text-base">{item.charName}</strong>
            {item.changes.map((change, idx) => (
              <span key={idx} className="text-sm font-medium text-foreground/85">
                {formatConfigChange(change, t)}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
  if (count <= 2) return changes
  return (
    <details className="group">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-2 text-sm font-semibold">
        <span className="flex -space-x-1.5">
          {diffs.map((item) => (
            <Avatar key={item.charId} char={charMetaMap.get(item.charId)} className="size-7 ring-2 ring-card" />
          ))}
        </span>
        {t('compare.configDiffTitle', { count })}
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-3">{changes}</div>
    </details>
  )
}

function SimulationInfo({ label, snapshot }: { label: string; snapshot: CompareSnapshot }) {
  const t = useT()
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-foreground">{label}</strong>
        {snapshot.iterations != null && (
          <span className="tabular-nums">
            {t('compare.metaStats', {
              iters: snapshot.iterations,
              sd: snapshot.sd != null ? fmt(Math.round(snapshot.sd)) : '—',
            })}
          </span>
        )}
        {snapshot.verified && <Badge variant="secondary">{t('compare.verifiedBadge')}</Badge>}
        {snapshot.fixedScript && <Badge variant="secondary">{t('compare.fixedScriptBadge')}</Badge>}
      </div>
      <p>{snapshot.names}</p>
      {snapshot.rotationTitle && <p>{snapshot.rotationTitle}</p>}
    </div>
  )
}

/** The two teams facing each other, each with a bar that grows from the middle like a versus screen's. */
function Versus({ a, b, charMetaMap }: { a: CompareSnapshot; b: CompareSnapshot; charMetaMap: Map<string, any> }) {
  const t = useT()
  const max = Math.max(1, a.dps, b.dps)
  return (
    <div className="hud-versus">
      {[a, b].map((side, i) => (
        <section
          key={i}
          aria-label={t(i ? 'compare.currentLabel' : 'compare.baselineLabel')}
          className={cn(i > 0 && 'is-current', side.dps === max && a.dps !== b.dps && 'is-ahead')}
        >
          <h3>{t(i ? 'compare.currentLabel' : 'compare.baselineLabel')}</h3>
          <span aria-hidden="true" className="hud-versus-party">
            {side.characters.map((c) => (
              <Avatar key={c.id} char={charMetaMap.get(c.id) ?? c} />
            ))}
          </span>
          <strong>
            <CountUp value={side.dps} ms={1000} /> <small>DPS</small>
          </strong>
          <i aria-hidden="true">
            <i style={{ width: `${(100 * side.dps) / max}%` }} />
          </i>
        </section>
      ))}
      <em aria-hidden="true">VS</em>
    </div>
  )
}

export function CompareView({
  chars,
  comparingPrevious = false,
  catalog = chars,
  baseline,
  currentSnapshot,
  fixedSnapshot = null,
  editor,
  onReverify,
  reverifying = false,
  chart,
  fixedChart,
}: {
  chars: any[]
  comparingPrevious?: boolean
  /** Every known character, to show those only the other team has. */
  catalog?: any[]
  baseline: CompareSnapshot
  currentSnapshot: CompareSnapshot
  fixedSnapshot?: CompareSnapshot | null
  editor?: React.ReactNode
  onReverify?: (() => void) | null
  reverifying?: boolean
  chart?: React.ReactNode
  fixedChart?: React.ReactNode
}) {
  const [locale] = useLocale()
  const t = useT()
  const [showStats, setShowStats] = useState(false)
  const [metricView, setMetricView] = useState<'fixed' | 'best'>('best')

  const dual = useMemo(
    () => buildDualComparison(baseline, currentSnapshot, fixedSnapshot),
    [baseline, currentSnapshot, fixedSnapshot],
  )
  const hasDual = Boolean(dual.fixedReport && !dual.sameAsFixed)
  const effectiveView: 'fixed' | 'best' = hasDual ? metricView : 'best'
  const report = effectiveView === 'fixed' && dual.fixedReport ? dual.fixedReport : dual.bestReport
  const activeChart = effectiveView === 'fixed' && fixedChart ? fixedChart : chart

  const charMetaMap = useMemo(() => new Map([...catalog, ...chars].map((c) => [c.id, c])), [catalog, chars])
  const sig = report.significance
  const sanitizedHolders = dual.sanitized?.removedFavonius ?? report.b.sanitized?.removedFavonius ?? []
  const sanitizedNames = sanitizedHolders
    .map((id) => charMetaMap.get(id)?.name ?? id)
    .join(locale === 'en' ? ', ' : '、')
  const summaryLine =
    sig.status === 'insufficient'
      ? t('compare.summary.insufficient')
      : sig.status === 'tie'
        ? t('compare.summary.tie', {
            pct: signedPct(sig.diffPct),
            margin: `${(sig.marginPct * 100).toFixed(1)}%`,
          })
        : sig.status === 'marginal_up' || sig.status === 'marginal_down'
          ? t('compare.summary.marginal', {
              pct: signedPct(sig.diffPct),
              low: signedPct(sig.ciLowPct),
              high: signedPct(sig.ciHighPct),
            })
          : t('compare.summary.significant', {
              pct: signedPct(sig.diffPct),
              low: signedPct(sig.ciLowPct),
              high: signedPct(sig.ciHighPct),
              margin: `${(sig.marginPct * 100).toFixed(1)}%`,
            })

  const memberCell = (row: CharacterDiffRow) => (
    <TableCell>
      <div className="flex items-center gap-2">
        <Avatar char={charMetaMap.get(row.id)} className="size-7 shrink-0" />
        <span className="font-medium">{row.name}</span>
        {row.status === 'added' && <Badge className="text-[0.625rem]">{t('compare.charAdded')}</Badge>}
        {row.status === 'removed' && (
          <Badge variant="muted" className="text-[0.625rem]">
            {t('compare.charRemoved')}
          </Badge>
        )}
      </div>
    </TableCell>
  )

  const maxAbsFactor = Math.max(1, ...report.factors.map((f) => Math.abs(f.deltaDps)), Math.abs(sig.diffDps) * 0.5)

  return (
    <div className="space-y-4">
      {(!report.sameConditions || !report.sameEngine) && (
        <Alert variant="warning" className="text-xs">
          <AlertTriangle className="size-4" />
          <div className="space-y-0.5">
            {!report.sameConditions && <p>{t('compare.warnDiffConditions')}</p>}
            {!report.sameEngine && <p>{t('compare.warnDiffEngine')}</p>}
          </div>
        </Alert>
      )}

      <Card className="lab-verdict">
        <div className="grid items-center gap-5 px-4 py-5 sm:px-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-8">
          <div className="min-w-0 space-y-3">
            <BuildChanges diffs={report.configDiffs} charMetaMap={charMetaMap} />
            {report.driverChanged && (
              <p className="text-sm font-medium">
                {t('compare.driverRotated', {
                  from: report.a.driverName ?? report.a.driver ?? '',
                  to: report.b.driverName ?? report.b.driver ?? '',
                })}
              </p>
            )}
            <div aria-live="polite" aria-atomic="true">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-medium text-muted-foreground">
                  {t(comparingPrevious ? 'report.previousDpsDelta' : 'report.teamDpsDelta')}
                </h2>
                <span
                  className={cn(
                    'mo-stamp hud-verdict border-0 text-[0.75rem] font-bold',
                    significanceBadgeStyle(sig.status),
                  )}
                >
                  {t(`compare.verdict.${sig.status}`)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-3 tabular-nums">
                {/* Read out once, not at every step of the count. */}
                <span className="sr-only">{report.a.dps > 0 ? signedPct(sig.diffPct) : signedDps(sig.diffDps)}</span>
                <strong
                  aria-hidden="true"
                  className={cn(
                    'lab-overview-dps relative',
                    sig.status === 'significant_up' && 'text-[var(--positive)]',
                    sig.status === 'significant_down' && 'text-[var(--danger)]',
                  )}
                >
                  {report.a.dps > 0 ? (
                    <CountUp value={sig.diffPct} format={signedPct} ms={1000} />
                  ) : (
                    <CountUp value={sig.diffDps} format={signedDps} ms={1000} />
                  )}
                  {sig.status === 'significant_up' && <Sparks />}
                </strong>
                <span className="text-base font-semibold text-muted-foreground">
                  {report.a.dps > 0 && signedDps(sig.diffDps)} DPS
                </span>
              </div>
            </div>
          </div>
          <div className="min-w-0 space-y-4 md:border-l md:border-border md:pl-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {hasDual ? (
                <div className="inline-flex rounded-lg bg-muted p-1">
                  {(['best', 'fixed'] as const).map((mode) => (
                    <button
                      type="button"
                      key={mode}
                      aria-pressed={effectiveView === mode}
                      onClick={() => setMetricView(mode)}
                      className={cn(
                        'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                        effectiveView === mode
                          ? 'bg-card text-primary shadow-sm'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {t(mode === 'best' ? 'compare.dualBestTitle' : 'compare.dualFixedTitle')}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {report.a.script && report.b.script
                    ? t(report.sameScript ? 'compare.sameScriptNote' : 'compare.diffScriptNote')
                    : t('cmd.avgDps')}
                </span>
              )}
              <button
                type="button"
                aria-expanded={showStats}
                onClick={() => setShowStats(!showStats)}
                className="inline-flex items-center gap-1 py-1.5 text-xs text-muted-foreground hover:text-primary"
              >
                {t('compare.simulationDetails')}
                <ChevronDown className={cn('size-3.5 transition-transform', showStats && 'rotate-180')} />
              </button>
            </div>
            <Versus a={report.a} b={report.b} charMetaMap={charMetaMap} />
          </div>
        </div>
        {sanitizedHolders.length > 0 && (
          <p className="px-4 pb-3 text-xs text-[var(--warning)] sm:px-5">
            {t('compare.sanitizedFavonius', { names: sanitizedNames })}
          </p>
        )}
        {showStats && (
          <div className="space-y-3 border-t border-border bg-muted/30 px-4 py-4 text-xs leading-relaxed sm:px-5">
            <div className="grid gap-4 md:grid-cols-2">
              <SimulationInfo label={t('compare.baselineLabel')} snapshot={report.a} />
              <SimulationInfo label={t('compare.currentLabel')} snapshot={report.b} />
            </div>
            <div className="space-y-1 tabular-nums">
              {hasDual && (
                <p>
                  {t('compare.dualRotationGain', {
                    dps: signedDps(dual.rotationDeltaDps),
                    pct: signedPct(dual.rotationDeltaPct),
                  })}
                </p>
              )}
              {(report.a.dps > 0 || sig.status === 'insufficient') && <p>{summaryLine}</p>}
              {sig.status !== 'insufficient' && (
                <p>
                  {t('compare.ciRange', {
                    low: signedDps(sig.ciLowDps),
                    high: signedDps(sig.ciHighDps),
                    margin: fmt(Math.round(sig.marginDps)),
                  })}
                </p>
              )}
            </div>
            {onReverify && (
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="outline" disabled={reverifying} onClick={onReverify}>
                  {reverifying ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                  {reverifying ? t('compare.reverifying') : t('compare.reverifyBtn')}
                </Button>
                {sig.hasSelectionBiasRisk && <p className="text-muted-foreground">{t('compare.selectionBiasHint')}</p>}
              </div>
            )}
          </div>
        )}
        {editor}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <Card className="min-w-0 px-4 sm:px-5 py-4.5 space-y-3">
          <h3 className="lab-title">{t('compare.charTableTitle')}</h3>
          <div className="overflow-x-auto">
            <Table className="max-sm:[&_td]:px-1.5 max-sm:[&_th]:px-1.5 max-sm:text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('compare.colChar')}</TableHead>
                  <TableHead className="text-right">{t('compare.colDpsA')}</TableHead>
                  <TableHead className="text-right">{t('compare.colDpsB')}</TableHead>
                  <TableHead className="text-right">{t('compare.colDelta')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="mo-cascade">
                {report.characters.map((row) => (
                  <TableRow key={row.id}>
                    {memberCell(row)}
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {row.status === 'added' ? '—' : fmt(row.dpsA)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-medium">
                      {row.status === 'removed' ? '—' : fmt(row.dpsB)}
                    </TableCell>
                    <TableCell
                      className={cn(
                        'text-right tabular-nums font-semibold',
                        Math.abs(row.deltaDps) < 10
                          ? 'text-muted-foreground'
                          : row.deltaDps > 0
                            ? 'text-[var(--positive)]'
                            : 'text-[var(--danger)]',
                      )}
                    >
                      <div>{signedDps(row.deltaDps)}</div>
                      {row.deltaPct != null && Math.abs(row.deltaPct) >= 0.005 && (
                        <div className="text-[0.6875rem] font-normal">{signedPct(row.deltaPct)}</div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
        {/* Attribution Waterfall Card */}
        <Card className="min-w-0 px-4 sm:px-5 py-4.5 space-y-3">
          <h3 className="lab-title">{t('compare.attrTitle')}</h3>

          {!report.sampleConsistency.hasProfiles ? (
            <Alert variant="warning" className="text-xs">
              {t('compare.attrNoProfile')}
            </Alert>
          ) : (
            <>
              {report.sampleConsistency.divergent && (
                <p className="rounded-lg border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning)]">
                  {t('compare.attrDivergentNote', {
                    sampleDelta: signedDps(report.sampleConsistency.sampleExpectedDeltaDps) + ' DPS',
                    batchDelta: signedDps(report.sampleConsistency.batchDeltaDps) + ' DPS',
                  })}
                </p>
              )}
              {report.factors.length > 0 ? (
                <div className="divide-y divide-border">
                  {report.factors.map((f, i) => (
                    <FactorRow key={f.key} factor={f} maxAbs={maxAbsFactor} index={i} />
                  ))}
                </div>
              ) : (
                <p className="py-4 text-center text-xs text-muted-foreground">{t('compare.attrEmpty')}</p>
              )}
              <details className="text-xs leading-relaxed text-muted-foreground">
                <summary className="w-fit cursor-pointer hover:text-primary">{t('nav.help')}</summary>
                <p className="mt-2">{t('compare.attrSubtitle')}</p>
              </details>
            </>
          )}
        </Card>
      </div>
      <details className="lab-fold">
        <summary>
          <Activity />
          {t('report.compareDetails')}
          <ChevronDown className="lab-caret" />
        </summary>
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <Card className="min-w-0 px-4 sm:px-5 py-4.5 space-y-3">
            <h3 className="lab-title">{t('compare.actionsTitle')}</h3>
            <div className="overflow-x-auto">
              <Table className="max-sm:[&_td]:px-1.5 max-sm:[&_th]:px-1.5 max-sm:text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('compare.colChar')}</TableHead>
                    <TableHead className="text-right">{t('compare.colField')}</TableHead>
                    <TableHead className="text-right">{t('compare.colSkill')}</TableHead>
                    <TableHead className="text-right">{t('compare.colBurst')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="mo-cascade">
                  {report.characters.map((row) => {
                    const qDiff = row.burstB - row.burstA
                    return (
                      <TableRow key={row.id}>
                        {memberCell(row)}
                        <TableCell className="text-right tabular-nums text-xs">
                          {row.status === 'shared'
                            ? `${row.fieldA.toFixed(1)} → ${row.fieldB.toFixed(1)}`
                            : (row.status === 'added' ? row.fieldB : row.fieldA).toFixed(1)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs">
                          {row.status === 'shared'
                            ? `${dec(row.skillA)} → ${dec(row.skillB)}`
                            : dec(row.status === 'added' ? row.skillB : row.skillA)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            'text-right tabular-nums text-xs',
                            row.status === 'shared' &&
                              Math.abs(qDiff) >= 0.15 &&
                              (qDiff > 0
                                ? 'text-[var(--positive)] font-semibold'
                                : 'text-[var(--danger)] font-semibold'),
                          )}
                        >
                          {row.status === 'shared'
                            ? `${dec(row.burstA)} → ${dec(row.burstB)}`
                            : dec(row.status === 'added' ? row.burstB : row.burstA)}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>

            {report.reactions.length > 0 && (
              <div className="space-y-1.5 border-t border-border pt-3">
                <div className="text-xs font-semibold text-muted-foreground">{t('compare.reactionDiffTitle')}</div>
                <div className="flex flex-wrap gap-1.5">
                  {report.reactions.map((r) => (
                    <span
                      key={r.key}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs tabular-nums"
                    >
                      <strong className="font-medium">{localizeReaction(r.key, locale)}</strong>
                      <span className="text-muted-foreground">
                        {dec(r.countA)} → {dec(r.countB)}
                      </span>
                      {Math.abs(r.deltaCount) >= 0.1 && (
                        <span
                          className={cn(
                            'font-semibold',
                            r.deltaCount > 0 ? 'text-[var(--positive)]' : 'text-[var(--danger)]',
                          )}
                        >
                          ({r.deltaCount > 0 ? '+' : ''}
                          {dec(r.deltaCount)})
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </Card>

          {activeChart && (
            <Card className="min-w-0 px-4 sm:px-5 py-4.5 space-y-2">
              <h3 className="lab-title">{t('compare.curveTitle')}</h3>
              {activeChart}
            </Card>
          )}
        </div>
      </details>
    </div>
  )
}
