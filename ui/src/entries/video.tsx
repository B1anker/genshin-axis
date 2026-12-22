import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChevronDown, ChevronRight, Download, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Alert } from '@/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar } from '@/components/common/GenshinMedia'
import { HitAuditSection } from '@/components/video/HitAuditSection'
import { IceComparisonSection } from '@/components/video/IceComparisonSection'
import { VideoEnergySection } from '@/components/video/VideoEnergySection'
import { AuditHeader } from '@/components/common/AuditHeader'
import { localizeElement, useDocumentTitle, useT } from '@/lib/i18n'
import '@/lib/locales/audit'
import { abilityName } from '@public/ability-names.ts'
import { sameTrials } from '@public/video-comparison.ts'
import { withAdaptiveRun } from '@public/video-energy.ts'
import { fmt } from '@public/ui.ts'
import '@/styles/shadcn.css'

const KEY_IDS = new Set([
  'attack',
  'charge',
  'skill',
  'hold',
  'burst',
  'swap',
  'dash',
  'jump',
  'wait',
  'unseal2',
  'unseal3',
  'unseal4',
])
const STATUS_IDS = new Set(['missing', 'timing-mismatch', 'unknown-crit'])
const skillTitle = (h) => abilityName(h.id, h.ability, h.tag)
const whoName = (people, id, t) => (people.get(id)?.name ?? id).replace(' (冰元素)', t('audit.video.cryoShort'))
const sign = (x) => (x > 0 ? '+' : '')
const percent = (x) => (x == null ? '—' : sign(x) + x.toFixed(2) + '%')
const statPct = (v) => (v * 100).toFixed(1) + '%'
const warnCls = (x) => (Math.abs(x) >= 5 ? 'text-[#b14917] font-semibold' : '')
const isBig = (h) => h.status !== 'matched' || Math.abs(h.errorPct) >= 5
const seconds = (t) => t.toFixed(2) + ' s'
const shownDmg = (h, t) =>
  h.status === 'matched' ? fmt(h.compared) : STATUS_IDS.has(h.status) ? t('audit.video.status.' + h.status) : '—'
const verdictText = (h, t) =>
  h.shared
    ? t('audit.common.shared')
    : h.crit == null
      ? t('audit.common.unknown')
      : t(h.crit ? 'audit.common.crit' : 'audit.common.nonCrit')

