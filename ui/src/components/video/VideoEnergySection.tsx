import React, { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Download } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Alert } from '@/components/ui/alert'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Avatar } from '@/components/common/GenshinMedia'
import { abilityName } from '@shared/combat/ability-names.ts'
import { fmt } from '@shared/format.ts'
import { localizeElement, useT } from '@/lib/i18n'
import '@/lib/locales/audit'

const archon = 'anastasya'
const fixed = (x) => (Number.isFinite(x) ? x.toFixed(2) : '—')
const precise = (x) => (Number.isFinite(x) ? Number(x.toFixed(6)) : '—')
const seconds = (x) => fixed(x) + ' s'
const energyFmt = (x) => (x > 0 ? '+' : '') + fixed(x)
const percent = (x) => (Number.isFinite(x) ? fixed(100 * x) + '%' : '—')
const stamp = (t, f, unconfirmedLabel) =>
  [t == null ? '' : seconds(t), f == null ? '' : 'F' + f].filter(Boolean).join(' · ') || unconfirmedLabel
const inside = (c, t) => t != null && t >= c.from && t < c.to
const startingEnergy = (ledger, c, id) =>
  ledger.events
    .findLast((e) => e.t < c.from && e.recipients.some((r) => r.id === id))
    ?.recipients.find((r) => r.id === id).post ?? ledger.opening[id]

function VideoEnergyCollapsible({ title, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="pt-1.5">
      <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 py-1 text-xs font-medium text-primary hover:underline">
        <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-1.5 space-y-1.5 text-xs">{children}</CollapsibleContent>
    </Collapsible>
  )
}

function VideoEnergyReceipt({ e, r, who }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const particle = e.type === 'particle'
  const kind = particle
    ? t('audit.energy.particleKind', { elem: localizeElement(e.element), count: e.count })
    : e.type === 'drain'
      ? t('audit.energy.drain')
      : t('audit.energy.flat')
  const crit = (e.critHits ?? []).map((h) => abilityName(e.sourceId, h.ability, h.tag))
  const more = crit.length ? t('audit.energy.sameFrameCrit', { hits: crit.join(t('audit.common.listSep')) }) : ''
  const recipient = e.activeId ? who(e.activeId) : '—'

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        'border-t border-border',
        e.favonius && 'bg-[var(--info-soft)] shadow-[inset_3px_0_var(--primary)]',
      )}
    >
      <CollapsibleTrigger className="grid w-full cursor-pointer grid-cols-[1fr_1.3fr_.7fr_12px] md:grid-cols-[.8fr_1.8fr_.8fr_1.2fr_1.2fr_.8fr_14px] items-center gap-2 px-3 py-2.5 text-right text-xs transition-colors hover:bg-primary/5">
        <span className="text-left">
          {seconds(e.t)}
          <small className="block text-[11px] text-muted-foreground">F{e.frame}</small>
        </span>
        <span className="text-left">
          {e.label}
          <small className="block text-[11px] text-muted-foreground">{kind}</small>
        </span>
        <span className="hidden md:block">
          {particle ? (
            <>
              {seconds(e.producedT)}
              <small className="block text-[11px] text-muted-foreground">F{e.produced}</small>
            </>
          ) : (
            '—'
          )}
        </span>
        <span className="hidden md:block">
          {recipient}
          {particle && (
            <small className="block text-[11px] text-muted-foreground">
              {t(r.active ? 'audit.energy.onField' : 'audit.energy.offField')} · {percent(r.er)}
            </small>
          )}
        </span>
        <span className="hidden md:block">
          {fixed(r.pre)} → {fixed(r.post)}
        </span>
        <span>
          <b className={r.delta < 0 ? 'text-[var(--warning)]' : 'text-primary'}>{energyFmt(r.delta)}</b>
          {r.overflow > 0 && (
            <small className="block text-[11px] text-muted-foreground">
              {t('audit.energy.overflow', { amount: fixed(r.overflow) })}
            </small>
          )}
        </span>
        <ChevronRight className={cn('size-3 text-muted-foreground transition-transform', open && 'rotate-90')} />
      </CollapsibleTrigger>
      <CollapsibleContent className="px-3 pb-3 pt-1 text-xs leading-relaxed text-muted-foreground">
        <div>
          {more}
          {particle ? t('audit.energy.flightFrames', { frames: e.frame - e.produced }) : t('audit.energy.directSettle')}{' '}
          · {e.key}
        </div>
        {e.recipients.map((x, i) => (
          <div key={i}>
            {who(x.id)}
            {x.active != null &&
              `（${t(x.active ? 'audit.energy.onField' : 'audit.energy.offField')} · ${percent(x.er)}）`}
            　{precise(x.pre)} → {precise(x.post)}　
            {t('audit.energy.receiptDetail', {
              amount: precise(x.amount),
              delta: precise(x.delta),
              overflow: precise(x.overflow),
            })}
          </div>
        ))}
      </CollapsibleContent>
    </Collapsible>
  )
}

