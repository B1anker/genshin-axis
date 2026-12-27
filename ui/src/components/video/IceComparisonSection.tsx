import React, { useState } from 'react'
import { ChevronDown, ChevronRight, Download } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { sameTrials } from '@shared/validation/paired-trials.ts'
import { fmt } from '@shared/format.ts'
import { useT } from '@/lib/i18n'
import '@/lib/locales/audit'

const diff = (v, base) => (v / base - 1) * 100
const pct = (v) => (v > 0 ? '+' : '') + v.toFixed(2) + '%'
const signed = (v) => (Math.round(v) === 0 ? '0' : (v > 0 ? '+' : '') + fmt(v))
const six = (s) => s.counts?.[6] ?? 0
const range = (s) => fmt(s.p10) + ' – ' + fmt(s.p90)

function DeviationSpan({ dps, actual }) {
  const d = diff(dps, actual)
  return <span className={Math.abs(d) >= 5 ? 'font-semibold text-[#b14917]' : ''}>{pct(d)}</span>
}

export function IceComparisonSection({ team, batch, energy, policy }) {
  const t = useT()
  const [detailOpen, setDetailOpen] = useState(false)
  const [missOpen, setMissOpen] = useState(false)

  if (team.id !== 'ice') return null
  if (energy === 'loading') {
    return (
      <Card className="p-5">
        <p className="text-xs text-muted-foreground">{t('audit.ice.loading')}</p>
      </Card>
    )
  }

  const { measuredDps: actual, video: fixed } = team
  const { count } = batch
  const paired = sameTrials(team, batch, policy) ? policy.paired : null
  const dynamic = paired && policy.adaptive
  const primary = dynamic || fixed
  const fixedSix = fixed.characters.anastasya.bursts.find((g) => g.n === 6)?.count ?? 0
  const max = Math.max(actual, primary.meanDps, fixed.meanDps)

  const groups = fixed.characters.anastasya.bursts
  const sixQ = groups.find((g) => g.n === 6)
  const missed = groups.filter((g) => g.n < 6)
  const n = missed.reduce((sum, g) => sum + g.count, 0)
  const missedDps = n && missed.reduce((sum, g) => sum + g.count * g.meanDps, 0) / n
  const gap = sixQ && sixQ.meanDps - fixed.meanDps
  const film = energy?.runs?.find(
    (r) => r.id === 'film' && r.configSha256 === team.configSha256 && Array.isArray(r.condition),
  )

  const renderCompareRow = (label, dps, nText, kind) => (
    <div className="grid min-h-8 grid-cols-[64px_1fr_65px_67px_76px] items-center gap-2.5 text-right text-[13px]">
      <span className={cn('text-left', kind === 'now' && 'font-semibold text-primary')}>{label}</span>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <i
          className={cn(
            'block h-full rounded-full',
            kind === 'real' ? 'bg-[#415d7c]' : kind === 'old' ? 'bg-[#aebcc8]' : 'bg-[var(--lab-gold)]',
          )}
          style={{ width: `${(dps / max) * 100}%` }}
        />
      </div>
      <b className={kind === 'now' ? 'text-primary' : ''}>{fmt(dps)}</b>
      {kind === 'real' ? (
        <span className="text-muted-foreground">{t('audit.common.baseline')}</span>
      ) : (
        <DeviationSpan dps={dps} actual={actual} />
      )}
      <span className="font-medium">{nText}</span>
    </div>
  )

  const renderSplitRow = (label, dps) => (
    <div className="grid min-h-8 grid-cols-[1fr_65px_65px] items-center gap-2.5 text-right text-[13px]">
      <span className="text-left">{label}</span>
      <b>{fmt(dps)}</b>
      <DeviationSpan dps={dps} actual={actual} />
    </div>
  )

  const remainingText = paired
    ? Object.entries<number>(policy.adaptive.counts)
        .filter(([q, cnt]) => Number(q) < 6 && cnt > 0)
        .sort(([a], [b]) => Number(b) - Number(a))
        .map(([q, cnt]) => t('audit.ice.remainingItem', { cnt, q }))
        .join(t('audit.common.listSep'))
    : ''

  const validated =
    paired && Number.isFinite(policy.holdout?.baseline?.meanDps) && Number.isFinite(policy.holdout?.adaptive?.meanDps)

  return (
    <Card className="p-5 space-y-4">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] text-[13px]">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[17px] font-semibold">{t('audit.common.teamDps')}</h2>
            <span className="ml-auto text-xs text-muted-foreground">
              {t(dynamic ? 'audit.ice.metaEach' : 'audit.ice.metaSingle', { duration: team.duration, count })}
            </span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 text-primary font-semibold">
            <span>{t(dynamic ? 'audit.ice.adaptiveMean' : 'audit.ice.fixedMean')}</span>
            <strong className="text-3xl font-bold tracking-tight">{fmt(primary.meanDps)}</strong>
            <span className="text-muted-foreground font-normal">
              {dynamic ? (
                t('audit.ice.vsFixed', { pct: pct(diff(dynamic.meanDps, fixed.meanDps)) })
              ) : (
                <>
                  {t('audit.ice.vsLive')} <DeviationSpan dps={primary.meanDps} actual={actual} />
                </>
              )}
            </span>
          </div>

          <div className="grid grid-cols-[64px_1fr_65px_67px_76px] gap-2.5 text-right text-xs text-muted-foreground">
            <span className="text-left">{t('audit.ice.colRotation')}</span>
            <span />
            <span>DPS</span>
            <span>{t('audit.ice.vsLive')}</span>
            <span>{t('audit.ice.colArchon6Q')}</span>
          </div>
          {renderCompareRow(t('audit.ice.rowLive'), actual, '1 / 1', 'real')}
          {renderCompareRow(t('audit.ice.rowFixed'), fixed.meanDps, `${fixedSix} / ${count}`, 'old')}
          {dynamic &&
            renderCompareRow(t('audit.ice.rowAdaptive'), dynamic.meanDps, `${six(dynamic)} / ${count}`, 'now')}

          {paired ? (
            <>
              <p className="pt-1 leading-relaxed text-muted-foreground">
                {t('audit.ice.pairedIntro')}
                <b className="text-foreground">{signed(paired.gainedDps)} DPS</b>
                {t('audit.ice.pairedBody', {
                  missed: count - six(policy.baseline),
                  recovered: paired.recovered,
                  full: six(policy.baseline),
                  lostText: paired.lost
                    ? t('audit.ice.pairedLost', { lost: paired.lost })
                    : t('audit.ice.pairedKeptAll'),
                })}
                {remainingText ? t('audit.ice.pairedRemaining', { text: remainingText }) : ''}
              </p>
              <p className="text-xs text-muted-foreground">{t('audit.ice.adaptiveCaveat')}</p>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">{t('audit.ice.pairedMissing')}</p>
          )}
        </div>

        <div className="space-y-2 border-t border-border pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
          <div className="flex items-center">
            <h2 className="text-[17px] font-semibold">{t('audit.ice.whyGap')}</h2>
            <a
              href="#ice-energy"
              className="ml-auto inline-flex items-center gap-0.5 text-xs text-primary hover:underline"
            >
              {t('audit.common.frameEnergy')} <ChevronRight className="size-3.5" />
            </a>
          </div>
          <p className="leading-relaxed text-muted-foreground">
            {t('audit.ice.gapIntro')}
            {n && sixQ && (
              <>
                {t('audit.ice.gapWithMissedPrefix')}
                <b className="text-foreground">{t('audit.common.nRuns', { n })}</b>
                {t(gap >= 0 ? 'audit.ice.gapWithMissedLower' : 'audit.ice.gapWithMissedHigher', {
                  gap: fmt(Math.abs(gap)),
                })}
              </>
            )}
          </p>
          <div className="grid grid-cols-[1fr_65px_65px] gap-2.5 text-right text-xs text-muted-foreground">
            <span className="text-left">{t('audit.ice.colFixedGroup')}</span>
            <span>{t('audit.common.teamDps')}</span>
            <span>{t('audit.ice.vsLive')}</span>
          </div>
          {n > 0 && renderSplitRow(t('audit.ice.groupUnder6', { n }), missedDps)}
          {sixQ && renderSplitRow(t('audit.ice.group6', { n: sixQ.count }), sixQ.meanDps)}
          {film ? (
            <div className="rounded-xl bg-[var(--info-soft)] px-3 py-2">
              {renderSplitRow(t('audit.ice.groupFilm'), film.dps)}
              <p className="mt-1 text-xs text-muted-foreground">
                {t('audit.ice.filmNote', { n: film.condition.filter((m) => m.matched).length })}
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{t('audit.ice.filmMissing')}</p>
          )}
        </div>
      </div>

      {paired && (
        <div className="relative border-t border-border pt-3 text-[13px] space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {policy.example && (
              <a href="#ice-adaptive" className="inline-flex items-center gap-0.5 text-primary hover:underline">
                {t('audit.ice.compareSeedLink', { seed: policy.example.seed })}
                <ChevronRight className="size-3.5" />
              </a>
            )}
            <Button variant="outline" size="xs" asChild className="ml-auto">
              <a download href="/video-ice-adaptive.txt">
                <Download className="size-3.5" />
                {t('audit.ice.downloadAdaptive')}
              </a>
            </Button>
          </div>

          <Collapsible open={detailOpen} onOpenChange={setDetailOpen}>
            <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 py-1 text-xs font-medium text-primary hover:underline">
              <ChevronDown className={cn('size-3.5 transition-transform', detailOpen && 'rotate-180')} />
              {t('audit.ice.viewAdaptiveDetails')}
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-1.5 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
              {policy.training && (
                <p>
                  {t('audit.ice.trainingNote', {
                    count: policy.training.count,
                    candidates: policy.training.candidates.length,
                  })}
                </p>
              )}
              <p className="font-semibold text-foreground">{policy.adaptive.title}</p>
              <p>{policy.adaptive.note}</p>
              {Number.isFinite(policy.adaptive.meanQ) && Number.isFinite(policy.baseline.meanQ) && (
                <p>
                  {t('audit.ice.meanQNote', {
                    fixed: policy.baseline.meanQ.toFixed(2),
                    adaptive: policy.adaptive.meanQ.toFixed(2),
                  })}
                </p>
              )}
              <p>
                {t('audit.ice.rangeNote', {
                  fixed: range(policy.baseline),
                  adaptive: range(policy.adaptive),
                })}
              </p>
              <p>
                {t('audit.ice.ciNote', {
                  diff: signed(paired.gainedDps),
                  lo: signed(paired.gainedDps - paired.ci95),
                  hi: signed(paired.gainedDps + paired.ci95),
                })}
                {Math.abs(paired.gainedDps) <= paired.ci95 && t('audit.ice.ciIncludesZero')}
              </p>
              {validated && (
                <p>
                  {t('audit.ice.holdoutNote', {
                    count: policy.holdout.count,
                    fixed: fmt(policy.holdout.baseline.meanDps),
                    adaptive: fmt(policy.holdout.adaptive.meanDps),
                    diff: signed(policy.holdout.adaptive.meanDps - policy.holdout.baseline.meanDps),
                  })}
                  {policy.holdout.adaptive.counts &&
                    policy.holdout.baseline.counts &&
                    t('audit.ice.holdout6QNote', {
                      from: six(policy.holdout.baseline),
                      to: six(policy.holdout.adaptive),
                    })}
                </p>
              )}
              <a href="/video-policy.json" download className="inline-block text-primary hover:underline">
                {t('audit.ice.downloadPolicyJson')}
              </a>
            </CollapsibleContent>
          </Collapsible>

          {policy.misses?.length > 0 && (
            <Collapsible open={missOpen} onOpenChange={setMissOpen}>
              <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 py-1 text-xs font-medium text-primary hover:underline">
                <ChevronDown className={cn('size-3.5 transition-transform', missOpen && 'rotate-180')} />
                {t('audit.ice.missesToggle', { n: policy.misses.length })}
              </CollapsibleTrigger>
              <CollapsibleContent className="pt-2 space-y-2">
                <p className="text-xs text-muted-foreground">{t('audit.ice.missesNote')}</p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('audit.ice.colSeed')}</TableHead>
                      <TableHead>{t('audit.ice.colCycle')}</TableHead>
                      <TableHead>{t('audit.ice.colCheckFrame')}</TableHead>
                      <TableHead>{t('audit.ice.colEnergy')}</TableHead>
                      <TableHead>{t('audit.ice.colDeficit')}</TableHead>
                      <TableHead>{t('audit.ice.colRemainingCd')}</TableHead>
                      <TableHead>{t('audit.ice.colFavProcs')}</TableHead>
                      <TableHead>{t('audit.ice.colFullAt')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {policy.misses.map((w, i) => (
                      <TableRow key={i}>
                        <TableCell>{w.seed}</TableCell>
                        <TableCell>{w.cycle}</TableCell>
                        <TableCell>F{w.frame}</TableCell>
                        <TableCell>
                          {w.value.toFixed(2)} / {w.need}
                        </TableCell>
                        <TableCell>{w.deficit.toFixed(2)}</TableCell>
                        <TableCell>{t('audit.common.nFrames', { n: w.cd })}</TableCell>
                        <TableCell>{t('audit.common.nTimes', { n: w.favonius.length })}</TableCell>
                        <TableCell>
                          {w.fullFrame
                            ? t('audit.ice.fullAfterFrames', { n: w.fullFrame - w.frame, source: w.fullSource })
                            : t('audit.ice.notFullThisCycle')}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      )}
    </Card>
  )
}
