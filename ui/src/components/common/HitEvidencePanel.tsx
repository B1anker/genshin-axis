import React, { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { auraText } from '@shared/combat/aura.ts'
import { hitKind } from '@shared/combat/hit-labels.ts'
import { reactions } from '@shared/labels.ts'
import { getLocale, localizeReaction, translate, useT } from '@/lib/i18n'
import '@/lib/locales/analysis'

const numeric = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const percent = (n: number) => `${numeric.format(n * 100)}%`
const reactionName = (r: string) => {
  const locale = getLocale()
  if (r && reactions[r]) return localizeReaction(r, locale)
  return r ? translate(locale, 'analysis.otherReaction') : '—'
}

const typeLabelKeys = ['skill', 'set', 'weapon', 'team'] as const
const kindOrder = ['skill', 'set', 'weapon', 'team']
const weightColors = ['#36678e', '#7952b3', '#b88134', '#287467']

interface GroupedPill {
  key: string
  kind: string
  source?: number
  label: string
  detail: string
  count: number
  title: string
}

function buildBuffPills(mods: any[] | undefined, names: string[], totals: any): GroupedPill[] {
  if (!mods?.length) return []

  const baseEntries: Array<{ source?: number; text: string; title: string }> = []
  const reactionMap = new Map<string, GroupedPill>()
  const otherMap = new Map<string, GroupedPill>()

  const locale = getLocale()
  for (const m of mods) {
    if (!m) continue
    const kind = m.kind && (typeLabelKeys as readonly string[]).includes(String(m.kind)) ? String(m.kind) : 'skill'
    const label = String(m.label ?? '')
    const detail = String(m.detail ?? '')
    const actor = m.source != null ? (names[m.source] ?? '') : ''
    const title = [[translate(locale, `timeline.type.${kind}`), actor, label].filter(Boolean).join(' · '), detail]
      .filter(Boolean)
      .join(' ')

    if (m.key?.startsWith('base-dmg-')) {
      const compactVal = detail.replace(/^基础伤害加成\s*/, '')
      const text = [actor, compactVal].filter(Boolean).join(' ')
      if (text) baseEntries.push({ source: m.source, text, title })
      continue
    }

    const isReaction = Boolean(m.key && Object.hasOwn(totals?.reaction_mods ?? {}, m.key))
    const target = isReaction ? reactionMap : otherMap
    const dedupeKey = `${kind}|${m.source ?? ''}|${label}|${detail}`
    const existing = target.get(dedupeKey)
    if (existing) {
      existing.count += 1
      continue
    }
    target.set(dedupeKey, {
      key: `${isReaction ? 'rx' : 'ot'}:${dedupeKey}`,
      kind,
      source: m.source,
      label,
      detail,
      count: 1,
      title,
    })
  }

  const result: GroupedPill[] = [...reactionMap.values()]
  if (baseEntries.length) {
    result.push({
      key: 'base-dmg-grouped',
      kind: 'team',
      label: translate(locale, 'hitEv.baseDmgLabel'),
      detail: baseEntries.map((e) => e.text).join(' · '),
      count: 1,
      title: baseEntries.map((e) => e.title).join('\n'),
    })
  }
  result.push(...otherMap.values())
  return result
}

export function countHitBuffs(hit: any): number {
  const names: string[] = []
  if (hit?.shared) {
    return (hit.contributors ?? []).reduce(
      (sum: number, p: any) => sum + buildBuffPills(p?.applied, names, p).length,
      0,
    )
  }
  return buildBuffPills(hit?.applied ?? hit?.bonuses, names, hit?.calc).length
}

function BuffPills({
  pills,
  names,
  ownerIndex,
  hideOwner = true,
  compact = false,
}: {
  pills: GroupedPill[]
  names: string[]
  ownerIndex?: number
  hideOwner?: boolean
  compact?: boolean
}) {
  if (!pills.length) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {pills.map((p) => {
        const showActor =
          p.key !== 'base-dmg-grouped' &&
          p.source != null &&
          Boolean(names[p.source]) &&
          (!hideOwner || p.source !== ownerIndex)
        return (
          <span
            key={p.key}
            title={p.title}
            className={cn(
              `fx-${p.kind}`,
              'inline-flex max-w-full items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--fx)_24%,transparent)] bg-[color-mix(in_srgb,var(--fx)_9%,transparent)] leading-tight',
              compact ? 'px-2 py-0.5 text-[0.65625rem]' : 'px-2.5 py-1 text-[0.6875rem]',
            )}
          >
            <i className="size-1.5 shrink-0 rounded-full bg-[var(--fx)]" />
            <span className="truncate text-muted-foreground">
              {showActor && p.source != null ? `${names[p.source]} · ` : ''}
              {p.label}
            </span>
            {p.detail && <b className="shrink-0 font-semibold tabular-nums text-foreground">{p.detail}</b>}
            {p.count > 1 && (
              <span className="shrink-0 rounded bg-background/80 px-1 text-[0.625rem] font-semibold tabular-nums text-[var(--fx)]">
                ×{p.count}
              </span>
            )}
          </span>
        )
      })}
    </div>
  )
}

