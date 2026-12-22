import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChevronDown, ChevronRight, Download, Eye, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar } from '@/components/common/GenshinMedia'
import { AuditHeader } from '@/components/common/AuditHeader'
import { localizeElement, localizeReaction, useDocumentTitle, useT } from '@/lib/i18n'
import '@/lib/locales/audit'
import { filterRows, rowsCsv, probeCsv, cohortCsv, timingCsv, timingHitCsv } from '@public/recording.ts'
import { evidence, gapReport, crossReport } from '@public/recording-events.ts'
import { fmt } from '@public/ui.ts'
import '@/styles/shadcn.css'

const finite = Number.isFinite
const number = (n) => (finite(n) ? fmt(n) : '—')
const seconds = (n, t, digits = 2) => (finite(n) ? t('audit.rec.seconds', { n: n.toFixed(digits) }) : '—')
const percent = (n) => (!finite(n) ? '—' : (n > 0 ? '+' : '') + n.toFixed(n && Math.abs(n) < 0.005 ? 4 : 2) + '%')
const relative = (value, base) => (finite(value) && base > 0 ? ((value - base) * 100) / base : null)
const subtract = (a, b) => (finite(a) && finite(b) ? +(a - b).toFixed(4) : null)
const signed = (n) =>
  finite(n) ? (n > 0 ? '+' : '') + (n || 0).toLocaleString('en-US', { maximumFractionDigits: 4 }) : '—'
const critText = (r, t) =>
  r.observed == null
    ? t('audit.rec.crit.noVideo')
    : r.crit == null
      ? t('audit.rec.crit.unknown')
      : t(r.crit ? 'audit.rec.crit.inferredCrit' : 'audit.rec.crit.inferredNonCrit')
const simCrit = (r, t) => (r?.simCrit == null ? '' : t(r.simCrit ? 'audit.common.crit' : 'audit.common.nonCrit'))
const warnCls = (n) => (finite(n) && Math.abs(n) >= 5 ? 'text-[#b4441f] font-semibold' : '')
const elementName = (r) => (r.element ? localizeElement(r.element) : '')
const reactionName = (r) => (r.reaction ? localizeReaction(r.reaction) : '')
const byTime = (a, b) => (a.t ?? a.simT ?? a.before?.simT) - (b.t ?? b.simT ?? b.before?.simT)

const hitValue = (r, basis) => (basis === 'c6' ? r?.c6Mean : basis === 'avg' ? r?.avg : r?.compared)
const hitGap = (r, basis) => subtract(hitValue(r, basis), r.observed)
const hitRate = (r, basis) => relative(hitValue(r, basis), r.observed)
function hitResult(r, basis) {
  if (r.observed == null) return r.status
  return finite(hitValue(r, basis)) ? 'matched' : 'missing'
}

function downloadCsv(csv, filename) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.href = url
  a.download = filename + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function CollapsibleBlock({
  title,
  extra,
  defaultOpen = false,
  className,
  children,
}: {
  title: React.ReactNode
  extra?: React.ReactNode
  defaultOpen?: boolean
  className?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cn('pt-1', className)}>
      <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 py-1 text-left text-[13.5px] font-medium text-primary hover:underline">
        <ChevronDown className={cn('size-4 shrink-0 transition-transform duration-150', open && 'rotate-180')} />
        <span>{title}</span>
        {extra}
      </CollapsibleTrigger>
      <CollapsibleContent className="collapsible-content pt-2 text-[13px] leading-relaxed text-foreground">
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}

function HitDetailLine({ s, observed, label }) {
  const t = useT()
  if (!s || (s.frame == null && !finite(s.avg))) {
    return <div className="flex flex-wrap gap-x-4 gap-y-1">{t('audit.rec.noMatchingHit', { label })}</div>
  }
  const diffCompared = observed == null ? null : subtract(s.compared, observed)
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      <b className="text-foreground">{label}</b>
      {s.frame == null ? (
        <span>{t('audit.rec.singleRunMissing')}</span>
      ) : (
        <>
          <span>
            {seconds(s.simT, t, 3)} · {t('audit.rec.frameLabel', { frame: number(s.frame) })} · {s.skill ?? ''}
          </span>
          <span>
            {t('audit.rec.naturalSingle')} <b className="text-foreground">{number(s.raw)}</b> {simCrit(s, t)}
          </span>
          <span>
            {t('audit.rec.tierDiag')} <b className="text-foreground">{number(s.compared)}</b>
            {observed == null ? '' : t('audit.rec.vsLiveDiff', { diff: signed(diffCompared) })}
          </span>
        </>
      )}
      {(finite(s.normal) || finite(s.critical)) && (
        <span>
          {t('audit.rec.trialPrefix')} <b className="text-foreground">{number(s.normal)}</b> ·{' '}
          {t('audit.rec.trialCrit')} <b className="text-foreground">{number(s.critical)}</b>
        </span>
      )}
      {finite(s.avg) && (
        <span>
          {t('audit.rec.pairedAvg', { count: number(s.avgCount) })} <b className="text-foreground">{number(s.avg)}</b>
          {finite(s.critMean) ? t('audit.rec.pairedCrits', { crits: s.crits, mean: number(s.critMean) }) : ''}
        </span>
      )}
      {finite(s.c6Mean) && (
        <span>
          {t('audit.rec.c6Group')} <b className="text-foreground">{number(s.c6Mean)}</b> ·{' '}
          {t('audit.rec.pairedCount', { count: s.c6Count })}
        </span>
      )}
      {s.layers != null && (
        <span>
          {t('audit.rec.polestarField')}{' '}
          <b className="text-foreground">{t('audit.rec.nLayers', { n: number(s.layers) })}</b>
        </span>
      )}
      {s.field != null && (
        <span>
          {t('audit.rec.reactionMult')} <b className="text-foreground">×{String(s.field)}</b>
        </span>
      )}
      {s.simAtk != null && (
        <span>
          {t('audit.rec.atkShort')} <b className="text-foreground">{s.simAtk.toFixed(2)}</b>
        </span>
      )}
    </div>
  )
}