function ActionTurnsList({
  trace,
  accept,
  teamId,
  people,
  showCount,
  onCountText,
}: {
  trace: any
  accept: (a: any) => boolean
  teamId: string
  people: Map<string, any>
  showCount: boolean
  onCountText?: (text: string) => void
}) {
  const t = useT()
  const list = useMemo(() => trace.actions.filter(accept), [trace.actions, accept])
  useEffect(() => {
    if (showCount) {
      onCountText?.(
        t('audit.video.actionCount', {
          prefix: teamId === 'ice' ? t('audit.video.fixedPrefix') : '',
          seed: trace.seed,
          count: list.length,
        }),
      )
    }
  }, [showCount, teamId, trace.seed, list.length, onCountText, t])

  const runs = useMemo(() => {
    const out = []
    for (const a of list) {
      if (!out.length || a.id !== out.at(-1).id || a.action === 'swap') {
        out.push({ id: a.id, actions: [] })
      }
      out.at(-1).actions.push(a)
    }
    return out
  }, [list])

  return (
    <div className="space-y-2">
      <p className="px-5 pt-3 text-xs text-muted-foreground">{t('audit.video.actionsNote')}</p>
      {runs.length ? (
        <div className="divide-y divide-muted">
          {runs.map(({ id, actions }, idx) => {
            const c = people.get(id)
            return (
              <div
                key={idx}
                className={cn(
                  c?.element,
                  'grid grid-cols-1 gap-2 px-5 py-3 text-[13px] md:grid-cols-[145px_1fr] md:items-start',
                )}
              >
                <strong className="flex items-center gap-2 pt-1 text-[var(--tone)]">
                  <Avatar char={c} />
                  {whoName(people, id, t)}
                </strong>
                <div className="flex flex-wrap gap-1.5">
                  {actions.map((a, j) => (
                    <span
                      key={j}
                      className={cn(
                        'rounded-lg px-2.5 py-1.5 text-xs',
                        a.action === 'burst'
                          ? 'bg-[var(--pastel)] font-semibold text-[var(--tone)]'
                          : 'bg-muted text-foreground',
                      )}
                    >
                      <small className="block text-[11px] font-normal text-muted-foreground">{seconds(a.t)}</small>
                      {KEY_IDS.has(a.action)
                        ? t('audit.video.key.' + a.action)
                        : a.action.replace('unseal', t('audit.video.key.unsealPrefix'))}
                    </span>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">{t('audit.video.noActions')}</p>
      )}
    </div>
  )
}

function InitialPanelsGrid({ trace, source, people, gear }) {
  const t = useT()
  return (
    <div className="space-y-3 px-5 py-3">
      <p className="text-xs text-muted-foreground">
        {t('audit.video.initialNote')}
        {source.warmupFrames ? t('audit.video.warmupNote', { frames: source.warmupFrames }) : ''}
      </p>
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {Object.entries<any>(trace.initial).map(([id, p]) => {
          const c = people.get(id)
          const b = source.builds?.[id]
          const w = b ? gear.get(b.weapon) : null
          const s = b ? gear.get(b.set) : null
          const values: [string, string][] = [
            [t('audit.video.stat.hp'), fmt(p.hp)],
            [t('audit.video.stat.atk'), fmt(p.atk)],
            [t('audit.video.stat.def'), fmt(p.def)],
            [t('audit.video.stat.em'), fmt(p.em)],
            [t('audit.video.stat.cr'), statPct(p.cr)],
            [t('audit.video.stat.cd'), statPct(p.cd)],
            [t('audit.video.stat.er'), statPct(p.er)],
            [t('audit.video.stat.elemDmg', { elem: localizeElement(c.element) }), statPct(p[c.element])],
            [t('audit.video.stat.dmg'), statPct(p.dmg)],
            [t('audit.video.stat.energy'), fmt(p.energy)],
          ]
          return (
            <div key={id} className={cn(c.element, 'overflow-hidden rounded-xl border border-border bg-white pb-2')}>
              <strong className="mb-1.5 flex items-center gap-2 bg-[color-mix(in_srgb,var(--pastel),white_42%)] px-3.5 py-2.5 text-sm">
                <Avatar char={c} />
                {whoName(people, id, t)}
              </strong>
              {b && (
                <div className="space-y-1 border-b border-border pb-1.5 mb-1.5">
                  <div className="flex items-center px-3.5 py-0.5 text-[13px] text-muted-foreground">
                    {t('audit.video.levelCons')}
                    <b className="ml-auto text-foreground">
                      {t('audit.video.levelConsVal', { level: b.level, cons: b.cons })}
                    </b>
                  </div>
                  <div className="flex items-center px-3.5 py-0.5 text-[13px] text-muted-foreground">
                    {t('audit.video.talentAEQ')}
                    <b className="ml-auto text-foreground">{b.effective.join(' / ')}</b>
                  </div>
                  {[
                    [w, b.weapon, t('audit.video.weaponRefine', { level: b.weaponLevel, refine: b.refine })],
                    [s, b.set, t('audit.video.set4pc')],
                  ].map(([g, gid, label], idx) => (
                    <div key={idx} className="flex flex-wrap items-center gap-1.5 px-3.5 py-0.5 text-[13px]">
                      {g?.image && <img alt="" src={g.image} className="size-7 object-contain" />}
                      <b className="text-foreground">{g?.name ?? gid}</b>
                      <span className="ml-auto text-xs text-muted-foreground">{label}</span>
                    </div>
                  ))}
                </div>
              )}
              {values.map(([label, v]) => (
                <div key={label} className="flex items-center px-3.5 py-1 text-[13px] text-muted-foreground">
                  <span>{label}</span>
                  <b className="ml-auto text-foreground">{v}</b>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function ShotDetailRow({ hit: h, oldHit, fps, people }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const frames = Math.round(h.offset * fps)
  const delta = Number.isFinite(frames) ? t('audit.video.frameDelta', { sign: sign(frames), frames }) : '—'
  const last = h.failedChecks?.at(-1)
  const extra = last
    ? t('audit.video.failedQChecks', {
        first: seconds(h.failedChecks[0].t),
        last: seconds(last.t),
        count: h.failedChecks.length,
        val: last.value.toFixed(2),
        need: last.need,
      })
    : h.raw == null
      ? t('audit.video.noMatchingHit')
      : t('audit.video.simHitDetail', {
          time: seconds(h.simulatedTime),
          raw: fmt(h.raw),
          verdict: h.shared
            ? t('audit.common.shared')
            : h.simulatedCrit == null
              ? t('audit.common.unknown')
              : t(h.simulatedCrit ? 'audit.common.crit' : 'audit.common.nonCrit'),
        })
  const c = people.get(h.id)

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn('border-t border-[#edf1f2]', isBig(h) && 'bg-[#fff9f2] shadow-[inset_3px_0_#e6ac65]')}
    >
      <CollapsibleTrigger
        className={cn(
          'grid w-full cursor-pointer items-center gap-2.5 px-5 py-2.5 text-right text-[13px] transition-colors hover:bg-[#097a740a]',
          'grid-cols-[58px_minmax(160px,2.2fr)_repeat(6,minmax(0,1fr))_14px]',
          open && 'bg-[#097a740a]',
        )}
      >
        <span className="text-left text-muted-foreground">{seconds(h.t)}</span>
        <span className="flex min-w-0 items-center gap-2 text-left font-semibold">
          {c && <Avatar char={c} className="!size-7" />}
          <span className="min-w-0 truncate">
            {whoName(people, h.id, t)}
            <small className="block truncate text-xs font-normal text-muted-foreground">{skillTitle(h)}</small>
          </span>
        </span>
        <span className="text-xs text-muted-foreground">{verdictText(h, t)}</span>
        <span>{fmt(h.damage)}</span>
        <span>{shownDmg(oldHit, t)}</span>
        <b>{shownDmg(h, t)}</b>
        <strong className={warnCls(h.errorPct)}>{percent(h.errorPct)}</strong>
        <span className="text-xs text-muted-foreground">{delta}</span>
        <ChevronRight className={cn('size-3.5 text-muted-foreground transition-transform', open && 'rotate-90')} />
      </CollapsibleTrigger>
      <CollapsibleContent className="px-5 pb-3 pt-1 text-xs text-muted-foreground break-words">
        {extra}
        {t('audit.video.hitOrdinal', { ordinal: h.ordinal })}
        {skillTitle(h)}
        {h.videoFrame != null && t('audit.video.hitVideoFrame', { frame: h.videoFrame })}
      </CollapsibleContent>
    </Collapsible>
  )
}

function VideoApp({ results, catalog }) {
  const t = useT()
  useDocumentTitle('page.title.video')
  const people = useMemo(
    () => new Map<string, any>(catalog.characters.map((c: any) => [c.id, c])),
    [catalog.characters],
  )
  const gear = useMemo(
    () => new Map([...catalog.weapons, ...catalog.sets].map((g) => [g.id, g])),
    [catalog.weapons, catalog.sets],
  )

  const parseHash = () => {
    const h = location.hash.slice(1)
    if (h === 'ice-energy' || h === 'ice-adaptive') {
      return { teamId: 'ice', view: 'energy', adaptive: h === 'ice-adaptive' }
    }
    return {
      teamId: results.cases.find((c) => c.id === h)?.id ?? results.cases[0].id,
      view: 'hits',
      adaptive: false,
    }
  }

  const [route, setRoute] = useState(parseHash)
  const [person, setPerson] = useState('')
  const [outliers, setOutliers] = useState(false)
  const [legacyOpen, setLegacyOpen] = useState(route.view === 'energy')
  const [countText, setCountText] = useState('')

  const [auditData, setAuditData] = useState(null)
  const [iceEnergy, setIceEnergy] = useState(null)
  const [icePolicy, setIcePolicy] = useState(null)
  const replayRef = useRef(null)

  useEffect(() => {
    const onHash = () => {
      const next = parseHash()
      setRoute(next)
      setPerson('')
      setOutliers(false)
      if (next.teamId === 'ice' && next.view === 'energy') setLegacyOpen(true)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [results])

  const team = results.cases.find((c) => c.id === route.teamId) ?? results.cases[0]
  const isIce = team.id === 'ice'

  // Lazy load ice validation JSONs
  useEffect(() => {
    if (!isIce) return
    if (auditData == null) {
      setAuditData('loading')
      fetch('/video-audit.json')
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then(setAuditData)
        .catch(() => setAuditData('error'))
    }
    if (iceEnergy == null) {
      setIceEnergy('loading')
      fetch('/video-energy.json')
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then(setIceEnergy)
        .catch(() => setIceEnergy('error'))
    }
    if (icePolicy == null) {
      setIcePolicy('loading')
      fetch('/video-policy.json')
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then(setIcePolicy)
        .catch(() => setIcePolicy('error'))
    }
  }, [isIce])

  useEffect(() => {
    if (route.view === 'energy') {
      replayRef.current?.scrollIntoView({ block: 'start' })
    }
  }, [route.view, iceEnergy, auditData])

  const energyData = useMemo(() => {
    if (!iceEnergy || iceEnergy === 'loading' || iceEnergy === 'error') return iceEnergy
    const pol = icePolicy && icePolicy !== 'loading' && icePolicy !== 'error' ? icePolicy : null
    return pol && sameTrials(team, results, pol) ? withAdaptiveRun(iceEnergy, pol) : iceEnergy
  }, [iceEnergy, icePolicy, team, results])

  // Summary cards for non-ice or inside legacy collapsible
  const summaryCards = useMemo(() => {
    const { video: b, after: a, measuredDps: actual, reportedDps, duration } = team
    const max = Math.max(actual, a.meanDps, b.meanDps)
    const bars = [
      [reportedDps != null ? t('audit.video.barVideoRead') : t('audit.video.barDerived'), actual, null, 'real'],
      [t('audit.common.before'), a.meanDps, a.errorPct, 'old'],
      [t('audit.common.after'), b.meanDps, b.errorPct, 'now'],
    ]
    const ids = Object.keys(b.characters).sort((x, y) => b.characters[y].damage - b.characters[x].damage)
    const ceiling = Math.max(
      1,
      ...(Object.values(team.actual) as number[]),
      ...ids.map((id) => b.characters[id].damage),
    )
    const fixedPrefix = isIce ? t('audit.video.fixedPrefix') : ''
    return (
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[42fr_58fr]">
        <Card className="p-5 space-y-2.5 text-[13px]">
          <div className="flex items-center">
            <h2 className="text-[17px] font-semibold">
              {fixedPrefix}
              {t('audit.common.teamDps')}
            </h2>
            <span className="ml-auto text-xs text-muted-foreground">
              {t('audit.video.simCountMeta', { duration, count: results.count })}
            </span>
          </div>
          <div className="flex items-baseline gap-3 text-primary font-semibold">
            <strong className="text-4xl font-bold tracking-tight">{fmt(b.meanDps)}</strong>
            <span className={warnCls(b.errorPct)}>
              {t('audit.video.vsObservedPct', { pct: percent(b.errorPct) })}
            </span>
          </div>
          {bars.map(([label, v, err, kind]) => (
            <div key={label} className="grid min-h-8 grid-cols-[54px_1fr_65px_64px] items-center gap-2.5 text-right">
              <span className="text-left">{label}</span>
              <div className="h-2 overflow-hidden rounded-full bg-[#f0f3f5]">
                <i
                  className={cn(
                    'block h-full rounded-full',
                    kind === 'real' ? 'bg-[#415d7c]' : kind === 'old' ? 'bg-[#aebcc8]' : 'bg-primary',
                  )}
                  style={{ width: `${(100 * v) / max}%` }}
                />
              </div>
              <b>{fmt(v)}</b>
              <span className={cn('text-xs text-muted-foreground', err != null && warnCls(err))}>
                {err == null ? t('audit.common.baseline') : percent(err)}
              </span>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            {t('audit.video.p10p90', { p10: fmt(b.p10), p90: fmt(b.p90) })}
          </p>
        </Card>

        <Card className="p-5 space-y-2 text-[13px]">
          <div className="flex items-center">
            <h2 className="text-[17px] font-semibold">
              {t('audit.video.personalDmgTitle', { prefix: fixedPrefix })}
            </h2>
            <span className="ml-auto text-xs text-muted-foreground">{t('audit.video.qMeanMeta')}</span>
          </div>
          <div className="grid grid-cols-[minmax(120px,1.45fr)_1fr_1fr_.8fr_1fr] items-center gap-2.5 py-1 text-right text-xs text-muted-foreground">
            <span className="text-left">{t('audit.common.char')}</span>
            <span>{t('audit.common.observed')}</span>
            <span>{t('audit.common.after')}</span>
            <span>{t('audit.common.error')}</span>
            <span>{t('audit.video.qBeforeAfter')}</span>
          </div>
          <div className="divide-y divide-muted">
            {ids.map((id) => {
              const observed = team.actual[id]
              const now = b.characters[id]
              const old = a.characters[id]
              const c = people.get(id)
              return (
                <div
                  key={id}
                  className="grid min-h-12 grid-cols-[minmax(120px,1.45fr)_1fr_1fr_.8fr_1fr] items-center gap-2.5 text-right"
                >
                  <div className="flex min-w-0 items-center gap-2 text-left">
                    <Avatar char={c} />
                    <span className="truncate">{whoName(people, id, t)}</span>
                  </div>
                  <div>
                    {observed == null ? '—' : fmt(observed)}
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-[#f0f3f5]">
                      <i
                        className="block h-full bg-[#415d7c]"
                        style={{ width: `${(100 * (observed ?? 0)) / ceiling}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    {fmt(now.damage)}
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-[#f0f3f5]">
                      <i className="block h-full bg-primary" style={{ width: `${(100 * now.damage) / ceiling}%` }} />
                    </div>
                  </div>
                  <span className={warnCls(now.errorPct)}>{percent(now.errorPct)}</span>
                  <span className="whitespace-nowrap">
                    {old.meanQ.toFixed(2)} → {now.meanQ.toFixed(2)}
                  </span>
                </div>
              )
            })}
          </div>
        </Card>

        {ids
          .filter((id) => b.characters[id].bursts?.length > 1)
          .map((id) => (
            <Card
              key={id}
              className="col-span-full flex flex-wrap gap-x-5 gap-y-1.5 px-4 py-2.5 text-[13px] text-muted-foreground"
            >
              <b className="text-foreground">
                {t('audit.video.qCountAndDps', { who: whoName(people, id, t) })}
              </b>
              {b.characters[id].bursts.map((g, i) => (
                <span key={i}>
                  {t('audit.video.qGroupItem', { n: g.n })}　<strong className="text-primary">{fmt(g.meanDps)}</strong>
                  {t('audit.video.qGroupCount', { count: g.count })}
                </span>
              ))}
            </Card>
          ))}
      </div>
    )
  }, [team, isIce, results.count, people, t])

  const filteredHits = useMemo(() => {
    const tr = team.video.trace
    const out = []
    const errors = []
    tr.hits.forEach((h, i) => {
      if ((person && h.id !== person) || (outliers && !isBig(h))) return
      out.push({ h, oldHit: team.after.trace.hits[i] })
      if (h.errorPct != null) errors.push(Math.abs(h.errorPct))
    })
    errors.sort((a, b) => a - b)
    const mid = errors.length / 2
    const median = errors.length ? (errors[Math.floor(mid)] + errors[Math.ceil(mid) - 1]) / 2 : null
    return {
      rows: out,
      total: tr.hits.length,
      medianText: t('audit.video.medianText', {
        shown: out.length,
        total: tr.hits.length,
        median: median == null ? '—' : median.toFixed(2) + '%',
      }),
    }
  }, [team, person, outliers, t])

  const baselineContent = (
    <div className="space-y-4">
      {isIce && <IceComparisonSection team={team} batch={results} energy={iceEnergy} policy={icePolicy} />}

      {isIce ? (
        <Collapsible>
          <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-primary hover:underline">
            <ChevronDown className="size-4" />
            {t('audit.video.legacySummaryToggle')}
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-2.5 space-y-2.5">
            <p className="text-xs text-muted-foreground">{t('audit.video.legacySummaryNote')}</p>
            {summaryCards}
          </CollapsibleContent>
        </Collapsible>
      ) : (
        summaryCards
      )}

      <Card ref={replayRef} className="overflow-hidden">
        <Tabs
          value={route.view}
          onValueChange={(tab) => {
            if (tab === 'energy' || route.view === 'energy') {
              history.replaceState(null, '', tab === 'energy' ? '#ice-energy' : '#ice')
            }
            setRoute((r) => ({ ...r, view: tab }))
          }}
          className="gap-0"
        >
          <div className="border-b border-border bg-muted/25 px-5 py-1.5">
            <TabsList aria-label={t('audit.video.tabsAria')}>
              <TabsTrigger value="hits">{t('audit.video.tabHits')}</TabsTrigger>
              <TabsTrigger value="actions">{t('audit.video.tabActions')}</TabsTrigger>
              <TabsTrigger value="initial">{t('audit.video.tabInitial')}</TabsTrigger>
              {isIce && <TabsTrigger value="energy">{t('audit.common.frameEnergy')}</TabsTrigger>}
            </TabsList>
          </div>

          {route.view !== 'initial' && route.view !== 'energy' && (
            <div className="flex flex-wrap items-center gap-3 px-5 pt-4">
              <div className="w-40">
                <Select value={person} onValueChange={setPerson}>
                  <SelectTrigger size="sm" aria-label={t('audit.video.filterCharAria')}>
                    <SelectValue placeholder={t('audit.common.allChars')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">{t('audit.common.allChars')}</SelectItem>
                    {Object.keys(team.video.characters).map((id) => (
                      <SelectItem key={id} value={id}>
                        {whoName(people, id, t)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {route.view === 'hits' && (
                <label className="flex cursor-pointer items-center gap-2 text-[13px] select-none">
                  <Checkbox
                    aria-label={t('audit.video.outliersLabel')}
                    checked={outliers}
                    onCheckedChange={(v) => setOutliers(Boolean(v))}
                  />
                  {t('audit.video.outliersLabel')}
                </label>
              )}
              <span className="ml-auto text-xs text-muted-foreground" aria-live="polite">
                {route.view === 'hits' ? filteredHits.medianText : countText}
              </span>
            </div>
          )}

          <TabsContent value="hits" className="pb-3">
            <div className="space-y-1.5 px-5 py-3 text-xs text-muted-foreground">
              <p>{t('audit.video.hitsExplain', { fps: team.fps, maxOffset: results.maxOffset })}</p>
              {isIce && (
                <p>
                  {t('audit.video.iceHitsNote')}
                  <a href="#ice-energy" className="ml-1 text-primary hover:underline">
                    {t('audit.video.viewEnergyLink')}
                  </a>
                </p>
              )}
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-[680px]">
                <div className="grid grid-cols-[58px_minmax(160px,2.2fr)_repeat(6,minmax(0,1fr))_14px] gap-2.5 bg-muted px-5 py-2 text-right text-xs font-medium text-muted-foreground">
                  <span className="text-left">{t('audit.common.timer')}</span>
                  <span className="text-left">{t('audit.common.charAndSkill')}</span>
                  <span>{t('audit.video.colVideoCrit')}</span>
                  <span>{t('audit.common.observed')}</span>
                  <span>{t('audit.common.before')}</span>
                  <span>{t('audit.common.after')}</span>
                  <span>{t('audit.common.error')}</span>
                  <span>{t('audit.video.colFrameDelta')}</span>
                  <span />
                </div>
                {filteredHits.rows.length ? (
                  filteredHits.rows.map(({ h, oldHit }, i) => (
                    <ShotDetailRow key={i} hit={h} oldHit={oldHit} fps={team.fps} people={people} />
                  ))
                ) : (
                  <p className="py-10 text-center text-sm text-muted-foreground">{t('audit.video.emptyHits')}</p>
                )}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="actions" className="pb-3">
            <ActionTurnsList
              trace={team.video.trace}
              accept={(a) => !person || a.id === person}
              teamId={team.id}
              people={people}
              showCount={route.view === 'actions'}
              onCountText={setCountText}
            />
          </TabsContent>

          <TabsContent value="initial" className="pb-3">
            <InitialPanelsGrid trace={team.video.trace} source={team} people={people} gear={gear} />
          </TabsContent>

          {isIce && (
            <TabsContent value="energy">
              <VideoEnergySection data={energyData} people={people} initialAdaptive={route.adaptive} />
            </TabsContent>
          )}
        </Tabs>
      </Card>
    </div>
  )

  const extraAuditStages =
    auditData && auditData !== 'loading' && auditData !== 'error' && auditData.rotation ? (
      <>
        <AuditCollapsible
          title={t('audit.video.extraBuildTitle')}
          content={
            <InitialPanelsGrid trace={auditData.rotation} source={auditData.rotation} people={people} gear={gear} />
          }
        />
        <AuditCollapsible
          title={t('audit.video.extraReplayTitle', {
            actions: auditData.rotation.actions.length,
            casts: auditData.rotation.casts.length,
          })}
          content={
            <>
              <p className="text-xs text-muted-foreground">
                {t('audit.video.extraReplayNote', { seed: auditData.seed })}
              </p>
              <ActionTurnsList
                trace={auditData.rotation}
                accept={() => true}
                teamId={team.id}
                people={people}
                showCount={false}
              />
            </>
          }
        />
      </>
    ) : null

  return (
    <div className="min-h-screen flex flex-col">
      <AuditHeader>
        <Button variant="ghost" size="sm" asChild className="text-primary">
          <a href="/recording.html">{t('audit.recordingLink')}</a>
        </Button>
        <Button variant="ghost" size="sm" asChild className="text-primary">
          <a href="/">{t('common.backToCalc')}</a>
        </Button>
      </AuditHeader>

      <main className="mx-auto w-[min(1152px,93%)] flex-1 space-y-4 pb-6">
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <h1 className="text-[22px] font-semibold">{t('audit.videoTitle')}</h1>
          <nav className="ml-auto flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" asChild>
              <a href={`/?video=${encodeURIComponent(team.id)}`}>{t('audit.video.loadInCalc')}</a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a download href={isIce ? '/video-audit.json' : `/video-${encodeURIComponent(team.id)}.txt`}>
                <Download className="size-4" />
                {t(isIce ? 'audit.video.downloadAudit' : 'audit.video.downloadConfig')}
              </a>
            </Button>
            <Button size="sm" asChild>
              <a href={team.url} target="_blank" rel="noreferrer">
                <Play className="size-3.5 fill-current" />
                {t('audit.video.sourceVideo')}
              </a>
            </Button>
          </nav>
        </div>

        {/* Team switcher */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3" aria-label={t('audit.video.teamSwitchAria')}>
          {results.cases.map((c) => {
            const pressed = c.id === team.id
            const teamKey = 'audit.video.team.' + c.id
            const teamLabel = t(teamKey) !== teamKey ? t(teamKey) : c.id
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={pressed}
                onClick={() => {
                  location.hash = c.id
                }}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-between gap-2 rounded-2xl border px-3 py-3 font-semibold transition-all duration-150 sm:flex-row sm:px-4 active:scale-[0.99]',
                  pressed
                    ? 'border-primary bg-[#e7f6f3] text-[#066d66] shadow-2xs'
                    : 'border-border bg-white hover:border-[#84bcb6] hover:bg-muted/30',
                )}
              >
                <span className="text-xs sm:text-sm">{teamLabel}</span>
                <span className="flex pl-2">
                  {Object.keys(c.video.characters).map((id) => (
                    <Avatar key={id} char={people.get(id)} className="-ml-2 !size-7 sm:!size-9 border-2 border-white" />
                  ))}
                </span>
              </button>
            )
          })}
        </div>

        {isIce ? (
          <>
            <HitAuditSection data={auditData} people={people} extraStages={extraAuditStages} />
            <Collapsible open={legacyOpen} onOpenChange={setLegacyOpen} className="pt-2">
              <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 py-1.5 text-[13px] font-medium text-primary hover:underline">
                <ChevronDown className={cn('size-4 transition-transform', legacyOpen && 'rotate-180')} />
                {t('audit.video.legacyExperimentsToggle')}
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2 space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{t('audit.video.legacyExperimentsNote')}</span>
                  <a href="/video-ice.txt" download className="ml-auto whitespace-nowrap text-primary hover:underline">
                    {t('audit.video.downloadFixedAxis')}
                  </a>
                </div>
                {baselineContent}
              </CollapsibleContent>
            </Collapsible>
          </>
        ) : (
          baselineContent
        )}
      </main>

      <footer className="py-5 text-center text-xs text-muted-foreground">
        {t('audit.video.footerNote')}
        <a href="/video-results.json" download className="underline underline-offset-2">
          {t('audit.video.downloadResults')}
        </a>
      </footer>
    </div>
  )
}

function AuditCollapsible({ title, content }) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="pt-1">
      <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 py-1 text-[13px] font-medium text-primary hover:underline">
        <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2">{content}</CollapsibleContent>
    </Collapsible>
  )
}

function VideoRoot() {
  const t = useT()
  const [loaded, setLoaded] = useState({ status: 'loading', results: null, catalog: null })

  useEffect(() => {
    Promise.all([
      fetch('/video-results.json').then((r) => (r.ok ? r.json() : Promise.reject())),
      fetch('/catalog.json').then((r) => (r.ok ? r.json() : Promise.reject())),
    ])
      .then(([results, catalog]) => setLoaded({ status: 'ready', results, catalog }))
      .catch(() => setLoaded({ status: 'error', results: null, catalog: null }))
  }, [])

  if (loaded.status === 'loading') {
    return (
      <div className="mx-auto w-[min(1152px,93%)] py-16 text-center text-sm text-primary">
        {t('audit.video.loading')}
      </div>
    )
  }
  if (loaded.status === 'error') {
    return (
      <div className="mx-auto w-[min(1152px,93%)] py-10">
        <Alert variant="warning">{t('audit.video.loadError')}</Alert>
      </div>
    )
  }
  return <VideoApp results={loaded.results} catalog={loaded.catalog} />
}

createRoot(document.getElementById('root')).render(<VideoRoot />)
