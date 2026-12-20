import React, { useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import { abilityName } from '@public/ability-names.ts'
import { hitKind, hitSourceName } from '@public/bonuses.ts'
import { damageFormula } from '@public/hit-formula.ts'
import { elementNames, fmt, reactions } from '@public/ui.ts'

const typeLabels: Record<string, string> = {
  team: '队伍',
  skill: '技能',
  weapon: '武器',
  set: '圣遗物',
}

const numFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const multFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 })
const pct = (n: number) => `${Number((100 * n).toFixed(1))}%`

function formatStageValue(value: number, isBase: boolean, op?: string) {
  if (!Number.isFinite(value)) return '—'
  if (isBase || op === '+') {
    const abs = Math.abs(value)
    return abs >= 100 ? fmt(value) : numFmt.format(value)
  }
  return `×${multFmt.format(value)}`
}

function stageTooltip(stage: any, idx: number, hit: any) {
  const c = hit.calc
  const exact = Number.isFinite(stage.operand?.value) ? String(Number(stage.operand.value.toFixed(6))) : '—'
  const lines = [`${stage.label}：${idx === 0 ? exact : `${stage.op}${exact}`}`]
  if (c) {
    if (stage.label === '普通增伤' && Number.isFinite(c.ele_per) && Number.isFinite(c.bonus_dmg)) {
      const elem = elementNames[hit.element] ?? '元素'
      lines.push(`${elem}伤 ${pct(c.ele_per)} + 通用 ${pct(c.bonus_dmg - c.ele_per)}`)
    } else if (stage.label === '抗性' && Number.isFinite(c.res)) {
      lines.push(`实际抗性 ${pct(c.res)}`)
    } else if (stage.label === '暴击' && hit.crit && Number.isFinite(c.cd)) {
      lines.push(`暴击伤害 ${pct(c.cd)}`)
    } else if (stage.label === '防御' && c.ignore_def) {
      lines.push(`无视防御 ${pct(c.ignore_def)}`)
    } else if (stage.label === '反应增伤' && Number.isFinite(c.react_bonus)) {
      lines.push(`反应增伤 ${pct(c.react_bonus)}`)
    }
  }
  return lines.join('\n')
}

interface BuffPill {
  key: string
  kind: string
  source?: number
  label: string
  detail: string
  count: number
  title: string
}

function collectBuffs(hit: any, names: string[]): BuffPill[] {
  const raw = hit.shared
    ? (hit.contributors ?? []).flatMap((p: any) => p.applied ?? [])
    : (hit.applied ?? hit.bonuses ?? [])
  const map = new Map<string, BuffPill>()
  for (const m of raw) {
    if (!m) continue
    const kind = m.kind ?? 'skill'
    const label = String(m.label ?? '')
    const detail = String(m.detail ?? '')
    const key = `${kind}|${m.source ?? ''}|${label}|${detail}`
    const existing = map.get(key)
    if (existing) {
      existing.count += 1
      continue
    }
    const actor = m.source != null ? names[m.source] : ''
    const title = [[typeLabels[kind], actor, label].filter(Boolean).join(' · '), detail]
      .filter(Boolean)
      .join(' ')
    map.set(key, {
      key,
      kind,
      source: m.source,
      label,
      detail,
      count: 1,
      title,
    })
  }
  return [...map.values()]
}

