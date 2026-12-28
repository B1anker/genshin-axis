import React, { useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Avatar } from '@/components/common/GenshinMedia'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { abilityName } from '@shared/combat/ability-names.ts'
import { auraChanged, auraText } from '@shared/combat/aura.ts'
import { elementNames, reactions } from '@shared/labels.ts'
import { fmt } from '@shared/format.ts'
import { getLocale, localizeElement, localizeReaction, translate, useT } from '@/lib/i18n'
import '@/lib/locales/analysis'

const reactionLabel = (k) => {
  const locale = getLocale()
  return reactions[k] ? localizeReaction(k, locale) : translate(locale, 'analysis.otherReaction')
}
const units = (value) => (value > 0 && value < 0.025 ? '<0.001U' : +(value / 25).toFixed(3) + 'U')
const factor = (n) => '×' + Number(n.toFixed(3))
const bike = new Map([
  ['Flamestrider Charged Attack (Cyclic)', 'cyclic'],
  ['Flamestrider Charged Attack (Final)', 'final'],
  ['Flamestrider Sprint', 'sprint'],
])

function applicationInfo(hit): { text: string; isIcd: boolean } {
  const locale = getLocale()
  const { aura, element } = hit
  if (!Object.hasOwn(elementNames, element) || element === 'physical')
    return { text: translate(locale, 'aura.app.none'), isIcd: false }
  if (!aura) return { text: translate(locale, 'aura.app.unrecorded'), isIcd: false }
  if (!(aura.attempted > 0)) return { text: translate(locale, 'aura.app.zero'), isIcd: false }
  if (aura.applied === 0)
    return { text: translate(locale, 'aura.app.icd', { attempted: units(aura.attempted) }), isIcd: true }
  const initial = aura.attempted === aura.applied ? '' : units(aura.attempted) + ' → '
  return {
    text: translate(locale, 'aura.app.applied', { initial, applied: units(aura.applied) }),
    isIcd: false,
  }
}

function classifyHits(hits: any[], chars: any[], actions: any[]) {
  const previous = new Map()
  const combos = new Map()
  const dashes = actions.filter((a) => a.action === 'dash' && chars[a.index]?.id === 'mavuika')
  return hits.map((hit) => {
    const kind = chars[hit.index]?.id === 'mavuika' ? bike.get(hit.ability) : null
    const combo = hit.aura?.combo
    const chain = hit.aura?.triggers ?? []
    const keys = new Set<string>(chain)
    if (hit.reaction) keys.add(hit.reaction)
    const info: Record<string, any> = { hit, kind, keys, chain }
    if (!kind) return info
    if (Number.isInteger(combo)) {
      if (!combos.has(combo)) combos.set(combo, combos.size + 1)
      info.series = combos.get(combo)
    }
    const prev = previous.get(hit.target)
    if (kind === 'cyclic') {
      if (prev) {
        info.gap = hit.frame - prev.frame
        info.scopeKey =
          info.series == null || prev.aura?.combo == null ? 'gap' : prev.aura.combo === combo ? 'same' : 'cross'
        info.dash = dashes.some((a) => a.frame >= prev.frame && a.frame < hit.frame)
      }
      previous.set(hit.target, hit)
    } else if (kind === 'final' && prev && Number.isInteger(combo) && prev.aura?.combo === combo) {
      info.scopeKey = 'finalGap'
      info.gap = hit.frame - prev.frame
    }
    return info
  })
}

