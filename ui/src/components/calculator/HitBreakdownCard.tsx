import React, { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Sparkle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { nth } from '@/components/common/Motion'
import { ElementIcon } from './PartyArt'
import { hitActionLabel } from '@/components/timeline/hit-effects'
import { hitKind, hitLabel, hitSourceName } from '@shared/combat/hit-labels.ts'
import { damageFormula } from '@shared/combat/hit-formula.ts'
import { elementNames, reactions } from '@shared/labels.ts'
import { fmt } from '@shared/format.ts'
import { getLocale, localizeElement, translate, useT } from '@/lib/i18n'
import '@/lib/locales/analysis'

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

function hitTitle(hit: any, char: any) {
  const kind = hitKind(hit)
  if (hit.shared || kind === 'transform') return hitLabel(hit)
  const action = kind === 'ordinary' ? hitSourceName(hit, char) : hitActionLabel(hit, char)
  const reaction = reactions[hit.reaction]
  return reaction && reaction !== action ? action + ' · ' + reaction : action
}

function stageTooltip(stage: any, idx: number, hit: any) {
  const locale = getLocale()
  const c = hit.calc
  const exact = Number.isFinite(stage.operand?.value) ? String(Number(stage.operand.value.toFixed(6))) : '—'
  const lines = [`${stage.label}：${idx === 0 ? exact : `${stage.op}${exact}`}`]
  if (c) {
    if (stage.label === '普通增伤' && Number.isFinite(c.ele_per) && Number.isFinite(c.bonus_dmg)) {
      const elem = elementNames[hit.element]
        ? localizeElement(hit.element, locale)
        : translate(locale, 'hit.elemPrefix')
      lines.push(
        translate(locale, 'hitCard.tipDmgBonus', {
          elem,
          elemPct: pct(c.ele_per),
          genPct: pct(c.bonus_dmg - c.ele_per),
        }),
      )
    } else if (stage.label === '抗性' && Number.isFinite(c.res)) {
      lines.push(translate(locale, 'hitCard.tipRes', { pct: pct(c.res) }))
    } else if (stage.label === '暴击' && hit.crit && Number.isFinite(c.cd)) {
      lines.push(translate(locale, 'hitCard.tipCd', { pct: pct(c.cd) }))
    } else if (stage.label === '防御' && c.ignore_def) {
      lines.push(translate(locale, 'hitCard.tipIgnoreDef', { pct: pct(c.ignore_def) }))
    } else if (stage.label === '反应增伤' && Number.isFinite(c.react_bonus)) {
      lines.push(translate(locale, 'hitCard.tipReactBonus', { pct: pct(c.react_bonus) }))
    }
  }
  return lines.join('\n')
}

export function FrameHitPicker({
  hits,
  selectedHit,
  chars,
  names,
  onSelectHit,
}: {
  hits: any[]
  selectedHit: number
  chars: any[]
  names: string[]
  onSelectHit: (h: any) => void
}) {
  const t = useT()
  const hit = hits[selectedHit] ?? hits[0]
  const mixedActors = hits.some((h) => h.index !== hit.index)
  const mixedTargets = hits.some((h) => h.target !== hit.target)
  const mixedReactions = hits.some((h) => h.reaction !== hit.reaction)
  return (
    <div
      role="group"
      aria-label={t('hitCard.pickerAria')}
      className="flex min-w-0 max-w-full items-center gap-1 overflow-x-auto overflow-y-hidden rounded-lg bg-muted/75 p-0.5 thin-scrollbar"
    >
      <span className="shrink-0 px-1.5 text-[0.65625rem] text-muted-foreground">
        {t('hitCard.pickerCount', { count: hits.length })}
      </span>
      {hits.map((h, hi) => {
        const active = hi === selectedHit
        const actor = h.shared ? t('analysis.shared') : names[h.index]
        const title = hitTitle(h, chars[h.index])
        return (
          <button
            key={hi}
            type="button"
            aria-pressed={active}
            aria-label={`${actor} · ${title} · ${t('analysis.target', { id: h.target })} · ${fmt(h.damage)}`}
            onClick={() => onSelectHit(h)}
            className={cn(
              'cursor-pointer whitespace-nowrap rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors',
              active
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:bg-card hover:text-foreground',
            )}
          >
            {hi + 1} · {mixedActors && actor + ' · '}
            {mixedReactions ? title : hitActionLabel(h, chars[h.index])}
            {mixedTargets && ' · ' + t('analysis.target', { id: h.target })} {fmt(h.damage)}
          </button>
        )
      })}
    </div>
  )
}

export function HitBreakdownCard({
  hit,
  hits = [],
  selectedHit = 0,
  frame = hit.frame,
  isPrevious = false,
  showHitPicker = true,
  chars,
  names,
  hasPrev = false,
  hasNext = false,
  onPrevHit,
  onNextHit,
  onSelectHit,
  onDetail,
}: {
  hit: any
  hits?: any[]
  selectedHit?: number
  frame?: number
  isPrevious?: boolean
  showHitPicker?: boolean
  chars: any[]
  names: string[]
  hasPrev?: boolean
  hasNext?: boolean
  onPrevHit?: () => void
  onNextHit?: () => void
  onSelectHit?: (h: any) => void
  onDetail: () => void
}) {
  const t = useT()
  const kind = hitKind(hit)
  const stellar = kind === 'stellar'
  const hitElement = hit.element || chars[hit.index]?.element
  const formula: any = useMemo(() => damageFormula(hit, names), [hit, names])
  const actorName = hit.shared ? t('analysis.shared') : names[hit.index]
  const sourceTitle = hitTitle(hit, chars[hit.index])
  // The formula plays only when the user steps to a hit; scrubbing or playback changes hits too fast for it.
  const [steps, setSteps] = useState(0)
  const step = (go: () => void) => () => {
    setSteps((n) => n + 1)
    go()
  }
  const bump = steps > 0 && 'mo-bump'

  return (
    <div className="text-xs">
      {/* Merged hit readout + navigation + multi-hit switcher */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {(onPrevHit || onNextHit) && (
          <div className="inline-flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label={t('hitCard.prevAria')}
              title={t('hitCard.prevTitle')}
              disabled={!hasPrev}
              onClick={onPrevHit && step(onPrevHit)}
              className="inline-grid size-7 place-items-center rounded-md border border-border bg-background text-foreground transition-colors hover:border-primary/50 hover:bg-accent hover:text-primary disabled:opacity-35"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              aria-label={t('hitCard.nextAria')}
              title={t('hitCard.nextTitle')}
              disabled={!hasNext}
              onClick={onNextHit && step(onNextHit)}
              className="inline-grid size-7 place-items-center rounded-md border border-border bg-background text-foreground transition-colors hover:border-primary/50 hover:bg-accent hover:text-primary disabled:opacity-35"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={isPrevious && onSelectHit ? () => onSelectHit(hit) : onDetail}
          title={isPrevious && onSelectHit ? t('hitCard.prevJumpTitle') : t('hitCard.formulaTitle')}
          className="shrink-0 cursor-pointer rounded-md bg-accent px-2 py-0.5 text-[0.71875rem] font-semibold tabular-nums text-accent-foreground transition-colors hover:brightness-95"
        >
          {isPrevious && (onSelectHit ? t('hitCard.reviewPrev') : t('hitCard.prevPrefix'))}
          {clock(frame)} · {t('analysis.frame', { frame })}
        </button>

        <div className={cn('flex min-w-0 items-center gap-1.5', hitElement)}>
          {stellar ? (
            <Sparkle
              aria-hidden="true"
              className="size-3.5 shrink-0 text-[var(--tone,var(--primary))]"
              fill="currentColor"
            />
          ) : hitElement ? (
            <ElementIcon element={hitElement} className="size-3.5 shrink-0" />
          ) : null}
          <span className="truncate text-[0.84375rem] font-semibold text-foreground">
            {actorName} · {sourceTitle}
          </span>
        </div>

        <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
          {t('analysis.target', { id: hit.target })}
        </span>
        {hit.crit && (
          <span className="shrink-0 rounded-md border border-[var(--warning-border)] bg-[var(--warning-soft)] px-1.5 py-0.5 text-[0.6875rem] font-semibold text-[var(--warning)]">
            {t('analysis.crit')}
          </span>
        )}
        {kind !== 'ordinary' && (
          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground">
            {t('hitCard.noDmgBonus')}
          </span>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onDetail}
            title={t('hitCard.openFormulaTitle')}
            className={cn(
              hitElement,
              'cursor-pointer font-figure text-xl font-extrabold leading-none tabular-nums text-[var(--tone,var(--primary))] hover:underline',
            )}
          >
            {fmt(hit.damage)}
          </button>
          <button
            type="button"
            onClick={onDetail}
            className="cursor-pointer rounded-lg bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/18"
          >
            {t('hitCard.fullFormula')}
          </button>
        </div>
      </div>

      {showHitPicker && hits.length > 1 && onSelectHit && (
        <div className="mt-1.5">
          <FrameHitPicker hits={hits} selectedHit={selectedHit} chars={chars} names={names} onSelectHit={onSelectHit} />
        </div>
      )}

      {/* Centered formula tray */}
      <div className="mt-2">
        {formula.stages?.length > 0 ? (
          <div
            role="button"
            tabIndex={0}
            onClick={onDetail}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onDetail()
              }
            }}
            title={t('hitCard.openFormulaTitle')}
            className="group cursor-pointer overflow-x-auto overflow-y-hidden rounded-xl border border-border/70 bg-muted/45 px-3 py-2 transition-colors hover:border-primary/40 hover:bg-muted/70 thin-scrollbar"
          >
            <div key={steps} className="mx-auto flex w-fit items-center gap-1.5 sm:gap-2">
              {formula.stages.map((stage: any, idx: number) => (
                <React.Fragment key={`${stage.label}-${idx}`}>
                  {idx > 0 && (
                    <span className="shrink-0 select-none text-xs font-semibold text-muted-foreground/80">
                      {stage.op}
                    </span>
                  )}
                  <div
                    title={stageTooltip(stage, idx, hit)}
                    style={nth(idx)}
                    className={cn(
                      bump,
                      'min-w-[4rem] shrink-0 rounded-lg border border-border/80 bg-card px-2.5 py-1 text-center shadow-[0_0.0625rem_0.125rem_rgba(15,23,42,0.03)] transition-colors group-hover:border-border',
                    )}
                  >
                    <div className="text-[0.65625rem] leading-tight text-muted-foreground">{stage.label}</div>
                    <div className="mt-0.5 text-[0.8125rem] font-semibold leading-tight tabular-nums text-foreground">
                      {formatStageValue(stage.operand?.value, idx === 0, stage.op)}
                    </div>
                  </div>
                </React.Fragment>
              ))}
              <span className="shrink-0 select-none px-0.5 text-sm font-semibold text-muted-foreground">=</span>
              <div
                style={nth(formula.stages.length + 1)}
                className={cn(
                  bump,
                  'min-w-[5.25rem] shrink-0 rounded-lg border border-primary/25 bg-accent px-3 py-1 text-center shadow-[0_0.0625rem_0.125rem_rgba(8,126,121,0.06)]',
                )}
              >
                <div className="text-[0.625rem] font-medium leading-tight text-accent-foreground/80">
                  {t('hitCard.finalDamage')}
                </div>
                <div className="mt-0.5 text-sm font-bold leading-tight tabular-nums text-accent-foreground">
                  {fmt(hit.damage)}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex min-h-[3.375rem] items-center justify-center rounded-xl border border-border/60 bg-muted/45 px-3 text-xs text-muted-foreground">
            {formula.limits?.length ? formula.limits.join(' ') : t('hitCard.missingCalc')}
          </div>
        )}
      </div>
    </div>
  )
}