type EnergyView = { cycle: number; run: string; person: string }

export function VideoEnergySection({
  data,
  people,
  initialAdaptive = false,
  initialView,
}: {
  data: any
  people: Map<string, any>
  initialAdaptive?: boolean
  initialView?: Partial<EnergyView>
}) {
  const t = useT()
  const [state, setState] = useState<EnergyView>({ cycle: 5, run: 'baseline', person: archon, ...initialView })
  const unconfirmed = t('audit.common.unconfirmed')
  const fmtStamp = (time, frame) => stamp(time, frame, unconfirmed)

  useEffect(() => {
    if (initialAdaptive && data?.policy && data.runs) {
      const fixedRun = data.runs.find((r) => r.id === 'fixed')
      const missedCycle = fixedRun?.windows.find((w) => !w.cast)?.cycle ?? 1
      setState((s) => ({ ...s, run: 'adaptive', cycle: missedCycle }))
    }
  }, [initialAdaptive, data])

  if (data === 'loading') {
    return <p className="p-5 text-xs text-muted-foreground">{t('audit.energy.loading')}</p>
  }
  if (!data || data === 'error') {
    return (
      <div className="p-5">
        <Alert variant="warning">{t('audit.energy.error')}</Alert>
      </div>
    )
  }

  const run = data.runs.find((r) => r.id === state.run) ?? data.runs[0]
  const c = data.cycles.find((x) => x.cycle === state.cycle) ?? data.cycles[0]
  const who = (id) => people.get(id)?.name ?? id ?? t('audit.common.unknown')
  const { ledger } = run

  const groups = [
    [t('audit.energy.group.fav'), 'baseline', 'paired', 'danica'],
    [t('audit.energy.group.engine'), 'current', 'revised', 'entry'],
    [t('audit.energy.group.film'), 'film', 'travel', 'travelFilm'],
  ]
  if (data.policy) groups.push([t('audit.energy.group.adaptive'), 'adaptive', 'fixed'])
  const activeGroup = groups.find((g) => g.includes(run.id)) ?? groups[0]
  const { revised } = data.experiments
  const isAdaptive = run.id === 'adaptive' || run.id === 'fixed'
  const distribution = isAdaptive ? data.policy.adaptive : revised

  // Decision list for recovery
  const recoveryRows = (run.recovery ?? []).filter((e) => inside(c, e.frame / 60))

  // Evidence data
  const allEvents = [...run.ledger.events, ...run.ledger.inFlight]
  const particles = allEvents.filter((e) => e.type === 'particle' && inside(c, e.producedT))
  const procs = particles.filter((e) => e.favonius)
  const skills = data.skills.filter((s) => s.cycle === c.cycle)
  const favRows = data.favonius.filter((f) => f.cycle === c.cycle)
  const favIds = [...new Set([...favRows.map((f) => f.id), ...procs.map((e) => e.sourceId)])]
  const inference = (f) =>
    f.proc == null ? unconfirmed : t(f.proc ? 'audit.energy.procLikely' : 'audit.energy.procUnlikely')
  const pickup = (e) => (e.activeId ? fmtStamp(e.t, e.frame) + ' · ' + who(e.activeId) : t('audit.energy.inFlight'))

  const tFn = (frame) => (frame - run.ledger.startFrame) / data.simulationFps
  const onFieldHits = run.attempts.filter((a) => a.id === a.active && inside(c, tFn(a.frame)))
  const attemptFrames = new Map()
  for (const hit of onFieldHits) {
    const k = hit.id + '/' + hit.frame
    if (!attemptFrames.has(k)) attemptFrames.set(k, [])
    attemptFrames.get(k).push(hit)
  }

  // Receipts
  const receiptRows = ledger.events
    .filter((e) => inside(c, e.t))
    .flatMap((e) => e.recipients.filter((r) => r.id === state.person).map((r) => ({ e, r })))
  const opening = startingEnergy(ledger, c, state.person)
  const closing = receiptRows.at(-1)?.r.post ?? opening
  const queries = ledger.decisions.filter((q) => inside(c, q.t) && q.id === state.person)
  const swaps = ledger.swaps.filter((s) => inside(c, s.t))
  const late = allEvents.filter((e) => inside(c, e.producedT) && e.t >= c.to)
  const qResult = (q) =>
    q.cast
      ? t('audit.energy.qCast')
      : q.ready
        ? t('audit.energy.qReady')
        : [
            q.deficit ? t('audit.energy.qDeficit', { n: fixed(q.deficit) }) : '',
            q.cdFrames ? t('audit.energy.qCdLeft', { n: q.cdFrames }) : '',
          ]
            .filter(Boolean)
            .join(' · ') || t('audit.energy.qUnavailable')

  return (
    <div id="ice-energy" className="p-4 sm:p-5 text-[13px] space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" aria-label={t('audit.energy.cycleAria')}>
          {data.cycles.map((x) => {
            const pressed = x.cycle === c.cycle
            return (
              <Button
                key={x.cycle}
                variant={pressed ? 'secondary' : 'outline'}
                size="sm"
                aria-pressed={pressed}
                onClick={() => setState((s) => ({ ...s, cycle: x.cycle }))}
                className={cn(pressed && 'border-primary bg-[var(--info-soft)] text-primary')}
              >
                {t('audit.energy.cycleN', { n: x.cycle })}
              </Button>
            )
          })}
        </div>
        <Button variant="outline" size="xs" asChild className="ml-auto text-xs">
          <a href={run.id === 'adaptive' ? '/video-policy.json' : '/video-energy.json'} download>
            <Download className="size-3.5" />
            {t('audit.energy.downloadJson')}
          </a>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {groups.map((g) => {
          const pressed = g === activeGroup
          return (
            <Button
              key={g[1]}
              variant={pressed ? 'secondary' : 'outline'}
              size="sm"
              aria-pressed={pressed}
              onClick={() => setState((s) => ({ ...s, run: g[1] }))}
              className={cn(pressed && 'border-primary bg-[var(--info-soft)] text-primary')}
            >
              {g[0]}
            </Button>
          )
        })}
        <span className="ml-auto text-xs text-muted-foreground">
          {t('audit.energy.axisDist', {
            axis: t(isAdaptive ? 'audit.ice.rowAdaptive' : 'audit.ice.rowFixed'),
            six: distribution.counts[6] ?? 0,
            total: isAdaptive ? data.policy.count : revised.count,
          })}
        </span>
      </div>

      {/* Runs selector cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3" aria-label={t('audit.energy.runSwitchAria')}>
        {activeGroup.slice(1).map((id) => {
          const r = data.runs.find((x) => x.id === id)
          if (!r) return null
          const w = r.windows.find((x) => x.cycle === c.cycle)
          const need = w?.need ?? r.ledger.decisions.find((d) => d.id === archon)?.need
          const gap = need - w?.value
          const note = w?.cast
            ? t('audit.energy.castDone')
            : gap > 1e-6
              ? t('audit.energy.qDeficit', { n: fixed(gap) })
              : t('audit.energy.castMissed')
          const count = r.windows.filter((x) => x.cast).length
          const pressed = r.id === run.id
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={pressed}
              onClick={() => setState((s) => ({ ...s, run: r.id }))}
              className={cn(
                'cursor-pointer rounded-xl border p-3.5 text-left transition-all duration-150 active:scale-[0.99]',
                pressed
                  ? 'border-primary bg-[var(--info-soft)] text-primary shadow-2xs'
                  : 'border-border bg-white hover:border-primary/40 hover:bg-muted/40',
              )}
            >
              <div className="flex items-baseline gap-1.5">
                <span className="font-medium">{r.title}</span>
                <small className="ml-auto text-xs text-muted-foreground">
                  {t('audit.energy.totalQ', { n: count })}
                </small>
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <b className="text-[22px] leading-tight">{fixed(w?.value)}</b>
                <span className="text-muted-foreground">/ {need ?? '—'}</span>
                <strong className={cn('ml-auto', w?.cast ? 'text-primary' : 'text-[var(--warning)]')}>{note}</strong>
              </div>
              <span className="my-2 block h-1.5 overflow-hidden rounded-full bg-muted">
                <i
                  className={cn('block h-full rounded-full', w?.cast ? 'bg-primary' : 'bg-[var(--warning)]')}
                  style={{ width: `${need && w ? Math.min((w.value / need) * 100, 100) : 0}%` }}
                />
              </span>
              <small className="block text-xs text-muted-foreground">
                {t('audit.energy.cycleStartCheck', {
                  val: fixed(startingEnergy(r.ledger, c, archon)),
                  check: w
                    ? t('audit.energy.checkedAt', { stamp: fmtStamp((w.frame - r.ledger.startFrame) / 60, w.frame) })
                    : t('audit.energy.noCheckRecord'),
                })}
              </small>
            </button>
          )
        })}
      </div>

      <p className="text-xs text-muted-foreground" aria-live="polite">
        {t('audit.energy.summaryPrefix', { cycle: c.cycle })}
        <b className="text-foreground">{t('audit.energy.summaryRun', { title: run.title, dps: fmt(run.dps) })}</b>　
        {run.note}
      </p>

      {ledger.warnings.map((w, i) => (
        <p key={i} className="text-xs font-semibold text-[var(--warning)]">
          {w}
        </p>
      ))}

      {run.recovery && (
        <VideoEnergyCollapsible
          title={t('audit.energy.recoveryTitle', { cycle: c.cycle, n: recoveryRows.length })}
          defaultOpen
        >
          {recoveryRows.length ? (
            recoveryRows.map((e, i) => (
              <p key={i}>
                {t('audit.energy.recoveryRow', {
                  stamp: fmtStamp(e.frame / 60, e.frame),
                  who: who(run.ledger.team[e.index].id),
                  kind: t('audit.energy.recovery.' + e.kind),
                  energy: fixed(e.energy),
                  max: e.max,
                  incoming: fixed(e.incoming),
                })}
              </p>
            ))
          ) : (
            <p>{t('audit.energy.recoveryEmpty')}</p>
          )}
        </VideoEnergyCollapsible>
      )}

      {/* Evidence Box */}
      <div className="rounded-xl bg-muted/85 p-4 space-y-2.5 text-xs">
        <div className="grid grid-cols-3 gap-3 pb-2.5 border-b border-border md:grid-cols-[160px_repeat(3,1fr)]">
          <b className="col-span-3 md:col-span-1 text-sm">{t('audit.energy.videoArchon')}</b>
          <div>
            <small className="block text-muted-foreground">{t('audit.energy.holdEHit')}</small>
            {fmtStamp(c.skill, c.skillFrame)}
          </div>
          <div>
            <small className="block text-muted-foreground">{t('audit.energy.qSlotFlash')}</small>
            {fmtStamp(null, c.flashFrame)} → {fmtStamp(null, c.readyFrame)}
          </div>
          <div>
            <small className="block text-muted-foreground">{t('audit.energy.qHit')}</small>
            {fmtStamp(c.burst, c.burstFrame)}
          </div>
        </div>

        {favIds.map((id) => {
          const seen = favRows.filter((f) => f.id === id)
          const sim = procs.filter((e) => e.sourceId === id)
          return (
            <div key={id} className="grid grid-cols-1 gap-2 border-b border-border pb-2.5 md:grid-cols-[160px_1fr_1fr]">
              <b>{t('audit.energy.whoFav', { who: who(id) })}</b>
              <div>
                <small className="block text-muted-foreground">{t('audit.energy.video')}</small>
                {seen.length
                  ? seen.map((f, i) => (
                      <p key={i}>
                        <b>{inference(f)}</b> · {f.label}
                        {(f.clock != null || f.frame != null) && ` · ${fmtStamp(f.clock, f.frame)}`}
                      </p>
                    ))
                  : t('audit.energy.unmarked')}
              </div>
              <div>
                <small className="block text-muted-foreground">{t('audit.common.sim')}</small>
                {sim.length
                  ? sim.map((e, i) => (
                      <p key={i}>
                        {t('audit.energy.simSpawnPickup', {
                          stamp: fmtStamp(e.producedT, e.produced),
                          count: e.count,
                          pickup: pickup(e),
                        })}
                      </p>
                    ))
                  : t('audit.energy.notTriggeredThisCycle')}
              </div>
            </div>
          )
        })}

        <div className="space-y-1.5">
          <div className="hidden md:grid grid-cols-[1fr_1fr_1.3fr_1.4fr] gap-3 text-muted-foreground">
            <span>{t('audit.energy.skillParticles')}</span>
            <span>{t('audit.energy.videoHit')}</span>
            <span>{t('audit.energy.simSpawn')}</span>
            <span>{t('audit.energy.simPickup')}</span>
          </div>
          {skills.map((s, i) => {
            const batches = particles.filter((e) => !e.favonius && e.sourceId === s.id && e.kind === 'skill')
            return (
              <div
                key={i}
                className="grid grid-cols-1 gap-2 border-t border-border/60 pt-1.5 md:grid-cols-[1fr_1fr_1.3fr_1.4fr]"
              >
                <b>
                  {who(s.id)} · {abilityName(s.id, s.ability, s.tag)}
                </b>
                <div>
                  <small className="md:hidden block text-muted-foreground">{t('audit.energy.videoHit')}</small>
                  {fmtStamp(s.clock, s.frame)}
                </div>
                <div>
                  <small className="md:hidden block text-muted-foreground">{t('audit.energy.simSpawn')}</small>
                  {batches.length
                    ? batches.map((e, j) => (
                        <div key={j}>
                          {fmtStamp(e.producedT, e.produced)} ·{' '}
                          {e.element ? localizeElement(e.element) : t('audit.common.noElement')} × {e.count}
                        </div>
                      ))
                    : t('audit.energy.noMatchingSpawn')}
                </div>
                <div>
                  <small className="md:hidden block text-muted-foreground">{t('audit.energy.simPickup')}</small>
                  {batches.length ? batches.map((e, j) => <div key={j}>{pickup(e)}</div>) : '—'}
                </div>
              </div>
            )
          })}
        </div>

        <p className="text-muted-foreground pt-1">{t('audit.energy.fpsNote')}</p>

        <VideoEnergyCollapsible title={t('audit.energy.supportFavTitle', { n: onFieldHits.length })}>
          <p>
            {t('audit.energy.supportFavVideo', {
              alyosha: who('alyosha'),
              af: data.supportCasts.alyosha[c.cycle - 1],
              danica: who('danica'),
              df: data.supportCasts.danica[c.cycle - 1],
            })}
          </p>
          <p className="text-muted-foreground">{t('audit.energy.supportFavNote')}</p>
          <div className="divide-y divide-border">
            <div className="hidden md:grid grid-cols-[1fr_.7fr_2.5fr_.9fr] gap-2 py-1 text-muted-foreground">
              <span>{t('audit.energy.colSimHit')}</span>
              <span>{t('audit.common.char')}</span>
              <span>{t('audit.energy.colSkillDmgCrit')}</span>
              <span>{t('audit.energy.colFavVerdict')}</span>
            </div>
            {[...attemptFrames.values()].map((group, idx) => {
              const [h] = group
              const outcome =
                h.procFrame != null
                  ? t('audit.energy.favTriggered')
                  : h.icd
                    ? t('audit.energy.qCdLeft', { n: h.icd })
                    : t('audit.energy.favNotTriggered')
              return (
                <div key={idx} className="grid grid-cols-1 gap-1.5 py-1.5 md:grid-cols-[1fr_.7fr_2.5fr_.9fr]">
                  <span>{fmtStamp(tFn(h.frame), h.frame)}</span>
                  <span>{who(h.id)}</span>
                  <span>
                    {group.map((a, j) => (
                      <div key={j}>
                        {abilityName(a.id, a.ability, a.tag)} · {fmt(a.damage)} ·{' '}
                        {a.crit == null
                          ? t('audit.energy.critUnknown')
                          : t(a.crit ? 'audit.common.crit' : 'audit.common.nonCrit')}
                      </div>
                    ))}
                  </span>
                  <b>{outcome}</b>
                </div>
              )
            })}
          </div>
        </VideoEnergyCollapsible>

        {c.notes?.length > 0 && (
          <VideoEnergyCollapsible title={t('audit.energy.observationsTitle', { n: c.notes.length })}>
            {c.notes.map((note, i) => (
              <p key={i}>{note}</p>
            ))}
          </VideoEnergyCollapsible>
        )}
      </div>

      {/* Receipts */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <b>{t('audit.energy.simDetails')}</b>
          <div className="flex flex-wrap gap-1.5" aria-label={t('audit.energy.charEnergyAria')}>
            {ledger.team.map((m) => {
              const pressed = m.id === state.person
              return (
                <Button
                  key={m.id}
                  variant={pressed ? 'secondary' : 'outline'}
                  size="xs"
                  aria-pressed={pressed}
                  onClick={() => setState((s) => ({ ...s, person: m.id }))}
                  className={cn(pressed && 'border-primary bg-[var(--info-soft)] text-primary')}
                >
                  <Avatar char={people.get(m.id)} className="!size-6" />
                  {who(m.id)}
                </Button>
              )
            })}
          </div>
          <span className="ml-auto text-xs">
            {t('audit.energy.cycleEnergyRange', { open: fixed(opening), close: fixed(closing) })}
          </span>
        </div>

        <div className="text-xs text-muted-foreground space-y-1">
          <p>{t('audit.energy.receiptNote', { from: seconds(c.from), to: seconds(c.to) })}</p>
          <VideoEnergyCollapsible
            title={t('audit.energy.checksAndSwapsTitle', {
              who: who(state.person),
              qCount: queries.length,
              swapCount: swaps.length,
            })}
          >
            {[...swaps, ...queries]
              .sort((a, b) => a.frame - b.frame)
              .map((q, i) => (
                <p key={i}>
                  {fmtStamp(q.t, q.frame)}　
                  {q.cast == null
                    ? t('audit.energy.whoOnField', { who: who(q.id) })
                    : `${precise(q.value)} / ${q.need} · ${qResult(q)}`}
                </p>
              ))}
          </VideoEnergyCollapsible>
        </div>

        <div className="rounded-xl border border-border bg-white overflow-hidden">
          <div className="hidden md:grid grid-cols-[.8fr_1.8fr_.8fr_1.2fr_1.2fr_.8fr_14px] gap-2 bg-muted px-3 py-2 text-right text-xs font-medium text-muted-foreground">
            <span className="text-left">{t('audit.energy.colPickupSettle')}</span>
            <span className="text-left">{t('audit.energy.colSource')}</span>
            <span>{t('audit.energy.colSpawn')}</span>
            <span>{t('audit.energy.colOnFieldPickup')}</span>
            <span>{t('audit.energy.colPrePost')}</span>
            <span>{t('audit.energy.colGained')}</span>
            <span />
          </div>
          {receiptRows.length ? (
            receiptRows.map(({ e, r }, i) => <VideoEnergyReceipt key={i} e={e} r={r} who={who} />)
          ) : (
            <p className="py-8 text-center text-xs text-muted-foreground">{t('audit.energy.noEnergyThisCycle')}</p>
          )}
        </div>

        {late.map((e, i) => (
          <p key={i} className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
            {t('audit.energy.lateNote', {
              stamp: fmtStamp(e.producedT, e.produced),
              label: e.label,
              count: e.count,
              arrival: fmtStamp(e.t, e.frame),
            })}
          </p>
        ))}
      </div>
    </div>
  )
}