export function AuraLogView({ hits, chars, totalFrames, onJump, actions = [] }) {
  const t = useT()
  const locale = getLocale()
  const [target, setTarget] = useState('')
  const [actor, setActor] = useState('')
  const [reaction, setReaction] = useState('')
  const [onlyChanged, setOnlyChanged] = useState(false)
  const [onlyBike, setOnlyBike] = useState(false)
  const [limit, setLimit] = useState(36)

  const rows = useMemo(
    () =>
      classifyHits(
        hits.filter((h) => h.frame >= 0 && h.frame < totalFrames),
        chars,
        actions,
      ),
    [hits, chars, totalFrames, actions],
  )

  const targets = useMemo(() => [...new Set(rows.map((r) => r.hit.target))].sort((a, b) => a - b), [rows])
  const reactionNames = useMemo(() => [...new Set(rows.flatMap((r) => [...r.keys]))], [rows])
  const hasBike = useMemo(() => rows.some((r) => r.kind), [rows])

  const filtered = useMemo(
    () =>
      rows.filter(
        ({ hit, kind, keys }) =>
          (!target || hit.target === Number(target)) &&
          (!actor ||
            (hit.shared ? hit.contributors?.some((c) => c.index === Number(actor)) : hit.index === Number(actor))) &&
          (!reaction || (reaction === 'none' ? !keys.size && !hit.aura?.reacted : keys.has(reaction))) &&
          (!onlyChanged || auraChanged(hit)) &&
          (!onlyBike || kind),
      ),
    [rows, target, actor, reaction, onlyChanged, onlyBike],
  )

  const sunfellHits = useMemo(
    () => filtered.map((r) => r.hit).filter((h) => chars[h.index]?.id === 'mavuika' && h.ability === 'Sunfell Slice'),
    [filtered, chars],
  )

  const meltSummary = useMemo(() => {
    const groups = new Map()
    for (const { hit: h } of filtered) {
      if (h.reaction !== 'melt') continue
      const base = h.calc?.react_mult
      const key = [h.index, h.element, base].join('/')
      if (!groups.has(key)) {
        groups.set(key, {
          actor: chars[h.index]?.name,
          element: h.element,
          base,
          hits: 0,
          damage: 0,
          amps: [],
        })
      }
      const g = groups.get(key)
      g.hits++
      g.damage += h.damage
      if (h.calc?.amp_mult_total > 0) g.amps.push(h.calc.amp_mult_total)
    }
    return [...groups.values()]
  }, [filtered, chars])

  const bikeSummary = useMemo(() => {
    const byTarget = new Map()
    for (const r of filtered) {
      if (!r.kind) continue
      const id = r.hit.target
      if (!byTarget.has(id)) byTarget.set(id, [])
      byTarget.get(id).push(r)
    }
    return [...byTarget.entries()].map(([id, items]) => {
      const count = (kind) => items.filter((r) => r.kind === kind)
      const spins = count('cyclic')
      const gaps = new Map()
      for (const r of spins) if (r.scopeKey === 'same') gaps.set(r.gap, (gaps.get(r.gap) ?? 0) + 1)
      return {
        id,
        spins: spins.length,
        melts: spins.filter((r) => r.hit.reaction === 'melt').length,
        finals: count('final').length,
        sprints: count('sprint').length,
        gaps: [...gaps],
      }
    })
  }, [filtered])

  if (!rows.length) {
    return <div className="text-xs text-muted-foreground">{t('aura.empty')}</div>
  }

  function reset() {
    setTarget('')
    setActor('')
    setReaction('')
    setOnlyChanged(false)
    setOnlyBike(false)
    setLimit(36)
  }

  const hint = onlyChanged ? t('aura.hint.changed') : t('aura.hint.default')

  return (
    <div className="space-y-3 text-[0.8125rem]">
      <div className="flex flex-wrap items-end gap-2.5">
        <div className="min-w-[7.1875rem] max-w-[11.5rem] flex-1 space-y-1">
          <Label>{t('aura.filter.target')}</Label>
          <Select
            value={target}
            onValueChange={(v) => {
              setTarget(v)
              setLimit(36)
            }}
          >
            <SelectTrigger size="sm" aria-label={t('aura.filter.target')}>
              <SelectValue placeholder={t('analysis.allTargets')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('analysis.allTargets')}</SelectItem>
              {targets.map((i) => (
                <SelectItem key={i} value={String(i)}>
                  {t('analysis.target', { id: i })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-[7.1875rem] max-w-[11.5rem] flex-1 space-y-1">
          <Label>{t('aura.filter.actor')}</Label>
          <Select
            value={actor}
            onValueChange={(v) => {
              setActor(v)
              setLimit(36)
            }}
          >
            <SelectTrigger size="sm" aria-label={t('aura.filter.actor')}>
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

        <div className="min-w-[7.1875rem] max-w-[11.5rem] flex-1 space-y-1">
          <Label>{t('aura.filter.reaction')}</Label>
          <Select
            value={reaction}
            onValueChange={(v) => {
              setReaction(v)
              setLimit(36)
            }}
          >
            <SelectTrigger size="sm" aria-label={t('aura.filter.reaction')}>
              <SelectValue placeholder={t('aura.filter.allReactions')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('aura.filter.allReactions')}</SelectItem>
              {reactionNames.map((k) => (
                <SelectItem key={k} value={k}>
                  {reactionLabel(k)}
                </SelectItem>
              ))}
              <SelectItem value="none">{t('aura.filter.noReaction')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <label
          title={t('aura.filter.onlyChangedTitle')}
          className="flex h-8 cursor-pointer items-center gap-1.5 text-xs text-foreground/85 select-none"
        >
          <Checkbox
            aria-label={t('aura.filter.onlyChanged')}
            checked={onlyChanged}
            onCheckedChange={(v) => {
              setOnlyChanged(Boolean(v))
              setLimit(36)
            }}
          />
          {t('aura.filter.onlyChanged')}
        </label>

        {hasBike && (
          <label className="flex h-8 cursor-pointer items-center gap-1.5 text-xs text-foreground/85 select-none">
            <Checkbox
              aria-label={t('aura.filter.onlyBike')}
              checked={onlyBike}
              onCheckedChange={(v) => {
                setOnlyBike(Boolean(v))
                setLimit(36)
              }}
            />
            {t('aura.filter.onlyBike')}
          </label>
        )}

        <Button variant="outline" size="sm" onClick={reset} className="text-primary">
          <RotateCcw className="size-3.5" />
          {t('analysis.reset')}
        </Button>
      </div>

      {sunfellHits.length > 0 && (
        <div className="rounded-xl bg-muted px-3.5 py-2.5 space-y-1">
          <strong className="block text-[0.8125rem]">
            {t('aura.sunfell.title', {
              melted: sunfellHits.filter((h) => h.reaction === 'melt').length,
              total: sunfellHits.length,
            })}
          </strong>
          {sunfellHits.map((h, i) => {
            const melted = h.reaction === 'melt'
            const tag = melted
              ? t('aura.sunfell.melted')
              : h.reaction
                ? reactionLabel(h.reaction)
                : t('aura.sunfell.notMelted')
            return (
              <button
                key={i}
                type="button"
                title={t('aura.sunfell.jumpTitle', { frame: h.frame })}
                onClick={() => onJump(h.frame, h)}
                className="group grid w-full cursor-pointer grid-cols-[7.5rem_1fr_auto] items-baseline gap-2 rounded-md px-1.5 py-1 text-left text-xs transition-colors hover:bg-card"
              >
                <span className="text-primary group-hover:underline">
                  {(h.frame / 60).toFixed(2)}s · {t('analysis.target', { id: h.target })}
                </span>
                <span className="text-muted-foreground">
                  {t('aura.sunfell.before', { aura: auraText(h.aura?.before) })}
                </span>
                <b className={melted ? 'text-primary' : 'text-[var(--warning)]'}>
                  {tag} · {fmt(h.damage)}
                </b>
              </button>
            )
          })}
        </div>
      )}

      {meltSummary.length > 0 && (
        <div className="rounded-xl border border-[var(--info-border)]/60 bg-[var(--info-soft)] px-3.5 py-2.5 space-y-1 text-xs">
          <strong className="block text-[0.8125rem]">{t('aura.melt.title')}</strong>
          {meltSummary.map((g, i) => {
            const factors = []
            if (g.base > 0) factors.push(t('aura.melt.base', { val: factor(g.base) }))
            if (g.amps.length === g.hits) {
              const lo = factor(Math.min(...g.amps))
              const hi = factor(Math.max(...g.amps))
              factors.push(t('aura.melt.actual', { val: lo + (hi === lo ? '' : ' – ' + hi) }))
            }
            return (
              <div
                key={i}
                className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_1fr_auto] items-baseline gap-2 py-0.5"
              >
                <b>
                  {t('aura.melt.actor', {
                    actor: g.actor,
                    elem: elementNames[g.element] ? localizeElement(g.element, locale) : t('analysis.otherElement'),
                    hits: g.hits,
                  })}
                </b>
                <span className="text-muted-foreground">{factors.join('　') || t('aura.melt.noMult')}</span>
                <b className="text-right text-primary">{t('aura.melt.dmg', { damage: fmt(g.damage) })}</b>
              </div>
            )
          })}
          <div className="text-muted-foreground">{t('aura.melt.note')}</div>
        </div>
      )}

      {bikeSummary.length > 0 && (
        <div className="rounded-xl bg-muted px-3.5 py-2.5 space-y-1 text-xs">
          <strong className="block text-[0.8125rem]">{t('aura.bike.title')}</strong>
          {bikeSummary.map((b) => (
            <div key={b.id} className="flex flex-wrap gap-x-3 gap-y-0.5 py-0.5">
              <b>{t('analysis.target', { id: b.id })}</b>
              <span>
                {t('aura.bike.stats', {
                  spins: b.spins,
                  melts: b.melts,
                  finals: b.finals,
                  sprints: b.sprints,
                })}
              </span>
              {b.gaps.length > 0 && (
                <span className="text-muted-foreground">
                  {t('aura.bike.gaps', {
                    gaps: b.gaps
                      .map(([f, n]) => t('aura.bike.gapItem', { frames: f, count: n }))
                      .join(t('aura.bike.gapSep')),
                  })}
                </span>
              )}
            </div>
          ))}
          <div className="text-muted-foreground">{t('aura.bike.note')}</div>
        </div>
      )}

      <div className="text-xs leading-relaxed text-muted-foreground" aria-live="polite">
        {filtered.length ? t('aura.countHint', { count: filtered.length, hint }) : t('aura.noMatch')}
      </div>

      {filtered.length > 0 && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="hidden md:grid grid-cols-[4rem_minmax(0,1fr)_minmax(0,1.16fr)_minmax(0,.96fr)_5.125rem] gap-2.5 bg-muted px-3 py-2 text-xs font-medium text-muted-foreground">
            <span>{t('aura.col.time')}</span>
            <span>{t('aura.col.actor')}</span>
            <span>{t('aura.col.aura')}</span>
            <span>{t('aura.col.reaction')}</span>
            <span className="text-right">{t('aura.col.dmg')}</span>
          </div>
          {filtered.slice(0, limit).map(({ hit: h, kind, series, gap, scopeKey, dash, chain }, idx) => {
            const name = h.shared ? t('analysis.shared') : chars[h.index].name
            const ability = kind
              ? t(`aura.bike.${kind}`)
              : reactions[h.ability]
                ? localizeReaction(h.ability, locale)
                : abilityName(chars[h.index].id, h.ability, h.tag)
            const app = applicationInfo(h)
            const amp = ['melt', 'vaporize', 'aggravate', 'spread'].includes(h.reaction)
            const chainNames = chain.map(reactionLabel)
            if (amp && !chain.includes(h.reaction)) chainNames.push(reactionLabel(h.reaction))
            const text = chainNames.join(' → ') || (h.aura?.reacted ? t('aura.unnotedReaction') : '')
            const damageTag = !amp && h.reaction ? t('aura.reactionDmg', { reaction: reactionLabel(h.reaction) }) : ''

            return (
              <button
                key={`${h.frame}-${h.index}-${idx}`}
                type="button"
                title={t('aura.jumpTitle', { frame: h.frame, ability })}
                onClick={() => onJump(h.frame, h)}
                className="grid w-full cursor-pointer grid-cols-[3.4375rem_minmax(0,1fr)_minmax(4.375rem,30%)] md:grid-cols-[4rem_minmax(0,1fr)_minmax(0,1.16fr)_minmax(0,.96fr)_5.125rem] items-center gap-2.5 border-b border-border/70 px-3 py-2.5 text-left text-[0.8125rem] transition-colors hover:bg-accent/45"
              >
                <span className="font-medium text-primary">
                  {(h.frame / 60).toFixed(2)}s
                  <small className="block text-[0.6875rem] font-normal text-muted-foreground">
                    {t('analysis.frame', { frame: h.frame })}
                  </small>
                </span>
                <span className="flex min-w-0 items-center gap-2.5">
                  <Avatar char={h.shared ? null : chars[h.index]} className="size-8 shrink-0 text-xs" />
                  <span className="min-w-0">
                    <b className="font-semibold">{name}</b> · {t('analysis.target', { id: h.target })}
                    <small className="block text-xs text-muted-foreground">
                      {series ? t('aura.series', { series }) : ''}
                      {ability}
                    </small>
                    {gap != null && (
                      <small className="block text-xs text-primary">
                        {t(`aura.scope.${scopeKey}`)} {t('analysis.frame', { frame: gap })}
                        {dash ? t('aura.duringDash') : ''}
                      </small>
                    )}
                  </span>
                </span>
                <span className="col-span-2 md:col-span-1 min-w-0">
                  {h.aura ? `${auraText(h.aura.before)} → ${auraText(h.aura.after)}` : t('aura.unrecordedAura')}
                  <small className={cn('block text-xs', app.isIcd ? 'text-[var(--warning)]' : 'text-muted-foreground')}>
                    {elementNames[h.element] ? localizeElement(h.element, locale) : t('analysis.otherElement')} ·{' '}
                    {app.text}
                  </small>
                </span>
                <span className={text ? 'font-semibold text-primary' : 'text-muted-foreground'}>
                  {text || damageTag || '—'}
                  {text && damageTag && (
                    <small className="block text-xs font-normal text-muted-foreground">{damageTag}</small>
                  )}
                  {h.calc?.react_mult > 0 && h.calc?.amp_mult_total > 0 && (
                    <small className="block text-xs font-normal text-muted-foreground">
                      {t('aura.ampPair', {
                        base: factor(h.calc.react_mult),
                        actual: factor(h.calc.amp_mult_total),
                      })}
                    </small>
                  )}
                </span>
                <strong className="text-right font-semibold">
                  {fmt(h.damage)}
                  {h.crit && (
                    <small className="block text-[0.6875rem] font-normal text-[var(--warning)]">
                      {t('analysis.crit')}
                    </small>
                  )}
                </strong>
              </button>
            )
          })}
        </div>
      )}

      {filtered.length > limit && (
        <Button variant="outline" className="w-full text-primary" onClick={() => setLimit((n) => n + 36)}>
          {t('aura.more', { count: filtered.length - limit })}
        </Button>
      )}
    </div>
  )
}
