import React, { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Alert } from '@/components/ui/alert'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Avatar } from '@/components/common/GenshinMedia'
import { abilityName } from '@shared/combat/ability-names.ts'
import { auraText } from '@shared/combat/aura.ts'
import { selectAuditRows } from '@shared/validation/audit-rows.ts'
import { fmt } from '@shared/format.ts'
import { localizeReaction, useT } from '@/lib/i18n'
import '@/lib/locales/audit'

const numberFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const amount = (n) => (Number.isFinite(n) ? fmt(n) : '—')
const rate = (v, base) => (Number.isFinite(v) && base > 0 ? (v / base - 1) * 100 : null)
const difference = (r) => (r.status === 'matched' ? rate(r.compared, r.damage) : null)
const signed = (n, places) => (Number.isFinite(n) ? (n > 0 ? '+' : '') + n.toFixed(places) : '—')
const percent = (n) => (Number.isFinite(n) ? signed(n, 2) + '%' : '—')
const shift = (n) => (Number.isFinite(n) ? signed(n, 3) + ' s' : '—')
const seconds = (t) => (Number.isFinite(t) ? t.toFixed(2) + ' s' : '—')

function skillLabel({ id, ability, t: hitT }, t) {
  if (id === 'anastasya' && ability === 'Unknown' && hitT === 99.9) {
    return t('audit.hits.extraUnknown')
  }
  if (!ability || ability === 'Unknown') return t('audit.hits.skillPending')
  const title = abilityName(id, ability)
  return (/^Normal \d/.test(ability) ? t('audit.hits.normalPrefix') : '') + title
}

const skillKey = (r) => r.id + '/' + (r.ability ?? '')
const evidence = (r) => (r.crit == null || !['mark', 'tier'].includes(r.source) ? 'unknown' : r.source)
const SOURCE_KEYS = ['mark', 'tier', 'unknown']
const STATE_KEYS = ['common', 'outliers', 'timing', 'missing', 'extra']
const uncertain = (r) => r.status !== 'matched' || Math.abs(difference(r)) >= 5
const isCommon = (r) => r.common ?? (r.status === 'matched' && Number.isFinite(r.before) && Number.isFinite(r.compared))
const warnCls = (n) => (Math.abs(n) >= 5 ? 'text-[var(--warning)] font-semibold' : '')

function AuditStageCollapsible({ title, children }) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="pt-1">
      <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 py-1 text-[13px] font-medium text-primary hover:underline">
        <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2 space-y-2 text-xs">{children}</CollapsibleContent>
    </Collapsible>
  )
}