export function HitEvidencePanel({
  hit,
  names,
  mathRows,
}: {
  hit: any
  names: string[]
  mathRows: Array<[string, string]>
}) {
  const t = useT()
  const [showRaw, setShowRaw] = useState(false)
  const c = hit.calc
  const kind = hitKind(hit)

  const pills = useMemo(
    () => (hit.shared ? [] : buildBuffPills(hit.applied ?? hit.bonuses, names, c)),
    [hit.shared, hit.applied, hit.bonuses, names, c],
  )

  const presentKinds = useMemo(() => {
    const set = new Set(pills.map((p) => p.kind))
    return kindOrder.filter((k) => set.has(k))
  }, [pills])

  const contributors = hit.shared ? (hit.contributors ?? []) : []
  const totalWeight = contributors.reduce((sum: number, p: any) => sum + (Number(p?.mult) || 0), 0) || 1

  const snapshotItems = useMemo(() => {
    if (!c) return [] as Array<{ label: string; value: string }>
    const items: Array<{ label: string; value: string }> = []
    if (c.talent && Number.isFinite(c.total_scaling)) {
      const statLabel = c.use_def
        ? t('hit.math.def')
        : c.use_hp
          ? t('hit.math.hp')
          : c.use_em
            ? t('hit.math.emBase')
            : t('hit.math.atk')
      items.push({ label: statLabel, value: numeric.format(c.total_scaling) })
    }
    if (Number.isFinite(c.em)) {
      items.push({ label: t('hit.math.em'), value: numeric.format(c.em) })
    }
    if (Number.isFinite(c.cr) || Number.isFinite(c.cd)) {
      const crText = Number.isFinite(c.cr) ? percent(c.cr) : '—'
      const cdText = Number.isFinite(c.cd) ? percent(c.cd) : '—'
      items.push({ label: t('hitEv.critPair'), value: `${crText} / ${cdText}` })
    }
    if (Number.isFinite(c.res)) {
      items.push({ label: t('hit.math.res'), value: percent(c.res) })
    }
    if (Number.isFinite(c.ignore_def) && c.ignore_def > 0) {
      items.push({ label: t('hit.math.ignoreDef'), value: percent(c.ignore_def) })
    } else if (Number.isFinite(c.def_adj) && c.def_adj !== 0 && !(c.ignore_def >= 1)) {
      items.push({ label: t('hit.math.defAdj'), value: percent(c.def_adj) })
    }
    if (Number.isFinite(c.amp_mult_total) && c.amp_mult_total) {
      items.push({ label: t('hitEv.totalAmp'), value: `×${Number(c.amp_mult_total.toFixed(4))}` })
    }
    if (Number.isFinite(c.elevation_bonus) && c.elevation_bonus) {
      items.push({ label: t('hitEv.elevation'), value: percent(c.elevation_bonus) })
    }
    return items
  }, [c, t])

  const aura = hit.aura
  const beforeText = aura ? auraText(aura.before) : ''
  const afterText = aura ? auraText(aura.after) : ''
  const auraChanged = aura && beforeText !== afterText

  return (
    <div className="mt-2 space-y-3 rounded-xl border border-border/70 bg-card p-3">
      {/* Band 1: Context & Aura Strip */}
      <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem]">
        <span className="inline-flex items-center rounded-md bg-muted/60 px-2 py-0.5 tabular-nums text-muted-foreground">
          {t('analysis.atFrame', { frame: hit.frame })}
          {hit.sourceFrame != null && hit.sourceFrame !== hit.frame && (
            <span className="ml-1 text-muted-foreground">{t('hitEv.snapshotFrame', { frame: hit.sourceFrame })}</span>
          )}
        </span>

        {hit.target != null && (
          <span className="inline-flex items-center rounded-md bg-muted/60 px-2 py-0.5 text-muted-foreground">
            {t('analysis.target', { id: hit.target })}
          </span>
        )}

        {(c?.char_lvl != null || c?.target_lvl != null) && (
          <span className="inline-flex items-center rounded-md bg-muted/60 px-2 py-0.5 tabular-nums text-muted-foreground">
            Lv.{c.char_lvl ?? '—'} → Lv.{c.target_lvl ?? '—'}
          </span>
        )}

        {aura && (
          <span
            className={cn(
              'inline-flex items-center rounded-md px-2 py-0.5',
              auraChanged
                ? 'border border-primary/25 bg-primary/5 text-foreground'
                : 'bg-muted/60 text-muted-foreground',
            )}
          >
            {t('hitEv.auraPrefix')}
            {auraChanged ? (
              <b className="font-semibold text-foreground">
                {beforeText} → {afterText}
              </b>
            ) : (
              <span>{beforeText}</span>
            )}
          </span>
        )}

        {aura && hit.element !== 'physical' && aura.attempted > 0 && (
          <span
            className={cn(
              'inline-flex items-center rounded-md px-2 py-0.5 tabular-nums',
              aura.applied
                ? 'border border-[var(--info-border)] bg-[var(--info-soft)] text-primary'
                : 'bg-muted/60 text-muted-foreground',
            )}
          >
            {aura.applied ? t('hitEv.appliedU', { val: numeric.format(aura.applied / 25) }) : t('hitEv.icd')}
          </span>
        )}

        {aura?.triggers?.length > 0 && (
          <span className="inline-flex items-center rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 font-medium text-primary">
            {t('hitEv.triggered', { list: aura.triggers.map(reactionName).join(t('timeline.scope.listSep')) })}
          </span>
        )}

        {kind !== 'ordinary' && (
          <span className="inline-flex items-center rounded-md bg-muted/60 px-2 py-0.5 text-muted-foreground">
            {t('hitCard.noDmgBonus')}
          </span>
        )}

        {(kind === 'stellar' || kind === 'lunar') && c?.talent === 0 && (
          <span className="inline-flex items-center rounded-md bg-muted/60 px-2 py-0.5 text-muted-foreground">
            {t('hitEv.flatOnly')}
          </span>
        )}
      </div>

      {/* Band 2: Buff Pills or Shared Reaction Contributors */}
      {hit.shared ? (
        <div className="space-y-2 border-t border-border/60 pt-2.5">
          {!contributors.length ? (
            <p className="text-xs text-muted-foreground">{t('hitEv.sharedMissing')}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] text-muted-foreground">
                <span className="font-medium text-foreground">{t('hitEv.sharedWeightTitle')}</span>
                <span>{t('hitEv.sharedWeightNote', { name: names[hit.index] })}</span>
              </div>
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
                {contributors.map((p: any, i: number) => {
                  const weight = Math.max(0, ((Number(p?.mult) || 0) / totalWeight) * 100)
                  const color = weightColors[i % weightColors.length]
                  return (
                    <div
                      key={`${p.index}-${i}`}
                      className="h-full first:rounded-l-full last:rounded-r-full"
                      style={{ width: `${weight}%`, backgroundColor: color }}
                      title={t('hitEv.weightTitle', { name: names[p.index], pct: percent(Number(p?.mult) || 0) })}
                    />
                  )
                })}
              </div>
              <div className="grid gap-1.5">
                {contributors.map((p: any, i: number) => {
                  const color = weightColors[i % weightColors.length]
                  const contribPills = buildBuffPills(p?.applied, names, p)
                  return (
                    <div
                      key={`${p.index}-${i}`}
                      className="space-y-1.5 rounded-lg border border-border/60 bg-muted/25 px-2.5 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                          <i className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                          {names[p.index]}
                          {p.level ? <span className="font-normal text-muted-foreground">Lv.{p.level}</span> : null}
                        </span>
                        <span className="rounded bg-background/80 px-1.5 py-0.5 text-[0.6875rem] font-semibold tabular-nums text-foreground">
                          {t('hitEv.weight', { pct: Number.isFinite(p.mult) ? percent(p.mult) : '—' })}
                        </span>
                        <span className="text-[0.6875rem] tabular-nums text-muted-foreground">
                          {Number.isFinite(p.em)
                            ? t('hitEv.emShort', { val: numeric.format(p.em) })
                            : t('hitEv.emMissing')}{' '}
                          · {Number.isFinite(p.cr) ? t('hitEv.crShort', { pct: percent(p.cr) }) : t('hitEv.crMissing')}{' '}
                          · {Number.isFinite(p.cd) ? t('hitEv.cdShort', { pct: percent(p.cd) }) : t('hitEv.cdMissing')}
                        </span>
                        <span className="ml-auto inline-flex items-center gap-1.5 tabular-nums font-semibold text-primary">
                          {p.crit && (
                            <span className="rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[0.625rem] font-semibold text-[var(--warning)]">
                              {t('analysis.crit')}
                            </span>
                          )}
                          {Number.isFinite(p.damage) ? numeric.format(p.damage) : '—'} ×{' '}
                          {Number.isFinite(p.mult) ? percent(p.mult) : '—'}
                        </span>
                      </div>
                      {contribPills.length > 0 && (
                        <BuffPills pills={contribPills} names={names} ownerIndex={p.index} hideOwner compact />
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-2 border-t border-border/60 pt-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem]">
            <span className="font-medium text-foreground">
              {t('hitEv.activeBuffs')}
              {pills.length > 0 && (
                <span className="ml-1 font-normal tabular-nums text-muted-foreground">({pills.length})</span>
              )}
            </span>
            {presentKinds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground">
                {presentKinds.map((k) => (
                  <span key={k} className={cn(`fx-${k}`, 'inline-flex items-center gap-1')}>
                    <i className="size-1.5 rounded-full bg-[var(--fx)]" />
                    {t(`timeline.type.${k}`)}
                  </span>
                ))}
              </div>
            )}
          </div>
          {pills.length > 0 ? (
            <BuffPills pills={pills} names={names} ownerIndex={hit.index} hideOwner />
          ) : (
            <p className="text-[0.6875rem] text-muted-foreground">{t('hitEv.noBuffs')}</p>
          )}
        </div>
      )}

      {/* Band 3: Key Snapshot Strip + Collapsible Raw Params */}
      <div className="space-y-2 border-t border-border/60 pt-2.5">
        {!c ? (
          <p className="text-[0.6875rem] text-muted-foreground">{t('hitCard.missingCalc')}</p>
        ) : (
          snapshotItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-muted/45 px-2.5 py-1.5 text-[0.6875rem]">
              {snapshotItems.map((item) => (
                <span key={item.label} className="inline-flex items-baseline gap-1.5">
                  <span className="text-muted-foreground">{item.label}</span>
                  <b className="font-semibold tabular-nums text-foreground">{item.value}</b>
                </span>
              ))}
            </div>
          )
        )}

        {mathRows.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              aria-expanded={showRaw}
              className="inline-flex cursor-pointer items-center gap-1 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:text-primary"
            >
              <ChevronDown className={cn('size-3.5 transition-transform duration-150', showRaw && 'rotate-180')} />
              {t('hitEv.rawParams', { count: mathRows.length })}
            </button>
            {showRaw && (
              <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg border border-border/60 bg-muted/25 px-2.5 py-2 text-[0.6875rem] sm:grid-cols-4 md:grid-cols-6">
                {mathRows.map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="truncate text-[0.65625rem] text-muted-foreground">{k}</dt>
                    <dd className="truncate font-semibold tabular-nums text-foreground">{v}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