function HitEntryRow({ row: r, basis, hasBefore }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const effectiveBasis = r.observed == null ? 'tier' : basis
  const skill = r.skill ?? r.before?.skill
  const rxName = reactionName(r)
  const extraReaction = skill?.includes(rxName) ? '' : rxName
  const detail = [skill, extraReaction, elementName(r)].filter(Boolean).join(' · ')
  const delta = hitGap(r, effectiveBasis)
  const status = hitResult(r, effectiveBasis)
  const previous = hasBefore ? hitValue(r.before, effectiveBasis) : r.raw
  const currentVal = hitValue(r, effectiveBasis)
  const prevDiff = relative(previous, r.observed)
  const currDiff = relative(currentVal, r.observed)
  const countKey = effectiveBasis === 'c6' ? 'c6Count' : 'avgCount'
  const counts = [hasBefore ? number(r.before?.[countKey] ?? 0) : '', number(r[countKey] ?? 0)]
    .filter(Boolean)
    .join(' → ')
  const averageMode = effectiveBasis !== 'tier'

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-b border-border last:border-b-0">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className={cn(
            'group grid w-full cursor-pointer items-center gap-x-2.5 gap-y-2 px-2 py-2.5 text-left text-[13px] transition-colors',
            'grid-cols-4 md:grid-cols-[6.5em_minmax(0,1fr)_repeat(4,10%)_9.5em] md:text-right',
            open ? 'bg-[#f4f9f9]' : 'hover:bg-[#f4f9f9]',
          )}
        >
          <span className="col-span-2 text-left text-xs text-muted-foreground md:col-span-1">
            {r.t == null ? t('audit.rec.simPrefix', { t: seconds(r.simT ?? r.before?.simT, t) }) : seconds(r.t, t)}
          </span>
          <span className="col-span-4 row-start-1 text-left md:col-span-1 md:row-start-auto">
            <b className={cn('transition-colors', open ? 'text-primary' : 'group-hover:text-primary')}>{r.name}</b>{' '}
            <small className="inline text-xs text-muted-foreground md:block">{detail}</small>
          </span>
          <b className="text-left md:text-right">
            <span className="block text-[11px] font-normal text-muted-foreground md:hidden">
              {t('audit.rec.colVideoDmg')}
            </span>
            {number(r.observed)}
          </b>
          <span className="text-left md:text-right">
            <span className="block text-[11px] font-normal text-muted-foreground md:hidden">
              {t(hasBefore ? 'audit.common.beforeShort' : 'audit.rec.naturalSingle')}
            </span>
            {number(previous)}
            {prevDiff != null && (
              <small className={cn('block text-xs text-muted-foreground', warnCls(prevDiff))}>
                {percent(prevDiff)}
              </small>
            )}
          </span>
          <span className="text-left md:text-right">
            <span className="block text-[11px] font-normal text-muted-foreground md:hidden">
              {t(hasBefore ? 'audit.common.afterShort' : 'audit.rec.tierDiag')}
            </span>
            {number(currentVal)}
            {currDiff != null && (
              <small className={cn('block text-xs text-muted-foreground', warnCls(currDiff))}>
                {percent(currDiff)}
              </small>
            )}
          </span>
          <span
            className={cn(
              'text-left md:text-right',
              status === 'matched' ? warnCls(hitRate(r, effectiveBasis)) : 'font-semibold text-[#b4441f]',
            )}
          >
            <span className="block text-[11px] font-normal text-muted-foreground md:hidden">
              {t('audit.rec.colDiffVsVideo', {
                label: t(hasBefore ? 'audit.common.afterShort' : 'audit.rec.diagShort'),
              })}
            </span>
            {delta == null ? t('audit.rec.status.' + status) : signed(Math.round(delta))}
          </span>
          <span className="col-span-2 row-start-2 flex items-center justify-end gap-1.5 text-xs text-muted-foreground md:col-span-1 md:row-start-auto">
            <span>
              {averageMode && r.observed != null ? t('audit.rec.pairedRunsCount', { counts }) : critText(r, t)}
            </span>
            <ChevronRight className={cn('size-3.5 shrink-0 transition-transform duration-150', open && 'rotate-90')} />
          </span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="collapsible-content bg-[#f8fbfb] px-3 pb-3 pt-1 text-xs text-muted-foreground">
        <div className="space-y-1.5 border-t border-border/70 pt-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span>
              {r.videoFrame == null ? (
                t('audit.rec.noVideoRecord')
              ) : (
                <>
                  {t('audit.rec.videoLog')} <b className="text-foreground">{seconds(r.pts, t, 3)}</b> ·{' '}
                  {t('audit.rec.frameLabel', { frame: number(r.videoFrame) })}
                  {r.logRow ? t('audit.rec.rowN', { n: number(r.logRow) }) : ''}
                </>
              )}
            </span>
            <span>{critText(r, t)}</span>
            {r.videoLayers != null && (
              <>
                <span>
                  {t('audit.rec.videoIcon')}{' '}
                  <b className="text-foreground">{t('audit.rec.nLayers', { n: number(r.videoLayers) })}</b>
                </span>
                <span>
                  {t('audit.rec.hudAtk')} <b className="text-foreground">{r.videoAtk?.toFixed(2) ?? '—'}</b> ·{' '}
                  {t('audit.rec.hudCd')} <b className="text-foreground">{r.videoCd?.toFixed(2) ?? '—'}%</b>
                </span>
              </>
            )}
          </div>
          {hasBefore && (
            <div className="border-t border-border/70 pt-1.5">
              <HitDetailLine s={r.before} observed={r.observed} label={t('audit.common.beforeShort')} />
            </div>
          )}
          <div className="border-t border-border/70 pt-1.5">
            <HitDetailLine
              s={r}
              observed={r.observed}
              label={t(hasBefore ? 'audit.common.afterShort' : 'audit.common.sim')}
            />
          </div>
          {[r.normal, r.critical, r.before?.normal, r.before?.critical].some(finite) && (
            <p className="pt-1 text-muted-foreground">
              {r.crit == null && r.observed != null ? t('audit.rec.unresolvedCritNote') : ''}
              {t('audit.rec.trialDisclaimer')}
            </p>
          )}
          {r.fieldOnly != null && r.layers !== r.videoLayers && (
            <div className="border-t border-border/70 pt-1.5">
              {t(r.crit == null ? 'audit.rec.onlyVideoLayersNatural' : 'audit.rec.onlyVideoLayersInferred')}
              {t('audit.rec.onlyVideoLayersBody')}
              {number(r.compared)} × {(1.4 + 0.05 * r.videoLayers).toFixed(2)} ÷ {r.field.toFixed(2)} ≈{' '}
              <b className="text-foreground">{number(r.fieldOnly)}</b>
              {t('audit.rec.notInStats')}
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

function TimingReview({ base, data }) {
  const t = useT()
  const [withCancel, setWithCancel] = useState(true)
  const { controls, timing, fixed, motion, early } = data
  const trial = withCancel ? motion : fixed
  const original = controls.original
  const blocked = trial.blocked[0]
  const attempt = blocked?.attempts[0]
  const evidenceImages = [
    ['pulse', t('audit.rec.ev.pulse')],
    ['unseal-comparison', t('audit.rec.ev.unsealComp')],
    ['unseal-tail', t('audit.rec.ev.unsealTail')],
  ]
  useEffect(() => {
    if (location.hash === '#timing') document.getElementById('timing')?.scrollIntoView()
  }, [])

  return (
    <Card id="timing" aria-label={t('audit.rec.timingAria')} className="scroll-mt-3">
      <CardHeader className="flex-wrap">
        <CardTitle>{t('audit.rec.timingTitle')}</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadCsv(timingCsv(base, data), t('audit.rec.timingCsv160'))}
          >
            <Download /> {t('audit.rec.timingCsv160Btn')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadCsv(timingHitCsv(data), t('audit.rec.timingCsvKey'))}
          >
            <Download /> {t('audit.rec.timingCsvKeyBtn')}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-[13px] leading-relaxed tabular-nums">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl bg-muted p-3">
            <h3 className="mb-1 font-semibold text-primary">{t('audit.rec.timingCard1Title')}</h3>
            {t('audit.rec.timingCard1Body', {
              origHit: original.read[0].frame,
              origPulse: original.pulses[2][0],
              period: timing.period / 1000,
              trialPulse: trial.pulses[2][0],
            })}
          </div>
          <div className="rounded-xl bg-muted p-3">
            <h3 className="mb-1 font-semibold text-primary">{t('audit.rec.timingCard2Title')}</h3>
            {t('audit.rec.timingCard2Body', {
              origUnseal: original.unseal[0],
              motionUnseal: motion.unseal[0],
              origEnd: seconds(original.tailEnd / 60, t),
              motionEnd: seconds(motion.tailEnd / 60, t),
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('audit.rec.timingGroupAria')}>
          {[false, true].map((add) => (
            <Button
              key={String(add)}
              size="sm"
              aria-pressed={add === withCancel}
              variant={add === withCancel ? 'default' : 'outline'}
              onClick={() => setWithCancel(add)}
            >
              {t(add ? 'audit.rec.timingBtnCancel' : 'audit.rec.timingBtnOrig')}
            </Button>
          ))}
          <span className="text-muted-foreground">{t('audit.rec.timingSwitchNote')}</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-live="polite">
          {[
            [t('audit.rec.kpiLiveDps'), number(base.reported)],
            [t('audit.rec.kpiOrigMean'), number(base.mean)],
            [t('audit.rec.kpiTrialMean'), number(trial.mean)],
            [t('audit.rec.kpiTrialGap'), percent(relative(trial.mean, base.reported))],
          ].map(([label, value]) => (
            <div key={label}>
              <div className="text-xs text-muted-foreground">{label}</div>
              <strong className="text-lg">{value}</strong>
            </div>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-right">
            <caption className="pb-2 text-left text-xs text-muted-foreground">{t('audit.rec.timingCaption')}</caption>
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                {[
                  t('audit.rec.colReportTime'),
                  t('audit.rec.colVideoFrame'),
                  t('audit.common.live'),
                  t('audit.rec.colOrigCritTier'),
                  t('audit.rec.colTrialCritTier'),
                  t('audit.rec.colDelta'),
                  t('audit.rec.colTrialLayers'),
                ].map((label) => (
                  <th className="px-2 py-2" key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trial.read
                .filter((h) => h.t === 10.68 || (h.t >= 49.92 && h.t <= 51.51))
                .map((h) => {
                  const initial = original.read.find((hit) => hit.ordinal === h.ordinal)
                  const delta = Math.round(h.critical) - h.observed
                  return (
                    <tr key={h.ordinal} className="border-b border-border">
                      <th className="px-2 py-1.5 font-medium" scope="row">
                        {seconds(h.t, t)}
                      </th>
                      <td className="px-2">{h.videoFrame}</td>
                      <td className="px-2">{number(h.observed)}</td>
                      <td className="px-2 text-muted-foreground">{number(initial.critical)}</td>
                      <td className="px-2 font-semibold">{number(h.critical)}</td>
                      <td
                        className={cn(
                          'px-2',
                          Math.abs(delta) > h.observed * 0.01 ? 'font-semibold text-[#b4441f]' : 'text-primary',
                        )}
                      >
                        {signed(delta)}
                      </td>
                      <td className="px-2">{h.layers ?? t('audit.rec.normalCryoDmg')}</td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>
        <p>
          <b className="text-[#b4441f]">{t('audit.rec.timing4992Lead')}</b>
          {t('audit.rec.timing4992Body', { val: number(early.read.find((h) => h.t === 49.92).critical) })}
        </p>
        <p className="text-muted-foreground">
          {t('audit.rec.timingSummaryNote', {
            expected: number(trial.expectedMean),
            c6Count: trial.critical.count,
            c6Mean: number(trial.critical.mean),
            hitCount: trial.count,
            wape: trial.wape.toFixed(2),
            complete: trial.completeCount,
            total: trial.samples.length,
          })}
          {attempt &&
            t('audit.rec.timingBlockedNote', {
              seed: blocked.seed,
              frame: attempt.frame,
              val: attempt.value.toFixed(2),
              need: attempt.need,
            })}
        </p>
        <CollapsibleBlock title={t('audit.rec.timingEvidenceToggle')}>
          <p>{t('audit.rec.timingEvidenceBody')}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {evidenceImages.map(([name, label]) => (
              <a
                key={name}
                href={`/recording-${name}.jpg`}
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline"
              >
                <img
                  className="mb-1 w-full rounded-lg border"
                  src={`/recording-${name}.jpg`}
                  alt={label}
                  loading="lazy"
                />
                {label} ↗
              </a>
            ))}
          </div>
        </CollapsibleBlock>
      </CardContent>
    </Card>
  )
}

function RecordingApp({ base, cross, checks, catalog, timing }) {
  const t = useT()
  useDocumentTitle('page.title.recording')
  const hasScenarios = Boolean(base.calibrated && base.revised)
  const scenarioList = useMemo(() => {
    if (!hasScenarios) return []
    return [
      {
        name: t('audit.rec.scen.strict.name'),
        key: 'team',
        result: base,
        duration: t('audit.rec.scen.strict.dur'),
        note: t('audit.rec.scen.strict.note'),
      },
      {
        name: t('audit.rec.scen.cal.name'),
        key: 'calibrated',
        result: base.calibrated,
        duration: t('audit.rec.scen.cal.dur'),
        note: t('audit.rec.scen.cal.note'),
      },
      {
        name: t('audit.rec.scen.rev.name'),
        key: 'revised',
        result: base.revised,
        duration: t('audit.rec.scen.rev.dur'),
        note: t('audit.rec.scen.rev.note'),
      },
      ...(base.legacy
        ? [
            {
              name: t('audit.rec.scen.leg.name'),
              key: 'team',
              result: base.legacy,
              duration: t('audit.rec.scen.leg.dur'),
              note: t('audit.rec.scen.leg.note'),
            },
          ]
        : []),
    ]
  }, [base, hasScenarios, t])

  const [scenarioIdx, setScenarioIdx] = useState(0)
  const [basis, setBasis] = useState('tier')
  const [person, setPerson] = useState('')
  const [difference, setDifference] = useState('all')
  const [minimumText, setMinimumText] = useState('')
  const [sort, setSort] = useState('time')
  const hitsHeadingRef = useRef(null)

  const elementByActorId = useMemo(() => {
    const map = new Map()
    for (const c of catalog?.characters ?? []) map.set(c.id, c.element)
    return map
  }, [catalog])

  const currentScenario = hasScenarios ? scenarioList[scenarioIdx] : null
  const data = useMemo(
    () =>
      hasScenarios
        ? {
            ...currentScenario.result,
            before: base.before,
            calibration: base.calibration,
          }
        : base,
    [hasScenarios, currentScenario, base],
  )
  const scenarioName = currentScenario?.name ?? ''

  const handleSelectScenario = (idx) => {
    setScenarioIdx(idx)
    setPerson('')
    setDifference('all')
    setMinimumText('')
    setSort('time')
    setBasis('tier')
  }

  const resetFilters = () => {
    setPerson('')
    setDifference('all')
    setMinimumText('')
    setSort('time')
  }

  const {
    actions,
    rows,
    actors,
    seedDps,
    baseSeed,
    before,
    iterations,
    duration,
    reported,
    total,
    maxHit,
    mean,
    p10,
    p90,
    notes,
  } = data
  const both = Boolean(before)
  const afterLabel = both ? t('audit.common.afterShort') : ''

  const peak = Math.max(reported, mean, before?.mean ?? 0, 1)
  const meanDelta = relative(mean, reported)
  const pairedRows = useMemo(() => rows.filter((r) => r.status === 'matched'), [rows])
  const inferredRows = useMemo(() => pairedRows.filter((r) => r.crit != null), [pairedRows])
  const observedCount = useMemo(() => rows.filter((r) => r.observed != null).length, [rows])
  const beforePaired = useMemo(
    () => rows.filter((r) => r.observed != null && finite(r.before?.compared)).length,
    [rows],
  )
  const extraCount = useMemo(() => rows.filter((r) => r.status === 'extra').length, [rows])
  const beforeExtra = useMemo(() => rows.filter((r) => r.observed == null && finite(r.before?.compared)).length, [rows])

  const keyRows = useMemo(() => rows.filter((r) => r.videoLayers != null), [rows])
  const { findingRows, fieldSample } = useMemo(() => {
    const largest = [...keyRows].sort((a, b) => b.observed - a.observed)
    const unresolved = largest.find((r) => r.crit == null)
    const picked = unresolved ? [unresolved, ...largest.filter((r) => r !== unresolved)] : largest
    const changed = (r, s) => r.crit != null && s?.field > 0 && s.layers != null && s.layers !== r.videoLayers
    return {
      findingRows: picked.slice(0, 4).sort(byTime),
      fieldSample: largest.find((r) => changed(r, r.before) || changed(r, r)),
    }
  }, [keyRows])

  const evidenceHtml = useMemo(() => evidence(data), [data])
  const crossHtml = useMemo(() => (cross ? crossReport(base, cross) : ''), [base, cross])
  const gapHtml = useMemo(() => (checks ? gapReport(checks, base.legacy ?? base) : ''), [checks, base])

  const minimumNum = Number.parseFloat(minimumText) || 0
  const hasAvg = useMemo(() => rows.some((r) => finite(r.avg)), [rows])
  const selectedRows = useMemo(
    () =>
      filterRows(rows, {
        id: person,
        difference,
        minimum: minimumNum,
        sort,
        basis,
      }),
    [rows, person, difference, minimumNum, sort, basis],
  )

  const resultCounts = useMemo(() => {
    const counts = { matched: 0, missing: 0, extra: 0, beforeOnly: 0 }
    let unresolved = 0
    for (const r of selectedRows) {
      const res = hitResult(r, basis)
      if (res in counts) counts[res] += 1
      if (r.status === 'matched' && r.crit == null) unresolved += 1
    }
    return { ...counts, unresolved }
  }, [selectedRows, basis])

  const doubleMissSamples = useMemo(
    () => (data.samples ?? []).filter((s) => s.c6 === '111' && s.iceBursts === '00'),
    [data.samples],
  )
  const doubleMissMean = doubleMissSamples.length
    ? doubleMissSamples.reduce((n, s) => n + s.dps, 0) / doubleMissSamples.length
    : null

  const fieldSampleInfo = useMemo(() => {
    if (!fieldSample) return null
    const changed = (r, s) => r.crit != null && s?.field > 0 && s.layers != null && s.layers !== r.videoLayers
    const s = changed(fieldSample, fieldSample.before) ? fieldSample.before : fieldSample
    const label =
      s === fieldSample.before
        ? t('audit.common.beforeShort')
        : both
          ? t('audit.common.afterShort')
          : t('audit.common.sim')
    const target = 1.4 + 0.05 * fieldSample.videoLayers
    const estimate = (s.compared * target) / s.field
    return { sample: fieldSample, s, label, target, estimate }
  }, [fieldSample, both, t])

  const averageMode = basis !== 'tier'
  const legendReading =
    basis === 'c6'
      ? t('audit.rec.legend.c6', {
          beforePart: before ? t('audit.rec.legend.c6Before', { count: before.critical?.count ?? 0 }) : '',
          afterPrefix: both ? t('audit.rec.legend.c6AfterPrefix') : '',
          count: data.critical?.count ?? 0,
        })
      : averageMode
        ? t('audit.rec.legend.avg', { iterations })
        : t('audit.rec.legend.tier', {
            seed: baseSeed,
            beforePart: both ? t('audit.rec.legend.tierBefore', { dps: number(before.seedDps) }) : '',
            seedDps: number(seedDps),
            mode: t(both ? 'audit.rec.legend.tierSame' : 'audit.rec.legend.tierDmg'),
          })

  return (
    <div className="min-h-screen flex flex-col">
      <AuditHeader>
        <Button variant="ghost" size="sm" asChild className="text-primary">
          <a href="/video.html">{t('audit.videoLink')}</a>
        </Button>
        <Button variant="ghost" size="sm" asChild className="text-primary">
          <a href="/">{t('common.backToCalc')}</a>
        </Button>
        <Button size="sm" asChild>
          <a href="/?preset=recording">{t('common.load')}</a>
        </Button>
      </AuditHeader>

      <main className="mx-auto w-[min(1152px,93%)] flex-1 space-y-4 pb-6">
        {/* Title bar & quick downloads */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <h1 className="text-[22px] font-semibold">{t('audit.recordingTitle')}</h1>
          <nav className="ml-auto flex flex-wrap items-center gap-2">
            {timing && (
              <Button variant="outline" size="sm" asChild>
                <a href="#timing">{t('audit.rec.timingAria')}</a>
              </Button>
            )}
            <Button variant="outline" size="sm" asChild>
              <a href="/recording-equipment.md" download>
                <Download className="size-3.5" />
                {t('audit.rec.dlEquipment')}
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href="/recording-frames.tsv" download>
                <Download className="size-3.5" />
                {t('audit.rec.dlFrames')}
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href={`/recording-${currentScenario?.key ?? 'team'}.txt`} download>
                <Download className="size-3.5" />
                {currentScenario
                  ? t('audit.rec.dlScenarioCfg', { name: currentScenario.name })
                  : t('audit.rec.dlReplayCfg')}
              </a>
            </Button>
          </nav>
        </div>

        {/* Scenario switcher */}
        {hasScenarios && (
          <section aria-label={t('audit.rec.scenSectionAria')} className="space-y-1.5">
            <div
              role="group"
              aria-label={t('audit.rec.scenGroupAria')}
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
            >
              {scenarioList.map(({ name, result: res, duration: dur }, i) => {
                const pressed = i === scenarioIdx
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => handleSelectScenario(i)}
                    className={cn(
                      'grid cursor-pointer gap-1 rounded-xl border px-4 py-3 text-left transition-all duration-150 active:scale-[0.99]',
                      pressed
                        ? 'border-primary bg-[#e7f5f3] text-[#086e68] ring-1 ring-primary shadow-2xs'
                        : 'border-border bg-white hover:border-primary/50 hover:bg-muted/30',
                    )}
                  >
                    <span className="flex flex-wrap items-baseline gap-1.5 text-[15px] font-semibold">
                      {name}
                      <small className="ml-auto text-xs font-normal text-muted-foreground">
                        {t('audit.rec.scenMeta', { steps: res.actions.length, dur })}
                      </small>
                    </span>
                    <span className="flex flex-wrap items-baseline gap-1.5 text-[13px]">
                      {t('audit.rec.naturalMean')} <b className="text-lg font-bold">{number(res.mean)}</b> DPS
                      <small className="ml-auto text-xs font-normal text-muted-foreground">
                        {t('audit.common.vsLive')} {percent(relative(res.mean, res.reported))}
                      </small>
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="px-0.5 text-xs text-muted-foreground" aria-live="polite">
              {currentScenario.note}
              {t('audit.rec.scenNoteSuffix')}
            </p>
          </section>
        )}

        {/* Critical cohort highlight */}
        {Boolean(data.critical?.count) && (
          <Card className="border-[#bedbd6]">
            <CardContent className="space-y-2.5 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">{t('audit.rec.c6Title')}</h2>
                <span className="text-xs text-muted-foreground">
                  {t('audit.common.nRuns', { n: `${data.critical.count} / ${iterations}` })}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="ml-auto"
                  onClick={() =>
                    downloadCsv(cohortCsv(data), t('audit.rec.c6CsvName', { name: scenarioName || 'recording' }))
                  }
                >
                  <Download className="size-3.5" />
                  {t('audit.rec.exportNRuns', { n: data.critical.count })}
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-[#eef8f6] px-4 py-3 text-[13px] text-[#456963] md:grid-cols-4">
                <div>
                  {t('audit.rec.c6MeanDps')}
                  <strong className="block text-lg leading-snug text-[#056e68]">{number(data.critical.mean)}</strong>
                </div>
                <div>
                  {t('audit.rec.c6VsLive', { val: number(reported) })}
                  <strong className="block text-lg leading-snug text-[#056e68]">
                    {percent(relative(data.critical.mean, reported))}
                  </strong>
                </div>
                <div>
                  {t('audit.rec.c6P10P90')}
                  <strong className="block text-lg leading-snug text-[#056e68]">
                    {number(data.critical.p10)} – {number(data.critical.p90)}
                  </strong>
                </div>
                <div>
                  {t('audit.rec.c6AtOrAbove')}
                  <strong className="block text-lg leading-snug text-[#056e68]">
                    {t('audit.common.nRuns', { n: `${data.critical.atOrAbove} / ${data.critical.count}` })}
                  </strong>
                </div>
              </div>
              <p className="text-[13px] text-muted-foreground">
                {t('audit.rec.c6Note')}
                {doubleMissSamples.length
                  ? t('audit.rec.c6DoubleMiss', {
                      n: doubleMissSamples.length,
                      mean: number(doubleMissMean),
                      pct: percent(relative(doubleMissMean, reported)),
                    })
                  : ''}
              </p>
            </CardContent>
          </Card>
        )}

        {/* Comparison grid: DPS + Actors + Diagnostic aside */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[43fr_57fr]">
          <Card className="flex flex-col justify-between">
            <CardContent className="space-y-3 pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-base font-semibold">{t('audit.common.teamDps')}</h2>
                <span className="text-xs text-muted-foreground">
                  {t('audit.rec.simCountMeta', {
                    duration: seconds(duration, t),
                    each: both ? t('audit.rec.eachPrefix') : '',
                    count: number(iterations),
                  })}
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-primary">
                <strong className="text-4xl font-bold leading-tight">{number(mean)}</strong>
                <b className={cn('text-sm', warnCls(meanDelta))}>
                  {t('audit.rec.meanVsLive', { label: afterLabel, pct: percent(meanDelta) })}
                </b>
              </div>

              <div className="space-y-2">
                {[
                  { label: t('audit.rec.barVideoRead'), val: reported, type: 'video' },
                  ...(before ? [{ label: t('audit.rec.barBeforeNatural'), val: before.mean, type: 'previous' }] : []),
                  { label: t('audit.rec.barNatural', { label: afterLabel }), val: mean, type: 'natural' },
                ].map((item) => {
                  const diff = relative(item.val, reported)
                  return (
                    <div
                      key={item.label}
                      className={cn(
                        'grid grid-cols-[6.2em_1fr_5em_5em] items-center gap-2 text-right text-[13px]',
                        item.type === 'natural' && 'font-semibold text-primary',
                      )}
                    >
                      <span className="text-left">{item.label}</span>
                      <span className="h-2.5 overflow-hidden rounded-full bg-muted">
                        <i
                          className={cn(
                            'block h-full rounded-full',
                            item.type === 'natural'
                              ? 'bg-primary'
                              : item.type === 'previous'
                                ? 'bg-[#9cb1c1]'
                                : 'bg-[#455f7e]',
                          )}
                          style={{ width: `${(100 * item.val) / peak}%` }}
                        />
                      </span>
                      <b>{number(item.val)}</b>
                      <span className={warnCls(diff)}>
                        {item.type === 'video' ? t('audit.common.baseline') : percent(diff)}
                      </span>
                    </div>
                  )
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#edf7f5] px-3 py-2 text-[13px] text-[#166960]">
                <span>{t('audit.rec.p10p90Label', { label: afterLabel })}</span>
                <b>
                  {number(p10)} – {number(p90)}
                </b>
              </div>
              <div className="space-y-0.5 text-xs text-muted-foreground">
                <p>
                  {t('audit.rec.atOrAboveNote', {
                    label: afterLabel,
                    total: iterations,
                    count: (data.samples ?? []).filter((s) => s.dps >= reported).length,
                  })}
                </p>
                <p>{t('audit.rec.totalAndMaxHit', { total: number(total), max: number(maxHit) })}</p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-2 pt-4">
              <h2 className="text-base font-semibold">{t('audit.rec.sourceTotalTitle')}</h2>
              <div
                className={cn(
                  'hidden items-center gap-2.5 border-b border-border pb-1.5 text-right text-xs text-muted-foreground md:grid',
                  both ? 'grid-cols-[minmax(0,1fr)_repeat(3,6em)]' : 'grid-cols-[minmax(0,1fr)_repeat(2,6em)]',
                )}
              >
                <span className="text-left">{t('audit.rec.colBuild')}</span>
                <span>{t('audit.common.live')}</span>
                {both && <span>{t('audit.rec.colBeforeMean')}</span>}
                <span>{t('audit.rec.colMean', { label: afterLabel || t('audit.rec.naturalShort') })}</span>
              </div>
              <div className="divide-y divide-border">
                {actors.map((a) => {
                  const prev = before?.actors?.find((b) => b.id === a.id)
                  const diff = relative(a.meanDamage, a.observed)
                  const charObj =
                    a.id === 'reaction'
                      ? null
                      : {
                          name: a.name,
                          element: elementByActorId.get(a.id),
                          image: `/icons/characters/UI_AvatarIcon_${encodeURIComponent(a.id[0].toUpperCase() + a.id.slice(1))}.png`,
                        }
                  return (
                    <div
                      key={a.id}
                      className={cn(
                        'grid grid-cols-3 items-start gap-2 py-2 text-left text-[13px] md:items-center md:text-right',
                        both
                          ? 'md:grid-cols-[minmax(0,1fr)_repeat(3,6em)]'
                          : 'md:grid-cols-[minmax(0,1fr)_repeat(2,6em)]',
                      )}
                    >
                      <div className="col-span-3 flex items-center gap-2 text-left md:col-span-1">
                        {charObj && <Avatar char={charObj} className="!size-9" />}
                        <div className="min-w-0">
                          <b>{a.name}</b>{' '}
                          {a.weapon && (
                            <>
                              <span className="text-xs text-muted-foreground">
                                {t('audit.rec.actorMeta', {
                                  level: a.level,
                                  cons: a.cons,
                                  talents: a.talents.join('/'),
                                })}
                              </span>
                              <small className="block text-xs text-muted-foreground">
                                {t('audit.rec.actorGear', { weapon: a.weapon, refine: a.refine, set: a.set })}
                              </small>
                            </>
                          )}
                        </div>
                      </div>
                      <div>
                        <span className="block text-[11px] text-muted-foreground md:hidden">
                          {t('audit.common.live')}
                        </span>
                        {number(a.observed)}
                      </div>
                      {both && (
                        <div>
                          <span className="block text-[11px] text-muted-foreground md:hidden">
                            {t('audit.rec.colBeforeMean')}
                          </span>
                          {number(prev?.meanDamage)}
                        </div>
                      )}
                      <div>
                        <span className="block text-[11px] text-muted-foreground md:hidden">
                          {t('audit.rec.colMean', {
                            label: t(both ? 'audit.common.afterShort' : 'audit.rec.naturalShort'),
                          })}
                        </span>
                        <b>{number(a.meanDamage)}</b>
                        <small className={cn('block text-xs text-muted-foreground', warnCls(diff))}>
                          {percent(diff)}
                        </small>
                      </div>
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>

          <aside className="space-y-2 rounded-2xl bg-[#ecf2f5] px-5 py-3.5 text-[13px] text-[#41576a] lg:col-span-2">
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
              <b className="text-foreground">{t('audit.rec.diagTitle')}</b>
              {before && (
                <div className="text-[#68528f]">
                  {t('audit.common.beforeShort')}{' '}
                  <b className="mx-1 text-base text-[#5a4282]">{number(before.matchedDps)}</b>{' '}
                  {percent(relative(before.matchedDps, reported))}
                </div>
              )}
              <div className="text-[#68528f]">
                {afterLabel} <b className="mx-1 text-base text-[#5a4282]">{number(data.matchedDps)}</b>{' '}
                {percent(relative(data.matchedDps, reported))}
              </div>
            </div>
            <p>
              {t('audit.rec.diagNote')}
              {t(before ? 'audit.rec.diagBoth' : 'audit.rec.diagSingle')}
              {t('audit.rec.diagTail')}
            </p>
            <p>
              <b className="text-foreground">{t('audit.rec.hitsBreakdown')}</b>　
              {t('audit.rec.hitsObserved', { count: observedCount })}
              {before
                ? t('audit.rec.hitsBeforeSummary', {
                    paired: beforePaired,
                    missing: observedCount - beforePaired,
                    extra: beforeExtra,
                  })
                : ''}
              {t('audit.rec.hitsAfterSummary', {
                label: afterLabel,
                paired: pairedRows.length,
                missing: observedCount - pairedRows.length,
                extra: extraCount,
                inferred: inferredRows.length,
                unresolved: pairedRows.length - inferredRows.length,
              })}
            </p>
            {data.metrics && (
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-lg bg-white/80 px-3 py-2 text-xs">
                <b className="text-foreground">{t('audit.rec.wapeTitle')}</b>
                <span>
                  {t('audit.rec.wapeBothPaired', { n: number(data.metrics.count) })}
                  {finite(data.metrics.beforeWape) ? data.metrics.beforeWape.toFixed(2) + '%' : '—'} →{' '}
                  <b className="text-foreground">
                    {finite(data.metrics.wape) ? data.metrics.wape.toFixed(2) + '%' : '—'}
                  </b>
                </span>
                <span>
                  {t('audit.rec.wapeFixedTier', { n: number(data.metrics.inferredCount) })}
                  {finite(data.metrics.beforeInferredWape) ? data.metrics.beforeInferredWape.toFixed(2) + '%' : '—'} →{' '}
                  <b className="text-foreground">
                    {finite(data.metrics.inferredWape) ? data.metrics.inferredWape.toFixed(2) + '%' : '—'}
                  </b>
                </span>
                <small className="w-full text-muted-foreground">{t('audit.rec.wapeExplain')}</small>
              </div>
            )}
            <p>
              <b className="text-foreground">{t('audit.rec.burstCountTitle')}</b>　
              {t('audit.rec.burstCountNote', {
                label: afterLabel,
                complete: data.completeCount,
                total: iterations,
                mean: number(data.completeMean),
              })}
            </p>
            {Boolean(notes?.length) && (
              <CollapsibleBlock title={t('audit.rec.notesToggle')}>
                <ul className="list-disc space-y-1 pl-5 text-[13px] text-[#41576a]">
                  {notes.map((n, idx) => (
                    <li key={idx}>{n}</li>
                  ))}
                </ul>
              </CollapsibleBlock>
            )}
          </aside>
        </div>

        {timing && <TimingReview base={base} data={timing} />}

        {/* Key findings */}
        <Card>
          <CardHeader>
            <CardTitle>{t('audit.rec.keyHitsTitle')}</CardTitle>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                resetFilters()
                setDifference('hud')
                setBasis('tier')
                hitsHeadingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
            >
              <Eye className="size-3.5" />
              {t('audit.rec.viewHudBtn', { n: keyRows.length })}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {findingRows.map((r) => (
                <article
                  key={r.ordinal ?? `${r.t}-${r.name}`}
                  className="rounded-xl bg-muted p-3 text-[13px] leading-relaxed"
                >
                  <b className="block text-xs text-muted-foreground">
                    {seconds(r.t, t)} · {r.skill?.replace(' · 星超导', '') ?? t('audit.rec.unpaired')}
                  </b>
                  <div>
                    {t('audit.common.live')} <strong className="text-xl">{number(r.observed)}</strong>
                  </div>
                  <div>
                    {both
                      ? `${t('audit.common.beforeShort')} ${number(r.before?.compared)} → ${t('audit.common.afterShort')}`
                      : t('audit.common.sim')}{' '}
                    <b>{number(r.compared)}</b>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {t('audit.rec.fieldLine', {
                      video: number(r.videoLayers),
                      before: both ? `${number(r.before?.layers)} → ` : '',
                      after: number(r.layers),
                    })}
                  </div>
                  <small className="text-xs font-medium text-primary">
                    {r.crit == null
                      ? t('audit.rec.unresolvedShort')
                      : `${critText(r, t)} · ${t('audit.common.vsLive')} ${percent(relative(r.compared, r.observed))}`}
                  </small>
                </article>
              ))}
            </div>

            {evidenceHtml && <div className="recording-html" dangerouslySetInnerHTML={{ __html: evidenceHtml }} />}

            {fieldSampleInfo && (
              <CollapsibleBlock title={t('audit.rec.fieldCheckToggle')}>
                <p className="text-muted-foreground">
                  {t('audit.rec.fieldCheckBody', {
                    time: seconds(fieldSampleInfo.sample.t, t),
                    videoLayers: fieldSampleInfo.sample.videoLayers,
                    label: fieldSampleInfo.label,
                    simLayers: fieldSampleInfo.s.layers,
                    compared: number(fieldSampleInfo.s.compared),
                    target: fieldSampleInfo.target.toFixed(2),
                    field: fieldSampleInfo.s.field.toFixed(2),
                    estimate: number(fieldSampleInfo.estimate),
                    observed: number(fieldSampleInfo.sample.observed),
                    diff: number(Math.abs(fieldSampleInfo.estimate - fieldSampleInfo.sample.observed)),
                  })}
                </p>
              </CollapsibleBlock>
            )}

            <CollapsibleBlock title={t('audit.rec.freezeToggle')}>
              <div className="space-y-2.5 text-muted-foreground">
                <p>{t('audit.rec.freezeNote1')}</p>
                <img
                  src="/recording-reactions.jpg"
                  alt={t('audit.rec.freezeImgAlt')}
                  loading="lazy"
                  width="1740"
                  height="720"
                  className="block h-auto w-full rounded-lg border border-border"
                />
                <div className="grid grid-cols-3 text-center text-xs">
                  <span>{t('audit.rec.freezeCap1')}</span>
                  <span>{t('audit.rec.freezeCap2')}</span>
                  <span>{t('audit.rec.freezeCap3')}</span>
                </div>
                <p>{t('audit.rec.freezeNote2')}</p>
              </div>
            </CollapsibleBlock>
          </CardContent>
        </Card>

        {/* Cross validation */}
        {crossHtml && (
          <Card id="cross" aria-label={t('audit.rec.crossAria')}>
            <CardContent className="pt-4">
              <div className="recording-html" dangerouslySetInnerHTML={{ __html: crossHtml }} />
            </CardContent>
          </Card>
        )}

        {/* Historical gap experiments */}
        {gapHtml && (
          <Card id="gaps">
            <CardContent className="pt-3">
              <CollapsibleBlock title={t('audit.rec.gapsToggle')} className="pt-0">
                <div className="space-y-3">
                  <div id="gap-results" className="recording-html" dangerouslySetInnerHTML={{ __html: gapHtml }} />
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        downloadCsv(probeCsv((base.legacy ?? base).rows, checks), t('audit.rec.gapsCsvName'))
                      }
                    >
                      <Download className="size-3.5" />
                      {t('audit.rec.gapsExportBtn')}
                    </Button>
                  </div>
                  <CollapsibleBlock title={t('audit.rec.gapsEvidenceToggle')}>
                    <div className="space-y-2.5 text-muted-foreground">
                      <p>{t('audit.rec.gapsLogNote')}</p>
                      <img
                        src="/recording-combat-log.jpg"
                        alt={t('audit.rec.gapsLogAlt')}
                        loading="lazy"
                        className="block max-w-full rounded-lg border border-border"
                      />
                      <p>{t('audit.rec.gapsClockNote')}</p>
                      <img
                        src="/recording-clock.jpg"
                        alt={t('audit.rec.gapsClockAlt')}
                        loading="lazy"
                        className="block max-w-full rounded-lg border border-border"
                      />
                      <p>{t('audit.rec.gapsElemNote')}</p>
                      <img
                        src="/recording-element-log.jpg"
                        alt={t('audit.rec.gapsElemAlt')}
                        loading="lazy"
                        className="block max-w-full rounded-lg border border-border"
                      />
                    </div>
                  </CollapsibleBlock>
                </div>
              </CollapsibleBlock>
            </CardContent>
          </Card>
        )}

        {/* Rotation actions */}
        {Boolean(actions.length) && (
          <Card>
            <CardContent className="pt-3">
              <CollapsibleBlock
                title={t('audit.rec.actionsToggle')}
                extra={
                  <Badge variant="secondary" className="ml-1 font-normal">
                    {t('audit.rec.actionsBadge', { n: actions.length })}
                  </Badge>
                }
                className="pt-0"
              >
                <p className="mb-2 text-xs text-muted-foreground">{t('audit.rec.actionsNote')}</p>
                <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
                  {actions.map((a, idx) => (
                    <div key={idx} className="border-t border-border py-1.5 text-[13px]">
                      <span className="inline-block min-w-[68px] font-medium text-primary">{seconds(a.t, t)}</span>
                      <b>{a.name}</b> {a.action}{' '}
                      <span className="text-xs text-muted-foreground">
                        {t('audit.rec.videoFrame', { frame: number(a.videoFrame) })}
                      </span>
                      <small className="block pl-[68px] text-xs text-muted-foreground">
                        {t('audit.rec.simTimeSource', { time: seconds(a.simTime, t), source: a.source })}
                      </small>
                    </div>
                  ))}
                </div>
              </CollapsibleBlock>
            </CardContent>
          </Card>
        )}

        {/* Hit-by-hit breakdown */}
        <Card aria-labelledby="hits-heading">
          <CardHeader className="flex-wrap gap-2">
            <CardTitle id="hits-heading" ref={hitsHeadingRef} className="scroll-mt-20">
              {t('audit.rec.hitsBreakdown')}
            </CardTitle>
            {hasAvg && (
              <div role="group" aria-label={t('audit.rec.basisAria')} className="inline-flex rounded-lg bg-muted p-0.5">
                {(['tier', 'avg', 'c6'] as const).map((id) => {
                  const pressed = basis === id
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => setBasis(id)}
                      className={cn(
                        'cursor-pointer rounded-md px-3 py-1 text-xs transition-all duration-150',
                        pressed
                          ? 'bg-white font-semibold text-primary shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {t('audit.rec.basis.' + id)}
                    </button>
                  )
                })}
              </div>
            )}
            <Button
              variant="outline"
              size="sm"
              className="ml-auto"
              disabled={!selectedRows.length}
              onClick={() =>
                downloadCsv(rowsCsv(selectedRows, scenarioName), t('audit.rec.hitsCsvName', { name: scenarioName }))
              }
            >
              <Download className="size-3.5" />
              {t('audit.rec.exportFilteredCsv')}
            </Button>
          </CardHeader>

          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {legendReading}
              {t('audit.rec.legendTail', {
                defaultPart: both ? t('audit.rec.legendDefaultAfter') : '',
              })}
            </p>

            {/* Filters using shadcn Select / Input / Button — zero native <select> */}
            <div className="grid grid-cols-1 gap-3 rounded-xl bg-muted p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1.35fr_1fr_1.2fr_auto] lg:items-end">
              <div className="space-y-1">
                <Label htmlFor="filter-person">{t('audit.rec.filterSource')}</Label>
                <Select value={person} onValueChange={setPerson}>
                  <SelectTrigger id="filter-person" className="bg-white">
                    <SelectValue placeholder={t('audit.rec.allSources')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">{t('audit.rec.allSources')}</SelectItem>
                    {actors.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="filter-difference">{t('audit.rec.filterResult')}</Label>
                <Select value={difference} onValueChange={setDifference}>
                  <SelectTrigger id="filter-difference" className="bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('audit.rec.opt.all')}</SelectItem>
                    <SelectItem value="hud">{t('audit.rec.opt.hud')}</SelectItem>
                    {both && (
                      <>
                        <SelectItem value="paired">{t('audit.rec.opt.paired')}</SelectItem>
                        <SelectItem value="inferred">{t('audit.rec.opt.inferred')}</SelectItem>
                        <SelectItem value="improved">{t('audit.rec.opt.improved')}</SelectItem>
                        <SelectItem value="worse">{t('audit.rec.opt.worse')}</SelectItem>
                        <SelectItem value="fixed">{t('audit.rec.opt.fixed')}</SelectItem>
                        <SelectItem value="lost">{t('audit.rec.opt.lost')}</SelectItem>
                        <SelectItem value="beforeOnly">{t('audit.rec.opt.beforeOnly')}</SelectItem>
                      </>
                    )}
                    <SelectItem value="flagged">{t('audit.rec.opt.flagged')}</SelectItem>
                    <SelectItem value="matched">{t('audit.rec.opt.matched')}</SelectItem>
                    <SelectItem value="missing">{t('audit.rec.opt.missing')}</SelectItem>
                    <SelectItem value="extra">{t('audit.rec.opt.extra')}</SelectItem>
                    <SelectItem value="unresolved">{t('audit.rec.opt.unresolved')}</SelectItem>
                    <SelectItem value="changed">{t('audit.rec.opt.changed')}</SelectItem>
                    <SelectItem value="low">{t('audit.rec.opt.low')}</SelectItem>
                    <SelectItem value="high">{t('audit.rec.opt.high')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="filter-minimum">{t('audit.rec.filterMinDmg')}</Label>
                <Input
                  id="filter-minimum"
                  type="number"
                  inputMode="numeric"
                  step="any"
                  min="0"
                  placeholder={t('audit.rec.unlimited')}
                  value={minimumText}
                  onChange={(e) => setMinimumText(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="filter-sort">{t('audit.rec.filterSort')}</Label>
                <Select value={sort} onValueChange={setSort}>
                  <SelectTrigger id="filter-sort" className="bg-white">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="time">{t('audit.rec.sort.time')}</SelectItem>
                    <SelectItem value="damage">{t('audit.rec.sort.damage')}</SelectItem>
                    <SelectItem value="gap">{t('audit.rec.sort.gap')}</SelectItem>
                    <SelectItem value="rate">{t('audit.rec.sort.rate')}</SelectItem>
                    {both && <SelectItem value="impact">{t('audit.rec.sort.impact')}</SelectItem>}
                  </SelectContent>
                </Select>
              </div>

              <Button variant="outline" className="w-full lg:w-auto" onClick={resetFilters}>
                <RotateCcw className="size-3.5" />
                {t('audit.common.reset')}
              </Button>
            </div>

            <div
              className="flex flex-wrap items-center justify-between gap-2 px-1 text-[13px] text-muted-foreground"
              aria-live="polite"
            >
              <b className="text-foreground">
                {t('audit.rec.showingRows', { shown: selectedRows.length, total: rows.length })}
              </b>
              <span>
                {t('audit.rec.countsSummary', {
                  label: both ? t('audit.common.afterShort') : '',
                  matched: resultCounts.matched,
                  unresolved: averageMode ? '' : t('audit.rec.unresolvedCount', { n: resultCounts.unresolved }),
                  missing: resultCounts.missing,
                  extra: resultCounts.extra,
                  beforeOnly: resultCounts.beforeOnly
                    ? t('audit.rec.beforeOnlyCount', { n: resultCounts.beforeOnly })
                    : '',
                })}
              </span>
            </div>

            <div className="hidden grid-cols-[6.5em_minmax(0,1fr)_repeat(4,10%)_9.5em] items-center gap-2.5 rounded-lg bg-muted px-2 py-2 text-right text-xs font-semibold text-muted-foreground md:grid">
              <span className="text-left">{t('audit.rec.colDummyTime')}</span>
              <span className="text-left">{t('audit.rec.colCharSimSkill')}</span>
              <span>{t('audit.rec.colVideoDmg')}</span>
              <span>{t(both ? 'audit.common.beforeShort' : 'audit.rec.naturalSingle')}</span>
              <span>{t(both ? 'audit.common.afterShort' : 'audit.rec.tierDiag')}</span>
              <span>
                {t('audit.rec.colDiffVsVideo', {
                  label: t(both ? 'audit.common.afterShort' : 'audit.rec.diagShort'),
                })}
              </span>
              <span className="pr-4">{t(averageMode ? 'audit.rec.colPairedRuns' : 'audit.rec.colCritInferred')}</span>
            </div>

            {selectedRows.length ? (
              <div className="divide-y divide-border rounded-xl border border-border/80">
                {selectedRows.map((r, idx) => (
                  <HitEntryRow
                    key={r.ordinal ?? `${r.t ?? r.simT}-${r.id}-${idx}`}
                    row={r}
                    basis={basis}
                    hasBefore={both}
                  />
                ))}
              </div>
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">{t('audit.rec.emptyHits')}</p>
            )}
          </CardContent>
        </Card>
      </main>

      <footer className="py-5 text-center text-xs text-muted-foreground">
        {t('audit.rec.footerNote')}
        <a href="/recording.json" download className="underline underline-offset-2">
          {t('audit.rec.downloadFull')}
        </a>
      </footer>
    </div>
  )
}

function RecordingRoot() {
  const t = useT()
  const [state, setState] = useState({
    status: 'loading',
    base: null,
    cross: null,
    checks: null,
    catalog: null,
    timing: null,
  })

  useEffect(() => {
    fetch('/recording.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(t('audit.rec.dataUnavailable')))))
      .then(async (base) => {
        const [cross, checks, catalog, timing] = await Promise.all([
          fetch('/recording-cross.json')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          fetch('/recording-checks.json')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          fetch('/catalog.json')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          fetch('/recording-timing.json')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ])
        setState({ status: 'ready', base, cross, checks, catalog, timing })
      })
      .catch(() => setState({ status: 'error', base: null, cross: null, checks: null, catalog: null, timing: null }))
  }, [])

  if (state.status === 'loading') {
    return (
      <div className="mx-auto w-[min(1152px,93%)] py-16 text-center text-sm text-primary" role="status">
        {t('audit.rec.loading')}
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="mx-auto w-[min(1152px,93%)] py-10">
        <Alert variant="warning">{t('audit.rec.loadError')}</Alert>
      </div>
    )
  }
  return (
    <RecordingApp
      base={state.base}
      cross={state.cross}
      checks={state.checks}
      catalog={state.catalog}
      timing={state.timing}
    />
  )
}

createRoot(document.getElementById('root')).render(<RecordingRoot />)