function AuditShotRow({ row: r, people }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const err = difference(r)
  const extra = r.status === 'extra'
  const when = extra && r.t == null && Number.isFinite(r.frame) ? r.frame / 60 : r.t
  const charMeta = people.get(r.id)
  const charName = charMeta?.name ?? r.id
  const src = evidence(r)
  const why = r.status === 'extra' ? t('audit.hits.evidence.extra') : t('audit.hits.evidence.' + src)

  const c = r.calc ?? {}
  const pctFmt = (v) => numberFmt.format(v * 100) + '%'
  const mathItems = []
  const addMath = (label, v, fmtFn = numberFmt.format) => {
    if (Number.isFinite(v)) mathItems.push([label, fmtFn(v)])
  }
  addMath(t('audit.hits.stat.atk'), c.total_scaling)
  addMath(t('audit.hits.stat.talent'), c.talent, pctFmt)
  addMath(t('audit.hits.stat.em'), c.em)
  addMath(t('audit.hits.stat.cr'), c.cr, pctFmt)
  addMath(t('audit.hits.stat.cd'), c.cd, pctFmt)
  addMath(t('audit.hits.stat.bonusDmg'), c.bonus_dmg, pctFmt)
  addMath(t('audit.hits.stat.reactBonus'), c.react_bonus, pctFmt)
  addMath(t('audit.hits.stat.emBonus'), c.em_bonus, pctFmt)
  addMath(t('audit.hits.stat.res'), c.res, pctFmt)
  addMath(t('audit.hits.stat.resMod'), c.res_mod, (v) => '×' + Number(v.toFixed(4)))
  addMath(t('audit.hits.stat.ignoreDef'), c.ignore_def, pctFmt)
  addMath(t('audit.hits.stat.defMod'), c.def_mod, (v) => '×' + Number(v.toFixed(4)))
  addMath(t('audit.hits.stat.stacks'), r.stacks)
  const reaction = r.reaction
    ? localizeReaction(r.reaction)
    : /Stellar[ -]Conduct/.test(r.ability)
      ? localizeReaction('stellar-conduct')
      : ''
  if (reaction) mathItems.push([t('audit.hits.stat.reaction'), reaction])
  if (Array.isArray(r.aura)) mathItems.push([t('audit.hits.stat.aura'), auraText(r.aura)])
  if (Array.isArray(r.triggers)) {
    mathItems.push([
      t('audit.hits.stat.triggers'),
      r.triggers.map((x) => localizeReaction(x)).join(t('audit.common.listSep')) || t('audit.common.none'),
    ])
  }

  const framesList = [
    r.videoFrame != null && t('audit.hits.frameVideo', { frame: r.videoFrame }),
    r.frame != null && t('audit.hits.frameSim', { frame: r.frame, time: seconds(r.frame / 60) }),
    Number.isFinite(r.offset) && t('audit.hits.frameOffset', { offset: shift(r.offset) }),
    Number.isFinite(r.raw) && t('audit.hits.frameRaw', { raw: amount(r.raw) }),
  ].filter(Boolean)

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        'border-t border-border',
        uncertain(r) && 'bg-[var(--warning-soft)] shadow-[inset_3px_0_var(--warning)]',
      )}
    >
      <CollapsibleTrigger
        className={cn(
          'grid w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-right text-[13px] transition-colors hover:bg-primary/5',
          'grid-cols-[58px_minmax(150px,2.2fr)_repeat(6,minmax(0,1fr))_14px]',
          open && 'bg-primary/5',
        )}
      >
        <span className="text-left text-muted-foreground">
          {seconds(when)}
          {r.status !== 'matched' && (
            <small className="block text-[11px] text-[var(--warning)]">{t('audit.hits.status.' + r.status)}</small>
          )}
        </span>
        <span className="flex min-w-0 items-center gap-2 text-left font-semibold">
          {charMeta && <Avatar char={charMeta} className="!size-7" />}
          <span className="min-w-0 truncate">
            {charName}
            <small className="block truncate text-xs font-normal text-muted-foreground">{skillLabel(r, t)}</small>
          </span>
        </span>
        <span className="text-muted-foreground text-xs">
          {r.status === 'extra' ? (
            t('audit.hits.naturalCrit')
          ) : src === 'unknown' ? (
            t('audit.common.unconfirmed')
          ) : (
            <>
              {t(r.crit ? 'audit.common.crit' : 'audit.common.nonCrit')}
              <small className="block text-[11px]">{t('audit.hits.src.' + src)}</small>
            </>
          )}
        </span>
        <span>{extra ? '—' : amount(r.damage)}</span>
        <span>{amount(r.before)}</span>
        <b>{r.status === 'missing' ? '—' : amount(r.compared)}</b>
        <strong className={warnCls(err)}>{percent(err)}</strong>
        <span className="text-xs text-muted-foreground whitespace-nowrap">{shift(r.offset)}</span>
        <ChevronRight className={cn('size-3.5 text-muted-foreground transition-transform', open && 'rotate-90')} />
      </CollapsibleTrigger>

      <CollapsibleContent className="bg-muted/60 px-5 py-3 text-xs leading-relaxed">
        <div>
          <b className="text-primary">{r.category ?? t('audit.hits.status.' + r.status)}</b>　{r.detail ?? ''}
          {!isCommon(r) && t('audit.hits.notCountedInTotal')}
        </div>
        <div>{framesList.join(' · ')}</div>
        <div>
          {t('audit.hits.critEvidenceLine', { why })}
          {r.simCrit == null
            ? ''
            : t('audit.hits.simCritWas', { verdict: t(r.simCrit ? 'audit.common.crit' : 'audit.common.nonCrit') })}
        </div>
        {mathItems.length > 0 && (
          <div className="my-2 grid grid-cols-2 gap-x-4 gap-y-1 rounded-lg bg-white px-3 py-2 sm:grid-cols-3 md:grid-cols-4">
            {mathItems.map(([k, v]) => (
              <span key={k} className="flex items-center justify-between gap-2 text-muted-foreground">
                <span>{k}</span>
                <b className="text-foreground">{v}</b>
              </span>
            ))}
          </div>
        )}
        {r.mods?.length > 0 && (
          <div>
            {t('audit.hits.simMods', {
              mods: r.mods
                .map((m) => (t('audit.hits.mod.' + m) !== 'audit.hits.mod.' + m ? t('audit.hits.mod.' + m) : m))
                .join(t('audit.common.listSep')),
            })}
          </div>
        )}
        {r.ability && r.ability !== 'Unknown' && (
          <div className="text-muted-foreground">{t('audit.hits.skillRecord', { skill: skillLabel(r, t) })}</div>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function HitAuditSection({ data, people, extraStages }) {
  const t = useT()
  const [idFilter, setIdFilter] = useState('')
  const [abilityFilter, setAbilityFilter] = useState('')
  const [sourceFilter, setSourceFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [stateFilter, setStateFilter] = useState('')

  const rows = data?.rows ?? []

  const idOptions = useMemo(
    () => [...new Set(rows.map((r) => r.id))].map((id) => [id, people.get(id)?.name ?? id]),
    [rows, people],
  )
  const abilityOptions = useMemo(() => {
    const map = new Map()
    for (const r of rows) {
      if (!r.ability || (idFilter && r.id !== idFilter)) continue
      const k = skillKey(r)
      if (!map.has(k)) {
        map.set(k, (idFilter ? '' : (people.get(r.id)?.name ?? r.id) + ' · ') + skillLabel(r, t))
      }
    }
    return [...map.entries()]
  }, [rows, idFilter, people, t])
  const categoryOptions = useMemo(
    () => [...new Set<string>(rows.filter((r: any) => r.category).map((r: any) => String(r.category)))],
    [rows],
  )

  const selected = useMemo(
    () =>
      selectAuditRows(rows, {
        id: idFilter,
        ability: abilityFilter,
        source: sourceFilter,
        category: categoryFilter,
        state: stateFilter,
      }),
    [rows, idFilter, abilityFilter, sourceFilter, categoryFilter, stateFilter],
  )

  if (data === 'loading') {
    return <Card className="p-6 text-center text-sm text-primary">{t('audit.hits.loading')}</Card>
  }

  if (data?.id !== 'ice' || !rows.length) {
    return <Alert variant="warning">{t('audit.hits.unavailable')}</Alert>
  }

  const { beforeTotal, comparedTotal, matchedTotal, matchedCount, observedCount, expectedHits, extraCount } = data
  const comparedCount = data.comparedCount ?? rows.filter(isCommon).length
  const max = Math.max(1, beforeTotal, comparedTotal, matchedTotal)
  const delta = rate(comparedTotal, matchedTotal)
  const absolute = Number.isFinite(data.wape)
  const entries = Object.entries<any>(data.byId ?? {}).sort((a, b) => b[1].actual - a[1].actual)

  const errors = selected
    .map(difference)
    .filter(Number.isFinite)
    .map(Math.abs)
    .sort((a, b) => a - b)
  const mid = errors.length / 2
  const median = errors.length ? ((errors[Math.floor(mid)] + errors[Math.ceil(mid) - 1]) / 2).toFixed(2) + '%' : '—'

  const srcCount = (src) => rows.filter((r) => r.status !== 'extra' && evidence(r) === src).length
  const latestStage = data.stages?.at(-1)
  const obsDiff = data.total - data.observedTotal

  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-3 text-[13px]">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.27fr)]">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[17px] font-semibold">{t('audit.hits.title')}</h2>
              <span className="ml-auto text-xs text-muted-foreground">
                {t('audit.hits.comparableCount', { n: amount(comparedCount) })}
              </span>
            </div>

            <div className="flex flex-wrap gap-x-7 gap-y-2">
              {absolute && (
                <div>
                  <span className="block text-xs text-muted-foreground">{t('audit.hits.wapeAfter')}</span>
                  <strong className={cn('text-2xl font-bold text-primary', warnCls(data.wape))}>
                    {data.wape.toFixed(2)}%
                  </strong>
                  {Number.isFinite(data.beforeWape) && (
                    <small className="ml-2 text-xs text-muted-foreground">
                      {t('audit.hits.wapeBefore', { val: data.beforeWape.toFixed(2) + '%' })}
                    </small>
                  )}
                </div>
              )}
              <div>
                <span className="block text-xs text-muted-foreground">{t('audit.hits.totalBiasAfter')}</span>
                <strong className={cn('text-2xl font-bold text-primary', warnCls(delta))}>{percent(delta)}</strong>
              </div>
            </div>

            {[
              [t('audit.common.live'), matchedTotal, 'real'],
              [t('audit.common.before'), beforeTotal, 'old'],
              [t('audit.common.after'), comparedTotal, 'now'],
            ].map(([label, value, kind]) => (
              <div key={label} className="grid grid-cols-[46px_1fr_84px_64px] items-center gap-2.5 text-right">
                <span className="text-left">{label}</span>
                <div className="h-2.5 overflow-hidden rounded-full bg-muted">
                  <i
                    className={cn(
                      'block h-full rounded-full',
                      kind === 'real' ? 'bg-[#415d7c]' : kind === 'old' ? 'bg-[#aebcc8]' : 'bg-primary',
                    )}
                    style={{ width: `${(100 * (value ?? 0)) / max}%` }}
                  />
                </div>
                <b>{amount(value)}</b>
                <span className="text-xs text-muted-foreground">
                  {kind === 'real' ? t('audit.common.baseline') : percent(rate(value, matchedTotal))}
                </span>
              </div>
            ))}

            <p className="text-xs text-muted-foreground">
              {t('audit.hits.comparableNote')}
              {absolute && t('audit.hits.wapeExplain')}
            </p>
          </div>

          <div className="border-t border-border pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
            <div className="flex items-center">
              <h2 className="text-[17px] font-semibold">{t('audit.hits.fullRunTitle')}</h2>
              <span className="ml-auto text-xs text-muted-foreground">
                {t('audit.hits.fullRunMeta', { duration: data.duration })}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-[1.3fr_.85fr_.5fr_1fr_1fr] gap-2 py-1.5 text-right text-xs text-muted-foreground">
              <span className="text-left">{t('audit.common.char')}</span>
              <span>{t('audit.hits.colRecordedExpected')}</span>
              <span>{t('audit.hits.colMatched')}</span>
              <span>{t('audit.common.live')}</span>
              <span>{t('audit.hits.colReplay')}</span>
            </div>
            <div className="divide-y divide-border">
              {entries.map(([id, p]) => {
                const m = people.get(id)
                return (
                  <div
                    key={id}
                    className="grid min-h-10 grid-cols-[1.3fr_.85fr_.5fr_1fr_1fr] items-center gap-2 text-right"
                  >
                    <span className="flex items-center gap-2 text-left font-medium">
                      {m && <Avatar char={m} className="!size-7" />}
                      <span className="truncate">{m?.name ?? id}</span>
                    </span>
                    <span>
                      {amount(p.count)} / {amount(p.expected)}
                    </span>
                    <span>{amount(p.matched)}</span>
                    <b>{amount(p.actual)}</b>
                    <b>{amount(p.simulated)}</b>
                  </div>
                )
              })}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{t('audit.hits.fullRunNote')}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-xl bg-[var(--info-soft)] px-3.5 py-2.5 text-xs">
          <span>
            {t('audit.hits.pillRecorded')}{' '}
            <b className="ml-1 text-primary">
              {observedCount} / {expectedHits}
            </b>
          </span>
          <span>
            {t('audit.hits.pillMatched')} <b className="ml-1 text-primary">{matchedCount}</b>
          </span>
          <span>
            {t('audit.hits.pillVideoOnly')} <b className="ml-1 text-primary">{observedCount - matchedCount}</b>
          </span>
          <span>
            {t('audit.hits.pillSimOnly')} <b className="ml-1 text-primary">{extraCount}</b>
          </span>
        </div>

        <p className="text-xs text-muted-foreground">{t('audit.hits.alyoshaNote')}</p>

        {data.bursts?.length > 0 && (
          <AuditStageCollapsible
            title={t('audit.hits.burstsTitle', { countWord: data.bursts.length === 6 ? t('audit.hits.sixWord') : '' })}
          >
            <p className="text-muted-foreground">{t('audit.hits.burstsNote')}</p>
            <Table aria-label={t('audit.hits.burstsAria')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('audit.common.timer')}</TableHead>
                  <TableHead>{t('audit.hits.colLiveDmg')}</TableHead>
                  <TableHead>{t('audit.hits.colEngineDmg')}</TableHead>
                  <TableHead>{t('audit.hits.colAtkPair')}</TableHead>
                  <TableHead>{t('audit.hits.colStacksPair')}</TableHead>
                  <TableHead>{t('audit.hits.colVerifiedDmg')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.bursts.map((b, i) => (
                  <React.Fragment key={i}>
                    <TableRow>
                      <TableCell className="font-semibold">
                        {seconds(b.t)}
                        {b.videoFrame != null && (
                          <small className="block text-[11px] font-normal text-muted-foreground">
                            {t('audit.hits.panelEvidenceFrame', { frame: b.videoFrame })}
                          </small>
                        )}
                      </TableCell>
                      <TableCell>{amount(b.damage)}</TableCell>
                      <TableCell>{amount(b.compared)}</TableCell>
                      <TableCell>
                        {(Number.isFinite(b.attack) ? numberFmt.format(b.attack) : '—') +
                          ' → ' +
                          (Number.isFinite(b.hudAttack) ? numberFmt.format(b.hudAttack) : '—')}
                      </TableCell>
                      <TableCell>
                        {(Number.isFinite(b.stacks) ? numberFmt.format(b.stacks) : '—') +
                          ' → ' +
                          (Number.isFinite(b.hudStacks) ? numberFmt.format(b.hudStacks) : '—')}
                      </TableCell>
                      <TableCell>{amount(b.verified)}</TableCell>
                    </TableRow>
                    {b.detail && (
                      <TableRow>
                        <TableCell colSpan={6} className="text-left text-muted-foreground whitespace-normal">
                          {b.detail}
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                ))}
              </TableBody>
            </Table>
          </AuditStageCollapsible>
        )}

        {data.fieldReadings?.length > 0 && (
          <AuditStageCollapsible
            title={t('audit.hits.fieldTitle', {
              same: data.fieldReadings.filter((p) => p.observed === p.simulated).length,
              total: data.fieldReadings.length,
            })}
          >
            <p className="text-muted-foreground">{t('audit.hits.fieldNote')}</p>
            <div className="divide-y divide-border">
              <div className="grid grid-cols-5 py-1.5 text-right text-muted-foreground">
                <span className="text-left">{t('audit.hits.colIconFrame')}</span>
                <span>{t('audit.hits.colStatFrame')}</span>
                <span>{t('audit.hits.colSimFrame')}</span>
                <span>{t('audit.hits.colLiveStacks')}</span>
                <span>{t('audit.hits.colSimStacks')}</span>
              </div>
              {data.fieldReadings.map((s, i) => (
                <div key={i} className="grid grid-cols-5 py-1.5 text-right">
                  <span className="text-left">
                    {s.videoFrame}
                    {s.transition ? '' : t('audit.hits.sampleSuffix')}
                  </span>
                  <span>{s.statFrame ?? '—'}</span>
                  <span>{s.frame ?? '—'}</span>
                  <b>{s.observed}</b>
                  <b className={s.observed === s.simulated ? '' : 'text-[var(--warning)]'}>{s.simulated ?? '—'}</b>
                </div>
              ))}
            </div>
          </AuditStageCollapsible>
        )}

        {data.sensitivity?.length > 0 && (
          <AuditStageCollapsible title={t('audit.hits.sensitivityTitle')}>
            <p className="text-muted-foreground">{t('audit.hits.sensitivityNote')}</p>
            <div className="divide-y divide-border">
              {data.sensitivity.map((x, i) => (
                <div key={i} className="grid grid-cols-4 py-1.5 text-right">
                  <b className="text-left">{x.label}</b>
                  <span>{t('audit.hits.hitsUnit', { n: amount(x.count) })}</span>
                  <span>{t('audit.hits.withoutLabel', { val: x.without.toFixed(2) + '%' })}</span>
                  <span>{t('audit.hits.withLabel', { val: x.with.toFixed(2) + '%' })}</span>
                </div>
              ))}
            </div>
          </AuditStageCollapsible>
        )}

        <AuditStageCollapsible
          title={t('audit.hits.fullDpsTitle', {
            dps: amount(data.measuredDps),
            latest: latestStage
              ? t('audit.hits.fullDpsLatest', {
                  label: latestStage.label,
                  dps: amount(latestStage.dps),
                  pct: percent(rate(latestStage.dps, data.measuredDps)),
                })
              : '',
          })}
        >
          <div className="divide-y divide-border">
            <div className="grid grid-cols-[2fr_.8fr_1fr_1fr_1fr] py-1.5 text-right text-muted-foreground">
              <span className="text-left">{t('audit.hits.colStage')}</span>
              <span>{t('audit.hits.colHit')}</span>
              <span>{t('audit.hits.colTotalDmg')}</span>
              <span>DPS</span>
              <span>{t('audit.hits.colVsReport')}</span>
            </div>
            <div className="grid grid-cols-[2fr_.8fr_1fr_1fr_1fr] py-1.5 text-right">
              <span className="text-left">{t('audit.hits.liveReport')}</span>
              <span>{t('audit.hits.hitsUnit', { n: amount(data.expectedHits) })}</span>
              <span>{amount(data.total)}</span>
              <b>{amount(data.measuredDps)}</b>
              <span>{t('audit.common.baseline')}</span>
            </div>
            {(data.stages ?? []).map((s, i) => (
              <div key={i} className="grid grid-cols-[2fr_.8fr_1fr_1fr_1fr] py-1.5 text-right">
                <span className="text-left">{s.label}</span>
                <span>{t('audit.hits.hitsUnit', { n: amount(s.count) })}</span>
                <span>{amount(s.total)}</span>
                <b>{amount(s.dps)}</b>
                <span>{percent(rate(s.dps, data.measuredDps))}</span>
              </div>
            ))}
          </div>
          <p className="text-muted-foreground">
            {t('audit.hits.obsDiffNote', {
              count: data.observedCount,
              total: amount(data.observedTotal),
              diff: amount(Math.abs(obsDiff)),
            })}
            {t(data.observedCount === data.expectedHits ? 'audit.hits.roundingAll' : 'audit.hits.roundingPartial')}
            {t('audit.hits.fullRunCaveat')}
          </p>
        </AuditStageCollapsible>

        {extraStages}
      </Card>

      {/* Audit Filterable Table */}
      <Card className="overflow-hidden pt-4">
        <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
          <h2 className="text-[17px] font-semibold">{t('audit.hits.detailTitle')}</h2>
          <span className="text-xs text-muted-foreground">
            {t('audit.hits.detailCounts', {
              mark: srcCount('mark'),
              tier: srcCount('tier'),
              unknown: srcCount('unknown'),
            })}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 px-5 pb-3 md:grid-cols-[.95fr_1.8fr_1fr_1.2fr_1.28fr_max-content]">
          <Select
            value={idFilter}
            onValueChange={(v) => {
              setIdFilter(v)
              setAbilityFilter('')
            }}
          >
            <SelectTrigger size="sm" aria-label={t('audit.hits.filterCharAria')}>
              <SelectValue placeholder={t('audit.common.allChars')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('audit.common.allChars')}</SelectItem>
              {idOptions.map(([id, label]) => (
                <SelectItem key={id} value={id}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={abilityFilter} onValueChange={setAbilityFilter}>
            <SelectTrigger size="sm" aria-label={t('audit.hits.filterSkillAria')}>
              <SelectValue placeholder={t('audit.hits.allSkills')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('audit.hits.allSkills')}</SelectItem>
              {abilityOptions.map(([k, label]) => (
                <SelectItem key={k} value={k}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={sourceFilter} onValueChange={setSourceFilter}>
            <SelectTrigger size="sm" aria-label={t('audit.hits.filterSourceAria')}>
              <SelectValue placeholder={t('audit.hits.allSources')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('audit.hits.allSources')}</SelectItem>
              {SOURCE_KEYS.map((k) => (
                <SelectItem key={k} value={k}>
                  {t('audit.hits.src.' + k)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger size="sm" aria-label={t('audit.hits.filterCatAria')}>
              <SelectValue placeholder={t('audit.hits.allCats')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('audit.hits.allCats')}</SelectItem>
              {categoryOptions.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={stateFilter} onValueChange={setStateFilter}>
            <SelectTrigger size="sm" aria-label={t('audit.hits.filterStateAria')}>
              <SelectValue placeholder={t('audit.hits.allStates')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('audit.hits.allStates')}</SelectItem>
              {STATE_KEYS.map((k) => (
                <SelectItem key={k} value={k}>
                  {t('audit.hits.state.' + k)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setIdFilter('')
              setAbilityFilter('')
              setSourceFilter('')
              setCategoryFilter('')
              setStateFilter('')
            }}
            className="text-primary"
          >
            <RotateCcw className="size-3.5" />
            {t('audit.common.reset')}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-5 pb-2.5 text-xs text-muted-foreground">
          <b aria-live="polite" className="text-foreground">
            {t('audit.hits.showingCount', { shown: selected.length, total: rows.length, median })}
          </b>
          <span>{t('audit.hits.tableNote')}</span>
        </div>

        <div
          role="region"
          aria-label={t('audit.hits.regionAria')}
          tabIndex={0}
          className="max-h-[min(74vh,810px)] overflow-auto thin-scrollbar"
        >
          <div className="sticky top-0 z-10 hidden md:grid grid-cols-[58px_minmax(150px,2.2fr)_repeat(6,minmax(0,1fr))_14px] gap-2 bg-muted px-4 py-2 text-right text-xs font-medium text-muted-foreground">
            <span className="text-left">{t('audit.common.timer')}</span>
            <span className="text-left">{t('audit.common.charAndSkill')}</span>
            <span>{t('audit.hits.colCritSource')}</span>
            <span>{t('audit.common.live')}</span>
            <span>{t('audit.common.before')}</span>
            <span>{t('audit.common.after')}</span>
            <span>{t('audit.hits.colBias')}</span>
            <span>{t('audit.hits.colOffset')}</span>
            <span />
          </div>
          {selected.length ? (
            selected.map((r, i) => <AuditShotRow key={i} row={r} people={people} />)
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">{t('audit.hits.empty')}</p>
          )}
        </div>
      </Card>
    </div>
  )
}
