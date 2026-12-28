import React, { useMemo, useState } from 'react'
import { ChevronDown, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { nth } from '@/components/common/Motion'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { dec } from '@shared/format.ts'
import { elementNames } from '@shared/labels.ts'
import { productionGroups } from '@shared/combat/energy-tracks.ts'
import { getLocale, localizeElement, translate, useT } from '@/lib/i18n'
import '@/lib/locales/analysis'

const seconds = (f) => (f / 60).toFixed(2) + 's'
const amount = (v) => Number(v.toFixed(2))
const numberFmt = (n) => (Number.isFinite(n) ? String(+n.toFixed(2)) : '—')
const changeFmt = (n) => (Math.abs(n) < 1e-8 ? '0' : n > 0 ? '+' + numberFmt(n) : numberFmt(n))
const overflows = (r) => r.overflow > 1e-8
const sumKey = (rows, key) => rows.reduce((v, row) => v + (row[key] ?? 0), 0)
const isParticle = (e) => e.type === 'particle'
const isPending = (e) => isParticle(e) && !e.recipients.length

const sourceKeys = ['skill', 'team', 'equipment', 'enemy', 'normal', 'other'] as const
const sourceKind = (kind) =>
  kind === 'set' || kind === 'weapon' ? 'equipment' : (sourceKeys as readonly string[]).includes(kind) ? kind : 'other'

function batches(events) {
  const rows = []
  for (const e of events) {
    const last = rows.at(-1)
    if (
      e.type === 'direct' &&
      last?.type === 'direct' &&
      last.frame === e.frame &&
      last.key === e.key &&
      last.source === e.source &&
      last.label === e.label &&
      !last.recipients.some((a) => e.recipients.some((b) => a.index === b.index))
    ) {
      last.recipients.push(...e.recipients)
    } else {
      rows.push({ ...e, recipients: [...e.recipients] })
    }
  }
  return rows
}

function JumpStampButton({ frame, label, total, onJump, badge = '' }) {
  const t = useT()
  if (!Number.isInteger(frame) || frame < 0 || frame >= total) return null
  return (
    <button
      type="button"
      title={t('energy.jumpTitle', { label, frame })}
      aria-label={t('energy.jumpAria', { label, time: seconds(frame), frame })}
      onClick={() => onJump(frame)}
      className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs text-primary transition-colors hover:bg-[var(--info-soft)] hover:underline"
    >
      {badge && <span className="text-[0.6875rem] text-muted-foreground">{badge}</span>}
      {seconds(frame)}
    </button>
  )
}

function EnergyLogEntry({ entry: e, chars, total, onJump }) {
  const t = useT()
  const locale = getLocale()
  const [open, setOpen] = useState(false)
  const pending = isPending(e)
  const particle = isParticle(e)
  const isElement = Object.hasOwn(elementNames, e.element)
  const tag = particle
    ? t('energy.particleTag', {
        elem: isElement ? localizeElement(e.element, locale) : t('analysis.noElement'),
        count: numberFmt(e.count),
      })
    : (e.resource ?? (e.type === 'drain' ? t('energy.drain') : t('energy.direct')))

  const rows = e.recipients
  const target =
    rows.length === 1
      ? chars[rows[0].index]?.name
      : rows.length === chars.length
        ? t('timeline.scope.fullTeam')
        : t('energy.peopleCount', { count: rows.length })
  const actual = sumKey(rows, 'delta')
  const lost = sumKey(rows.filter(overflows), 'overflow')

  const notes = []
  if (particle) {
    notes.push(
      e.produced != null ? t('energy.note.producedAt', { frame: e.produced }) : t('energy.note.producedUnknown'),
    )
    if (pending) {
      notes.push(t('energy.note.pending', { time: seconds(e.frame) }))
    } else {
      notes.push(t('energy.note.caughtAt', { frame: e.frame }))
      if (e.produced != null) notes.push(t('energy.note.gap', { frames: e.frame - e.produced }))
      if (e.active != null) notes.push(t('energy.note.onField', { name: chars[e.active].name }))
    }
  } else {
    notes.push(t('energy.note.directAt', { resource: e.resource ?? t('timeline.q.resource.default'), frame: e.frame }))
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        'grid grid-cols-[4.625rem_minmax(0,1fr)] md:grid-cols-[9.125rem_minmax(0,1fr)] items-center gap-x-2 border-b border-border/70 px-2 transition-colors',
        open ? 'bg-accent/45' : 'hover:bg-accent/35',
      )}
    >
      <div className="flex flex-wrap items-center gap-0.5 py-2">
        {particle && e.produced !== e.frame ? (
          <>
            <JumpStampButton
              frame={e.produced}
              label={t('energy.label.produced')}
              badge={locale === 'zh-CN' ? '产' : 'P'}
              total={total}
              onJump={onJump}
            />
            {pending ? (
              <small className="ml-1 text-xs text-[var(--warning)]">{t('energy.uncaught')}</small>
            ) : (
              <JumpStampButton
                frame={e.frame}
                label={t('energy.label.caught')}
                badge={locale === 'zh-CN' ? '接' : 'C'}
                total={total}
                onJump={onJump}
              />
            )}
          </>
        ) : (
          <JumpStampButton
            frame={e.frame}
            label={particle ? t('energy.label.both') : t('energy.label.settle')}
            total={total}
            onJump={onJump}
          />
        )}
      </div>

      <CollapsibleTrigger className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto_0.875rem] md:grid-cols-[minmax(0,1fr)_minmax(5.875rem,.55fr)_4.875rem_4.125rem_0.875rem] items-center gap-2.5 py-2.5 text-right text-[0.8125rem] text-foreground">
        <span className="text-left">
          <span className="font-medium">{e.label}</span>
          <small
            className={cn(isElement && e.element, 'mt-0.5 block text-xs text-[var(--tone,var(--muted-foreground))]')}
          >
            {tag}
          </small>
        </span>
        <span className="hidden md:block text-left">
          {pending ? t('energy.simEnd') : target}
          {particle && e.active != null && (
            <small className="mt-0.5 block text-xs text-muted-foreground">
              {rows.length === 1
                ? e.active === rows[0].index
                  ? t('energy.onField')
                  : t('energy.offField')
                : t('energy.note.onField', { name: chars[e.active].name })}
            </small>
          )}
        </span>
        <strong className={actual < 0 ? 'text-[var(--warning)]' : 'text-primary font-semibold'}>
          {pending ? '—' : changeFmt(actual)}
        </strong>
        <span className={cn('hidden md:inline', lost > 0 ? 'text-[var(--warning)]' : 'text-muted-foreground')}>
          {pending || !lost ? '—' : numberFmt(lost)}
        </span>
        <ChevronDown
          className={cn(
            'size-3.5 justify-self-center text-muted-foreground transition-transform duration-150',
            open && 'rotate-180',
          )}
        />
      </CollapsibleTrigger>

      <CollapsibleContent className="col-span-full mb-2.5 rounded-lg border border-border/70 bg-card px-3 py-2.5 text-left text-xs">
        <div className="pb-1.5 text-muted-foreground">{notes.join(' · ')}</div>
        {!pending && (
          <>
            <div className="hidden md:grid grid-cols-[minmax(6.5rem,1fr)_.7fr_minmax(9.6875rem,1.25fr)_.7fr_.65fr_.6fr] gap-2.5 py-1.5 text-right text-muted-foreground">
              <span className="text-left">{t('energy.col.char')}</span>
              <span>{t('energy.col.er')}</span>
              <span>{t('energy.col.beforeAfter')}</span>
              <span>{t('energy.col.beforeCap')}</span>
              <span>{t('energy.col.delta')}</span>
              <span>{t('energy.col.overflow')}</span>
            </div>
            {rows.map((r, idx) => (
              <div
                key={idx}
                className="grid grid-cols-3 gap-2 border-t border-border/70 py-2 text-right md:grid-cols-[minmax(6.5rem,1fr)_.7fr_minmax(9.6875rem,1.25fr)_.7fr_.65fr_.6fr] md:items-center"
              >
                <strong className="col-span-2 text-left md:col-span-1">
                  {chars[r.index]?.name}
                  {typeof r.active === 'boolean' && (
                    <small
                      className={cn(
                        'ml-1.5 inline-block text-[0.6875rem] font-normal',
                        r.active ? 'font-semibold text-primary' : 'text-muted-foreground',
                      )}
                    >
                      {r.active ? t('energy.onField') : t('energy.offField')}
                    </small>
                  )}
                </strong>
                {!e.resource && r.max === 0 ? (
                  <span className="col-span-full md:col-span-5 text-left md:text-right text-muted-foreground">
                    {t('timeline.recovery.noEnergy')}
                  </span>
                ) : (
                  <>
                    <span>{r.er == null ? '—' : numberFmt(r.er * 100) + '%'}</span>
                    <span className="col-span-3 md:col-span-1">
                      {numberFmt(r.pre)} → {numberFmt(r.post)} / {numberFmt(r.max)}
                    </span>
                    <span>{changeFmt(r.amount)}</span>
                    <span className={r.delta < 0 ? 'text-[var(--warning)]' : 'text-primary font-semibold'}>
                      {changeFmt(r.delta)}
                    </span>
                    <span className={overflows(r) ? 'text-[var(--warning)]' : ''}>{numberFmt(r.overflow)}</span>
                  </>
                )}
              </div>
            ))}
          </>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function EnergyLogView({ events, chars, totalFrames, onJump }) {
  const t = useT()
  const [kind, setKind] = useState('')
  const [actor, setActor] = useState('')
  const [type, setType] = useState('')
  const [onlyOverflow, setOnlyOverflow] = useState(false)
  const [limit, setLimit] = useState(24)

  const rows = useMemo(() => batches(events ?? []), [events])
  const typesMap = useMemo(() => {
    const map: Record<string, string> = {
      particle: t('energy.particle'),
      direct: t('energy.direct'),
      drain: t('energy.drain'),
    }
    for (const e of rows) if (e.resource) map[e.resource] = e.resource
    return map
  }, [rows, t])

  const filtered = useMemo(() => {
    const out = []
    for (const row of rows) {
      if (kind && sourceKind(row.kind) !== kind) continue
      if (type && (row.resource ?? row.type) !== type) continue
      const recipients = actor === '' ? row.recipients : row.recipients.filter((r) => r.index === Number(actor))
      if (actor !== '' && !recipients.length) continue
      if (onlyOverflow && !recipients.some(overflows)) continue
      out.push({ ...row, recipients })
    }
    return out
  }, [rows, kind, actor, type, onlyOverflow])

  if (!events?.length) {
    return <div className="py-2 text-xs text-muted-foreground">{t('energy.empty')}</div>
  }

  const missed = filtered.filter(isPending).length
  const scope = actor === '' ? t('energy.scope.all') : t('energy.scope.one', { name: chars[Number(actor)].name })

  function reset() {
    setKind('')
    setActor('')
    setType('')
    setOnlyOverflow(false)
    setLimit(24)
  }

  return (
    <div className="space-y-3 text-[0.8125rem]">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-[repeat(3,minmax(0,11.5625rem))_auto_auto] items-end">
        <div className="space-y-1">
          <Label>{t('energy.filter.source')}</Label>
          <Select
            value={kind}
            onValueChange={(v) => {
              setKind(v)
              setLimit(24)
            }}
          >
            <SelectTrigger size="sm" aria-label={t('energy.filter.source')}>
              <SelectValue placeholder={t('energy.filter.allSources')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('energy.filter.allSources')}</SelectItem>
              {sourceKeys.map((v) => (
                <SelectItem key={v} value={v}>
                  {t(`energy.source.${v}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label>{t('energy.filter.actor')}</Label>
          <Select
            value={actor}
            onValueChange={(v) => {
              setActor(v)
              setLimit(24)
            }}
          >
            <SelectTrigger size="sm" aria-label={t('energy.filter.actor')}>
              <SelectValue placeholder={t('analysis.allChars')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('analysis.allChars')}</SelectItem>
              {chars.map((c, i) => (
                <SelectItem key={i} value={String(i)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label>{t('energy.filter.type')}</Label>
          <Select
            value={type}
            onValueChange={(v) => {
              setType(v)
              setLimit(24)
            }}
          >
            <SelectTrigger size="sm" aria-label={t('energy.filter.type')}>
              <SelectValue placeholder={t('energy.filter.allTypes')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('energy.filter.allTypes')}</SelectItem>
              {Object.entries(typesMap).map(([v, label]) => (
                <SelectItem key={v} value={v}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <label className="flex h-8 cursor-pointer items-center gap-2 text-xs text-foreground/85 select-none">
          <Checkbox
            aria-label={t('energy.filter.onlyOverflow')}
            checked={onlyOverflow}
            onCheckedChange={(v) => {
              setOnlyOverflow(Boolean(v))
              setLimit(24)
            }}
          />
          {t('energy.filter.onlyOverflow')}
        </label>

        <Button variant="ghost" size="sm" onClick={reset} className="justify-self-start text-primary">
          <RotateCcw className="size-3.5" />
          {t('analysis.reset')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-live="polite">
        <b className="text-[0.8125rem] text-primary">
          {filtered.length ? t('energy.count', { count: filtered.length }) : t('energy.noMatch')}
        </b>
        {missed > 0 && <span className="text-[var(--warning)]">{t('energy.missedCount', { count: missed })}</span>}
        {filtered.length > 0 && <span>{t('energy.countHint', { scope })}</span>}
      </div>

      {filtered.length > 0 && (
        <div className="mo-cascade rounded-xl border border-border bg-card overflow-hidden">
          <div className="hidden md:grid grid-cols-[9.125rem_minmax(0,1fr)_minmax(5.875rem,.55fr)_4.875rem_4.125rem_0.875rem] gap-2.5 bg-muted px-3 py-2 text-right text-xs font-medium text-muted-foreground">
            <span className="text-left">{t('energy.col.time')}</span>
            <span className="text-left">{t('energy.col.source')}</span>
            <span className="text-left">{t('energy.filter.actor')}</span>
            <span>{t('energy.col.delta')}</span>
            <span>{t('energy.col.overflow')}</span>
            <span />
          </div>
          {filtered.slice(0, limit).map((e, i) => (
            <EnergyLogEntry
              key={`${e.frame}-${e.key}-${i}`}
              entry={e}
              chars={chars}
              total={totalFrames}
              onJump={onJump}
            />
          ))}
        </div>
      )}

      {filtered.length > limit && (
        <Button variant="outline" className="w-full text-primary" onClick={() => setLimit((n) => n + 24)}>
          {t('energy.more', { count: filtered.length - limit })}
        </Button>
      )}
    </div>
  )
}

const resourceName = (id) => {
  const locale = getLocale()
  if (id === 'mavuika') return translate(locale, 'timeline.q.resource.mavuika')
  if (id === 'skirk') return translate(locale, 'timeline.q.resource.skirk')
  return translate(locale, 'timeline.q.resource.default')
}
const qLabel = (mode) => translate(getLocale(), `timeline.q.${mode}`)
const independentQ = (mode) => mode === 'symphony' || mode === 'apex'
const cdOf = (q) => Math.max(0, q.until - q.frame)
const shortfall = (q) =>
  q.value < q.need
    ? translate(getLocale(), 'timeline.q.shortfall', { amount: Math.ceil((q.need - q.value) * 100) / 100 })
    : ''
const reasonOf = (q) => {
  const locale = getLocale()
  const waiting = q.charges < 1 && !independentQ(q.mode)
  return (
    [shortfall(q), waiting ? translate(locale, 'energy.cdLabel', { time: seconds(cdOf(q)) }) : '']
      .filter(Boolean)
      .join(' · ') || translate(locale, 'energy.condNotMet')
  )
}

const explainIds = new Set(['mavuika', 'skirk', 'flins', 'varesa'])

function QJumpBtn({
  frame,
  text,
  onJump,
  subtleBg = false,
}: {
  frame: number | null | undefined
  text?: string
  onJump: (frame: number) => void
  subtleBg?: boolean
}) {
  const t = useT()
  if (frame == null) return <span className="text-muted-foreground/70">—</span>
  return (
    <button
      type="button"
      title={t('energy.jumpToFrameTitle', { frame })}
      onClick={() => onJump(frame)}
      className={cn(
        'inline-block cursor-pointer rounded px-1.5 py-0.5 text-xs font-medium text-primary underline decoration-dotted decoration-primary/45 underline-offset-3 transition-colors',
        subtleBg ? 'bg-[var(--info-soft)] hover:bg-accent' : 'hover:bg-[var(--info-soft)]',
      )}
    >
      {text ?? seconds(frame)}
    </button>
  )
}

export function EnergyPanelView({ sample, chars, onJump, standalone = false }) {
  const t = useT()
  const locale = getLocale()
  const [subTab, setSubTab] = useState('burst')
  const [who, setWho] = useState('')

  const { trace, energy } = sample ?? {}
  if (!energy) return null
  const { players, events, warnings } = energy
  const decisions = useMemo(
    () => players.flatMap((p) => [...p.casts, ...p.skips]).sort((a, b) => a.frame - b.frame),
    [players],
  )
  const castCount = decisions.filter((q) => q.cast).length
  const notes = chars
    .map((c) => (explainIds.has(c.id) ? `${c.name} · ${t(`energy.explain.${c.id}`)}` : ''))
    .filter(Boolean)
  const opening = trace.bursts.map((s) => s[0].data)
  const mode = opening.every((q) => q.value === 0)
    ? t('energy.mode.zero')
    : opening.every((q) => q.value === q.max)
      ? t('energy.mode.full')
      : t('energy.mode.custom')

  const whoIdx = who === '' ? null : Number(who)
  const selectedPlayer = whoIdx != null ? players[whoIdx] : null
  const burstRows = decisions.filter((q) => whoIdx == null || q.index === whoIdx)
  const groups = useMemo(() => (subTab === 'produce' ? productionGroups(events) : []), [subTab, events])

  return (
    <div
      className={cn('text-[0.8125rem] space-y-3', !standalone && 'mt-5 border-t border-border pt-5')}
      id="energyPanel"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <h3 className="text-base font-semibold text-foreground">{t('energy.panel.title')}</h3>
        <span>{t('energy.panel.mode', { mode })}</span>
        <span
          className={cn('ml-auto font-medium', warnings.length ? 'text-[var(--warning)]' : 'text-[var(--positive)]')}
        >
          {warnings.length
            ? t('energy.panel.check')
            : castCount
              ? t('energy.panel.verified', { count: castCount })
              : t('energy.panel.noCast')}
        </span>
      </div>

      {warnings.map((w, i) => (
        <div
          key={i}
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]"
        >
          {w}
        </div>
      ))}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <div className="min-w-[28.75rem]">
          <div className="grid grid-cols-[minmax(0,1.2fr)_1fr_.6fr_1fr_1.1fr_.8fr] items-center bg-muted px-2.5 py-2 text-center text-xs text-muted-foreground">
            <span className="text-left">{t('energy.col.char')}</span>
            <span>{t('energy.panel.col.opening')}</span>
            <span>{t('energy.panel.col.produced')}</span>
            <span>{t('energy.panel.col.firstFull')}</span>
            <span>{t('energy.panel.col.firstReady')}</span>
            <span>{t('energy.panel.col.casts')}</span>
          </div>
          {players.map((p, i) => {
            const q = opening[i]
            const c = chars[i]
            const first = Math.min(p.windows[0]?.start ?? Infinity, p.casts[0]?.frame ?? Infinity)
            return (
              <div
                key={c.id}
                className={cn(
                  c.element,
                  'grid grid-cols-[minmax(0,1.2fr)_1fr_.6fr_1fr_1.1fr_.8fr] items-center border-t border-border/70 px-2.5 py-2 text-center text-xs',
                )}
              >
                <b className="text-left text-[var(--tone)]">{c.name}</b>
                <span title={resourceName(c.id)}>
                  {amount(q.value)}/{q.max}
                  {q.max > 0 && (
                    <span className="mx-auto mt-1 block h-1 w-14 overflow-hidden rounded-full bg-muted">
                      <span
                        className="lab-share-fill block h-full"
                        style={{ ...nth(i), width: `${Math.min(100, (100 * q.value) / q.max)}%` }}
                      />
                    </span>
                  )}
                </span>
                <span>{dec(p.particles)}</span>
                <div>
                  <QJumpBtn frame={p.full[0]} onJump={onJump} />
                </div>
                <div>
                  <QJumpBtn frame={Number.isFinite(first) ? first : null} onJump={onJump} />
                </div>
                <span>{p.casts.length}</span>
              </div>
            )
          })}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">{t('energy.panel.note')}</p>
      {notes.map((s, i) => (
        <p key={i} className="text-xs text-muted-foreground">
          {s}
        </p>
      ))}

      <div className="flex flex-wrap items-center gap-1.5 pt-2">
        {[
          ['burst', t('energy.tab.burst')],
          ['produce', t('energy.tab.produce')],
          ['energy', t('energy.tab.energy')],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={subTab === id}
            onClick={() => setSubTab(id)}
            className={cn(
              'cursor-pointer rounded-lg px-3 py-1.5 text-[0.8125rem] font-medium transition-colors',
              subTab === id
                ? 'bg-[var(--info-soft)] text-primary font-semibold'
                : 'text-muted-foreground hover:bg-muted',
            )}
          >
            {label}
          </button>
        ))}

        {subTab === 'burst' && (
          <div className="ml-auto w-36">
            <Select value={who} onValueChange={setWho}>
              <SelectTrigger size="sm" aria-label={t('energy.burst.filterAria')}>
                <SelectValue placeholder={t('analysis.allChars')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">{t('analysis.allChars')}</SelectItem>
                {chars.map((c, i) => (
                  <SelectItem key={i} value={String(i)}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {subTab === 'burst' && (
        <div className="space-y-2">
          {selectedPlayer && (
            <div className="space-y-1 rounded-lg bg-muted/65 px-3 py-2 text-xs text-foreground/85">
              <div className="flex flex-wrap items-center gap-2">
                <span>{t('energy.burst.full')}</span>
                {selectedPlayer.full.length
                  ? selectedPlayer.full.map((tF, i) => <QJumpBtn key={i} frame={tF} onJump={onJump} />)
                  : t('energy.burst.notFull')}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span>{t('energy.burst.ready')}</span>
                {selectedPlayer.windows.length
                  ? selectedPlayer.windows.map((w, i) => (
                      <QJumpBtn
                        key={i}
                        frame={w.start}
                        text={`${qLabel(w.mode)} ${seconds(w.start)} – ${seconds(w.end)}`}
                        onJump={onJump}
                      />
                    ))
                  : t('energy.burst.noWindow')}
              </div>
            </div>
          )}

          <div className="mo-cascade max-h-[21.5625rem] divide-y divide-border/70 overflow-y-auto rounded-xl border border-border bg-card px-2.5 thin-scrollbar">
            {burstRows.length ? (
              burstRows.map((q, idx) => {
                const c = chars[q.index]
                const label = qLabel(q.mode)
                const meter = `${resourceName(c.id)} ${amount(q.value)} / ${q.max}`
                const cost = q.mode === 'flash' ? t('energy.burst.flashFree') : t('energy.burst.need', { need: q.need })
                const actual = independentQ(q.mode)
                  ? t('energy.burst.independentCd', { time: seconds(cdOf(q)) })
                  : t('energy.burst.preCd', { time: seconds(cdOf(q)) })
                const duration = q.cdEnd != null ? q.cdEnd - q.cdStart : q.appliedCD
                return (
                  <div
                    key={`${q.frame}-${q.index}-${idx}`}
                    className={cn(
                      c.element,
                      'grid grid-cols-[3.375rem_4.75rem_1fr] sm:grid-cols-[4rem_6.5rem_1fr] items-baseline gap-2 py-2 text-xs',
                    )}
                  >
                    <div>
                      <QJumpBtn frame={q.frame} onJump={onJump} />
                    </div>
                    <b className="text-[var(--tone)]">{c.name}</b>
                    <div>
                      <strong className={cn('mr-2.5', q.cast ? 'text-[var(--positive)]' : 'text-[var(--warning)]')}>
                        {q.cast
                          ? t('energy.burst.cast', { label })
                          : t('energy.burst.skip', { label, reason: reasonOf(q) })}
                      </strong>
                      <span className="text-muted-foreground">
                        {meter}（{cost}）{q.cast ? ` · ${actual}` : ''}
                      </span>
                      {q.cast && (
                        <div className="mt-1 -ml-1.5 flex flex-wrap items-center gap-x-1.5 text-muted-foreground">
                          {q.drain != null && (
                            <QJumpBtn
                              frame={q.drain}
                              text={t('energy.burst.drain', { time: seconds(q.drain) })}
                              onJump={onJump}
                            />
                          )}
                          {q.cdStart != null ? (
                            <>
                              <span>·</span>
                              <QJumpBtn
                                frame={q.cdStart}
                                text={t('energy.burst.cdStart', { time: seconds(q.cdStart) })}
                                onJump={onJump}
                              />
                              {q.cdEnd != null ? (
                                <>
                                  <span>·</span>
                                  <QJumpBtn
                                    frame={q.cdEnd}
                                    text={t('energy.burst.cdEnd', { time: seconds(q.cdEnd) })}
                                    onJump={onJump}
                                  />
                                </>
                              ) : (
                                <span>· {t('energy.burst.cdOngoing')}</span>
                              )}
                              <span>
                                · {q.cdEnd != null ? t('energy.burst.cdActual') : t('energy.burst.cdInit')}
                                {seconds(duration)}
                                {duration !== q.baseCD ? t('energy.burst.cdBase', { time: seconds(q.baseCD) }) : ''}
                              </span>
                            </>
                          ) : (
                            !independentQ(q.mode) && (
                              <span>{t('energy.burst.cdMissing', { time: seconds(trace.frames) })}</span>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })
            ) : (
              <div className="py-4 text-xs text-muted-foreground">{t('energy.burst.empty')}</div>
            )}
          </div>
        </div>
      )}

      {subTab === 'produce' && (
        <div className="space-y-2">
          <div className="text-xs text-muted-foreground">{t('energy.produce.note')}</div>
          {groups.length ? (
            <div className="mo-cascade divide-y divide-border/70">
              {groups.map((g, idx) => (
                <div key={idx} className="py-2.5 text-[0.8125rem] text-foreground/85">
                  <b>{g.label}</b> ·{' '}
                  {t('energy.produce.group', {
                    elem: elementNames[g.element] ? localizeElement(g.element, locale) : t('analysis.clear'),
                    count: dec(g.count),
                    batches: g.batches.length,
                  })}
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {g.batches.map((e, j) =>
                      e.produced == null ? (
                        <span key={j} className="text-xs">
                          {t('energy.produce.unknownTime', { count: e.count })}
                        </span>
                      ) : (
                        <QJumpBtn
                          key={j}
                          frame={e.produced}
                          subtleBg
                          text={`${seconds(e.produced)} ×${e.count}${e.recipients.length ? '' : t('energy.produce.uncaughtSuffix')}`}
                          onJump={onJump}
                        />
                      ),
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{t('energy.produce.empty')}</p>
          )}
        </div>
      )}

      {subTab === 'energy' && (
        <EnergyLogView events={events} chars={chars} totalFrames={trace.frames} onJump={onJump} />
      )}
    </div>
  )
}
