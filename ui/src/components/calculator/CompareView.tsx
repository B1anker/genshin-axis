import React, { useMemo, useState } from 'react'
import {
  ArrowLeftRight,
  ChevronDown,
  Loader2,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  Scale,
  Sparkles,
  AlertTriangle,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Alert } from '@/components/ui/alert'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ElementIcon } from './PartyArt'
import { Avatar } from '@/components/common/GenshinMedia'
import { localizeReaction, useLocale, useT } from '@/lib/i18n'
import '@/lib/locales/compare'
import {
  buildDualComparison,
  type AttributionDetail,
  type AttributionFactor,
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
    <span className="inline-flex flex-wrap items-center gap-1 rounded-md border border-border/80 bg-muted/45 px-2 py-0.5 text-[0.75rem] text-foreground/90">
      <strong className="font-medium text-foreground">{title}</strong>
      <span className="text-muted-foreground">{text}</span>
    </span>
  )
}

function FactorRow({
  factor,
  maxAbs,
  locale,
  t,
}: {
  factor: AttributionFactor
  maxAbs: number
  locale: any
  t: (k: string, vars?: Record<string, string | number>) => string
}) {
  const [expanded, setExpanded] = useState(factor.details.length <= 4)
  const pctWidth = maxAbs > 0 ? Math.min(100, (100 * Math.abs(factor.deltaDps)) / maxAbs) : 0
  const positive = factor.deltaDps > 0
  const neutral = Math.abs(factor.deltaDps) < 1
  const isVariance = factor.key === 'variance'

  return (
    <div className="space-y-1.5 py-2.5 first:pt-1 last:pb-1">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[11rem_minmax(0,1fr)_8.75rem] sm:items-center">
        <div className="flex items-center justify-between gap-2 sm:justify-start">
          <span className={cn('text-[0.8125rem] font-semibold', isVariance && 'text-muted-foreground font-medium')}>
            {t(`compare.factor.${factor.key}`)}
          </span>
          {factor.details.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-0.5 text-[0.6875rem] text-muted-foreground hover:text-foreground"
            >
              <span>{factor.details.length}</span>
              <ChevronDown className={cn('size-3.5 transition-transform', expanded && 'rotate-180')} />
            </button>
          )}
        </div>

        {/* Center-zero diverging bar */}
        <div className="grid grid-cols-2 items-center gap-0 h-3 rounded-full bg-muted/65 overflow-hidden px-0.5">
          <div className="flex justify-end h-2 pr-0.5 border-r border-border">
            {!positive && !neutral && (
              <div
                className={cn(
                  'h-full rounded-l-full transition-all',
                  isVariance ? 'bg-muted-foreground/45' : 'bg-[var(--danger)]',
                )}
                style={{ width: `${pctWidth}%` }}
              />
            )}
          </div>
          <div className="flex justify-start h-2 pl-0.5">
            {positive && !neutral && (
              <div
                className={cn(
                  'h-full rounded-r-full transition-all',
                  isVariance ? 'bg-muted-foreground/45' : 'bg-[var(--positive)]',
                )}
                style={{ width: `${pctWidth}%` }}
              />
            )}
          </div>
        </div>

        <div className="flex items-baseline justify-end gap-1.5 text-right tabular-nums">
          <strong
            className={cn(
              'text-[0.8125rem] font-semibold',
              isVariance
                ? 'text-muted-foreground'
                : neutral
                  ? 'text-muted-foreground'
                  : positive
                    ? 'text-[var(--positive)]'
                    : 'text-[var(--danger)]',
            )}
          >
            {signedDps(factor.deltaDps)} DPS
          </strong>
          <span className="text-[0.6875rem] text-muted-foreground min-w-[3rem]">{signedPct(factor.deltaPct)}</span>
        </div>
      </div>

      {expanded && factor.details.length > 0 && (
        <div className="flex flex-wrap gap-1.5 sm:pl-[11.5rem]">
          {factor.details.map((d, idx) => (
            <DetailChip key={idx} detail={d} locale={locale} t={t} />
          ))}
        </div>
      )}
    </div>
  )
}

