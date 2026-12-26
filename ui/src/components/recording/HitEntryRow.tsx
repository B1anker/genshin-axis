import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import {
  critText,
  elementName,
  finite,
  hitGap,
  hitRate,
  hitResult,
  hitValue,
  number,
  percent,
  reactionName,
  relative,
  seconds,
  signed,
  simCrit,
  subtract,
  warnCls,
} from './format'
import '@/lib/locales/audit'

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

export function HitEntryRow({ row: r, basis, hasBefore }) {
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
            open ? 'bg-[var(--info-soft)]' : 'hover:bg-[var(--info-soft)]',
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
              status === 'matched' ? warnCls(hitRate(r, effectiveBasis)) : 'font-semibold text-[var(--warning)]',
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
      <CollapsibleContent className="collapsible-content bg-muted/60 px-3 pb-3 pt-1 text-xs text-muted-foreground">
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
