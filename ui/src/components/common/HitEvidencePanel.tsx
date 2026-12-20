import React, { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { auraText } from '@public/aura-log.ts'
import { hitKind } from '@public/bonuses.ts'
import { reactions } from '@public/ui.ts'

const numeric = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const percent = (n: number) => `${numeric.format(n * 100)}%`
const reactionName = (r: string) => reactions[r] || (r ? '其他反应' : '—')

const typeLabels: Record<string, string> = {
  skill: '技能',
  set: '圣遗物',
  weapon: '武器',
  team: '队伍',
}

const kindOrder = ['skill', 'set', 'weapon', 'team']
const weightColors = ['#0f766e', '#6c57ad', '#2563eb', '#b45309']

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

  for (const m of mods) {
    if (!m) continue
    const kind = m.kind && typeLabels[m.kind] ? String(m.kind) : 'skill'
    const label = String(m.label ?? '')
    const detail = String(m.detail ?? '')
    const actor = m.source != null ? (names[m.source] ?? '') : ''
    const title = [[typeLabels[kind], actor, label].filter(Boolean).join(' · '), detail]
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
      label: '基础伤害加成',
      detail: baseEntries.map(e => e.text).join(' · '),
      count: 1,
      title: baseEntries.map(e => e.title).join('\n'),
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
      0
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
      {pills.map(p => {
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
              compact ? 'px-2 py-0.5 text-[10.5px]' : 'px-2.5 py-1 text-[11px]'
            )}
          >
            <i className="size-1.5 shrink-0 rounded-full bg-[var(--fx)]" />
            <span className="truncate text-muted-foreground">
              {showActor && p.source != null ? `${names[p.source]} · ` : ''}
              {p.label}
            </span>
            {p.detail && (
              <b className="shrink-0 font-semibold tabular-nums text-foreground">{p.detail}</b>
            )}
            {p.count > 1 && (
              <span className="shrink-0 rounded bg-background/80 px-1 text-[10px] font-semibold tabular-nums text-[var(--fx)]">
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
  const [showRaw, setShowRaw] = useState(false)
  const c = hit.calc
  const kind = hitKind(hit)

  const pills = useMemo(
    () => (hit.shared ? [] : buildBuffPills(hit.applied ?? hit.bonuses, names, c)),
    [hit.shared, hit.applied, hit.bonuses, names, c]
  )

  const presentKinds = useMemo(() => {
    const set = new Set(pills.map(p => p.kind))
    return kindOrder.filter(k => set.has(k))
  }, [pills])

  const contributors = hit.shared ? (hit.contributors ?? []) : []
  const totalWeight =
    contributors.reduce((sum: number, p: any) => sum + (Number(p?.mult) || 0), 0) || 1

  const snapshotItems = useMemo(() => {
    if (!c) return [] as Array<{ label: string; value: string }>
    const items: Array<{ label: string; value: string }> = []
    if (c.talent && Number.isFinite(c.total_scaling)) {
      const statLabel = c.use_def
        ? '防御力'
        : c.use_hp
          ? '生命上限'
          : c.use_em
            ? '精通基数'
            : '攻击力'
      items.push({ label: statLabel, value: numeric.format(c.total_scaling) })
    }
    if (Number.isFinite(c.em)) {
      items.push({ label: '元素精通', value: numeric.format(c.em) })
    }
    if (Number.isFinite(c.cr) || Number.isFinite(c.cd)) {
      const crText = Number.isFinite(c.cr) ? percent(c.cr) : '—'
      const cdText = Number.isFinite(c.cd) ? percent(c.cd) : '—'
      items.push({ label: '暴击 / 暴伤', value: `${crText} / ${cdText}` })
    }
    if (Number.isFinite(c.res)) {
      items.push({ label: '实际抗性', value: percent(c.res) })
    }
    if (Number.isFinite(c.ignore_def) && c.ignore_def > 0) {
      items.push({ label: '无视防御', value: percent(c.ignore_def) })
    } else if (Number.isFinite(c.def_adj) && c.def_adj !== 0 && !(c.ignore_def >= 1)) {
      items.push({ label: '防御修正', value: percent(c.def_adj) })
    }
    if (Number.isFinite(c.amp_mult_total) && c.amp_mult_total) {
      items.push({ label: '总增幅', value: `×${Number(c.amp_mult_total.toFixed(4))}` })
    }
    if (Number.isFinite(c.elevation_bonus) && c.elevation_bonus) {
      items.push({ label: '提升', value: percent(c.elevation_bonus) })
    }
    return items
  }, [c])

  const aura = hit.aura
  const beforeText = aura ? auraText(aura.before) : ''
  const afterText = aura ? auraText(aura.after) : ''
  const auraChanged = aura && beforeText !== afterText

  return (
    <div className="mt-2 space-y-3 rounded-xl border border-border/70 bg-card p-3">
      {/* Band 1: Context & Aura Strip */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="inline-flex items-center rounded-md bg-muted/60 px-2 py-0.5 tabular-nums text-muted-foreground">
          第 <b className="mx-0.5 font-semibold text-foreground">{hit.frame}</b> 帧
          {hit.sourceFrame != null && hit.sourceFrame !== hit.frame && (
            <span className="ml-1 text-muted-foreground">· 快照帧 {hit.sourceFrame}</span>
          )}
        </span>

        {hit.target != null && (
          <span className="inline-flex items-center rounded-md bg-muted/60 px-2 py-0.5 text-muted-foreground">
            目标 <b className="ml-1 font-semibold tabular-nums text-foreground">{hit.target}</b>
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
                : 'bg-muted/60 text-muted-foreground'
            )}
          >
            元素底：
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
                ? 'border border-teal-500/25 bg-teal-500/10 text-teal-800 dark:text-teal-200'
                : 'bg-muted/60 text-muted-foreground'
            )}
          >
            {aura.applied ? `附着 ${numeric.format(aura.applied / 25)}U` : '未附着（冷却）'}
          </span>
        )}

        {aura?.triggers?.length > 0 && (
          <span className="inline-flex items-center rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 font-medium text-primary">
            触发 {aura.triggers.map(reactionName).join('、')}
          </span>
        )}

        {kind !== 'ordinary' && (
          <span className="inline-flex items-center rounded-md bg-muted/60 px-2 py-0.5 text-muted-foreground">
            不计普通增伤
          </span>
        )}

        {(kind === 'stellar' || kind === 'lunar') && c?.talent === 0 && (
          <span className="inline-flex items-center rounded-md bg-muted/60 px-2 py-0.5 text-muted-foreground">
            仅固定伤害
          </span>
        )}
      </div>

      {/* Band 2: Buff Pills or Shared Reaction Contributors */}
      {hit.shared ? (
        <div className="space-y-2 border-t border-border/60 pt-2.5">
          {!contributors.length ? (
            <p className="text-xs text-muted-foreground">
              这次反应按多人的贡献结算，日志不足以核实各自的数值。
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span className="font-medium text-foreground">多人共算贡献权重</span>
                <span>记在 {names[hit.index]} 名下 · 各自判定暴击后加权合计再算抗性</span>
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
                      title={`${names[p.index]} 权重 ${percent(Number(p?.mult) || 0)}`}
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
                          <i
                            className="size-2 shrink-0 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                          {names[p.index]}
                          {p.level ? (
                            <span className="font-normal text-muted-foreground">Lv.{p.level}</span>
                          ) : null}
                        </span>
                        <span className="rounded bg-background/80 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-foreground">
                          权重 {Number.isFinite(p.mult) ? percent(p.mult) : '—'}
                        </span>
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {Number.isFinite(p.em) ? `精通 ${numeric.format(p.em)}` : '精通 —'} ·{' '}
                          {Number.isFinite(p.cr) ? `暴击 ${percent(p.cr)}` : '暴击 —'} ·{' '}
                          {Number.isFinite(p.cd) ? `暴伤 ${percent(p.cd)}` : '暴伤 —'}
                        </span>
                        <span className="ml-auto inline-flex items-center gap-1.5 tabular-nums font-semibold text-primary">
                          {p.crit && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              暴击
                            </span>
                          )}
                          {Number.isFinite(p.damage) ? numeric.format(p.damage) : '—'} ×{' '}
                          {Number.isFinite(p.mult) ? percent(p.mult) : '—'}
                        </span>
                      </div>
                      {contribPills.length > 0 && (
                        <BuffPills
                          pills={contribPills}
                          names={names}
                          ownerIndex={p.index}
                          hideOwner
                          compact
                        />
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
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-foreground">
              生效增益
              {pills.length > 0 && (
                <span className="ml-1 font-normal tabular-nums text-muted-foreground">
                  ({pills.length})
                </span>
              )}
            </span>
            {presentKinds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground">
                {presentKinds.map(k => (
                  <span key={k} className={cn(`fx-${k}`, 'inline-flex items-center gap-1')}>
                    <i className="size-1.5 rounded-full bg-[var(--fx)]" />
                    {typeLabels[k]}
                  </span>
                ))}
              </div>
            )}
          </div>
          {pills.length > 0 ? (
            <BuffPills pills={pills} names={names} ownerIndex={hit.index} hideOwner />
          ) : (
            <p className="text-[11px] text-muted-foreground">无额外生效增益</p>
          )}
        </div>
      )}

      {/* Band 3: Key Snapshot Strip + Collapsible Raw Params */}
      <div className="space-y-2 border-t border-border/60 pt-2.5">
        {!c ? (
          <p className="text-[11px] text-muted-foreground">缺少本击计算记录</p>
        ) : (
          snapshotItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-muted/45 px-2.5 py-1.5 text-[11px]">
              {snapshotItems.map(item => (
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
              onClick={() => setShowRaw(v => !v)}
              aria-expanded={showRaw}
              className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-primary"
            >
              <ChevronDown
                className={cn('size-3.5 transition-transform duration-150', showRaw && 'rotate-180')}
              />
              原始引擎参数 ({mathRows.length})
            </button>
            {showRaw && (
              <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg border border-border/60 bg-muted/25 px-2.5 py-2 text-[11px] sm:grid-cols-4 md:grid-cols-6">
                {mathRows.map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="truncate text-[10.5px] text-muted-foreground">{k}</dt>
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