export function CompareView({
  data,
  chars,
  baseline,
  currentSnapshot,
  fixedSnapshot = null,
  onPinBaseline,
  onClearBaseline,
  onSwapAB,
  onLoadBaseline,
  onReverify,
  reverifying = false,
  onOpenUpgrade,
  chart,
  fixedChart,
}: {
  data: any
  chars: any[]
  baseline: CompareSnapshot | null
  currentSnapshot: CompareSnapshot
  fixedSnapshot?: CompareSnapshot | null
  onPinBaseline: () => void
  onClearBaseline: () => void
  onSwapAB?: (() => void) | null
  onLoadBaseline?: (() => void) | null
  onReverify?: (() => void) | null
  reverifying?: boolean
  onOpenUpgrade?: () => void
  chart?: React.ReactNode
  fixedChart?: React.ReactNode
}) {
  const [locale] = useLocale()
  const t = useT()
  const [metricView, setMetricView] = useState<'fixed' | 'best'>('fixed')

  const dual = useMemo(
    () => (baseline ? buildDualComparison(baseline, currentSnapshot, fixedSnapshot) : null),
    [baseline, currentSnapshot, fixedSnapshot],
  )
  const hasDual = Boolean(dual?.fixedReport)
  const effectiveView: 'fixed' | 'best' = hasDual ? metricView : 'best'
  const report = dual ? (effectiveView === 'fixed' && dual.fixedReport ? dual.fixedReport : dual.bestReport) : null
  const activeChart = effectiveView === 'fixed' && fixedChart ? fixedChart : chart

  const charMetaMap = useMemo(() => new Map(chars.map((c) => [c.id, c])), [chars])
  const b = data.best
  const ranked = useMemo(
    () => b.characters.map((c: any, i: number) => ({ ...c, meta: chars[i] })).sort((x: any, y: any) => y.dps - x.dps),
    [b.characters, chars],
  )

  if (!baseline || !report) {
    return (
      <div className="space-y-4">
        <Card className="border-[var(--info-border)]/80 bg-[var(--info-soft)]/55 px-5 py-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="space-y-1 max-w-3xl">
              <div className="flex items-center gap-2 text-primary font-semibold text-base">
                <Scale className="size-4.5 shrink-0" />
                <h2>{t('compare.emptyTitle')}</h2>
              </div>
              <p className="text-xs leading-relaxed text-foreground/80">{t('compare.emptyDesc')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button size="sm" onClick={onPinBaseline}>
                <Pin className="size-3.5" />
                {t('compare.emptyPinAction')}
              </Button>
              {onOpenUpgrade && (
                <Button size="sm" variant="outline" onClick={onOpenUpgrade}>
                  <Sparkles className="size-3.5" />
                  {t('compare.emptyUpgradeAction')}
                </Button>
              )}
            </div>
          </div>
        </Card>

        {/* Still show current DPS + breakdown below so Compare tab is immediately informative */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[43fr_57fr]">
          <Card className="lab-overview-card px-5 py-4">
            <div className="flex items-center gap-2">
              <h3 className="lab-overview-title text-[1.0625rem] tracking-[0.04em] text-foreground">
                {t('cmd.avgDps')}
              </h3>
              <span className="ml-auto text-xs text-muted-foreground">
                {t('compare.metaStats', { iters: b.iterations, sd: fmt(Math.round(b.sd ?? 0)) })}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2">
              <strong className="lab-overview-dps text-[2.25rem] sm:text-[2.625rem] leading-none tracking-tight text-foreground">
                {fmt(b.dps)}
              </strong>
              <div className="ml-auto text-xs text-muted-foreground">
                {t('report.totalDamage')} <b className="ml-1 text-[0.9375rem] text-foreground">{fmt(b.total)}</b>
              </div>
            </div>
            <div className="mt-1.5 text-xs text-muted-foreground">
              {t('report.iterSummary', { count: b.iterations, q1: fmt(b.q1), q3: fmt(b.q3) })}
            </div>
            {chart}
          </Card>

          <Card className="lab-overview-card px-5 py-4">
            <h3 className="lab-overview-title text-[1.0625rem] tracking-[0.04em] text-foreground">
              {t('report.contribution')}
            </h3>
            <div className="mt-2 divide-y divide-border/50">
              {ranked.map((c: any) => {
                const share = b.dps ? `${((100 * c.dps) / b.dps).toFixed(1)}%` : '0%'
                return (
                  <div
                    key={c.id}
                    className={cn(
                      c.meta.element,
                      'grid grid-cols-[minmax(0,1.6fr)_2.25rem_minmax(0,1.2fr)_3.5rem] items-center gap-2.5 min-h-[2.875rem] py-1.5 text-[0.8125rem] sm:grid-cols-[1.35fr_.75fr_1.4fr_.85fr]',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Avatar char={c.meta} className="ring-1 ring-[var(--chart-bar-a,var(--bar))]/65 shadow-2xs" />
                      <ElementIcon element={c.meta.element} className="hidden size-3.5 sm:block" />
                      <strong className="truncate font-semibold">{c.meta.name}</strong>
                    </div>
                    <span className="text-right text-xs text-muted-foreground">{c.field.toFixed(1)}s</span>
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted/90">
                        <i className="lab-share-fill block h-full rounded-full" style={{ width: share }} />
                      </div>
                      <b className="min-w-10 text-right text-xs font-semibold text-[var(--chart-ink,var(--tone))]">
                        {share}
                      </b>
                    </div>
                    <strong className="text-right font-semibold">{fmt(c.dps)}</strong>
                  </div>
                )
              })}
            </div>
          </Card>
        </div>
      </div>
    )
  }

  const sig = report.significance
  const sanitizedHolders = dual?.sanitized?.removedFavonius ?? report.b.sanitized?.removedFavonius ?? []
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

      {/* Hero Verdict Card */}
      <Card className="px-5 py-4.5 space-y-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.35fr_1fr] lg:items-center">
          {/* Side A */}
          <div className="rounded-xl border border-border bg-muted/35 px-4 py-3 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Badge variant="muted" className="text-[0.6875rem]">
                {t('compare.baselineLabel')}
              </Badge>
              {report.a.verified && (
                <Badge variant="secondary" className="text-[0.625rem]">
                  {t('compare.verifiedBadge')}
                </Badge>
              )}
              {report.a.iterations != null && (
                <span className="ml-auto tabular-nums">
                  {t('compare.metaStats', {
                    iters: report.a.iterations,
                    sd: fmt(Math.round(report.a.sd ?? 0)),
                  })}
                </span>
              )}
            </div>
            <div className="text-xl font-bold tabular-nums text-foreground">{fmt(report.a.dps)} DPS</div>
            <div className="text-xs text-muted-foreground truncate" title={report.a.names}>
              {report.a.names}
            </div>
            {report.a.rotationTitle && (
              <div className="text-[0.6875rem] text-muted-foreground truncate">{report.a.rotationTitle}</div>
            )}
          </div>

          {/* Center Delta + Significance */}
          <div className="flex flex-col items-center text-center space-y-2 px-1">
            {hasDual && dual?.fixedReport ? (
              <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setMetricView('fixed')}
                  className={cn(
                    'flex flex-col items-center rounded-xl border px-3 py-2 text-center transition-colors',
                    effectiveView === 'fixed'
                      ? 'border-primary bg-[var(--info-soft)]/70 shadow-2xs'
                      : 'border-border bg-muted/30 hover:bg-muted/55',
                  )}
                >
                  <span className="text-[0.6875rem] font-semibold text-muted-foreground">
                    {t('compare.dualFixedTitle')}
                  </span>
                  <strong
                    className={cn(
                      'mt-0.5 text-2xl font-bold tracking-tight tabular-nums leading-tight',
                      dual.fixedReport.significance.status === 'tie' ||
                        dual.fixedReport.significance.status === 'insufficient'
                        ? 'text-foreground'
                        : dual.fixedReport.significance.diffDps > 0
                          ? 'text-[var(--positive)]'
                          : 'text-[var(--danger)]',
                    )}
                  >
                    {signedPct(dual.fixedReport.significance.diffPct)}
                  </strong>
                  <span className="text-[0.6875rem] font-medium text-muted-foreground tabular-nums">
                    {signedDps(dual.fixedReport.significance.diffDps)} DPS
                  </span>
                  <span
                    className={cn(
                      'mt-1 inline-flex items-center rounded-full border px-2 py-0.5 text-[0.625rem] font-semibold',
                      significanceBadgeStyle(dual.fixedReport.significance.status),
                    )}
                  >
                    {t(`compare.verdict.${dual.fixedReport.significance.status}`)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setMetricView('best')}
                  className={cn(
                    'flex flex-col items-center rounded-xl border px-3 py-2 text-center transition-colors',
                    effectiveView === 'best'
                      ? 'border-primary bg-[var(--info-soft)]/70 shadow-2xs'
                      : 'border-border bg-muted/30 hover:bg-muted/55',
                  )}
                >
                  <span className="text-[0.6875rem] font-semibold text-muted-foreground">
                    {t('compare.dualBestTitle')}
                  </span>
                  <strong
                    className={cn(
                      'mt-0.5 text-2xl font-bold tracking-tight tabular-nums leading-tight',
                      dual.bestReport.significance.status === 'tie' ||
                        dual.bestReport.significance.status === 'insufficient'
                        ? 'text-foreground'
                        : dual.bestReport.significance.diffDps > 0
                          ? 'text-[var(--positive)]'
                          : 'text-[var(--danger)]',
                    )}
                  >
                    {signedPct(dual.bestReport.significance.diffPct)}
                  </strong>
                  <span className="text-[0.6875rem] font-medium text-muted-foreground tabular-nums">
                    {signedDps(dual.bestReport.significance.diffDps)} DPS
                  </span>
                  <span className="mt-1 inline-flex items-center rounded-full border border-border bg-card/80 px-2 py-0.5 text-[0.625rem] font-medium text-muted-foreground tabular-nums">
                    {dual.sameAsFixed
                      ? t('compare.dualSameRotation')
                      : t('compare.dualRotationGain', { pct: signedPct(dual.rotationDeltaPct) })}
                  </span>
                </button>
              </div>
            ) : (
              <>
                <span
                  className={cn(
                    'inline-flex items-center rounded-full border px-3 py-0.5 text-xs font-semibold',
                    significanceBadgeStyle(sig.status),
                  )}
                >
                  {t(`compare.verdict.${sig.status}`)}
                </span>
                <div className="flex flex-wrap items-baseline justify-center gap-x-2.5 tabular-nums">
                  <strong
                    className={cn(
                      'text-3xl sm:text-[2.25rem] font-bold tracking-tight leading-none',
                      sig.status === 'tie' || sig.status === 'insufficient'
                        ? 'text-foreground'
                        : sig.diffDps > 0
                          ? 'text-[var(--positive)]'
                          : 'text-[var(--danger)]',
                    )}
                  >
                    {signedPct(sig.diffPct)}
                  </strong>
                  <span className="text-sm font-semibold text-muted-foreground">{signedDps(sig.diffDps)} DPS</span>
                </div>
              </>
            )}
            <p className="text-xs leading-relaxed text-foreground/85 max-w-md">{summaryLine}</p>
            {sig.status !== 'insufficient' && (
              <p className="text-[0.6875rem] text-muted-foreground tabular-nums">
                {t('compare.ciRange', {
                  low: signedDps(sig.ciLowDps),
                  high: signedDps(sig.ciHighDps),
                  margin: fmt(Math.round(sig.marginDps)),
                })}
                {' · '}
                {report.sameScript ? t('compare.sameScriptNote') : t('compare.diffScriptNote')}
              </p>
            )}
          </div>

          {/* Side B */}
          <div className="rounded-xl border border-primary/35 bg-[var(--info-soft)]/45 px-4 py-3 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Badge className="text-[0.6875rem]">{t('compare.currentLabel')}</Badge>
              {report.b.verified && (
                <Badge variant="secondary" className="text-[0.625rem]">
                  {t('compare.verifiedBadge')}
                </Badge>
              )}
              {report.b.fixedScript && !report.b.verified && (
                <Badge variant="secondary" className="text-[0.625rem]">
                  {t('compare.fixedScriptBadge')}
                </Badge>
              )}
              {report.b.iterations != null && (
                <span className="ml-auto tabular-nums">
                  {t('compare.metaStats', {
                    iters: report.b.iterations,
                    sd: fmt(Math.round(report.b.sd ?? 0)),
                  })}
                </span>
              )}
            </div>
            <div className="text-xl font-bold tabular-nums text-primary">{fmt(report.b.dps)} DPS</div>
            <div className="text-xs text-muted-foreground truncate" title={report.b.names}>
              {report.b.names}
            </div>
            {report.b.rotationTitle && (
              <div className="text-[0.6875rem] text-muted-foreground truncate">{report.b.rotationTitle}</div>
            )}
          </div>
        </div>

        {/* Config Diff Chips & Dual View Toggle */}
        {(report.configDiffs.length > 0 || report.driverChanged || hasDual || sanitizedHolders.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3 text-xs">
            {report.configDiffs.length > 0 && (
              <span className="font-semibold text-muted-foreground mr-1">{t('compare.configDiffTitle')}</span>
            )}
            {report.configDiffs.map((item) =>
              item.changes.map((chg, idx) => (
                <span
                  key={`${item.charId}-${idx}`}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[0.75rem]"
                >
                  <strong className="font-medium text-foreground">{item.charName}</strong>
                  <span className="text-muted-foreground">{formatConfigChange(chg, t)}</span>
                </span>
              )),
            )}
            {report.driverChanged && (
              <span className="inline-flex items-center rounded-md border border-[var(--info-border)] bg-[var(--info-soft)] px-2 py-0.5 text-[0.75rem] text-primary">
                {t('compare.driverRotated', {
                  from: report.a.driverName ?? report.a.driver ?? '',
                  to: report.b.driverName ?? report.b.driver ?? '',
                })}
              </span>
            )}
            {sanitizedHolders.length > 0 && (
              <span className="inline-flex items-center rounded-md border border-[var(--warning-border)] bg-[var(--warning-soft)] px-2 py-0.5 text-[0.75rem] text-[var(--warning)]">
                {t('compare.sanitizedFavonius', { names: sanitizedNames })}
              </span>
            )}
            {hasDual && (
              <div className="ml-auto inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
                <button
                  type="button"
                  onClick={() => setMetricView('fixed')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    effectiveView === 'fixed'
                      ? 'bg-card text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t('compare.viewFixedDetail')}
                </button>
                <button
                  type="button"
                  onClick={() => setMetricView('best')}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    effectiveView === 'best'
                      ? 'bg-card text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {t('compare.viewBestDetail')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Action Bar & Selection Bias Hint */}
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
          {onReverify && (
            <Button
              size="sm"
              variant={sig.canTighten ? 'default' : 'outline'}
              disabled={reverifying}
              onClick={onReverify}
            >
              {reverifying ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              {reverifying ? t('compare.reverifying') : t('compare.reverifyBtn')}
            </Button>
          )}
          {onSwapAB && (
            <Button size="sm" variant="outline" disabled={reverifying} onClick={onSwapAB}>
              <ArrowLeftRight className="size-3.5" />
              {t('compare.swapAB')}
            </Button>
          )}
          {onLoadBaseline && (
            <Button size="sm" variant="outline" disabled={reverifying} onClick={onLoadBaseline}>
              <RotateCcw className="size-3.5" />
              {t('compare.loadA')}
            </Button>
          )}
          {onOpenUpgrade && (
            <Button size="sm" variant="outline" disabled={reverifying} onClick={onOpenUpgrade}>
              <Sparkles className="size-3.5" />
              {t('compare.upgradeBtn')}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={reverifying}
            onClick={onClearBaseline}
            className="ml-auto text-muted-foreground hover:text-destructive"
          >
            <PinOff className="size-3.5" />
            {t('compare.unpinA')}
          </Button>
          {sig.hasSelectionBiasRisk && onReverify && (
            <p className="w-full text-[0.6875rem] text-muted-foreground">{t('compare.selectionBiasHint')}</p>
          )}
        </div>
      </Card>

      {/* Attribution Waterfall Card */}
      <Card className="px-5 py-4.5 space-y-3">
        <div className="space-y-1">
          <h3 className="lab-overview-title text-[1.0625rem] tracking-[0.04em] text-foreground">
            {t('compare.attrTitle')}
          </h3>
          <p className="text-xs text-muted-foreground">{t('compare.attrSubtitle')}</p>
        </div>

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
                {report.factors.map((f) => (
                  <FactorRow key={f.key} factor={f} maxAbs={maxAbsFactor} locale={locale} t={t} />
                ))}
              </div>
            ) : (
              <p className="py-4 text-center text-xs text-muted-foreground">{t('compare.attrEmpty')}</p>
            )}
          </>
        )}
      </Card>

      {/* Character, Skill & Reaction Table + Overlaid Curve */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[58fr_42fr]">
        <Card className="px-5 py-4.5 space-y-3">
          <h3 className="lab-overview-title text-[1.0625rem] tracking-[0.04em] text-foreground">
            {t('compare.charTableTitle')}
          </h3>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('compare.colChar')}</TableHead>
                  <TableHead className="text-right">{t('compare.colDpsA')}</TableHead>
                  <TableHead className="text-right">{t('compare.colDpsB')}</TableHead>
                  <TableHead className="text-right">{t('compare.colDelta')}</TableHead>
                  <TableHead className="text-right">{t('compare.colField')}</TableHead>
                  <TableHead className="text-right">{t('compare.colSkill')}</TableHead>
                  <TableHead className="text-right">{t('compare.colBurst')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.characters.map((row) => {
                  const meta = charMetaMap.get(row.id)
                  const qDiff = row.burstB - row.burstA
                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {meta && <Avatar char={meta} className="size-7" />}
                          <span className="font-medium">{row.name}</span>
                          {row.status === 'added' && (
                            <Badge className="text-[0.625rem]">{t('compare.charAdded')}</Badge>
                          )}
                          {row.status === 'removed' && (
                            <Badge variant="muted" className="text-[0.625rem]">
                              {t('compare.charRemoved')}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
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
                            (qDiff > 0 ? 'text-[var(--positive)] font-semibold' : 'text-[var(--danger)] font-semibold'),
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

        <Card className="px-5 py-4.5 space-y-2">
          <h3 className="lab-overview-title text-[1.0625rem] tracking-[0.04em] text-foreground">
            {t('compare.curveTitle')}
          </h3>
          {activeChart}
        </Card>
      </div>
    </div>
  )
}
