import React, { useMemo } from 'react'
import { cn } from '@/lib/utils'
import { abilityName } from '@public/ability-names.ts'
import { hitKind, hitSourceLabel, hitSourceName } from '@public/bonuses.ts'
import { damageFormula } from '@public/hit-formula.ts'
import { elementNames, fmt, reactions } from '@public/ui.ts'

const numFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const multFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 })
const pct = (n: number) => `${Number((100 * n).toFixed(1))}%`
const clock = (f: number) => (f / 60).toFixed(2) + 's'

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

export function HitBreakdownCard({
  hit,
  hits = [],
  selectedHit = 0,
  frame = hit.frame,
  chars,
  names,
  onSelectHit,
  onDetail,
}: {
  hit: any
  hits?: any[]
  selectedHit?: number
  frame?: number
  chars: any[]
  names: string[]
  onSelectHit?: (h: any) => void
  onDetail: () => void
}) {
  const kind = hitKind(hit)
  const formula: any = useMemo(() => damageFormula(hit, names), [hit, names])
  const actorName = hit.shared ? '多人共算' : names[hit.index]
  const sourceTitle =
    reactions[hit.ability] ||
    (kind === 'ordinary'
      ? hitSourceName(hit, chars[hit.index])
      : abilityName(chars[hit.index]?.id, hit.ability, hit.tag))

  return (
    <div className="text-xs">
      {/* Merged compact top bar */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <button
          type="button"
          onClick={onDetail}
          title="查看代入公式与复算差值"
          className="shrink-0 cursor-pointer rounded-md bg-primary/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-primary transition-colors hover:bg-primary/15"
        >
          {clock(frame)} · {frame} 帧
        </button>

        <div className="flex min-w-0 items-center gap-1.5">
          {!hit.shared && chars[hit.index]?.element && (
            <i
              className={cn(
                chars[hit.index].element,
                'size-2 shrink-0 rounded-full bg-[var(--tone,#087e79)]'
              )}
            />
          )}
          <span className="truncate text-[13px] font-semibold text-foreground">
            {actorName} · {sourceTitle}
          </span>
        </div>

        <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
          目标 {hit.target}
        </span>
        {hit.crit && (
          <span className="shrink-0 rounded-md border border-amber-300/70 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300">
            暴击
          </span>
        )}
        {kind !== 'ordinary' && (
          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
            不计普通增伤
          </span>
        )}

        {hits.length > 1 && onSelectHit && (
          <div className="flex min-w-0 max-w-full items-center gap-1 overflow-x-auto overflow-y-hidden rounded-lg bg-muted/80 p-0.5 thin-scrollbar">
            {hits.map((h, hi) => {
              const active = hi === selectedHit
              return (
                <button
                  key={hi}
                  type="button"
                  aria-pressed={active}
                  aria-label={`${names[h.index]} · ${hitSourceLabel(h, chars[h.index])} · 目标 ${h.target} · ${fmt(h.damage)}`}
                  onClick={() => onSelectHit(h)}
                  className={cn(
                    'cursor-pointer whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
                    active
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : 'text-muted-foreground hover:bg-card hover:text-foreground'
                  )}
                >
                  {hi + 1} · {hitSourceLabel(h, chars[h.index])} {fmt(h.damage)}
                </button>
              )
            })}
          </div>
        )}

        <button
          type="button"
          onClick={onDetail}
          className="ml-auto shrink-0 cursor-pointer rounded-lg bg-primary/8 px-2.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/15"
        >
          完整公式 ›
        </button>
      </div>

      {/* Centered, upscaled formula tray */}
      <div className="mt-2.5">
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
            className="group cursor-pointer overflow-x-auto overflow-y-hidden rounded-xl border border-border/60 bg-muted/45 px-3 py-2.5 transition-colors hover:border-primary/35 hover:bg-muted/65 thin-scrollbar"
          >
            <div className="mx-auto flex w-fit items-center gap-1.5 sm:gap-2">
              {formula.stages.map((stage: any, idx: number) => (
                <React.Fragment key={`${stage.label}-${idx}`}>
                  {idx > 0 && (
                    <span className="shrink-0 select-none text-xs font-semibold text-muted-foreground/80">
                      {stage.op}
                    </span>
                  )}
                  <div
                    title={stageTooltip(stage, idx, hit)}
                    className="min-w-[68px] shrink-0 rounded-lg border border-border/80 bg-card px-3 py-1.5 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors group-hover:border-border"
                  >
                    <div className="text-[11px] leading-tight text-muted-foreground">{stage.label}</div>
                    <div className="mt-0.5 text-sm font-semibold leading-tight tabular-nums text-foreground">
                      {formatStageValue(stage.operand?.value, idx === 0, stage.op)}
                    </div>
                  </div>
                </React.Fragment>
              ))}
              <span className="shrink-0 select-none px-0.5 text-sm font-semibold text-muted-foreground">=</span>
              <div className="min-w-[88px] shrink-0 rounded-lg border border-primary/25 bg-accent px-3.5 py-1.5 text-center shadow-[0_1px_2px_rgba(8,126,121,0.06)]">
                <div className="text-[10px] font-medium leading-tight text-accent-foreground/80">最终伤害</div>
                <div className="mt-0.5 text-[15px] font-bold leading-tight tabular-nums text-accent-foreground">
                  {fmt(hit.damage)}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex min-h-[64px] items-center justify-center rounded-xl border border-border/60 bg-muted/45 px-3 text-xs text-muted-foreground">
            {formula.limits?.length ? formula.limits.join(' ') : '缺少本击计算记录'}
          </div>
        )}
      </div>
    </div>
  )
}