export function HitBreakdownCard({
  hit,
  chars,
  names,
  onDetail,
}: {
  hit: any
  chars: any[]
  names: string[]
  onDetail: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const hitKey = `${hit.frame}-${hit.index}-${hit.target}-${hit.ability}-${hit.damage}`
  const [prevKey, setPrevKey] = useState(hitKey)
  if (prevKey !== hitKey) {
    setPrevKey(hitKey)
    setExpanded(false)
  }

  const kind = hitKind(hit)
  const formula: any = useMemo(() => damageFormula(hit, names), [hit, names])
  const buffs = useMemo(() => collectBuffs(hit, names), [hit, names])
  const actorName = hit.shared ? '多人共算' : names[hit.index]
  const sourceTitle =
    reactions[hit.ability] ||
    (kind === 'ordinary'
      ? hitSourceName(hit, chars[hit.index])
      : abilityName(chars[hit.index]?.id, hit.ability, hit.tag))

  const contributors = hit.shared ? (hit.contributors ?? []) : []
  const totalWeight = contributors.reduce((s: number, p: any) => s + (Number(p.mult) || 0), 0) || 1
  const reactionLabel = kind === 'stellar' ? '星反应增伤' : '月反应增伤'

  return (
    <div className="mt-2 space-y-1.5 border-t border-border/60 pt-2 text-xs">
      {/* Fixed single-line header */}
      <div className="flex h-5 items-center gap-1.5">
        <span className="min-w-0 truncate font-semibold text-foreground">
          {actorName} · {sourceTitle}
        </span>
        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          目标 {hit.target}
        </span>
        {hit.crit && (
          <span className="shrink-0 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
            暴击
          </span>
        )}
        {kind !== 'ordinary' && (
          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
            不计普通增伤
          </span>
        )}
        <button
          type="button"
          onClick={onDetail}
          className="ml-auto shrink-0 cursor-pointer font-semibold text-primary hover:underline"
        >
          完整公式 ›
        </button>
      </div>

      {/* Fixed-height visual multiplier pipeline */}
      {formula.stages?.length > 0 ? (
        <div
          role="button"
          tabIndex={0}
          onClick={onDetail}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onDetail()
            }
          }}
          title="点击查看完整代入公式与复算差值"
          className="flex h-[40px] cursor-pointer items-center gap-1 overflow-x-auto thin-scrollbar"
        >
          {formula.stages.map((stage: any, idx: number) => (
            <React.Fragment key={`${stage.label}-${idx}`}>
              {idx > 0 && (
                <span className="shrink-0 select-none text-[11px] font-semibold text-muted-foreground">
                  {stage.op}
                </span>
              )}
              <div
                title={stageTooltip(stage, idx, hit)}
                className="shrink-0 rounded-md border border-border/80 bg-white px-2 py-0.5 text-center leading-tight"
              >
                <div className="text-[10px] text-muted-foreground">{stage.label}</div>
                <div className="text-xs font-semibold tabular-nums text-foreground">
                  {formatStageValue(stage.operand?.value, idx === 0, stage.op)}
                </div>
              </div>
            </React.Fragment>
          ))}
          <span className="shrink-0 select-none text-[11px] font-semibold text-muted-foreground">=</span>
          <div className="shrink-0 rounded-md bg-[#e8f5f3] px-2 py-1 text-xs font-bold tabular-nums text-[#076960]">
            {fmt(hit.damage)}
          </div>
        </div>
      ) : (
        <div className="flex h-[40px] items-center text-[11px] text-muted-foreground">
          {formula.limits?.length ? formula.limits.join(' ') : '缺少本击计算记录'}
        </div>
      )}

      {/* Buffs & shared contributors: fixed 1-line strip when collapsed, full grid when expanded */}
      {!expanded ? (
        <div className="flex h-7 items-center gap-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto thin-scrollbar">
            {contributors.map((p: any, i: number) => {
              const el = chars[p.index]?.element ?? ''
              return (
                <span
                  key={`c-${p.index}-${i}`}
                  title={`${names[p.index]} 权重 ${pct(Number(p.mult) || 0)}`}
                  className={cn(
                    el,
                    'inline-flex shrink-0 items-center gap-1 rounded-full border border-border/70 bg-white px-2 py-0.5 text-[11px] leading-tight'
                  )}
                >
                  <i className="size-1.5 shrink-0 rounded-full bg-[var(--tone,#3574b8)]" />
                  <b className="font-semibold text-foreground">{names[p.index]}</b>
                  <span className="tabular-nums text-muted-foreground">
                    {Math.round((Number(p.mult) || 0) * 100)}%
                  </span>
                </span>
              )
            })}
            {buffs.map(b => {
              const showActor = hit.shared || (b.source != null && b.source !== hit.index)
              return (
                <span
                  key={b.key}
                  title={b.title}
                  className={cn(
                    `fx-${b.kind}`,
                    'inline-flex shrink-0 items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--fx)_22%,white)] bg-[color-mix(in_srgb,var(--fx)_8%,white)] px-2 py-0.5 text-[11px] leading-tight'
                  )}
                >
                  <i className="size-1.5 shrink-0 rounded-full bg-[var(--fx)]" />
                  <span className="text-muted-foreground">
                    {showActor && b.source != null && names[b.source] ? `${names[b.source]} · ` : ''}
                    {b.label}
                  </span>
                  {b.detail && (
                    <b className="shrink-0 font-semibold tabular-nums text-foreground">{b.detail}</b>
                  )}
                  {b.count > 1 && (
                    <span className="shrink-0 rounded bg-white/80 px-1 text-[10px] font-semibold tabular-nums text-[var(--fx)]">
                      ×{b.count}
                    </span>
                  )}
                </span>
              )
            })}
            {contributors.length === 0 && buffs.length === 0 && (
              <span className="text-[11px] text-muted-foreground">无额外命中加成</span>
            )}
          </div>
          {(buffs.length > 0 || contributors.length > 0) && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="shrink-0 cursor-pointer rounded-full border border-dashed border-border bg-white px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-muted"
            >
              {buffs.length > 0 ? `展开 (${buffs.length}) ▾` : '展开详情 ▾'}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-1.5">
          {contributors.length > 0 && (
            <div className="space-y-1 pt-0.5">
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
                {contributors.map((p: any, i: number) => {
                  const el = chars[p.index]?.element ?? ''
                  const width = `${Math.max(0, ((Number(p.mult) || 0) / totalWeight) * 100)}%`
                  return (
                    <div
                      key={`${p.index}-${i}`}
                      className={cn(el, 'h-full bg-[var(--tone,#3574b8)] first:rounded-l-full last:rounded-r-full')}
                      style={{ width }}
                      title={`${names[p.index]} 权重 ${pct(Number(p.mult) || 0)}`}
                    />
                  )
                })}
              </div>
              <div className="flex flex-wrap gap-1">
                {contributors.map((p: any, i: number) => {
                  const el = chars[p.index]?.element ?? ''
                  const stats: string[] = []
                  if (Number.isFinite(p.react_bonus)) stats.push(`${reactionLabel} ${pct(p.react_bonus)}`)
                  if (Number.isFinite(p.em)) stats.push(`精通 ${pct((6 * p.em) / (2000 + p.em))}`)
                  return (
                    <span
                      key={`${p.index}-${i}`}
                      className={cn(
                        el,
                        'inline-flex items-center gap-1 rounded border border-border/70 bg-white px-1.5 py-0.5 text-[11px]'
                      )}
                    >
                      <i className="size-1.5 rounded-full bg-[var(--tone,#3574b8)]" />
                      <b className="font-semibold text-foreground">{names[p.index]}</b>
                      <span className="tabular-nums text-muted-foreground">
                        {Math.round((Number(p.mult) || 0) * 100)}%
                      </span>
                      {stats.length > 0 && (
                        <span className="tabular-nums text-muted-foreground">· {stats.join(' · ')}</span>
                      )}
                      {p.crit && (
                        <span className="rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-700">
                          暴击
                        </span>
                      )}
                    </span>
                  )
                })}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1">
            {buffs.map(b => {
              const showActor = hit.shared || (b.source != null && b.source !== hit.index)
              return (
                <span
                  key={b.key}
                  title={b.title}
                  className={cn(
                    `fx-${b.kind}`,
                    'inline-flex max-w-full items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--fx)_22%,white)] bg-[color-mix(in_srgb,var(--fx)_8%,white)] px-2 py-0.5 text-[11px] leading-tight'
                  )}
                >
                  <i className="size-1.5 shrink-0 rounded-full bg-[var(--fx)]" />
                  <span className="truncate text-muted-foreground">
                    {showActor && b.source != null && names[b.source] ? `${names[b.source]} · ` : ''}
                    {b.label}
                  </span>
                  {b.detail && (
                    <b className="shrink-0 font-semibold tabular-nums text-foreground">{b.detail}</b>
                  )}
                  {b.count > 1 && (
                    <span className="shrink-0 rounded bg-white/80 px-1 text-[10px] font-semibold tabular-nums text-[var(--fx)]">
                      ×{b.count}
                    </span>
                  )}
                </span>
              )
            })}
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="cursor-pointer rounded-full border border-dashed border-border bg-white px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-muted"
            >
              收起 ▴
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
