import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  HelpCircle,
  LocateFixed,
  MousePointer,
  Pin,
  PinOff,
  Snowflake,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { uiScale } from '@/lib/ui-scale'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar, compactName } from '@/components/common/GenshinMedia'
import {
  damageColors,
  hitMetrics,
  hitShape,
  hitStyle,
  reactionPaths,
  timelineHitLabel,
  type CritState,
  type HitShape,
} from './timelineHits'
import { FrostSealFrame } from './FrostSealFrame'
import { resolveHitEffects, hitsMatchingEffect, hitActionLabel } from './hitEffects'
export { matchHitEffects, hitsMatchingEffect, type HitEffectMatch } from './hitEffects'
import { FrameHitsDialog } from './FrameHitsDialog'
import { FrameHitPicker, HitBreakdownCard } from './HitBreakdownCard'
import { ElementIcon } from './PartyArt'
import {
  FX_ROW_H,
  FX_RULER_H,
  MIN_SPAN_FRAMES,
  PixiEffectsCanvas,
  PixiEffectsRuler,
  PixiRotationCanvas,
  computeDamageStack,
  createHoverBus,
  useDarkClass,
} from './PixiTimeline'
import { EnergyPanelView } from './EnergyPanels'
import { AuraLogView } from './AuraLogView'
import { auraText } from '@shared/combat/aura.ts'
import { formatEffectDetail } from '@shared/combat/effect-labels.ts'
import { reactionRows } from '@shared/combat/hit-labels.ts'
import { energyTracks } from '@shared/combat/energy-tracks.ts'
import {
  actionTitle,
  atFrame,
  collapseActions,
  effectRows,
  mechanicBreakdown,
  resistanceNotes,
  turnLabel,
  turns,
} from '@shared/combat/timeline.ts'
import { dec, fmt } from '@shared/format.ts'
import { elementNames, reactions } from '@shared/labels.ts'
import { getLocale, i18n, localizeElement, localizeReaction, translate, useT } from '@/lib/i18n'
import '@/lib/locales/analysis'

const typeKeys = ['skill', 'set', 'weapon', 'team'] as const
const PINNED_ROW_H = 24
const MAX_PINNED_ROWS = 3

type LensMode = 'buff' | 'energy' | 'aura'
type CabinMode = 'collapsed' | 'compact' | 'expanded'
type SortMode = 'char' | 'time' | 'uptime'

function HintTooltip({
  content,
  children,
  side = 'top',
  align = 'center',
  contentClassName,
}: {
  content: React.ReactNode
  children: React.ReactElement
  side?: React.ComponentPropsWithoutRef<typeof TooltipContent>['side']
  align?: React.ComponentPropsWithoutRef<typeof TooltipContent>['align']
  contentClassName?: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align={align} className={contentClassName}>
        {content}
      </TooltipContent>
    </Tooltip>
  )
}

export function computeRowCoverage(
  spans: { start: number; end: number; instant: boolean }[],
  start: number,
  end: number,
) {
  const spanLen = Math.max(0, end - start)
  const visibleNonInstant = spans.filter((s) => !s.instant && s.end > start && s.start < end)
  const covered = visibleNonInstant.reduce(
    (sum, s) => sum + Math.max(0, Math.min(end, s.end) - Math.max(start, s.start)),
    0,
  )
  const ratio = spanLen > 0 ? covered / spanLen : 0
  const uptimePct = Math.round(ratio * 100)
  const instantCount = spans.filter((s) => s.instant && s.start >= start && s.start <= end).length
  const hasGap = visibleNonInstant.length > 1
  const isAlwaysOn = instantCount === 0 && !hasGap && visibleNonInstant.length === 1 && ratio >= 0.96
  return { ratio, uptimePct, instantCount, hasGap, isAlwaysOn }
}

export function filterUnpinnedRows<T extends { rowKey: string }>(rows: T[], pinnedKeySet: ReadonlySet<string>): T[] {
  if (pinnedKeySet.size === 0) return rows
  return rows.filter((m) => !pinnedKeySet.has(m.rowKey))
}

function buildActiveIntervals(
  activeSeries: { frame: number; data: number }[] | null | undefined,
  groups: { index: number; start: number; end: number }[],
  total: number,
) {
  const raw = activeSeries?.length
    ? activeSeries.map((pt, i) => ({
        index: pt.data,
        start: pt.frame,
        end: activeSeries[i + 1]?.frame ?? total,
      }))
    : groups.map((g) => ({ index: g.index, start: g.start, end: g.end }))
  return raw.filter((iv) => iv.end > iv.start).sort((a, b) => a.start - b.start)
}

export function describeRowScope(
  row: { kind: string; source?: number | null; shield?: boolean; items?: any[] },
  chars: { name: string }[],
  activeIntervals: { index: number; start: number; end: number }[],
): string {
  if (row.kind === 'energy' || row.kind === 'aura') return ''
  if (row.shield || row.items?.some((e: any) => e.shield)) return ''
  const charItems = (row.items ?? []).filter(
    (e: any) => e.recipient != null && Number.isFinite(e.start) && Number.isFinite(e.end) && e.end > e.start,
  )
  if (!charItems.length) return ''
  if (row.kind === 'weapon' && charItems.every((e: any) => e.end - e.start === 1)) return ''

  let minStart = Infinity
  let maxEnd = -Infinity
  const recipientSet = new Set<number>()
  const boundarySet = new Set<number>()
  for (const item of charItems) {
    if (item.start < minStart) minStart = item.start
    if (item.end > maxEnd) maxEnd = item.end
    recipientSet.add(item.recipient)
    boundarySet.add(item.start)
    boundarySet.add(item.end)
  }
  for (const iv of activeIntervals) {
    if (iv.end <= minStart) continue
    if (iv.start >= maxEnd) break
    if (iv.start > minStart && iv.start < maxEnd) boundarySet.add(iv.start)
    if (iv.end > minStart && iv.end < maxEnd) boundarySet.add(iv.end)
  }
  const boundaries = [...boundarySet].sort((a, b) => a - b)

  let totalFrames = 0
  let recipientSumFrames = 0
  let fullTeamFrames = 0
  let teammatesFrames = 0
  let knownActiveFrames = 0
  let onFieldOnlyFrames = 0
  let hasOnFieldFrames = 0
  let offFieldOnlyFrames = 0
  let ivPtr = 0

  for (let i = 0; i < boundaries.length - 1; i++) {
    const a = boundaries[i]
    const b = boundaries[i + 1]
    const len = b - a
    if (len <= 0) continue

    const cur = new Set<number>()
    for (const item of charItems) {
      if (item.start <= a && item.end >= b) cur.add(item.recipient)
    }
    if (cur.size === 0) continue

    while (ivPtr < activeIntervals.length && activeIntervals[ivPtr].end <= a) ivPtr++
    const iv = activeIntervals[ivPtr]
    const act = iv && iv.start <= a && iv.end >= b ? iv.index : null

    totalFrames += len
    recipientSumFrames += len * cur.size
    if (chars.length > 1 && cur.size >= chars.length) fullTeamFrames += len
    if (row.source != null && chars.length > 2 && cur.size === chars.length - 1 && !cur.has(row.source)) {
      teammatesFrames += len
    }
    if (act != null) {
      knownActiveFrames += len
      if (cur.size === 1 && cur.has(act)) onFieldOnlyFrames += len
      if (cur.has(act)) hasOnFieldFrames += len
      else offFieldOnlyFrames += len
    }
  }

  if (totalFrames <= 0) return ''
  const hasActiveInfo = knownActiveFrames > 0
  const onOnlyRatio = hasActiveInfo ? onFieldOnlyFrames / knownActiveFrames : 0
  const hasOnRatio = hasActiveInfo ? hasOnFieldFrames / knownActiveFrames : 0
  const offOnlyRatio = hasActiveInfo ? offFieldOnlyFrames / knownActiveFrames : 0
  const avgConcurrent = recipientSumFrames / totalFrames

  const locale = getLocale()
  if (fullTeamFrames / totalFrames >= 0.7) return translate(locale, 'timeline.scope.fullTeam')
  if (teammatesFrames / totalFrames >= 0.7) {
    return translate(
      locale,
      hasActiveInfo && offOnlyRatio >= 0.85 ? 'timeline.scope.offFieldTeammates' : 'timeline.scope.otherTeammates',
    )
  }

  const allRecipients = [...recipientSet].sort((a, b) => a - b)
  if (allRecipients.length >= 2) {
    if (hasActiveInfo && hasOnRatio >= 0.7 && (onOnlyRatio >= 0.45 || avgConcurrent <= 1.5)) {
      return translate(locale, 'timeline.scope.onFieldChar')
    }
    if (hasActiveInfo && offOnlyRatio >= 0.85) {
      return translate(locale, 'timeline.scope.offFieldChar')
    }
    const label = allRecipients
      .map((idx) => compactName(chars[idx]?.name ?? ''))
      .filter(Boolean)
      .join(translate(locale, 'timeline.scope.listSep'))
    if (!label) return ''
    if (hasActiveInfo && onOnlyRatio >= 0.99) return translate(locale, 'timeline.scope.onFieldLabel', { label })
    if (hasActiveInfo && offOnlyRatio >= 0.99) return translate(locale, 'timeline.scope.offFieldLabel', { label })
    return label
  }

  const only = allRecipients[0]
  if (only === row.source) {
    if (hasActiveInfo && onOnlyRatio >= 0.99) return translate(locale, 'timeline.scope.selfOnField')
    if (hasActiveInfo && offOnlyRatio >= 0.99) return translate(locale, 'timeline.scope.selfOffField')
    return translate(locale, 'timeline.scope.self')
  }
  const recName = compactName(chars[only]?.name ?? '')
  if (hasActiveInfo && onOnlyRatio >= 0.99)
    return recName
      ? translate(locale, 'timeline.scope.onFieldLabel', { label: recName })
      : translate(locale, 'timeline.scope.onFieldChar')
  if (hasActiveInfo && offOnlyRatio >= 0.99)
    return recName
      ? translate(locale, 'timeline.scope.offFieldLabel', { label: recName })
      : translate(locale, 'timeline.scope.offFieldChar')
  return recName
}

function renderScopeDetail(scope: string, detail: string) {
  if (!scope && !detail) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem] leading-snug text-slate-200">
      {scope && (
        <span className="inline-flex shrink-0 items-center rounded bg-white/14 px-1.5 py-0.5 text-[0.625rem] font-medium leading-none text-sky-200">
          {scope}
        </span>
      )}
      {detail && <span>{detail}</span>}
    </div>
  )
}
// Pick the most relevant span to jump to (preferring viewport/nearest span and cycling on repeats)
// instead of yanking the user back to the start of the fight.
export function pickSpanJumpFrame(
  spans: { start: number; end: number; instant: boolean }[],
  currentFrame: number,
  viewStart: number,
  viewEnd: number,
  cycleOffset = 0,
): { frame: number; index: number; total: number } | null {
  if (!spans.length) return null
  const inViewIndices: number[] = []
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i]
    if (s.end > viewStart && s.start < viewEnd) inViewIndices.push(i)
  }
  const pool = inViewIndices.length ? inViewIndices : spans.map((_, i) => i)
  let baseIdx = pool[0]
  let bestDist = Infinity
  for (const idx of pool) {
    const s = spans[idx]
    const dist =
      currentFrame >= s.start && currentFrame < s.end
        ? 0
        : Math.min(Math.abs(s.start - currentFrame), Math.abs(s.end - currentFrame))
    if (dist < bestDist) {
      bestDist = dist
      baseIdx = idx
    }
  }
  const chosenIdx = cycleOffset > 0 ? (baseIdx + cycleOffset) % spans.length : baseIdx
  return {
    frame: spans[chosenIdx].start,
    index: chosenIdx,
    total: spans.length,
  }
}

const fxElementTint = {
  cryo: 'text-[#196985] bg-[#196985]/12 dark:text-[#7bdcf2] dark:bg-[#59bfd0]/20',
  electro: 'text-[#7942bd] bg-[#7942bd]/12 dark:text-[#d5b6ff] dark:bg-[#9f7be0]/22',
  hydro: 'text-[#2b76ad] bg-[#2b76ad]/12 dark:text-[#7dc4f7] dark:bg-[#54a4df]/20',
  pyro: 'text-[#b55439] bg-[#b55439]/12 dark:text-[#ffb39c] dark:bg-[#eb7f5f]/20',
  dendro: 'text-[#548320] bg-[#548320]/12 dark:text-[#b5e878] dark:bg-[#8bc448]/20',
  geo: 'text-[#956820] bg-[#956820]/12 dark:text-[#f2cb7e] dark:bg-[#dca94c]/20',
  anemo: 'text-[#19856a] bg-[#19856a]/12 dark:text-[#7ce6c7] dark:bg-[#49be9d]/20',
  physical: 'text-[#4a5b68] bg-[#4a5b68]/12 dark:text-[#d0dce8] dark:bg-[#8fa3b8]/20',
  team: 'text-[#4d7396] bg-[#4d7396]/12 dark:text-[#9fc1df] dark:bg-[#7ca6cc]/20',
}
const fxElementBorder = {
  cryo: 'bg-[#46a8c4]',
  electro: 'bg-[#9464d4]',
  hydro: 'bg-[#4593cf]',
  pyro: 'bg-[#db6c4c]',
  dendro: 'bg-[#73a835]',
  geo: 'bg-[#c99335]',
  anemo: 'bg-[#36a688]',
  physical: 'bg-[#7b8d9c]',
  team: 'bg-[#6b8fae]',
}
const elementSlot = {
  pyro: 12,
  hydro: 13,
  cryo: 14,
  electro: 15,
  anemo: 16,
  geo: 17,
  dendro: 18,
  physical: 19,
}
const auraElementKey: Record<string, keyof typeof fxElementTint> = {
  pyro: 'pyro',
  burning: 'pyro',
  hydro: 'hydro',
  cryo: 'cryo',
  frozen: 'cryo',
  electro: 'electro',
  anemo: 'anemo',
  geo: 'geo',
  dendro: 'dendro',
  quicken: 'dendro',
  'dendro-fuel': 'dendro',
}

function parseAuraEntries(raw: unknown): { key: string; tint: keyof typeof fxElementTint; text: string }[] {
  if (!Array.isArray(raw) || raw.length === 0) return []
  return raw.map((entry) => {
    const str = String(entry)
    const m = /^([a-z-]+):\s*([0-9]+(?:\.[0-9]+)?)$/.exec(str)
    if (!m) return { key: str, tint: 'team', text: str }
    return { key: str, tint: auraElementKey[m[1]] ?? 'team', text: auraText([str]) }
  })
}

const resistanceKeys = ['def', 'pyro', 'hydro', 'dendro', 'electro', 'cryo', 'anemo', 'geo', 'physical']
const clock = (f: number) => (f / 60).toFixed(2) + 's'
const pct = (v: number) => (v * 100).toFixed(1) + '%'
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const isVisible = (e: { start: number; end: number }, start: number, end: number) => e.start < end && e.end > start
const defaultWindow = 20 * 60

// Open the first window on a substantial reaction, ignoring low-damage setup hits.
function openingHit(hits: any[]) {
  const first = hits.filter((h) => h.frame < defaultWindow && h.damage > 0)
  const peak = first.reduce((max, h) => Math.max(max, h.damage), 0)
  return first.find((h) => h.reaction && h.damage >= peak / 3) ?? first[0]
}

const qLabel = (mode: string) => translate(getLocale(), `timeline.q.${mode}`)
const qIndependent = (mode: string) => mode === 'symphony' || mode === 'apex'
const qResource = (id: string) => {
  const locale = getLocale()
  if (id === 'mavuika') return translate(locale, 'timeline.q.resource.mavuika')
  if (id === 'skirk') return translate(locale, 'timeline.q.resource.skirk')
  return translate(locale, 'timeline.q.resource.default')
}
const qShortfall = (q: any) =>
  q.value < q.need
    ? translate(getLocale(), 'timeline.q.shortfall', { amount: Math.ceil((q.need - q.value) * 100) / 100 })
    : ''

function qCurrent(v: any) {
  const rounded = dec(v.value)
  return v.value < v.need && rounded >= v.need ? '<' + v.need : rounded
}

function auraTracks(sample: any, chars: any[], total: number) {
  const tracks = []
  for (const [id, series] of Object.entries<any[]>(sample.trace.auras ?? {})) {
    const open = new Map()
    for (const { frame, data } of series) {
      const active = new Set((data ?? []).map((x) => x.split(':')[0]))
      for (const [key, span] of open) {
        if (!active.has(key)) {
          span.end = frame
          open.delete(key)
        }
      }
      for (const key of active) {
        if (!open.has(key)) {
          const name = auraText([key + ': 25']).split(' ')[0]
          const span = {
            kind: 'aura',
            key,
            source: null,
            target: +id,
            label: translate(getLocale(), 'timeline.aura.label', { id, name }),
            start: frame,
            end: total,
            detail: translate(getLocale(), 'timeline.aura.endOfFrame'),
          }
          open.set(key, span)
          tracks.push(span)
        }
      }
    }
  }
  for (const h of sample.hits) {
    for (const key of h.aura?.triggers ?? []) {
      const mult = h.calc?.react_mult && key === h.reaction ? ' ×' + h.calc.react_mult : ''
      tracks.push({
        kind: 'aura',
        key,
        source: h.index,
        target: h.target,
        label: `${chars[h.index].name} · ${reactions[key] ?? key}`,
        start: h.frame,
        end: h.frame + 1,
        detail: `${auraText(h.aura.before)} → ${auraText(h.aura.after)}${mult}`,
      })
    }
  }
  return tracks.sort((a, b) => a.start - b.start)
}

const decisionLabel = (kind: string) => translate(getLocale(), `timeline.decision.${kind}`)

export function summarizeRowDetail(row: any, f: number, isLedger: boolean, energyEvents?: any[]): string {
  const items = Array.isArray(row.items) ? row.items : []
  if (isLedger) {
    const first = items.find((e: any) => e.detail)
    return first ? formatEffectDetail(first, energyEvents) : formatEffectDetail(row, energyEvents)
  }
  const active = items.filter((e: any) => e.detail && e.start <= f && f < e.end)
  const source = active.length > 0 ? active : items.filter((e: any) => e.detail)
  if (!source.length) return formatEffectDetail(row, energyEvents)
  const seenKeys = new Set<string>()
  const details: string[] = []
  for (const e of source) {
    const key = String(e.key ?? e.detail)
    if (seenKeys.has(key)) continue
    seenKeys.add(key)
    const text = formatEffectDetail(e, energyEvents)
    if (text && !details.includes(text)) details.push(text)
  }
  return details.join(' · ')
}

function buildRowMeta(
  rowList: any[],
  chars: any[],
  f: number,
  start: number,
  end: number,
  total: number,
  isLedger: boolean,
  scopeByRowKey?: Map<string, string>,
  energyEvents?: any[],
) {
  const shortLabels = rowList.map((row) => {
    const ownerName = row.source != null ? (chars[row.source]?.name ?? '') : ''
    const baseLabel = row.label.replace(/ · ([24])件套/, ' $1件').replace(/(^| · )\d+阶突破天赋 · /, '$1')
    return ownerName && baseLabel.startsWith(ownerName + ' · ') ? baseLabel.slice(ownerName.length + 3) : baseLabel
  })
  const shortCounts = new Map<string, number>()
  for (const s of shortLabels) {
    shortCounts.set(s, (shortCounts.get(s) ?? 0) + 1)
  }

  return rowList.map((row, idx) => {
    const rowKey = [row.kind, row.source, row.label].join('/')
    const ownerName = row.source != null ? (chars[row.source]?.name ?? '') : ''
    const shortOwner = ownerName ? compactName(ownerName) : ''
    const owner = row.source == null || row.label.startsWith(ownerName + ' · ') ? '' : ownerName + ' · '
    const title = owner + row.label
    const shortLabel = shortLabels[idx]
    const repeated = (shortCounts.get(shortLabel) ?? 0) > 1
    const strippedLabel = repeated && shortOwner ? `${shortOwner} · ${shortLabel}` : shortLabel
    const tone =
      row.kind === 'aura' && elementSlot[row.key]
        ? row.key
        : row.source != null
          ? (chars[row.source]?.element ?? '')
          : ''
    const tintKey = tone && fxElementTint[tone] ? tone : 'team'
    const isLit = row.items.some((e: any) => e.start <= f && f < e.end)
    const fullCov = computeRowCoverage(row.spans, 0, total)
    const cov = computeRowCoverage(row.spans, start, end)
    const detail = summarizeRowDetail(row, f, isLedger, energyEvents)
    const scope = !isLedger ? (scopeByRowKey?.get(rowKey) ?? '') : ''
    const isAlwaysOn = !isLedger && fullCov.isAlwaysOn
    const inViewport = cov.ratio > 0 || cov.instantCount > 0
    return {
      row,
      rowKey,
      title,
      label: strippedLabel,
      scope,
      detail,
      kind: row.kind,
      kindBadge: translate(
        getLocale(),
        ['skill', 'set', 'weapon', 'team', 'energy', 'aura'].includes(row.kind)
          ? `timeline.badge.${row.kind}`
          : 'timeline.badge.effect',
      ),
      tone,
      tintKey,
      isLit,
      spans: row.spans,
      cov,
      isAlwaysOn,
      inViewport,
    }
  })
}

type HitExample = [shape: HitShape, label: string, element: string, reaction?: string]

const reactionLegendKeys: [shape: HitShape, key: string, element: string, reaction?: string][] = [
  ['star', 'timeline.legend.cryoStellarConduct', 'cryo'],
  ['star', 'timeline.legend.electroStellarConduct', 'electro'],
  ['star', 'timeline.legend.anemoStellarSwirl', 'anemo'],
  ['moon', 'timeline.legend.lunarCharged', 'electro'],
  ['moon', 'timeline.legend.lunarBloom', 'dendro'],
  ['moon', 'timeline.legend.lunarCrystallize', 'geo'],
  ['dot', 'timeline.legend.overload', 'pyro', 'overload'],
  ['dot', 'timeline.legend.superconduct', 'cryo', 'superconduct'],
  ['dot', 'timeline.legend.electrocharged', 'electro', 'electrocharged'],
  ['dot', 'timeline.legend.burning', 'pyro', 'burning'],
  ['dot', 'timeline.legend.shatter', 'physical', 'shatter'],
  ['swirl', 'timeline.legend.swirl', 'anemo'],
  ['bloom', 'timeline.legend.bloom', 'dendro', 'bloom'],
  ['hyperbloom', 'timeline.legend.hyperbloom', 'dendro', 'hyperbloom'],
  ['burgeon', 'timeline.legend.burgeon', 'dendro', 'burgeon'],
]

function HitGradient({ id, stops }: { id: string; stops: { offset: number; color: string }[] }) {
  return (
    <linearGradient id={id} x2="0" y2="1">
      {stops.map(({ offset, color }) => (
        <stop key={offset} offset={offset} stopColor={color} />
      ))}
    </linearGradient>
  )
}

function HitMark({
  shape,
  element,
  reaction,
  state = true,
  dark,
  tight = false,
}: {
  shape: HitShape
  element: string
  reaction?: string
  state?: CritState
  dark: boolean
  tight?: boolean
}) {
  const id = React.useId()
  const { fill, edge, stroke, details } = hitStyle(shape, element, reaction, state, dark)
  const { h, w } = hitMetrics(shape, 20, uiScale())
  const glyphScale = uiScale()
  const scale = shape in reactionPaths ? `scale(${h / 16})` : undefined
  const body = typeof fill === 'string' ? fill : `url(#${id})`
  const slash = shape === 'physical' ? `M${-h * 0.16} ${(h - w) / 2} L${h * 0.16} ${(w - h) / 2}` : null
  const boxW = tight && shape === 'bar' ? Math.ceil(w + stroke + 2) : 18
  return (
    <svg
      viewBox={`${-boxW / 2} -9 ${boxW} 18`}
      width={boxW * glyphScale}
      height={18 * glyphScale}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
      fill={body}
      stroke={stroke === 0 ? 'none' : typeof edge === 'string' ? edge : `url(#${id}-edge)`}
      strokeWidth={stroke}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {(Array.isArray(fill) || Array.isArray(edge)) && (
        <defs>
          {Array.isArray(fill) && <HitGradient id={id} stops={fill} />}
          {Array.isArray(edge) && <HitGradient id={id + '-edge'} stops={edge} />}
        </defs>
      )}
      {shape === 'bar' ? (
        <rect x={(stroke - w) / 2} y={(stroke - h) / 2} width={w - stroke} height={h - stroke} rx={(w - stroke) / 2} />
      ) : shape === 'physical' ? (
        <>
          <path d={slash} strokeWidth={w + stroke} />
          <path d={slash} stroke={body} strokeWidth={w - stroke} />
        </>
      ) : shape === 'dot' ? (
        <circle r={h / 2} />
      ) : (
        <path d={reactionPaths[shape]} transform={scale} vectorEffect="non-scaling-stroke" />
      )}
      {details.map(({ path, color, width }) => (
        <path key={path} d={path} transform={scale} fill="none" stroke={color} strokeWidth={width} />
      ))}
    </svg>
  )
}

const critOptions = [
  [false, 'analysis.nonCrit'],
  [true, 'analysis.crit'],
] as const

const defaultCritExamples: HitExample[] = [
  ['bar', '', 'cryo'],
  ['star', '', 'cryo'],
  ['moon', '', 'electro'],
]

function CritExample({ state, dark, items }: { state: CritState; dark: boolean; items?: HitExample[] }) {
  const visible = items && items.length > 0 ? items : defaultCritExamples
  return (
    <span className="inline-flex items-center gap-1">
      {visible.map(([shape, , element, reaction]) => (
        <HitMark
          key={`${shape}-${element}-${reaction ?? ''}`}
          shape={shape}
          element={element}
          reaction={reaction}
          state={state}
          dark={dark}
          tight
        />
      ))}
    </span>
  )
}

const TimelineLegend = React.memo(function TimelineLegend({
  focus,
  onFocusChange,
  legendItems,
  critItems,
}: {
  focus: CritState | null
  onFocusChange: (value: CritState | null) => void
  legendItems: HitExample[]
  critItems: HitExample[]
}) {
  const dark = useDarkClass()
  const t = useT()
  return (
    <div
      aria-label={t('timeline.legend.aria')}
      role="group"
      className="@container flex flex-wrap items-center justify-center gap-x-5 gap-y-1 border-t border-border/65 px-2 py-1 text-[0.6875rem] font-medium sm:text-xs xl:text-[0.8125rem]"
    >
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 @lg:gap-x-4 @5xl:gap-x-6">
        {legendItems.map(([shape, label, element, reaction]) => (
          <span
            key={`${shape}-${label}-${element}`}
            className="inline-flex flex-col items-center gap-0.5 whitespace-nowrap @md:flex-row"
          >
            <HitMark shape={shape} element={element} reaction={reaction} dark={dark} />
            {label}
          </span>
        ))}
      </div>
      <div className="inline-flex gap-0.5 rounded-lg bg-muted/60 p-0.5">
        {critOptions.map(([state, key]) => {
          const label = t(key)
          const pressed = focus === state
          return (
            <HintTooltip
              key={key}
              content={pressed ? t('timeline.legend.resetCrit') : t('timeline.legend.focusCrit', { label })}
            >
              <button
                type="button"
                aria-pressed={pressed}
                onClick={() => onFocusChange(pressed ? null : state)}
                className="flex min-w-18 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md px-2 py-1 whitespace-nowrap hover:bg-background/80 aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm aria-pressed:ring-1 aria-pressed:ring-primary/50 @md:flex-row @md:gap-1"
              >
                <CritExample state={state} dark={dark} items={critItems} />
                {label}
              </button>
            </HintTooltip>
          )
        })}
      </div>
    </div>
  )
})

function DamageKey() {
  const dark = useDarkClass()
  const t = useT()
  const locale = getLocale()
  return (
    <>
      <p>{t('timeline.legend.keyIntro')}</p>
      <div className="flex flex-wrap justify-between">
        {Object.keys(damageColors).map((element) => (
          <span key={element} className="inline-flex items-center">
            <HitMark shape={element === 'physical' ? 'physical' : 'bar'} element={element} dark={dark} />
            {localizeElement(element, locale)}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-y-1 rounded-md bg-muted/60 py-2 px-1.5">
        {reactionLegendKeys.map(([shape, key, element, reaction]) => (
          <span key={key} className="inline-flex items-center gap-1">
            <HitMark shape={shape} element={element} reaction={reaction} dark={dark} />
            {t(key)}
          </span>
        ))}
      </div>
      <div className="flex justify-around">
        {critOptions.map(([state, key]) => (
          <span key={key} className="flex flex-col items-center gap-0.5">
            <CritExample state={state} dark={dark} />
            {t(key)}
          </span>
        ))}
      </div>
      <p>{t('timeline.legend.keyCrit')}</p>
      <p>{t('timeline.legend.keyNote')}</p>
    </>
  )
}

export function TimelineView({
  sample,
  chars,
  seconds,
  embedLedgers = true,
  jumpRequest = null,
  onOpenLedgerTab = null,
  shares = {} as Record<string, number>,
}) {
  const t = useT()
  const locale = getLocale()
  const { trace, actions } = sample
  const total = seconds * 60
  const limit = Math.max(0, total - 1)
  const available = !trace.warning && trace.frames === total

  const firstHit = useMemo(() => openingHit(sample.hits), [sample.hits])
  const hoverBus = useMemo(() => createHoverBus(), [])
  const [f, setF] = useState(firstHit?.frame ?? 0)
  const [span, setSpan] = useState(() => Math.min(defaultWindow, total))
  const [viewStart, setViewStart] = useState(0)
  const [hoverFollow, setHoverFollow] = useState(false)
  const [critFocus, setCritFocus] = useState<CritState | null>(null)
  const [jumpInput, setJumpInput] = useState('')
  const [lens, setLens] = useState<LensMode>('buff')
  const [overviewKind, setOverviewKind] = useState('all')
  const [hitKind, setHitKind] = useState('all')
  const [hitOnly, setHitOnly] = useState(false)
  const [sortMode, setSortMode] = useState<SortMode>('char')
  const [characterFilters, setCharacterFilters] = useState<Partial<Record<LensMode | 'hit', number | null>>>({})
  const [scrollTop, setScrollTop] = useState(0)
  const scrollOffsets = useRef(new Map<string, number>())
  const [cabinMode, setCabinMode] = useState<CabinMode>('compact')
  const [customCabinHeight, setCustomCabinHeight] = useState<number | null>(null)
  const [pinnedKeys, setPinnedKeys] = useState<string[]>([])
  const [chosenHit, setChosenHit] = useState(firstHit)
  const [focusedRowKey, setFocusedRowKey] = useState<string | null>(null)
  const [hoveredRowKey, setHoveredRowKey] = useState<string | null>(null)
  const [hideAlways, setHideAlways] = useState(true)
  const [frameDialogOpen, setFrameDialogOpen] = useState(false)
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [moreStatsOpen, setMoreStatsOpen] = useState(false)
  const [panelCharFocus, setPanelCharFocus] = useState<number | null>(null)
  const [effectKindFilter, setEffectKindFilter] = useState<string>('all')
  const [moveNotice, setMoveNotice] = useState<Record<number, string>>({})
  const [moveCounters, setMoveCounters] = useState<Record<string, number>>({})
  const [spanCycleCounts, setSpanCycleCounts] = useState<Record<string, number>>({})
  const [trackMetrics, setTrackMetrics] = useState<{
    laneH: number
    trackW: number
    labelW: number
    rowBottoms: number[]
    totalH: number
  }>({ laneH: 64, labelW: 220, trackW: 760, rowBottoms: [], totalH: 0 })

  const dockRef = useRef<HTMLDivElement | null>(null)
  const lanesRef = useRef<HTMLDivElement | null>(null)
  const memberRowRefs = useRef<(HTMLDivElement | null)[]>([])
  const sharedRowRef = useRef<HTMLDivElement | null>(null)
  const subScrollRef = useRef<HTMLDivElement | null>(null)
  const energySectionRef = useRef<HTMLDivElement | null>(null)
  const auraSectionRef = useRef<HTMLDivElement | null>(null)

  const groups = useMemo(() => turns(actions, total), [actions, total])
  const effects = useMemo(() => [...sample.effects].sort((a, b) => a.start - b.start), [sample.effects])
  const hitFrames = useMemo(() => {
    const arr = []
    for (const hit of sample.hits) {
      if (!(hit.damage > 0)) continue
      if (arr.at(-1)?.frame !== hit.frame) arr.push({ frame: hit.frame, data: [] })
      arr.at(-1).data.push(hit)
    }
    return arr
  }, [sample.hits])
  const { legendItems, critItems } = useMemo(() => {
    const hasShapes = new Set<HitShape>()
    let firstDot: [string, string] | null = null
    const barElems = new Set<string>()
    const starElems = new Set<string>()
    const moonEntries = new Map<string, string>() // reaction -> element
    for (const { data } of hitFrames) {
      for (const hit of data) {
        const s = hitShape(hit)
        const baseShape = s === 'hyperbloom' || s === 'burgeon' ? 'bloom' : s
        hasShapes.add(baseShape)
        if (s === 'bar' && hit.element) barElems.add(hit.element)
        if (s === 'dot' && !firstDot)
          firstDot = [hit.element || 'pyro', hit.transformReaction || hit.reaction || 'overload']
        if (s === 'star' && hit.element) starElems.add(hit.element)
        if (s === 'moon') {
          const rx =
            hit.reaction ||
            (hit.element === 'dendro' ? 'lunarbloom' : hit.element === 'geo' ? 'lunarcrystallize' : 'lunarcharged')
          if (!moonEntries.has(rx)) moonEntries.set(rx, hit.element || 'electro')
        }
      }
    }
    const legend: HitExample[] = []
    const crits: HitExample[] = []
    for (const elem of Object.keys(damageColors)) {
      if (elem === 'physical' || !barElems.has(elem)) continue
      const localized = elementNames[elem] ? localizeElement(elem, locale) : elem
      legend.push(['bar', t('timeline.legend.elemDmg', { elem: localized }), elem])
      crits.push(['bar', '', elem])
    }
    if (hasShapes.has('physical')) {
      legend.push(['physical', t('timeline.legend.physical'), 'physical'])
    }
    const starOrder = ['cryo', 'electro', 'anemo']
    for (const elem of starOrder) {
      if (!starElems.has(elem)) continue
      const localized = elementNames[elem] ? localizeElement(elem, locale) : ''
      const label =
        localized + t(elem === 'anemo' ? 'timeline.legend.stellarSwirlSuffix' : 'timeline.legend.stellarConductSuffix')
      legend.push(['star', label, elem])
      crits.push(['star', '', elem])
    }
    const moonOrder = ['lunarcharged', 'lunarbloom', 'lunarcrystallize']
    for (const rx of moonOrder) {
      const elem = moonEntries.get(rx)
      if (!elem) continue
      legend.push(['moon', reactions[rx] ? localizeReaction(rx, locale) : t('timeline.legend.lunarFallback'), elem, rx])
      crits.push(['moon', '', elem, rx])
    }
    if (hasShapes.has('dot')) {
      legend.push(['dot', t('timeline.legend.transform'), firstDot?.[0] ?? 'pyro', firstDot?.[1] ?? 'overload'])
    }
    if (hasShapes.has('swirl')) {
      legend.push(['swirl', t('timeline.legend.swirl'), 'anemo'])
    }
    if (hasShapes.has('bloom')) {
      legend.push(['bloom', t('timeline.legend.core'), 'dendro', 'bloom'])
    }
    return { legendItems: legend, critItems: crits.length > 0 ? crits : defaultCritExamples.slice(0, 1) }
  }, [hitFrames, locale, t])
  const peakHit = useMemo(
    () => sample.hits.reduce((best, h) => (h.damage > (best?.damage ?? 0) ? h : best), null),
    [sample.hits],
  )
  const firstSkippedQ = useMemo(() => {
    const skips = (sample.energy?.players ?? []).flatMap((p: any) => p.skips ?? [])
    skips.sort((a: any, b: any) => a.frame - b.frame)
    return skips[0] ?? null
  }, [sample.energy])
  const names = useMemo(() => chars.map((c) => c.name), [chars])
  const summary = useMemo(
    () => (available ? mechanicBreakdown(sample, chars, seconds) : []),
    [available, sample, chars, seconds],
  )
  const ledgers = useMemo(
    () => ({
      energy: available ? energyTracks(sample.energy, chars) : [],
      aura: available ? auraTracks(sample, chars, total) : [],
    }),
    [available, sample, chars, total],
  )
  const recoveryRows = useMemo(
    () =>
      (sample.recovery ?? [])
        .filter(
          (e: any) =>
            Number.isInteger(e.frame) &&
            e.frame >= 0 &&
            e.frame < total &&
            chars[e.index] &&
            Object.hasOwn(i18n.getResourceBundle('zh-CN', 'translation'), `timeline.decision.${e.kind}`),
        )
        .sort((a: any, b: any) => a.frame - b.frame),
    [sample.recovery, total, chars],
  )

  useEffect(() => {
    setF(firstHit?.frame ?? 0)
    setViewStart(0)
    setSpan(Math.min(defaultWindow, total))
    setChosenHit(firstHit)
    setLens('buff')
    setOverviewKind('all')
    setHitKind('all')
    setHitOnly(false)
    setCritFocus(null)
    setCharacterFilters({})
    scrollOffsets.current.clear()
    setFocusedRowKey(null)
    setPinnedKeys([])
    setSpanCycleCounts({})
    setPanelCharFocus(null)
    setEffectKindFilter('all')
  }, [sample])

  const minSpan = Math.min(MIN_SPAN_FRAMES, Math.max(1, total))
  const effectiveSpan = clamp(span, minSpan, total)
  const maxStart = Math.max(0, total - effectiveSpan)
  const start = clamp(viewStart, 0, maxStart)
  const end = Math.min(start + effectiveSpan, total)
  const zoomSteps = [MIN_SPAN_FRAMES, 300, 600, defaultWindow].filter((step) => step < total).concat(total)
  const matchedZoomStep = zoomSteps.find((step) => Math.abs(step - effectiveSpan) <= 1)

  function zoomTo(nextSpan: number) {
    const clampedSpan = clamp(nextSpan, minSpan, total)
    setSpan(clampedSpan)
    setViewStart(clamp(f - clampedSpan / 2, 0, Math.max(0, total - clampedSpan)))
  }

  function updateViewport(nextStart: number, nextSpan?: number) {
    const s = nextSpan != null ? clamp(nextSpan, minSpan, total) : effectiveSpan
    if (nextSpan != null) setSpan(s)
    setViewStart(clamp(nextStart, 0, Math.max(0, total - s)))
  }

  function pan(direction: number) {
    const offset = direction * (effectiveSpan / 2)
    setViewStart(clamp(start + offset, 0, maxStart))
  }

  function applyFilterCode(code: string) {
    if (code === 'energy' || code === 'aura') {
      setCharacterFilters((prev) => ({ ...prev, [code]: null }))
      scrollOffsets.current.delete(code)
    }
    if (code === 'energy' && available) {
      setLens('energy')
    } else if (code === 'aura' && available) {
      setLens('aura')
    } else {
      setLens('buff')
      setHitOnly(false)
      setOverviewKind((typeKeys as readonly string[]).includes(code) ? code : 'all')
    }
  }

  // Respond to external cross-tab jump requests (from Energy, Aura, Hits, or DPS chart)
  useEffect(() => {
    if (!jumpRequest) return
    const target = clamp(Math.round(jumpRequest.frame), 0, limit)
    if (jumpRequest.hit?.damage > 0) setChosenHit(jumpRequest.hit)
    if (jumpRequest.hit?.damage > 0 && jumpRequest.filter === 'all') {
      setLens('buff')
      setHitOnly(true)
      setHitKind('all')
      setCharacterFilters((prev) => ({ ...prev, hit: null }))
      if (cabinMode === 'collapsed') setCabinMode('compact')
    } else if (jumpRequest.filter) {
      applyFilterCode(jumpRequest.filter)
      if (cabinMode === 'collapsed') setCabinMode('compact')
    }
    setFocusedRowKey(null)
    setF(target)
    setHoverFollow(false)
    setViewStart(clamp(Math.round(target - effectiveSpan / 2), 0, maxStart))
    dockRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [jumpRequest?.nonce])

  const pageGroups = useMemo(() => groups.filter((g) => isVisible(g, start, end)), [groups, start, end])
  const liveRows = useMemo(() => effectRows(effects, 0, total), [effects, total])
  const energyRows = useMemo(
    () => (available ? effectRows(ledgers.energy, 0, total) : []),
    [available, ledgers.energy, total],
  )
  const auraRows = useMemo(
    () => (available ? effectRows(ledgers.aura, 0, total) : []),
    [available, ledgers.aura, total],
  )

  const activeLens: LensMode = available ? lens : 'buff'
  const isLedgerLens = activeLens === 'energy' || activeLens === 'aura'
  const isHitView = !isLedgerLens && hitOnly
  const scrollKey = isHitView ? 'hit' : activeLens
  const buffKind = isHitView ? hitKind : overviewKind
  const setBuffKind = isHitView ? setHitKind : setOverviewKind
  const selectedCharFilter = characterFilters[scrollKey] ?? null
  function setSelectedCharFilter(index: number | null) {
    setCharacterFilters((prev) => ({ ...prev, [scrollKey]: index }))
  }

  const activeTracks = useMemo(
    () => (activeLens === 'energy' ? ledgers.energy : activeLens === 'aura' ? ledgers.aura : effects),
    [activeLens, ledgers, effects],
  )

  const pageHits = useMemo(() => hitFrames.filter((h) => h.frame >= start && h.frame < end), [hitFrames, start, end])
  const latestHits = useMemo(() => atFrame(hitFrames, f), [hitFrames, f])
  const selectedHit = Math.max(0, latestHits?.indexOf(chosenHit) ?? 0)
  const selectedHitObj = latestHits?.[selectedHit]
  // atFrame also returns the last hit on empty frames. Keep it only for the formula recap.
  const currentHit = selectedHitObj?.frame === f ? selectedHitObj : null

  // Fixed pixel metrics follow the root font-size so large screens scale the whole timeline.
  const uiK = uiScale()
  const hasSharedHits = useMemo(() => hitFrames.some((e) => e.data.some((h: any) => h.shared)), [hitFrames])
  const sharedLaneHeight = hasSharedHits ? 28 * uiK : 0
  const rotationRowCount = chars.length + (hasSharedHits ? 1 : 0)

  // Measure Master Pane lane heights (no internal ruler; ruler lives in shared header above)
  useLayoutEffect(() => {
    const container = lanesRef.current
    if (!container) return
    const measure = () => {
      const firstMemberRect = memberRowRefs.current[0]?.getBoundingClientRect()
      if (!firstMemberRect || !container.clientWidth) return
      const top0 = firstMemberRect.top
      const laneH = firstMemberRect.height || 64
      const labelW = firstMemberRect.width || 220
      const trackW = Math.max(200, container.clientWidth - labelW)
      const rowBottoms = [
        0,
        ...chars.map((_, i) => {
          const el = memberRowRefs.current[i]
          return el ? el.getBoundingClientRect().bottom - top0 : (i + 1) * laneH
        }),
      ]
      const sharedRect = hasSharedHits ? sharedRowRef.current?.getBoundingClientRect() : null
      const totalH = sharedRect ? sharedRect.bottom - top0 : (rowBottoms.at(-1) ?? chars.length * laneH)
      setTrackMetrics((prev) => {
        const sameBottoms =
          prev.rowBottoms.length === rowBottoms.length &&
          prev.rowBottoms.every((v, i) => Math.abs(v - rowBottoms[i]) < 0.01)
        if (
          Math.abs(prev.laneH - laneH) < 0.01 &&
          prev.labelW === labelW &&
          Math.abs(prev.trackW - trackW) < 0.01 &&
          Math.abs(prev.totalH - totalH) < 0.01 &&
          sameBottoms
        ) {
          return prev
        }
        return { laneH, labelW, trackW, rowBottoms, totalH }
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(container)
    return () => ro.disconnect()
  }, [chars.length, hasSharedHits])

  const fixedDamageHeight = clamp(Math.round(trackMetrics.laneH * 0.88), 52 * uiK, 68 * uiK)
  const quantizedSpan = Math.max(1, Math.round(effectiveSpan / 8) * 8)
  const quantizedWidth = Math.max(200, Math.round(trackMetrics.trackW / 16) * 16)
  const damageStack = useMemo(
    () => computeDamageStack(hitFrames, quantizedSpan, quantizedWidth, fixedDamageHeight, uiK),
    [hitFrames, quantizedSpan, quantizedWidth, fixedDamageHeight, uiK],
  )

  const alwaysRowKeySet = useMemo(() => {
    const set = new Set<string>()
    for (const r of liveRows) {
      const cov = computeRowCoverage(r.spans, 0, total)
      if (cov.isAlwaysOn) set.add([r.kind, r.source, r.label].join('/'))
    }
    return set
  }, [liveRows, total])

  const activeIntervals = useMemo(
    () => buildActiveIntervals(available ? trace.active : null, groups, total),
    [available, trace.active, groups, total],
  )

  const scopeByRowKey = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of liveRows) {
      const rowKey = [row.kind, row.source, row.label].join('/')
      map.set(rowKey, describeRowScope(row, chars, activeIntervals))
    }
    return map
  }, [liveRows, chars, activeIntervals])

  // Build row metadata for all lenses so cross-lens pinning & projection work smoothly
  const buffRowsMeta = useMemo(
    () => buildRowMeta(liveRows, chars, f, start, end, total, false, scopeByRowKey, sample.energy?.events),
    [liveRows, chars, f, start, end, total, scopeByRowKey, sample.energy?.events],
  )
  const energyRowsMeta = useMemo(
    () => buildRowMeta(energyRows, chars, f, start, end, total, true),
    [energyRows, chars, f, start, end, total],
  )
  const auraRowsMeta = useMemo(
    () => buildRowMeta(auraRows, chars, f, start, end, total, true),
    [auraRows, chars, f, start, end, total],
  )

  const allMetaByKey = useMemo(() => {
    const map = new Map<string, ReturnType<typeof buildRowMeta>[number]>()
    for (const list of [buffRowsMeta, energyRowsMeta, auraRowsMeta]) {
      for (const m of list) map.set(m.rowKey, m)
    }
    return map
  }, [buffRowsMeta, energyRowsMeta, auraRowsMeta])

  const effectIndex = useMemo(
    () =>
      liveRows.map((row) => ({
        row,
        kind: row.kind,
        rowKey: [row.kind, row.source, row.label].join('/'),
      })),
    [liveRows],
  )
  const { matched: matchedHitMap, unmatched } = useMemo(
    () => resolveHitEffects(currentHit, effectIndex, chars),
    [currentHit, effectIndex, chars],
  )
  const matchedRowKeys = useMemo(() => (matchedHitMap.size ? new Set(matchedHitMap.keys()) : null), [matchedHitMap])
  // Count within the current scope. The overview's filters never leak into hit inspection.
  const scopedRows = useMemo(() => {
    const rows = activeLens === 'energy' ? energyRowsMeta : activeLens === 'aura' ? auraRowsMeta : buffRowsMeta
    return rows.filter(
      (m) =>
        (!isHitView || matchedHitMap.has(m.rowKey)) &&
        (selectedCharFilter == null ||
          m.row.source === selectedCharFilter ||
          m.row.items?.some((e: any) => e.recipient === selectedCharFilter)),
    )
  }, [activeLens, energyRowsMeta, auraRowsMeta, buffRowsMeta, isHitView, matchedHitMap, selectedCharFilter])

  const tabCounts: Record<string, number> = { all: scopedRows.length }
  for (const m of scopedRows) tabCounts[m.kind] = (tabCounts[m.kind] ?? 0) + 1
  const buffKindChoices = (['all', ...typeKeys] as const)
    .filter((k) => k === 'all' || k === buffKind || tabCounts[k])
    .map((k) => [k, t(`timeline.type.${k}`)] as const)
  const pinnedRowsMeta = useMemo(
    () => pinnedKeys.map((k) => allMetaByKey.get(k)).filter((m): m is NonNullable<typeof m> => Boolean(m)),
    [pinnedKeys, allMetaByKey],
  )

  const pinnedKeySet = useMemo(() => new Set(pinnedRowsMeta.map((m) => m.rowKey)), [pinnedRowsMeta])

  const filteredRows = useMemo(
    () => (isLedgerLens || buffKind === 'all' ? scopedRows : scopedRows.filter((m) => m.kind === buffKind)),
    [scopedRows, isLedgerLens, buffKind],
  )
  const alwaysRows =
    !isLedgerLens && !isHitView ? filteredRows.filter((m) => m.isAlwaysOn && !pinnedKeySet.has(m.rowKey)) : []
  const displayedFxRows = useMemo(() => {
    const sorted = filterUnpinnedRows(filteredRows, pinnedKeySet).filter(
      (m) => !hideAlways || isHitView || !m.isAlwaysOn,
    )
    if (isHitView || sortMode === 'char') {
      sorted.sort((a, b) => {
        const sa = a.row.source != null ? a.row.source : 99
        const sb = b.row.source != null ? b.row.source : 99
        if (sa !== sb) return sa - sb
        return (a.row.start ?? 0) - (b.row.start ?? 0)
      })
    } else if (sortMode === 'uptime' && !isLedgerLens) {
      sorted.sort((a, b) => {
        if (a.inViewport !== b.inViewport) return a.inViewport ? -1 : 1
        return a.cov.ratio - b.cov.ratio || (a.row.start ?? 0) - (b.row.start ?? 0)
      })
    } else {
      sorted.sort((a, b) => (a.row.start ?? 0) - (b.row.start ?? 0))
    }
    return sorted
  }, [filteredRows, pinnedKeySet, hideAlways, isHitView, sortMode, isLedgerLens])

  // Keep right edge of Ruler / Master / Pinned aligned with sub-track scroll container's scrollbar gutter
  useLayoutEffect(() => {
    const dock = dockRef.current
    if (!dock) return
    const syncGutter = () => {
      const scroller = subScrollRef.current
      const gutter = scroller ? Math.max(0, scroller.offsetWidth - scroller.clientWidth) : 0
      dock.style.setProperty('--tl-gutter', `${gutter}px`)
    }
    syncGutter()
    const scroller = subScrollRef.current
    if (!scroller) return
    const ro = new ResizeObserver(syncGutter)
    ro.observe(scroller)
    return () => ro.disconnect()
  }, [cabinMode, displayedFxRows.length, customCabinHeight])

  const narrowLabels = trackMetrics.labelW < 164
  const rowHeight = (narrowLabels && isHitView ? 42 : FX_ROW_H) * uiK
  const pinnedHeight = (narrowLabels ? 42 : PINNED_ROW_H) * uiK
  const computedCabinMaxH = useMemo(() => {
    if (cabinMode === 'collapsed') return 0
    if (customCabinHeight != null) return customCabinHeight
    const natural = Math.max(3, displayedFxRows.length) * rowHeight
    return cabinMode === 'expanded' ? Math.min(430, natural) : Math.min(182, natural)
  }, [cabinMode, customCabinHeight, displayedFxRows.length, rowHeight])

  // Restore the user's list position when leaving an inspection. Each new hit starts at its first row.
  const inspectKey = isHitView ? currentHit : null
  useLayoutEffect(() => {
    const el = subScrollRef.current
    if (!el) return
    el.scrollTop = scrollKey === 'hit' ? 0 : (scrollOffsets.current.get(scrollKey) ?? 0)
    setScrollTop(el.scrollTop)
  }, [scrollKey, inspectKey, cabinMode, sample])

  const firstVisible = Math.floor(scrollTop / rowHeight)
  const lastVisible = Math.ceil((scrollTop + computedCabinMaxH) / rowHeight)
  const visibleMatches = [...pinnedRowsMeta, ...displayedFxRows.slice(firstVisible, lastVisible)].filter((m) =>
    matchedHitMap.has(m.rowKey),
  ).length
  const pinnedInScope = filteredRows.filter((m) => pinnedKeys.includes(m.rowKey)).length

  const activeInViewCount = useMemo(() => displayedFxRows.filter((m) => m.inViewport).length, [displayedFxRows])

  const projectedRow = useMemo(() => {
    const activeKey = hoveredRowKey || focusedRowKey
    if (!activeKey) return null
    return allMetaByKey.get(activeKey) ?? null
  }, [hoveredRowKey, focusedRowKey, allMetaByKey])

  const highlightedOwnerIndex = useMemo(() => {
    if (projectedRow?.row.source != null) return projectedRow.row.source
    return selectedCharFilter
  }, [projectedRow, selectedCharFilter])

  function inspectFrame(next: number, focusKey: string | null = null, centerView = false) {
    const clamped = clamp(Math.round(next), 0, limit)
    setF(clamped)
    setFocusedRowKey(focusKey)
    if (centerView || clamped < start || clamped >= end) {
      setViewStart(clamp(Math.round(clamped - effectiveSpan / 2), 0, maxStart))
    }
  }

  function showScope(only: boolean) {
    setLens('buff')
    setHitOnly(only)
    setFocusedRowKey(null)
    setHoveredRowKey(null)
    if (only) setHoverFollow(false)
    if (cabinMode === 'collapsed') setCabinMode('compact')
  }

  function selectHit(hit: any, viaHover = false, center = false) {
    setChosenHit(hit)
    inspectFrame(hit.frame, null, center)
    if (viaHover) return
    setHoverFollow(false)
    if (!isLedgerLens) showScope(true)
  }

  function jumpToRowSpan(meta: ReturnType<typeof buildRowMeta>[number]) {
    const cycle = spanCycleCounts[meta.rowKey] ?? 0
    const picked = pickSpanJumpFrame(meta.spans, f, start, end, cycle)
    if (!picked) return
    setSpanCycleCounts((prev) => ({ ...prev, [meta.rowKey]: cycle + 1 }))
    inspectFrame(picked.frame, meta.rowKey, picked.frame < start || picked.frame >= end)
  }

  function togglePin(rowKey: string) {
    setHoveredRowKey((prev) => (prev === rowKey ? null : prev))
    setPinnedKeys((prev) => {
      if (prev.includes(rowKey)) return prev.filter((k) => k !== rowKey)
      return prev.length < MAX_PINNED_ROWS ? [...prev, rowKey] : prev
    })
  }

  function jumpWithFilter(which: string, frame: number, hit?: any) {
    if (hit?.damage > 0) setChosenHit(hit)
    applyFilterCode(which)
    if (cabinMode === 'collapsed') setCabinMode('compact')
    setHoverFollow(false)
    inspectFrame(frame, null, true)
    dockRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  function openFrameModal() {
    if (!latestHits) return
    setHoverFollow(false)
    inspectFrame(latestHits[0].frame)
    setFrameDialogOpen(true)
  }

  function handleJumpSubmit(e: React.FormEvent) {
    e.preventDefault()
    const raw = jumpInput.trim().toLowerCase()
    if (!raw) return
    let target: number | null = null
    if (raw.startsWith('f')) {
      const n = Number(raw.slice(1))
      if (Number.isFinite(n)) target = n
    } else {
      const n = Number(raw.replace(/s$/, ''))
      if (Number.isFinite(n)) target = Math.round(n * 60)
    }
    if (target != null) {
      setHoverFollow(false)
      inspectFrame(target, null, true)
      setJumpInput('')
    }
  }

  // Drag resize handle at bottom of sub-track cabin
  function startCabinResize(e: React.PointerEvent) {
    e.preventDefault()
    const startY = e.clientY
    const startH = subScrollRef.current?.clientHeight ?? computedCabinMaxH
    const onMove = (ev: PointerEvent) => {
      const next = clamp(Math.round(startH + (ev.clientY - startY)), 96 * uiK, 520 * uiK)
      setCustomCabinHeight(next)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const currentAction = useMemo(() => actions.findLast((a: any) => a.frame <= f), [actions, f])
  const activeIndex = available ? atFrame(trace.active, f) : currentAction?.index
  const activeEffects = useMemo(() => activeTracks.filter((e: any) => e.start <= f && f < e.end), [activeTracks, f])

  const groupedActiveEffects = useMemo(() => {
    const grouped = new Map()
    const priority = (e: any) => (focusedRowKey && [e.kind, e.source, e.label].join('/') === focusedRowKey ? 1 : 0)
    const sorted = [...activeEffects].sort((a, b) => priority(b) - priority(a) || b.start - a.start)
    for (const e of sorted) {
      const k = [e.key, e.label, e.detail, e.source, e.start, e.end].join('/')
      if (!grouped.has(k)) grouped.set(k, [])
      grouped.get(k).push(e)
    }
    return [...grouped.values()]
  }, [activeEffects, focusedRowKey])

  const activeDynamicEffects = useMemo(
    () =>
      isLedgerLens
        ? groupedActiveEffects
        : groupedActiveEffects.filter(
            (list) => !alwaysRowKeySet.has([list[0].kind, list[0].source, list[0].label].join('/')),
          ),
    [groupedActiveEffects, isLedgerLens, alwaysRowKeySet],
  )
  const activeAlwaysEffects = useMemo(
    () =>
      isLedgerLens
        ? []
        : groupedActiveEffects.filter((list) =>
            alwaysRowKeySet.has([list[0].kind, list[0].source, list[0].label].join('/')),
          ),
    [groupedActiveEffects, isLedgerLens, alwaysRowKeySet],
  )

  // Live stats table data: keep active reaction bonuses in main and tuck unused placeholders into collapsible "more"
  const reactionBonusRows = useMemo(() => (available ? reactionRows(sample) : []), [available, sample])
  const liveStatMeta = useMemo(() => {
    if (!available) return { main: [], more: [] }
    const activeReactionRows = reactionBonusRows.filter(([, k]) => k != null)
    const unusedReactionRows = reactionBonusRows.filter(([, k]) => k == null)
    const fields = reactionBonusRows.some(([, k]) => k === 'stellar-conduct')
      ? [[t('timeline.live.stellarField'), 'stellar-conduct-coefficient', false, 'stellar']]
      : []
    const main = [
      [t('timeline.live.atk'), 5],
      [t('timeline.live.em'), 8],
      [t('timeline.live.cr'), 9, true],
      [t('timeline.live.cd'), 10, true],
      [t('timeline.live.ownElemDmg'), 'own', true],
      [t('timeline.live.allDmg'), 21, true],
      ...fields,
      ...activeReactionRows,
      [t('timeline.live.er'), 7, true],
      [t('timeline.live.curHp'), 'hp'],
    ]
    const more = [
      [t('timeline.live.maxHp'), 3],
      [t('timeline.live.def'), 2],
      [t('timeline.live.hb'), 11, true],
      [t('timeline.live.atkSpd'), 20, true],
      ...unusedReactionRows,
      ...Object.entries(elementSlot).map(([e, i]) => [
        t('timeline.live.elemDmgBonus', { elem: localizeElement(e, locale) }),
        i,
        true,
      ]),
    ]
    return { main, more }
  }, [available, reactionBonusRows, locale, t])

  const initialPlayers = useMemo(() => (available ? trace.players.map((s: any) => s[0].data) : []), [available, trace])
  const currentPlayers = useMemo(
    () => (available ? trace.players.map((s: any) => atFrame(s, f)) : []),
    [available, trace, f],
  )

  const prevHitFrame = useMemo(() => hitFrames.findLast((h) => h.frame < f), [hitFrames, f])
  const nextHitFrame = useMemo(() => hitFrames.find((h) => h.frame > f), [hitFrames, f])

  const seals = useMemo(() => (sample.effects ?? []).filter((e: any) => e.key === 'anastasya-sealed'), [sample.effects])
  const sealMeterAtF = useMemo(
    () => (available && trace.seal?.length ? atFrame(trace.seal, f) : null),
    [available, trace.seal, f],
  )
  const activeSealByChar = useMemo(() => {
    const map = new Map<number, any>()
    for (const s of seals) {
      if (s.recipient != null && s.start <= f && f < s.end) {
        map.set(s.recipient, s)
      }
    }
    return map
  }, [seals, f])

  const activeSeal = [...activeSealByChar.values()].sort((a, b) => a.end - b.end)[0]
  const activeSealKey = activeSeal && ['skill', activeSeal.source, activeSeal.label].join('/')
  const [revealKey, setRevealKey] = useState<string | null>(null)
  function inspectSeal(frame: number, key: string) {
    showScope(false)
    setHoverFollow(false)
    setOverviewKind('all')
    setCharacterFilters((prev) => ({ ...prev, buff: null }))
    if (alwaysRowKeySet.has(key)) setHideAlways(false)
    inspectFrame(frame, key)
    setRevealKey(key)
  }

  useLayoutEffect(() => {
    if (!revealKey) return
    const el = subScrollRef.current
    const index = displayedFxRows.findIndex((m) => m.rowKey === revealKey)
    if (el && index >= 0) {
      el.scrollTop = Math.max(0, index * rowHeight - (el.clientHeight - rowHeight) / 2)
    }
    setRevealKey(null)
  }, [revealKey, displayedFxRows, rowHeight])

  const projectionKey = projectedRow?.rowKey
  const highlightedHits = useMemo(
    () =>
      hitsMatchingEffect(
        hitFrames,
        start,
        end,
        effectIndex.find((m) => m.rowKey === projectionKey),
        chars,
        effectIndex,
      ),
    [hitFrames, start, end, projectionKey, chars, effectIndex],
  )

  const firstEnemyAura = useMemo(() => {
    if (!available || !trace.auras) return ''
    const firstKey = Object.keys(trace.auras)[0]
    if (!firstKey) return ''
    return auraText(atFrame(trace.auras[firstKey], f))
  }, [available, trace.auras, f])

  function renderFxLabel(meta: ReturnType<typeof buildRowMeta>[number], index: number, pinned = false) {
    const { rowKey, title, label, cov } = meta
    const focused = focusedRowKey === rowKey
    const active = hoveredRowKey === rowKey || focused
    const match = matchedHitMap.get(rowKey)
    const ledger = meta.kind === 'energy' || meta.kind === 'aura'
    const showValue = (pinned || isHitView) && !ledger
    const capped = !pinned && pinnedKeys.length === MAX_PINNED_ROWS
    const countOnly = cov.instantCount > 0 && !cov.uptimePct
    const coverage = !meta.inViewport ? '—' : countOnly ? '×' + cov.instantCount : cov.uptimePct + '%'
    const summary = match
      ? t(match.isSnapshot ? 'timeline.fx.snapshot' : 'timeline.fx.thisHit') + ' ' + match.detail
      : currentHit && showValue
        ? t('timeline.fx.notRecorded')
        : meta.detail
    return (
      <div
        key={rowKey}
        style={{ height: pinned ? pinnedHeight : rowHeight }}
        onMouseEnter={() => setHoveredRowKey(rowKey)}
        onMouseLeave={() => setHoveredRowKey(null)}
        className={cn(
          'fx-row group relative flex items-center pl-1.5 pr-1 transition-colors',
          narrowLabels && showValue && 'fx-stacked',
          'fx-' + meta.kind,
          meta.tone,
          meta.isLit && 'lit',
          index % 2 === 1 && 'bg-foreground/[0.02]',
          match && !active && 'bg-[var(--warning-soft)]/70',
          active && 'bg-primary/12',
          !meta.inViewport && !active && !match && !pinned && 'opacity-50 hover:opacity-100',
        )}
      >
        <i
          aria-hidden="true"
          className={cn(
            'mr-1 h-3.5 w-0.5 shrink-0 rounded-full',
            fxElementBorder[meta.tintKey],
            !active && !match && 'opacity-45',
          )}
        />
        <HintTooltip
          side="top"
          align="start"
          contentClassName="max-w-[18.75rem] space-y-1"
          content={
            <>
              <div className="font-semibold text-white">{title}</div>
              {renderScopeDetail(meta.scope, summary)}
              {match && (
                <div
                  className={cn(
                    'text-[0.6875rem] font-medium leading-snug',
                    match.isSnapshot ? 'text-purple-300' : 'text-amber-300',
                  )}
                >
                  {t('timeline.fx.hitActive')}
                  {match.isSnapshot ? t('timeline.fx.snapshotSuffix') : ''}
                  {match.detail ? `：${match.detail}` : ''}
                </div>
              )}
              <div className="border-t border-white/12 pt-1 text-[0.65625rem] text-slate-300/85">
                {t('timeline.fx.clickHint')}
              </div>
            </>
          }
        >
          <button
            type="button"
            aria-pressed={focused}
            onClick={() => setFocusedRowKey(focused ? null : rowKey)}
            onDoubleClick={() => jumpToRowSpan(meta)}
            className="fx-name flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-left text-[0.71875rem]"
          >
            <span
              className={cn(
                'inline-flex size-4 shrink-0 items-center justify-center rounded text-[0.625rem] font-semibold',
                fxElementTint[meta.tintKey],
              )}
            >
              {meta.kindBadge}
            </span>
            <span
              className={cn(
                'min-w-0 truncate',
                meta.isLit || active || match ? 'font-semibold text-foreground' : 'text-muted-foreground',
              )}
            >
              {showValue && meta.kind === 'set' ? label.replace(/ (\d)件$/, '·$1') : label}
            </span>
            {match && ((!showValue && !narrowLabels) || match.isSnapshot) && (
              <span
                className={cn(
                  'shrink-0 rounded px-1 py-0.5 text-[0.59375rem] font-semibold leading-none',
                  match.isSnapshot
                    ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300'
                    : 'bg-[var(--warning-soft)] text-[var(--warning)]',
                )}
              >
                {t(match.isSnapshot ? 'timeline.fx.snapshot' : 'timeline.fx.thisHit')}
              </span>
            )}
          </button>
        </HintTooltip>
        <div className="hidden shrink-0 items-center group-hover:flex group-focus-within:flex">
          <button
            type="button"
            aria-label={t('timeline.fx.locateAria', { label })}
            title={t('timeline.fx.locateTitle')}
            onClick={() => jumpToRowSpan(meta)}
            className="inline-grid size-5 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-primary"
          >
            <LocateFixed className="size-3" />
          </button>
        </div>
        {!pinned && (
          <button
            type="button"
            aria-label={t('timeline.fx.pinAria', { label })}
            disabled={capped}
            title={capped ? t('timeline.fx.pinCapTitle') : t('timeline.fx.pinTitle')}
            onClick={() => togglePin(rowKey)}
            className="hidden size-5 shrink-0 place-items-center rounded text-muted-foreground group-hover:grid group-focus-within:grid hover:bg-muted hover:text-primary disabled:opacity-40"
          >
            <Pin className="size-3" />
          </button>
        )}
        {showValue && match ? (
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label={label + ' · ' + summary}
                title={summary}
                className="fx-hit-value ml-1 max-w-[60%] truncate rounded bg-[var(--warning-soft)] px-1 py-0.5 text-[0.65625rem] leading-tight font-medium text-[var(--warning)] tabular-nums hover:bg-accent"
              >
                {match.details.length > 1
                  ? match.details.map((v) => v.replace('攻击力 ', '攻').replace('暴击伤害 ', '暴伤')).join(' ')
                  : match.detail || t('timeline.fx.thisHit')}
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 space-y-1.5 p-3 text-xs">
              <strong>{title}</strong>
              <div className="text-muted-foreground">
                {t(match.isSnapshot ? 'timeline.fx.snapshotLabel' : 'timeline.fx.hitActive')} · {clock(f)}
              </div>
              {match.details.map((value) => (
                <div key={value} className="font-medium">
                  {value}
                </div>
              ))}
            </PopoverContent>
          </Popover>
        ) : pinned && !ledger && currentHit ? (
          <span className="fx-hit-value text-[0.625rem] text-muted-foreground">{t('timeline.fx.notRecorded')}</span>
        ) : (
          !ledger && (
            <span
              className={cn(
                'ml-0.5 hidden rounded px-1 py-0.5 text-[0.65625rem] tabular-nums leading-none sm:inline-block',
                meta.inViewport && !countOnly && cov.uptimePct < 70
                  ? 'bg-[var(--warning-soft)] text-[var(--warning)] font-semibold'
                  : 'text-muted-foreground',
              )}
            >
              {coverage}
            </span>
          )
        )}
        {pinned && (
          <button
            type="button"
            aria-label={t('timeline.fx.unpinAria', { label })}
            title={t('timeline.fx.unpinTitle')}
            onClick={() => togglePin(rowKey)}
            className="inline-grid size-5 shrink-0 place-items-center rounded text-primary hover:bg-muted"
          >
            <PinOff className="size-3" />
          </button>
        )}
      </div>
    )
  }

  function toggleFollow() {
    if (!hoverFollow) setHitOnly(false)
    setHoverFollow((v) => !v)
  }

  const keyboardInteraction: React.HTMLAttributes<HTMLDivElement> = {
    tabIndex: 0,
    onKeyDown(e) {
      if ((e.target as HTMLElement).closest('input, textarea, select, [role="slider"], [contenteditable="true"]'))
        return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const step = e.shiftKey ? 15 : 1
        inspectFrame(f + (e.key === 'ArrowLeft' ? -step : step))
      } else if (e.key === '[' && prevHitFrame) {
        e.preventDefault()
        selectHit(prevHitFrame.data[0])
      } else if (e.key === ']' && nextHitFrame) {
        e.preventDefault()
        selectHit(nextHitFrame.data[0])
      } else if (e.key === ' ' && e.target === e.currentTarget) {
        e.preventDefault()
        toggleFollow()
      }
    },
  }

  const winStartInt = Math.max(0, Math.floor(start))
  const winEndInt = Math.ceil(end)

  return (
    <TooltipProvider delayDuration={180}>
      <div className="rotation-view">
        {/* Docked Dual-Pane Timeline Workspace */}
        <div ref={dockRef} className="timeline-dock">
          <div
            {...keyboardInteraction}
            aria-label={t('timeline.aria')}
            className="timeline-dock-shell focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {/* Unified Single-Row Control Toolbar */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border bg-muted/55 px-2.5 py-1.5 text-xs">
              <div className="w-28 shrink-0">
                <Select
                  value={matchedZoomStep != null ? String(matchedZoomStep) : '__custom__'}
                  onValueChange={(v) => {
                    if (v !== '__custom__') zoomTo(Number(v))
                  }}
                >
                  <SelectTrigger size="sm" aria-label={t('timeline.zoomAria')} className="h-7 bg-card text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {matchedZoomStep == null && (
                      <SelectItem value="__custom__" disabled>
                        {t('timeline.secondsUnit', { val: Number((effectiveSpan / 60).toFixed(1)) })}
                      </SelectItem>
                    )}
                    {zoomSteps.map((step) => (
                      <SelectItem key={step} value={String(step)}>
                        {step === total
                          ? t('timeline.fullMatch', { seconds })
                          : t('timeline.secondsUnit', { val: step / 60 })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center gap-0.5 whitespace-nowrap">
                <HintTooltip content={t('timeline.panLeftTip')}>
                  <Button
                    variant="outline"
                    size="icon-xs"
                    aria-label={t('timeline.panLeftAria')}
                    disabled={start === 0}
                    onClick={() => pan(-1)}
                    className="size-7 bg-card"
                  >
                    <ChevronLeft className="size-3.5" />
                  </Button>
                </HintTooltip>
                <b className="min-w-[4.625rem] text-center text-[0.71875rem] font-semibold tabular-nums text-foreground">
                  {Number((start / 60).toFixed(1))}–{Number((end / 60).toFixed(1))}s
                </b>
                <HintTooltip content={t('timeline.panRightTip')}>
                  <Button
                    variant="outline"
                    size="icon-xs"
                    aria-label={t('timeline.panRightAria')}
                    disabled={end >= total}
                    onClick={() => pan(1)}
                    className="size-7 bg-card"
                  >
                    <ChevronRight className="size-3.5" />
                  </Button>
                </HintTooltip>
              </div>

              <span className="hidden h-4 w-px bg-border sm:inline-block" />

              {/* Integrated Frame Scrubber */}
              <div className="flex min-w-[12.5rem] flex-1 items-center gap-1.5">
                <span className="shrink-0 font-semibold tabular-nums text-primary">
                  {clock(f)}{' '}
                  <small className="font-normal text-muted-foreground">
                    {t('analysis.frameCompact', { frame: f })}
                  </small>
                </span>
                <Button
                  variant="outline"
                  size="icon-xs"
                  aria-label={t('timeline.prevFrameAria')}
                  disabled={f === 0}
                  onClick={() => inspectFrame(f - 1)}
                  className="size-6 bg-card"
                >
                  <ChevronLeft className="size-3.5" />
                </Button>
                <Slider
                  aria-label={t('timeline.selectFrameAria')}
                  min={0}
                  max={limit}
                  step={1}
                  value={[f]}
                  onValueChange={([val]) => inspectFrame(val)}
                  className="min-w-[5.25rem] flex-1"
                />
                <Button
                  variant="outline"
                  size="icon-xs"
                  aria-label={t('timeline.nextFrameAria')}
                  disabled={f === limit}
                  onClick={() => inspectFrame(f + 1)}
                  className="size-6 bg-card"
                >
                  <ChevronRight className="size-3.5" />
                </Button>
                <form onSubmit={handleJumpSubmit} className="hidden items-center gap-1 md:flex">
                  <Input
                    value={jumpInput}
                    onChange={(e) => setJumpInput(e.target.value)}
                    placeholder={t('timeline.jumpPlaceholder')}
                    aria-label={t('timeline.jumpAria')}
                    className="h-7 w-18 bg-card px-2 text-xs"
                  />
                </form>
              </div>

              {/* Quick actions + Hover Follow + Legend Popover */}
              <div className="flex flex-wrap items-center gap-1">
                {peakHit && (
                  <HintTooltip content={t('timeline.peakHitTip', { damage: fmt(peakHit.damage) })}>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => selectHit(peakHit, false, true)}
                      className="h-7 px-2 text-xs text-primary"
                    >
                      <Crosshair className="size-3.5" />
                      {t('timeline.peakHit', { time: clock(peakHit.frame) })}
                    </Button>
                  </HintTooltip>
                )}
                {firstSkippedQ && (
                  <HintTooltip content={t('timeline.firstSkippedQTip', { name: chars[firstSkippedQ.index]?.name })}>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => jumpWithFilter(available ? 'energy' : 'all', firstSkippedQ.frame)}
                      className="h-7 px-2 text-xs text-[var(--warning)]"
                    >
                      {t('timeline.firstSkippedQ', { time: clock(firstSkippedQ.frame) })}
                    </Button>
                  </HintTooltip>
                )}
                <HintTooltip content={t('timeline.hoverFollowTip')}>
                  <Button
                    variant={hoverFollow ? 'secondary' : 'outline'}
                    size="xs"
                    aria-pressed={hoverFollow}
                    onClick={toggleFollow}
                    className={cn('h-7 px-2 text-xs', !hoverFollow && 'bg-card')}
                  >
                    <MousePointer className="size-3" />
                    <span className="hidden sm:inline">
                      {t(hoverFollow ? 'timeline.hoverFollow' : 'timeline.clickToLock')}
                    </span>
                  </Button>
                </HintTooltip>
                <Popover>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          size="xs"
                          aria-label={t('timeline.legend.btnAria')}
                          className="h-7 bg-card px-2 text-xs text-muted-foreground hover:text-foreground"
                        >
                          <HelpCircle className="size-3.5" />
                          <span className="hidden lg:inline">{t('timeline.legend.btnLabel')}</span>
                        </Button>
                      </PopoverTrigger>
                    </TooltipTrigger>
                    <TooltipContent side="top">{t('timeline.legend.btnTip')}</TooltipContent>
                  </Tooltip>
                  <PopoverContent
                    align="end"
                    className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1rem)] space-y-2.5 overflow-y-auto p-3.5 text-xs"
                  >
                    <div className="font-semibold text-foreground">{t('timeline.legend.popoverTitle')}</div>
                    <div className="space-y-1.5 text-[0.71875rem] text-muted-foreground">
                      <DamageKey />
                      <p>{t('timeline.legend.stackNote')}</p>
                      {seals.length > 0 && (
                        <div className="flex items-center gap-2">
                          <svg viewBox="0 0 36 16" className="h-4 w-9 shrink-0" aria-hidden="true">
                            <polygon
                              points="4,8 9,2 27,2 32,8 27,14 9,14"
                              fill="rgba(116,212,242,0.28)"
                              stroke="#2aa8cc"
                              strokeWidth="1.4"
                            />
                            <path
                              d="M4,4 L5,7 L8,8 L5,9 L4,12 L3,9 L0,8 L3,7 Z"
                              fill="#ffffff"
                              stroke="#2aa8cc"
                              strokeWidth="0.6"
                            />
                          </svg>
                          <span>{t('timeline.legend.sealNote')}</span>
                        </div>
                      )}
                    </div>
                    <div className="border-t border-border pt-2 text-[0.6875rem] leading-relaxed text-muted-foreground">
                      <b className="text-foreground">{t('timeline.legend.gesturesLabel')}</b>
                      {t('timeline.legend.gesturesPart1')}
                      <kbd>←/→</kbd> {t('timeline.legend.keyStepFrame')}
                      <kbd>Shift+←/→</kbd> {t('timeline.legend.keyStep15')}
                      <kbd>[/]</kbd> {t('timeline.legend.keyStepHit')}
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </div>

            {/* Single Shared Time Ruler (100% X-aligned with Master + Pinned + Sub-tracks) */}
            <div className="timeline-axis-grid timeline-axis-sync bg-card">
              <div
                style={{ height: `${FX_RULER_H * uiK}px` }}
                className="relative flex items-end justify-between border-r border-border/60 px-2.5 pb-1.5 text-[0.6875rem] text-muted-foreground shadow-[inset_0_-0.0625rem_0_var(--track-rule)]"
              >
                {activeSeal ? (
                  <div className="timeline-seal-status absolute inset-0">
                    <button
                      type="button"
                      title={t('timeline.seal.locateAria')}
                      onClick={() => inspectSeal(f, activeSealKey)}
                    >
                      <Snowflake className="size-3.5" />
                      {t('timeline.seal.sealedLabel')}{' '}
                      {sealMeterAtF
                        ? sealMeterAtF.progress + '/' + sealMeterAtF.total
                        : t('timeline.seal.people', { count: activeSealByChar.size })}
                    </button>
                    {activeSeal.end < total ? (
                      <button
                        type="button"
                        title={t('timeline.seal.jumpReleaseTitle')}
                        onClick={() => inspectSeal(activeSeal.end, activeSealKey)}
                      >
                        {t('timeline.seal.jumpRelease', { time: clock(activeSeal.end) })}{' '}
                        <ChevronRight className="size-3" />
                      </button>
                    ) : (
                      <span>{t('timeline.seal.untilEnd')}</span>
                    )}
                  </div>
                ) : (
                  <span className="truncate font-[family-name:var(--lab-font)] text-sm font-bold text-foreground xl:text-base">
                    {t('timeline.header.title')}
                  </span>
                )}
                {!activeSeal && (
                  <span className="hidden text-[0.65625rem] opacity-75 lg:inline">
                    {t('timeline.header.filterHint')}
                  </span>
                )}
              </div>
              <PixiEffectsRuler
                total={total}
                start={start}
                span={effectiveSpan}
                f={f}
                hoverBus={hoverBus}
                onViewportChange={updateViewport}
                onInspectFrame={(frame) => inspectFrame(frame)}
                onCenterFrame={() => setViewStart(clamp(Math.round(f - effectiveSpan / 2), 0, maxStart))}
              />
            </div>

            {/* Master Pane: 4 Character Action & Hit Lanes (+ optional Shared Lane) */}
            <div ref={lanesRef} className="tl-lanes rotation-tracks timeline-axis-grid timeline-axis-sync">
              {chars.map((c, i) => {
                const isSelectedChar = selectedCharFilter === i
                const isOwnerHl = highlightedOwnerIndex === i
                const activeSeal = activeSealByChar.get(i)
                const selfSeal = activeSeal && activeSeal.source === i
                return (
                  <div
                    key={c.id}
                    ref={(el) => {
                      memberRowRefs.current[i] = el
                      if (memberRowRefs.current.length > chars.length) {
                        memberRowRefs.current.length = chars.length
                      }
                    }}
                    className={cn(
                      'col-start-1 rotation-member relative border-r border-border/60',
                      c.element,
                      i % 2 === 1 && 'bg-foreground/[0.02]',
                      activeSeal && 'rotation-member-sealed',
                      !isSelectedChar && !activeSeal && !isOwnerHl && activeIndex === i && 'rotation-member-active',
                      isSelectedChar && 'bg-accent/70',
                      !isSelectedChar && !activeSeal && isOwnerHl && 'bg-primary/[0.07]',
                    )}
                  >
                    {activeSeal && (
                      <FrostSealFrame label={t(selfSeal ? 'timeline.seal.self' : 'timeline.seal.other')} />
                    )}
                    <HintTooltip
                      side="top"
                      align="start"
                      contentClassName="max-w-[17.5rem] space-y-1"
                      content={
                        <>
                          {activeSeal && (
                            <div className="font-medium text-sky-200">
                              {t(selfSeal ? 'timeline.seal.self' : 'timeline.seal.other')}（{clock(activeSeal.start)} –{' '}
                              {clock(activeSeal.end)}
                              {sealMeterAtF
                                ? t('timeline.seal.tooltipProgress', {
                                    progress: sealMeterAtF.progress,
                                    total: sealMeterAtF.total,
                                  })
                                : ''}
                              ）
                            </div>
                          )}
                          <div className="text-[0.6875rem] text-slate-200">
                            {t('timeline.char.filterTip', {
                              name: c.name,
                              cancel: isSelectedChar ? t('timeline.char.filterCancel') : '',
                            })}
                          </div>
                        </>
                      }
                    >
                      <button
                        type="button"
                        aria-pressed={isSelectedChar}
                        onClick={() => {
                          const next = selectedCharFilter === i ? null : i
                          setSelectedCharFilter(next)
                          if (next != null && cabinMode === 'collapsed') setCabinMode('compact')
                        }}
                        className="rotation-member-label relative cursor-pointer"
                      >
                        <Avatar char={c} className={cn('rotation-face', activeSeal && 'rotation-face-sealed')} />
                        <div className="rotation-member-info min-w-0 flex-1">
                          <strong className="flex items-center gap-1 truncate">
                            <span className="truncate">{compactName(c.name)}</span>
                            {isSelectedChar && (
                              <span className="rotation-filter-badge shrink-0 rounded bg-primary/15 px-1 text-[0.625rem] font-sans font-semibold text-primary">
                                {t('timeline.char.filterBadge')}
                              </span>
                            )}
                          </strong>
                          <span className="rotation-share">
                            <ElementIcon element={c.element} className="rotation-element" />
                            {shares[c.id] != null && `${shares[c.id].toFixed(1)}%`}
                          </span>
                        </div>
                        {activeSeal && <Snowflake aria-hidden="true" className="rotation-snow" strokeWidth={1.6} />}
                      </button>
                    </HintTooltip>
                  </div>
                )
              })}

              {hasSharedHits && (
                <div
                  ref={sharedRowRef}
                  className={cn(
                    'col-start-1 flex items-center justify-end border-r border-border/60 pr-2.5 text-xs font-medium text-muted-foreground',
                    chars.length % 2 === 1 && 'bg-foreground/[0.02]',
                  )}
                  style={{ height: sharedLaneHeight + 'px' }}
                >
                  {t('timeline.sharedLane')}
                </div>
              )}

              <PixiRotationCanvas
                chars={chars}
                names={names}
                groups={groups}
                activeIndex={activeSealByChar.has(activeIndex) ? null : activeIndex}
                hitFrames={hitFrames}
                total={total}
                start={start}
                span={effectiveSpan}
                f={f}
                selectedHit={selectedHit}
                latestHits={currentHit ? latestHits : undefined}
                hoverFollow={hoverFollow}
                rulerHeight={0}
                laneHeight={trackMetrics.laneH}
                rowBottoms={trackMetrics.rowBottoms}
                totalHeightOverride={trackMetrics.totalH}
                damageHeight={sharedLaneHeight}
                stackDepth={damageStack.depth}
                stackLevels={damageStack.levels}
                rowSpan={rotationRowCount}
                projectedSpans={projectedRow?.spans ?? null}
                projectedKind={projectedRow?.kind ?? 'team'}
                projectedTone={projectedRow?.tone ?? ''}
                highlightedOwnerIndex={highlightedOwnerIndex}
                highlightedHits={highlightedHits}
                critFocus={critFocus}
                seals={seals}
                sealSeries={available ? (trace.seal ?? null) : null}
                hoverBus={hoverBus}
                onViewportChange={updateViewport}
                onInspectFrame={(frame, key) => (key ? inspectSeal(frame, key) : inspectFrame(frame))}
                onSelectHit={(_, hit, via) => {
                  selectHit(hit, via === 'hover')
                  if (via === 'overflow') setFrameDialogOpen(true)
                }}
                onCenterFrame={() => setViewStart(clamp(Math.round(f - effectiveSpan / 2), 0, maxStart))}
              />

              <div className="sr-only">
                {pageGroups.map((g) => {
                  const c = chars[g.index]
                  const label = turnLabel(g, winStartInt, winEndInt)
                  const title = `${clock(g.start)} – ${clock(g.end)} · ${c.name} ${label}`
                  const jump = Math.min(winEndInt - 1, Math.max(g.actions[0]?.frame ?? g.start, winStartInt))
                  return (
                    <button
                      key={`${g.index}-${g.start}`}
                      type="button"
                      className="tl-action"
                      aria-label={title}
                      onClick={() => inspectFrame(jump)}
                    />
                  )
                })}
                {pageHits.map(({ frame, data }) => {
                  const isCurrent = currentHit?.frame === frame
                  return data.map((h: any, hi: number) => (
                    <button
                      key={`${frame}-${hi}`}
                      type="button"
                      aria-pressed={isCurrent && selectedHit === hi ? 'true' : undefined}
                      aria-label={`${clock(frame)} ${h.shared ? '' : names[h.index] + ' '}${timelineHitLabel(h, chars[h.index])}`}
                      onClick={() => selectHit(h)}
                    />
                  ))
                })}
              </div>
            </div>

            {hitFrames.length > 0 && (
              <TimelineLegend
                focus={critFocus}
                onFocusChange={setCritFocus}
                legendItems={legendItems}
                critItems={critItems}
              />
            )}

            {/* Optional Pinned Tracks Strip (stays visible even when sub-track cabin is collapsed or lens changes) */}
            {pinnedRowsMeta.length > 0 && (
              <div className="timeline-axis-grid timeline-axis-sync border-t border-border bg-accent/25">
                <div className="min-w-0 border-r border-border/60">
                  {pinnedRowsMeta.map((meta, i) => renderFxLabel(meta, i, true))}
                </div>
                <PixiEffectsCanvas
                  rowsMeta={pinnedRowsMeta}
                  total={total}
                  start={start}
                  span={effectiveSpan}
                  f={f}
                  rowHeight={pinnedHeight}
                  hoverFollow={hoverFollow}
                  focusedRowKey={focusedRowKey}
                  hoveredRowKey={hoveredRowKey}
                  matchedRowKeys={matchedRowKeys}
                  hoverBus={hoverBus}
                  onHoverRowChange={setHoveredRowKey}
                  onViewportChange={updateViewport}
                  onInspectFrame={(frame, key) => inspectFrame(frame, key ?? null)}
                />
              </div>
            )}

            {/* Sub-Track Cabin Header (Docked flush under Master Pane) */}
            <div className="fx-tabs flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-border bg-muted/45 px-2.5 py-1 text-xs">
              {/* Level 1: Diagnostic Lens */}
              <div
                role="group"
                aria-label={t('timeline.lens.aria')}
                className="inline-flex shrink-0 items-center rounded-lg border border-border/80 bg-background/80 p-0.5"
              >
                {[
                  ['buff', t('timeline.lens.buff')] as [LensMode, string],
                  ...(available
                    ? ([
                        ['energy', t('timeline.lens.energy')],
                        ['aura', t('timeline.lens.aura')],
                      ] as [LensMode, string][])
                    : []),
                ].map(([k, label]) => {
                  const active = activeLens === k
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setLens(k)
                        if (k === 'buff' && hitOnly) setHoverFollow(false)
                        if (cabinMode === 'collapsed') setCabinMode('compact')
                      }}
                      className={cn(
                        'cursor-pointer rounded-md px-2 py-0.5 text-[0.71875rem] transition-colors',
                        active
                          ? 'bg-accent font-semibold text-accent-foreground shadow-2xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>

              {selectedCharFilter != null && (
                <button
                  type="button"
                  aria-label={t('timeline.charFilter.clearAria', { name: names[selectedCharFilter] })}
                  onClick={() => setSelectedCharFilter(null)}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded bg-accent px-1.5 py-0.5 text-[0.6875rem] font-medium text-accent-foreground hover:brightness-95"
                >
                  {compactName(names[selectedCharFilter])}
                  <X className="size-3" />
                </button>
              )}
              {cabinMode === 'collapsed' ? (
                <button
                  type="button"
                  onClick={() => {
                    setCustomCabinHeight(null)
                    setCabinMode('compact')
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 truncate text-left text-[0.71875rem] text-muted-foreground hover:text-foreground"
                >
                  <span className="shrink-0 font-medium text-foreground">
                    {t('timeline.collapsed.dynamicCount', { count: activeDynamicEffects.length })}
                  </span>
                  {activeDynamicEffects.slice(0, 3).map((list, idx) => (
                    <span
                      key={idx}
                      className="hidden truncate rounded bg-card px-1.5 py-0.5 text-[0.6875rem] text-foreground/85 ring-1 ring-border sm:inline-block"
                    >
                      {list[0].label}
                    </span>
                  ))}
                  {firstEnemyAura && firstEnemyAura !== '无' && (
                    <span className="hidden shrink-0 rounded bg-accent px-1.5 py-0.5 text-[0.6875rem] font-medium text-accent-foreground md:inline-block">
                      {t('timeline.collapsed.aura', { aura: firstEnemyAura })}
                    </span>
                  )}
                </button>
              ) : (
                <>
                  {/* Level 2: Buff Sub-Filters */}
                  {activeLens === 'buff' && (
                    <div className="flex flex-wrap items-center gap-1">
                      <div
                        role="group"
                        aria-label={t('timeline.buffScope.aria')}
                        className="inline-flex items-center rounded-lg border border-border/80 bg-background/80 p-0.5"
                      >
                        <button
                          type="button"
                          aria-pressed={!isHitView}
                          onClick={() => showScope(false)}
                          className={cn(
                            'rounded-md px-2 py-0.5 text-[0.71875rem]',
                            !isHitView
                              ? 'bg-accent font-semibold text-accent-foreground'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {t('timeline.buffScope.overview')}
                        </button>
                        <HintTooltip content={t('timeline.buffScope.thisHitTip')}>
                          <button
                            type="button"
                            aria-pressed={isHitView}
                            onClick={() => showScope(true)}
                            className={cn(
                              'rounded-md px-2 py-0.5 text-[0.71875rem] tabular-nums',
                              isHitView
                                ? 'bg-[var(--warning-soft)] font-semibold text-[var(--warning)]'
                                : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {t('timeline.buffScope.thisHitCount', { count: matchedHitMap.size })}
                            {!isHitView && matchedHitMap.size > visibleMatches && (
                              <span className="text-[var(--warning)]">
                                {t('timeline.buffScope.visibleCount', { count: visibleMatches })}
                              </span>
                            )}
                          </button>
                        </HintTooltip>
                      </div>
                      <div
                        role="group"
                        aria-label={t('timeline.buffKind.aria')}
                        className="inline-flex flex-wrap items-center"
                      >
                        {buffKindChoices.map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            aria-pressed={buffKind === k}
                            aria-label={label + ' ' + (tabCounts[k] ?? 0)}
                            onClick={() => setBuffKind(k)}
                            className={cn(
                              'cursor-pointer rounded-md px-2 py-0.5 text-[0.71875rem] transition-colors',
                              buffKind === k
                                ? 'bg-accent font-semibold text-accent-foreground'
                                : 'text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground',
                            )}
                          >
                            {label}
                            <span className="ml-1 tabular-nums opacity-75">{tabCounts[k] ?? 0}</span>
                          </button>
                        ))}
                      </div>
                      {!isHitView && (
                        <HintTooltip content={t('timeline.sort.tip')}>
                          <button
                            type="button"
                            onClick={() =>
                              setSortMode((prev) => (prev === 'char' ? 'uptime' : prev === 'uptime' ? 'time' : 'char'))
                            }
                            className="cursor-pointer rounded-md border border-border/80 bg-card px-2 py-0.5 text-[0.6875rem] text-muted-foreground transition-colors hover:text-foreground"
                          >
                            {t('timeline.sort.label', { mode: t(`timeline.sort.${sortMode}`) })}
                          </button>
                        </HintTooltip>
                      )}

                      {/* Always-On Toggle + Popover (zero extra vertical bar) */}
                      {alwaysRows.length > 0 && (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            aria-pressed={hideAlways}
                            onClick={() => setHideAlways((v) => !v)}
                            className={cn(
                              'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors',
                              hideAlways
                                ? 'bg-accent text-accent-foreground'
                                : 'bg-foreground/[0.05] text-muted-foreground hover:text-foreground',
                            )}
                          >
                            <span
                              className={cn(
                                'size-1.5 rounded-full',
                                hideAlways ? 'bg-primary' : 'bg-muted-foreground/50',
                              )}
                            />
                            {t('timeline.always.hide')}
                          </button>
                          {hideAlways && (
                            <Popover>
                              <PopoverTrigger asChild>
                                <button
                                  type="button"
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[0.6875rem] font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                                >
                                  {t('timeline.always.chip', { count: alwaysRows.length })}
                                  <ChevronDown className="size-3 text-muted-foreground" />
                                </button>
                              </PopoverTrigger>
                              <PopoverContent align="start" className="w-80 space-y-2 p-3 text-xs">
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold text-foreground">
                                    {t('timeline.always.popoverTitle', { count: alwaysRows.length })}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setHideAlways(false)}
                                    className="text-[0.6875rem] font-medium text-primary hover:underline"
                                  >
                                    {t('timeline.always.expand')}
                                  </button>
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {alwaysRows.map((meta) => {
                                    const isActive = hoveredRowKey === meta.rowKey || focusedRowKey === meta.rowKey
                                    const isMatched = matchedHitMap.has(meta.rowKey)
                                    return (
                                      <HintTooltip
                                        key={meta.rowKey}
                                        contentClassName="max-w-[17.5rem] space-y-0.5"
                                        content={
                                          <>
                                            <div className="font-semibold text-white">{meta.title}</div>
                                            {renderScopeDetail(
                                              meta.scope,
                                              matchedHitMap.get(meta.rowKey)?.detail || meta.detail,
                                            )}
                                          </>
                                        }
                                      >
                                        <button
                                          type="button"
                                          onMouseEnter={() => setHoveredRowKey(meta.rowKey)}
                                          onMouseLeave={() => setHoveredRowKey(null)}
                                          onClick={() =>
                                            setFocusedRowKey((prev) => (prev === meta.rowKey ? null : meta.rowKey))
                                          }
                                          className={cn(
                                            'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[0.6875rem] transition-colors',
                                            isActive
                                              ? 'border-primary bg-accent font-medium text-accent-foreground'
                                              : isMatched
                                                ? 'border-[var(--warning-border)] bg-[var(--warning-soft)] text-foreground'
                                                : 'border-border bg-card text-foreground hover:border-primary/50',
                                          )}
                                        >
                                          <span
                                            className={cn(
                                              'inline-flex size-4 items-center justify-center rounded text-[0.59375rem] font-semibold',
                                              fxElementTint[meta.tintKey],
                                            )}
                                          >
                                            {meta.kindBadge}
                                          </span>
                                          <span>{meta.label}</span>
                                        </button>
                                      </HintTooltip>
                                    )
                                  })}
                                </div>
                              </PopoverContent>
                            </Popover>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {isLedgerLens && (
                    <span className="text-[0.6875rem] text-muted-foreground">
                      {activeLens === 'energy' ? t('timeline.ledger.energyHint') : t('timeline.ledger.auraHint')}
                      {currentHit && (
                        <button
                          type="button"
                          className="ml-2 font-medium text-primary hover:underline"
                          onClick={() => showScope(true)}
                        >
                          {t('timeline.ledger.viewHit', { count: matchedHitMap.size })}
                        </button>
                      )}
                    </span>
                  )}
                </>
              )}

              {/* Right: Row Counter + 3-State Height Mode Switch */}
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                {cabinMode !== 'collapsed' && (
                  <span className="hidden text-[0.6875rem] tabular-nums text-muted-foreground md:inline">
                    {pinnedInScope > 0 && t('timeline.rows.pinnedPrefix', { count: pinnedInScope })}
                    {activeInViewCount < displayedFxRows.length
                      ? t('timeline.rows.filtered', { active: activeInViewCount, total: displayedFxRows.length })
                      : t('timeline.rows.total', { total: displayedFxRows.length })}
                  </span>
                )}
                <div
                  role="group"
                  aria-label={t('timeline.cabin.aria')}
                  className="inline-flex items-center rounded-lg border border-border/80 bg-background/80 p-0.5"
                >
                  {(['collapsed', 'compact', 'expanded'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={cabinMode === mode}
                      onClick={() => {
                        setCustomCabinHeight(null)
                        setCabinMode(mode)
                      }}
                      className={cn(
                        'cursor-pointer rounded-md px-2 py-0.5 text-[0.6875rem] transition-colors',
                        cabinMode === mode
                          ? 'bg-accent font-semibold text-accent-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {t(`timeline.cabin.${mode}`)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Sub-Track Cabin Body (Independent Vertical Scroll, Pixel-Exact X Alignment) */}
            {cabinMode !== 'collapsed' && (
              <div className="border-t border-border/60 bg-card">
                {isHitView && currentHit && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border/60 bg-[var(--warning-soft)]/50 px-3 py-1 text-[0.71875rem]">
                    <span className="text-muted-foreground">
                      F{f}
                      {activeIndex != null &&
                        activeIndex !== currentHit.index &&
                        t('timeline.hitBar.onField', { name: names[activeIndex] })}
                    </span>
                    <strong>
                      {currentHit.shared ? t('analysis.shared') : names[currentHit.index]}
                      {' · '}
                      {reactions[currentHit.reaction]
                        ? localizeReaction(currentHit.reaction, locale)
                        : hitActionLabel(currentHit, chars[currentHit.index])}
                    </strong>
                    {latestHits.length > 1 ? (
                      <FrameHitPicker
                        hits={latestHits}
                        selectedHit={selectedHit}
                        chars={chars}
                        names={names}
                        onSelectHit={(h) => selectHit(h)}
                      />
                    ) : (
                      <span className="font-semibold text-primary tabular-nums">{fmt(currentHit.damage)}</span>
                    )}
                    {unmatched.length > 0 && (unmatched.length > 1 || matchedHitMap.size > 0) && (
                      <Popover>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            className="ml-auto inline-flex items-center gap-0.5 text-primary hover:underline"
                          >
                            {t('timeline.hitBar.unmatched', { count: unmatched.length })}
                            <ChevronDown className="size-3" />
                          </button>
                        </PopoverTrigger>
                        <PopoverContent align="end" className="w-80 space-y-1.5 p-3 text-xs">
                          <strong>{t('timeline.hitBar.unmatchedTitle')}</strong>
                          {unmatched.map((mod, i) => (
                            <div key={i} className="flex items-center justify-between gap-2">
                              <span>
                                {mod.source != null && names[mod.source] + ' · '}
                                {mod.label}
                              </span>
                              <span className="text-right text-muted-foreground">{mod.detail}</span>
                            </div>
                          ))}
                        </PopoverContent>
                      </Popover>
                    )}
                  </div>
                )}
                <div
                  ref={subScrollRef}
                  style={{ maxHeight: computedCabinMaxH }}
                  className="timeline-track-scroll thin-scrollbar"
                  onScroll={(e) => {
                    const top = e.currentTarget.scrollTop
                    scrollOffsets.current.set(scrollKey, top)
                    setScrollTop(top)
                  }}
                >
                  {displayedFxRows.length > 0 ? (
                    <div className="timeline-axis-grid items-start">
                      <div className="min-w-0 border-r border-border/60">
                        {displayedFxRows.map((meta, i) => renderFxLabel(meta, i))}
                      </div>
                      <PixiEffectsCanvas
                        rowsMeta={displayedFxRows}
                        rowHeight={rowHeight}
                        total={total}
                        start={start}
                        span={effectiveSpan}
                        f={f}
                        hoverFollow={hoverFollow}
                        focusedRowKey={focusedRowKey}
                        hoveredRowKey={hoveredRowKey}
                        matchedRowKeys={matchedRowKeys}
                        hoverBus={hoverBus}
                        onHoverRowChange={setHoveredRowKey}
                        onViewportChange={updateViewport}
                        onInspectFrame={(frame, key) => inspectFrame(frame, key ?? null)}
                      />
                    </div>
                  ) : (
                    <div
                      className="flex min-h-16 flex-wrap items-center justify-center gap-2 px-2 py-3 text-xs text-muted-foreground"
                      role="status"
                    >
                      {isHitView && !currentHit ? (
                        <>
                          <span>{t('timeline.empty.noHit')}</span>
                          {selectedHitObj && (
                            <button
                              type="button"
                              className="font-medium text-primary hover:underline"
                              onClick={() => selectHit(selectedHitObj)}
                            >
                              {t('timeline.empty.reviewHit', {
                                frame: selectedHitObj.frame,
                                damage: fmt(selectedHitObj.damage),
                              })}
                            </button>
                          )}
                        </>
                      ) : isHitView && !matchedHitMap.size ? (
                        <>
                          <span>{t('timeline.empty.noTrack')}</span>
                          {unmatched.length === 1 && (
                            <strong>
                              {unmatched[0].label} · {unmatched[0].detail}
                            </strong>
                          )}
                        </>
                      ) : pinnedInScope > 0 ? (
                        <span>{t('timeline.empty.allPinned', { count: pinnedInScope })}</span>
                      ) : (
                        <>
                          <span>{t('timeline.empty.noMatch')}</span>
                          {(buffKind !== 'all' || selectedCharFilter != null || alwaysRows.length > 0) && (
                            <button
                              type="button"
                              className="font-medium text-primary hover:underline"
                              onClick={() => {
                                setBuffKind('all')
                                setSelectedCharFilter(null)
                                if (alwaysRows.length) setHideAlways(false)
                              }}
                            >
                              {t('timeline.empty.reset')}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
                <HintTooltip content={t('timeline.resize.tip')}>
                  <div
                    role="separator"
                    aria-orientation="horizontal"
                    aria-label={t('timeline.resize.aria')}
                    onPointerDown={startCabinResize}
                    className="flex h-2.5 cursor-row-resize items-center justify-center border-t border-border/50 bg-muted/35 hover:bg-accent/60"
                  >
                    <span className="h-0.5 w-10 rounded-full bg-border" />
                  </div>
                </HintTooltip>
              </div>
            )}
          </div>
        </div>

        {/* Inspector & Diagnostics Area (Below Coupled Timeline) */}
        <div className="rotation-details space-y-3.5">
          {/* Merged Hit Readout & Damage Formula Bar */}
          {hitFrames.length > 0 && (
            <div
              id="hitFocus"
              onKeyDown={keyboardInteraction.onKeyDown}
              className="rounded-2xl border border-border bg-card px-4 py-2.5 text-xs shadow-[0_0.0625rem_0.125rem_rgba(27,46,64,0.04)]"
            >
              {!latestHits || !selectedHitObj ? (
                <div className="flex min-h-[4.75rem] items-center justify-center gap-2 text-muted-foreground">
                  <span>{t('timeline.focus.prompt')}</span>
                  <button
                    type="button"
                    onClick={() => selectHit(hitFrames[0].data[0])}
                    className="cursor-pointer font-semibold text-primary hover:underline"
                  >
                    {t('timeline.focus.firstHit', { time: clock(hitFrames[0].frame) })}
                  </button>
                </div>
              ) : (
                <HitBreakdownCard
                  hit={selectedHitObj}
                  isPrevious={!currentHit}
                  showHitPicker={!isHitView || !currentHit || cabinMode === 'collapsed'}
                  hits={latestHits}
                  selectedHit={selectedHit}
                  frame={latestHits[0].frame}
                  chars={chars}
                  names={names}
                  hasPrev={Boolean(prevHitFrame)}
                  hasNext={Boolean(nextHitFrame)}
                  onPrevHit={() => prevHitFrame && selectHit(prevHitFrame.data[0])}
                  onNextHit={() => nextHitFrame && selectHit(nextHitFrame.data[0])}
                  onSelectHit={(h) => selectHit(h)}
                  onDetail={openFrameModal}
                />
              )}
            </div>
          )}

          {/* Compact Mechanics Summary + Ledger Shortcuts + Dynamic Recovery */}
          {(summary.length > 0 || recoveryRows.length > 0 || available) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                {summary.length > 0 && (
                  <>
                    <span>{t('timeline.summary.label')}</span>
                    {summary.map((r, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => jumpWithFilter('all', r.frame)}
                        className="cursor-pointer rounded-md bg-accent px-2 py-1 text-xs font-medium text-accent-foreground transition-colors hover:brightness-95"
                      >
                        {r.label}
                      </button>
                    ))}
                  </>
                )}
                {recoveryRows.length > 0 && (
                  <Collapsible open={recoveryOpen} onOpenChange={setRecoveryOpen}>
                    <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs font-medium text-primary hover:bg-accent/50">
                      <ChevronDown
                        className={cn('size-3.5 transition-transform duration-150', recoveryOpen && 'rotate-180')}
                      />
                      {t('timeline.recovery.title', { count: recoveryRows.length })}
                    </CollapsibleTrigger>
                    <CollapsibleContent className="mt-2 w-full space-y-2">
                      <div className="text-xs text-muted-foreground">
                        {t('timeline.recovery.desc')}
                        {recoveryRows.some((r: any) => r.kind === 'favonius') && t('timeline.recovery.favoniusNote')}
                      </div>
                      <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-border bg-card p-1.5 thin-scrollbar">
                        {recoveryRows.map(({ frame, kind, index, energy, max, incoming }: any, idx: number) => {
                          const now =
                            energy < max && Number(energy.toFixed(2)) >= max ? '<' + max : Number(energy.toFixed(2))
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => jumpWithFilter(available ? 'energy' : 'all', frame)}
                              className="grid w-full cursor-pointer grid-cols-[5.625rem_1fr] items-center gap-x-3 gap-y-0.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors odd:bg-muted/65 hover:bg-accent sm:grid-cols-[7.6875rem_1.3fr_1fr]"
                            >
                              <span className="font-medium text-primary">
                                {clock(frame)}{' '}
                                <small className="font-normal text-muted-foreground">
                                  {t('analysis.frame', { frame })}
                                </small>
                              </span>
                              <span className="flex flex-wrap gap-x-2">
                                <b className={cn(chars[index].element, 'min-w-[4.875rem] text-[var(--tone)]')}>
                                  {compactName(chars[index].name)}
                                </b>
                                <span className="text-foreground">{decisionLabel(kind)}</span>
                              </span>
                              <span className="col-span-2 flex gap-3 text-muted-foreground sm:col-span-1">
                                {max > 0 ? (
                                  <>
                                    <span>{t('timeline.recovery.energy', { now, max })}</span>
                                    <span>{t('timeline.recovery.incoming', { val: Number(incoming.toFixed(2)) })}</span>
                                  </>
                                ) : (
                                  t('timeline.recovery.noEnergy')
                                )}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </div>

              {available && (
                <div className="ml-auto flex shrink-0 flex-wrap gap-1.5">
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      if (onOpenLedgerTab) onOpenLedgerTab('energy')
                      else energySectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
                    }}
                  >
                    {t('timeline.ledgerBtn.energy', { arrow: onOpenLedgerTab ? '→' : '↓' })}
                  </Button>
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      if (onOpenLedgerTab) onOpenLedgerTab('aura')
                      else auraSectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
                    }}
                  >
                    {t('timeline.ledgerBtn.aura', { arrow: onOpenLedgerTab ? '→' : '↓' })}
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* 2-Column Live Panel Diagnostics (Unified Semantic Theme Tokens) */}
          {(() => {
            const matchesPanelChar = (list: any[]) => {
              if (panelCharFocus == null) return true
              return list.some(
                (item: any) =>
                  item.source === panelCharFocus ||
                  item.recipient === panelCharFocus ||
                  (item.recipient == null && item.target != null),
              )
            }
            const charFilteredAll = groupedActiveEffects.filter(matchesPanelChar)
            const kindCounts = charFilteredAll.reduce<Record<string, number>>((acc, list) => {
              const k = list[0].kind
              acc[k] = (acc[k] ?? 0) + 1
              return acc
            }, {})
            const kindEntries = Object.entries(kindCounts)
            const effectiveKind = effectKindFilter !== 'all' && kindCounts[effectKindFilter] ? effectKindFilter : 'all'
            const matchesKind = (list: any[]) => effectiveKind === 'all' || list[0].kind === effectiveKind
            const visibleDynamicEffects = activeDynamicEffects.filter(
              (list) => matchesPanelChar(list) && matchesKind(list),
            )
            const visibleAlwaysEffects = activeAlwaysEffects.filter(
              (list) => matchesPanelChar(list) && matchesKind(list),
            )
            const totalVisibleEffects = visibleDynamicEffects.length + visibleAlwaysEffects.length
            const activeCharMeta = activeIndex != null ? chars[activeIndex] : null

            return (
              <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-[minmax(0,1.06fr)_minmax(0,0.94fr)]">
                {/* Left Card: 4-Column Live Stats & Burst Panel */}
                <aside className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4 text-xs shadow-[0_1px_2px_rgba(48,57,84,0.04)]">
                  <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-border/70 pb-2.5">
                    <strong className="text-[0.9375rem] font-semibold text-foreground">
                      {t('timeline.live.title')}
                    </strong>
                    <div className="inline-flex items-center gap-1 rounded-lg border border-border/80 bg-muted/55 px-1.5 py-0.5">
                      <button
                        type="button"
                        disabled={f <= 0}
                        aria-label={t('timeline.prevFrame')}
                        title={t('timeline.prevFrame')}
                        onClick={() => inspectFrame(f - 1, focusedRowKey)}
                        className="inline-grid size-5 place-items-center rounded text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-35"
                      >
                        <ChevronLeft className="size-3.5" />
                      </button>
                      <b className="px-1 text-[0.75rem] tabular-nums text-primary">
                        {clock(f)} · {t('analysis.frame', { frame: f })}
                      </b>
                      <button
                        type="button"
                        disabled={f >= limit}
                        aria-label={t('timeline.nextFrame')}
                        title={t('timeline.nextFrame')}
                        onClick={() => inspectFrame(f + 1, focusedRowKey)}
                        className="inline-grid size-5 place-items-center rounded text-muted-foreground transition-colors hover:bg-card hover:text-foreground disabled:opacity-35"
                      >
                        <ChevronRight className="size-3.5" />
                      </button>
                    </div>
                    {activeCharMeta && (
                      <span
                        className={cn(
                          activeCharMeta.element,
                          'ml-auto inline-flex items-center gap-1.5 rounded-full bg-muted/75 px-2.5 py-1 text-[0.71875rem] text-muted-foreground',
                        )}
                      >
                        <i className="size-1.5 rounded-full bg-[var(--bar)]" aria-hidden="true" />
                        <b className="font-semibold text-[var(--tone)]">{compactName(activeCharMeta.name)}</b>
                        <span className="tabular-nums">
                          {currentAction
                            ? `${clock(currentAction.frame)} ${actionTitle(currentAction, chars)}`
                            : t('timeline.live.opening')}
                        </span>
                      </span>
                    )}
                  </div>

                  {available ? (
                    <div className="flex flex-1 flex-col space-y-0.5">
                      <div className="grid grid-cols-[7.2em_repeat(4,minmax(0,1fr))] items-center gap-1 rounded-lg bg-muted/80 px-2 py-1.5 text-center font-semibold">
                        <span className="text-left text-[0.71875rem] font-medium text-muted-foreground">
                          {t('timeline.live.charCol')}
                        </span>
                        {chars.map((c, i) => {
                          const isOnField = i === activeIndex
                          const isColFiltered = panelCharFocus === i
                          const isOwnerLit = highlightedOwnerIndex === i
                          return (
                            <button
                              key={c.id}
                              type="button"
                              aria-pressed={isColFiltered}
                              title={t('timeline.live.filterCharTip')}
                              onClick={() => setPanelCharFocus((prev) => (prev === i ? null : i))}
                              className={cn(
                                c.element,
                                'inline-flex min-w-0 cursor-pointer items-center justify-center gap-1 rounded-md px-1.5 py-1 leading-tight transition-all',
                                isOnField
                                  ? 'bg-[var(--pastel)] text-[var(--tone)] ring-1 ring-[var(--bar)]/75'
                                  : 'text-[var(--tone)] hover:bg-card/80',
                                isColFiltered && 'ring-2 ring-primary ring-offset-1 ring-offset-card',
                                !isColFiltered && isOwnerLit && 'ring-1 ring-primary/70',
                              )}
                            >
                              {isOnField && (
                                <i className="size-1.5 shrink-0 rounded-full bg-[var(--tone)]" aria-hidden="true" />
                              )}
                              <span className="truncate">{compactName(c.name)}</span>
                            </button>
                          )
                        })}
                      </div>

                      {liveStatMeta.main.map(([label, k, rate, group], idx) => (
                        <LiveStatRow
                          key={idx}
                          label={label}
                          k={k}
                          rate={rate}
                          group={group}
                          chars={chars}
                          activeIndex={activeIndex}
                          panelCharFocus={panelCharFocus}
                          initialPlayers={initialPlayers}
                          currentPlayers={currentPlayers}
                        />
                      ))}

                      {/* Live Burst status */}
                      {sample.energy && (
                        <div className="mt-1 border-t border-border/80 pt-1">
                          {[t('timeline.q.labelResource'), t('timeline.q.labelCd'), t('timeline.q.labelStatus')].map(
                            (rowLabel, rowKind) => (
                              <div
                                key={rowLabel}
                                className="grid min-h-7 grid-cols-[7.2em_repeat(4,minmax(0,1fr))] items-center gap-1 border-b border-border/45 px-2 text-right transition-colors hover:bg-muted/45"
                              >
                                <span className="text-left text-muted-foreground">{rowLabel}</span>
                                {chars.map((c, i) => {
                                  const q = atFrame(trace.bursts[i], f)
                                  const inCast = sample.energy.players[i].pending.some(
                                    ([a, b]: [number, number]) => f >= a && f < b,
                                  )
                                  const small = qIndependent(q.mode)
                                  const seal = seals.find((e: any) => e.recipient === i && e.start <= f && f < e.end)
                                  const colTint =
                                    panelCharFocus === i
                                      ? 'bg-[var(--info-soft)]/55'
                                      : i === activeIndex
                                        ? `${c.element} bg-[var(--pastel)]/25`
                                        : ''
                                  if (rowKind === 0) {
                                    return (
                                      <span
                                        key={c.id}
                                        title={t('timeline.q.resourceTitle', {
                                          resource: qResource(c.id),
                                          value: Number(q.value.toFixed(2)),
                                          max: q.max,
                                          mode: qLabel(q.mode),
                                          need: q.need,
                                        })}
                                        className={cn(
                                          'flex flex-col justify-center rounded-sm px-1.5 py-1 whitespace-nowrap font-medium',
                                          colTint,
                                        )}
                                      >
                                        <span className="tabular-nums">
                                          {qCurrent(q)}/{q.max}
                                        </span>
                                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                          <div
                                            className={cn(
                                              'h-full rounded-full transition-[width]',
                                              q.value >= q.need ? 'bg-[var(--positive)]' : 'bg-primary/45',
                                            )}
                                            style={{
                                              width: `${Math.min(100, Math.max(0, (q.value / (q.max || 1)) * 100))}%`,
                                            }}
                                          />
                                        </div>
                                      </span>
                                    )
                                  }
                                  if (rowKind === 1) {
                                    return (
                                      <span
                                        key={c.id}
                                        title={t('timeline.q.cdTitle', {
                                          independent: small ? t('timeline.q.cdIndependent') : '',
                                          endsAt: q.until > f ? t('timeline.q.cdEndsAt', { time: clock(q.until) }) : '',
                                        })}
                                        className={cn(
                                          'rounded-sm px-1.5 py-0.5 whitespace-nowrap font-medium tabular-nums',
                                          colTint,
                                        )}
                                      >
                                        {inCast ? t('timeline.q.pendingCd') : q.until > f ? clock(q.until - f) : '0s'}
                                      </span>
                                    )
                                  }
                                  let statusText = inCast
                                    ? t('timeline.q.casting')
                                    : q.ready
                                      ? q.mode === 'flash'
                                        ? t('timeline.q.flashReady')
                                        : small
                                          ? t('timeline.q.smallReady')
                                          : t('timeline.q.ready')
                                      : q.charges < 1 && !small
                                        ? t('timeline.q.cooling')
                                        : qShortfall(q) || t('timeline.q.notReady')
                                  let statusPill =
                                    !inCast && q.ready
                                      ? 'bg-[var(--positive-soft)] text-[var(--positive)]'
                                      : !inCast && (q.value < q.need || q.charges < 1)
                                        ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                                        : 'text-muted-foreground'
                                  if (seal) {
                                    const meter = atFrame(trace.seal ?? [], f)
                                    statusText = meter
                                      ? t('timeline.q.sealedProgress', { progress: meter.progress, total: meter.total })
                                      : t('timeline.q.sealed')
                                    statusPill = 'bg-[var(--warning-soft)] text-[var(--warning)]'
                                  }
                                  return (
                                    <span key={c.id} className={cn('rounded-sm px-1 py-0.5', colTint)}>
                                      <span
                                        className={cn(
                                          'inline-block rounded px-1.5 py-0.5 text-[0.6875rem] font-semibold whitespace-nowrap',
                                          statusPill,
                                        )}
                                      >
                                        {statusText}
                                      </span>
                                    </span>
                                  )
                                })}
                              </div>
                            ),
                          )}
                        </div>
                      )}

                      <Collapsible open={moreStatsOpen} onOpenChange={setMoreStatsOpen} className="pt-2">
                        <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-primary hover:bg-[var(--info-soft)]">
                          <ChevronDown className={cn('size-3.5 transition-transform', moreStatsOpen && 'rotate-180')} />
                          {t('timeline.live.moreStats')}
                        </CollapsibleTrigger>
                        <CollapsibleContent className="pt-1">
                          {liveStatMeta.more.map(([label, k, rate, group], idx) => (
                            <LiveStatRow
                              key={idx}
                              label={label}
                              k={k}
                              rate={rate}
                              group={group}
                              chars={chars}
                              activeIndex={activeIndex}
                              panelCharFocus={panelCharFocus}
                              initialPlayers={initialPlayers}
                              currentPlayers={currentPlayers}
                            />
                          ))}
                        </CollapsibleContent>
                      </Collapsible>

                      <div
                        className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-2.5 text-[0.6875rem] leading-relaxed text-muted-foreground"
                        title={t('timeline.live.legendTitle')}
                      >
                        <span>
                          <i className="not-italic font-semibold text-[var(--positive)]">{t('timeline.live.up')}</i> /{' '}
                          <em className="not-italic font-semibold text-[var(--warning)]">{t('timeline.live.down')}</em>
                          {t('timeline.live.legendSuffix')}
                        </span>
                        {panelCharFocus != null && (
                          <button
                            type="button"
                            onClick={() => setPanelCharFocus(null)}
                            className="ml-auto inline-flex items-center gap-1 rounded-full border border-[var(--info-border)] bg-[var(--info-soft)] px-2 py-0.5 text-[0.6875rem] font-medium text-primary hover:bg-accent"
                          >
                            {compactName(chars[panelCharFocus]?.name)} · {t('timeline.live.clearCharFilter')}
                            <X className="size-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 py-2 text-xs text-[var(--warning)]">
                      {trace.warning ?? t('timeline.live.missingPanel')}
                    </div>
                  )}
                </aside>

                {/* Right Card: Enemy Status + Current Frame Active Effects Breakdown */}
                <section className="flex min-w-0 flex-col space-y-3 rounded-xl border border-border bg-card p-4 text-xs shadow-[0_1px_2px_rgba(48,57,84,0.04)]">
                  {available && (
                    <div className="space-y-2 rounded-lg border border-border/70 bg-muted/45 px-3 py-2.5 text-muted-foreground">
                      {Object.entries<any>(trace.enemies).map(([id, row]) => {
                        const cur = atFrame(row, f)
                        const base = row[0].data
                        const changed = resistanceKeys.flatMap((e, i) => {
                          const label =
                            i === 0
                              ? t('timeline.live.defAdj')
                              : t('timeline.live.resLabel', { elem: localizeElement(e, locale) })
                          if (Math.abs(cur[i] - base[i]) < 1e-7) return []
                          return [
                            {
                              label,
                              value: `${dec(cur[i] * 100)}%`,
                              tip: `${label} ${dec(base[i] * 100)}% → ${dec(cur[i] * 100)}%`,
                            },
                          ]
                        })
                        const full = resistanceKeys
                          .map(
                            (e, i) =>
                              (i === 0
                                ? t('timeline.live.defAdj')
                                : t('timeline.live.resLabel', { elem: localizeElement(e, locale) })) +
                              ' ' +
                              pct(cur[i]),
                          )
                          .join('　')
                        const rawAura = trace.auras?.[id] ? atFrame(trace.auras[id], f) : undefined
                        const auraPills = parseAuraEntries(rawAura)
                        const bottom = rawAura !== undefined ? auraText(rawAura) : t('timeline.live.unrecorded')
                        return (
                          <div key={id} title={full} className="space-y-1.5 text-[0.71875rem]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="shrink-0 font-semibold text-foreground">
                                {t('analysis.target', { id })}
                              </span>
                              {auraPills.length > 0 ? (
                                <div className="flex flex-wrap items-center gap-1">
                                  {auraPills.map((pill) => (
                                    <span
                                      key={pill.key}
                                      className={cn(
                                        'inline-flex items-center rounded-md px-1.5 py-0.5 font-semibold tabular-nums',
                                        fxElementTint[pill.tint],
                                      )}
                                    >
                                      {pill.text}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span
                                  title={t('timeline.collapsed.aura', { aura: bottom })}
                                  className="rounded-md bg-secondary px-1.5 py-0.5 font-medium tabular-nums text-secondary-foreground"
                                >
                                  {t('timeline.collapsed.aura', { aura: bottom })}
                                </span>
                              )}
                              <span className="ml-auto flex flex-wrap items-center gap-1">
                                {changed.length ? (
                                  changed.map((ch) => (
                                    <span
                                      key={ch.label}
                                      title={ch.tip}
                                      className="shrink-0 whitespace-nowrap rounded-md border border-[var(--info-border)] bg-[var(--info-soft)] px-1.5 py-0.5 font-semibold tabular-nums text-primary"
                                    >
                                      {ch.label} {ch.value}
                                    </span>
                                  ))
                                ) : (
                                  <span className="shrink-0 text-[0.6875rem] text-muted-foreground">
                                    {t('timeline.live.resUnchanged')}
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>
                        )
                      })}
                      {resistanceNotes(trace, f, currentHit ? latestHits : undefined) && (
                        <div className="text-[0.6875rem] text-[var(--warning)]">
                          {resistanceNotes(trace, f, currentHit ? latestHits : undefined)}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Current Frame Active Effects */}
                  <div className="flex flex-1 flex-col space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong className="text-[0.875rem] font-semibold text-foreground">
                        {t('timeline.live.activeEffects')}
                      </strong>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[0.6875rem] font-semibold tabular-nums text-muted-foreground">
                        {totalVisibleEffects}
                        {panelCharFocus != null && totalVisibleEffects !== groupedActiveEffects.length
                          ? ` / ${groupedActiveEffects.length}`
                          : ''}
                      </span>
                      {panelCharFocus != null && (
                        <button
                          type="button"
                          onClick={() => setPanelCharFocus(null)}
                          className={cn(
                            chars[panelCharFocus]?.element,
                            'inline-flex items-center gap-1 rounded-full bg-[var(--pastel)] px-2 py-0.5 text-[0.6875rem] font-semibold text-[var(--tone)] transition-opacity hover:opacity-85',
                          )}
                        >
                          {compactName(chars[panelCharFocus]?.name)}
                          <X className="size-3" />
                        </button>
                      )}
                      {kindEntries.length > 0 && (
                        <span className="ml-auto flex flex-wrap items-center gap-1">
                          {kindEntries.length > 1 && (
                            <button
                              type="button"
                              aria-pressed={effectiveKind === 'all'}
                              onClick={() => setEffectKindFilter('all')}
                              className={cn(
                                'cursor-pointer rounded-md px-2 py-0.5 text-[0.6875rem] font-medium transition-colors',
                                effectiveKind === 'all'
                                  ? 'bg-[var(--info-soft)] font-semibold text-primary'
                                  : 'bg-muted text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {t('timeline.type.all')} {charFilteredAll.length}
                            </button>
                          )}
                          {kindEntries.map(([k, count]) => {
                            const label = t(
                              `timeline.type.${k === 'energy' || k === 'aura' || (typeKeys as readonly string[]).includes(k) ? k : 'all'}`,
                            )
                            if (kindEntries.length === 1) {
                              return (
                                <span
                                  key={k}
                                  className="rounded-md bg-muted px-2 py-0.5 text-[0.6875rem] font-medium tabular-nums text-muted-foreground"
                                >
                                  {label} {count}
                                </span>
                              )
                            }
                            const active = effectiveKind === k
                            return (
                              <button
                                key={k}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setEffectKindFilter(active ? 'all' : k)}
                                className={cn(
                                  'cursor-pointer rounded-md px-2 py-0.5 text-[0.6875rem] font-medium tabular-nums transition-colors',
                                  active
                                    ? 'bg-[var(--info-soft)] font-semibold text-primary'
                                    : 'bg-muted text-muted-foreground hover:text-foreground',
                                )}
                              >
                                {label} {count}
                              </button>
                            )
                          })}
                        </span>
                      )}
                    </div>

                    {totalVisibleEffects === 0 ? (
                      <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border px-3 py-6 text-center text-muted-foreground">
                        {panelCharFocus != null && groupedActiveEffects.length > 0
                          ? t('timeline.live.noEffectsForChar')
                          : t('timeline.live.noEffects')}
                      </div>
                    ) : (
                      <>
                        {visibleDynamicEffects.length > 0 && (
                          <div className="space-y-1.5">
                            {!isLedgerLens && visibleAlwaysEffects.length > 0 && (
                              <div className="text-[0.6875rem] font-medium text-muted-foreground">
                                {t('timeline.live.dynamicEffects', { count: visibleDynamicEffects.length })}
                              </div>
                            )}
                            <div
                              className={cn(
                                'grid max-h-[26rem] gap-2 overflow-y-auto pr-0.5 thin-scrollbar',
                                visibleDynamicEffects.length >= 2 ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1',
                              )}
                            >
                              {visibleDynamicEffects.map((list, i) => {
                                const e = list[0]
                                const rowKey = [e.kind, e.source, e.label].join('/')
                                const tone =
                                  e.kind === 'aura' && elementSlot[e.key]
                                    ? e.key
                                    : e.source != null
                                      ? (chars[e.source]?.element ?? 'team')
                                      : 'team'
                                const tintKey = fxElementTint[tone] ? tone : 'team'
                                const isFocused = focusedRowKey === rowKey
                                const isActive = hoveredRowKey === rowKey || isFocused
                                const isHitMatch = !isLedgerLens && matchedHitMap.has(rowKey)
                                const effectNames = new Set(
                                  list
                                    .map((item: any) => {
                                      const by = item.source == null ? '' : chars[item.source]?.name
                                      const dst =
                                        item.recipient != null && item.recipient !== item.source
                                          ? chars[item.recipient]?.name
                                          : ''
                                      return [
                                        by,
                                        dst,
                                        item.target != null ? t('analysis.target', { id: item.target }) : '',
                                      ]
                                        .filter(Boolean)
                                        .join(' → ')
                                    })
                                    .filter(Boolean),
                                )
                                const who =
                                  e.target == null &&
                                  list.length >= 4 &&
                                  new Set(list.map((x: any) => x.recipient)).size === 4
                                    ? (e.source != null ? chars[e.source].name + ' → ' : '') +
                                      t('timeline.scope.fullTeam')
                                    : [...effectNames].join(t('timeline.scope.listSep'))
                                const isInstant = e.end - e.start <= 1
                                const timeStr = isInstant
                                  ? t('timeline.live.instant')
                                  : `${clock(e.start)} – ${clock(e.end)}`
                                const remainingSec = isInstant ? null : Math.max(0, (e.end - f) / 60).toFixed(2)
                                const progressPct = isInstant
                                  ? 100
                                  : clamp(((f - e.start) / Math.max(1, e.end - e.start)) * 100, 0, 100)
                                const detailText = e.detail ? formatEffectDetail(e, sample.energy?.events) : ''
                                return (
                                  <button
                                    key={i}
                                    type="button"
                                    aria-pressed={isFocused}
                                    onMouseEnter={() => setHoveredRowKey(rowKey)}
                                    onMouseLeave={() => setHoveredRowKey(null)}
                                    onClick={() => setFocusedRowKey((prev) => (prev === rowKey ? null : rowKey))}
                                    className={cn(
                                      'group relative flex w-full cursor-pointer flex-col justify-between gap-1.5 overflow-hidden rounded-lg border px-2.5 pt-2 pb-2.5 text-left leading-snug transition-all',
                                      isFocused
                                        ? 'border-primary bg-[var(--info-soft)]/80 ring-1 ring-primary/35'
                                        : isActive
                                          ? 'border-primary/60 bg-accent/55'
                                          : isHitMatch
                                            ? 'border-[var(--warning-border)] bg-[var(--warning-soft)]/55 hover:border-primary/50'
                                            : 'border-border/85 bg-background/65 hover:border-primary/45 hover:bg-card',
                                    )}
                                  >
                                    <div className="flex items-start gap-2">
                                      <span
                                        className={cn(
                                          'mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded text-[0.6875rem] font-semibold',
                                          fxElementTint[tintKey],
                                        )}
                                      >
                                        {t(
                                          ['skill', 'set', 'weapon', 'team', 'energy', 'aura'].includes(e.kind)
                                            ? `timeline.badge.${e.kind}`
                                            : 'timeline.badge.effect',
                                        )}
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                          <span className="truncate font-semibold text-foreground">{e.label}</span>
                                          {isHitMatch && (
                                            <span className="shrink-0 rounded bg-[var(--warning-soft)] px-1 py-0.5 text-[0.59375rem] font-semibold text-[var(--warning)]">
                                              {t('timeline.fx.hitActive')}
                                            </span>
                                          )}
                                          {isFocused && <Pin className="ml-auto size-3 shrink-0 text-primary" />}
                                        </div>
                                        {detailText && (
                                          <div className="mt-0.5 truncate text-[0.71875rem] font-medium text-primary">
                                            {detailText}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pl-7 text-[0.6875rem] tabular-nums text-muted-foreground">
                                      <span className="truncate">{who}</span>
                                      <span className="ml-auto flex shrink-0 items-center gap-1.5">
                                        <span>{timeStr}</span>
                                        {remainingSec != null && (
                                          <span className="rounded bg-muted px-1 py-0.25 text-[0.625rem] font-semibold text-foreground/80">
                                            {t('timeline.live.remaining', { time: remainingSec })}
                                          </span>
                                        )}
                                      </span>
                                    </div>
                                    {!isInstant && (
                                      <span
                                        aria-hidden="true"
                                        className="pointer-events-none absolute inset-x-0 bottom-0 h-[0.1875rem] bg-muted/80"
                                      >
                                        <span
                                          className={cn(
                                            'block h-full opacity-70 transition-[width]',
                                            fxElementBorder[tintKey],
                                          )}
                                          style={{ width: `${100 - progressPct}%` }}
                                        />
                                      </span>
                                    )}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        )}

                        {visibleAlwaysEffects.length > 0 && (
                          <div className="space-y-1.5 border-t border-border/70 pt-2.5">
                            <div className="text-[0.6875rem] font-medium text-muted-foreground">
                              {t('timeline.live.alwaysSummary', { count: visibleAlwaysEffects.length })}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {visibleAlwaysEffects.map((list, i) => {
                                const e = list[0]
                                const rowKey = [e.kind, e.source, e.label].join('/')
                                const tone = e.source != null ? (chars[e.source]?.element ?? 'team') : 'team'
                                const tintKey = fxElementTint[tone] ? tone : 'team'
                                const isActive = hoveredRowKey === rowKey || focusedRowKey === rowKey
                                const scope = scopeByRowKey.get(rowKey) ?? ''
                                return (
                                  <HintTooltip
                                    key={i}
                                    contentClassName="max-w-[17.5rem] space-y-0.5"
                                    content={
                                      <>
                                        <div className="font-semibold text-white">{e.label}</div>
                                        {renderScopeDetail(scope, formatEffectDetail(e, sample.energy?.events))}
                                      </>
                                    }
                                  >
                                    <button
                                      type="button"
                                      onMouseEnter={() => setHoveredRowKey(rowKey)}
                                      onMouseLeave={() => setHoveredRowKey(null)}
                                      onClick={() => setFocusedRowKey((prev) => (prev === rowKey ? null : rowKey))}
                                      className={cn(
                                        'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[0.71875rem] transition-colors',
                                        fxElementTint[tintKey],
                                        isActive
                                          ? 'border-primary font-semibold ring-1 ring-primary/40'
                                          : 'border-transparent hover:border-primary/40',
                                      )}
                                    >
                                      <span>{e.label}</span>
                                    </button>
                                  </HintTooltip>
                                )
                              })}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </section>
              </div>
            )
          })()}

          <div className="text-xs leading-relaxed text-muted-foreground">{t('timeline.live.footerNote')}</div>

          {available && embedLedgers && (
            <>
              <div ref={energySectionRef}>
                <EnergyPanelView sample={sample} chars={chars} onJump={(frame) => jumpWithFilter('energy', frame)} />
              </div>

              <div ref={auraSectionRef} className="mt-5 space-y-3 border-t border-border pt-5">
                <h3 className="text-base font-semibold">{t('timeline.auraSection.title')}</h3>
                <AuraLogView
                  hits={sample.hits}
                  chars={chars}
                  totalFrames={total}
                  onJump={(frame, hit) => jumpWithFilter('aura', frame, hit)}
                  actions={actions}
                />
              </div>
            </>
          )}

          {/* Action Sequence Breakdown */}
          <div className="space-y-2 pt-2">
            <h3 className="text-[0.9375rem] font-semibold">{t('timeline.actions.title')}</h3>
            <div className="divide-y divide-border/60">
              {pageGroups.map((g, gi) => {
                const c = chars[g.index]
                const moves = collapseActions(
                  g.actions.filter((x: any) => x.frame >= winStartInt && x.frame < winEndInt),
                )
                return (
                  <div
                    key={gi}
                    className={cn(
                      c.element,
                      'grid grid-cols-[3.5rem_4.5rem_1fr] items-center gap-y-1 py-2 text-[0.8125rem] sm:grid-cols-[4.875rem_6.25rem_1fr]',
                    )}
                  >
                    <time className="text-muted-foreground">
                      {g.start < start ? t('timeline.actions.cont') : clock(g.start)}
                    </time>
                    <strong className="text-[var(--tone)]">{c.name}</strong>
                    <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                      {moves.length
                        ? moves.map((a: any, mi: number) => {
                            const label = actionTitle(a, chars) + (a.frames.length > 1 ? ' ×' + a.frames.length : '')
                            return (
                              <React.Fragment key={mi}>
                                {mi > 0 && <span>›</span>}
                                <button
                                  type="button"
                                  title={a.frames.map(clock).join('、')}
                                  onClick={() => {
                                    const moveId = `${gi}-${mi}`
                                    const idx = (moveCounters[moveId] ?? 0) % a.frames.length
                                    setMoveCounters((m) => ({ ...m, [moveId]: idx + 1 }))
                                    setMoveNotice((n) => ({
                                      ...n,
                                      [gi]: `${label}　${a.frames
                                        .map((v: number, k: number) => (k === idx ? '[' + clock(v) + ']' : clock(v)))
                                        .join('、')}`,
                                    }))
                                    inspectFrame(a.frames[idx], null, true)
                                    dockRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                                  }}
                                  className={cn(
                                    'cursor-pointer rounded-md px-2 py-1 text-xs transition-all active:scale-95',
                                    a.action === 'burst'
                                      ? 'bg-[var(--tone)] font-semibold text-white hover:brightness-110 dark:text-slate-950'
                                      : a.action === 'skill'
                                        ? 'bg-[var(--pastel)] text-[var(--tone)] hover:brightness-95'
                                        : 'bg-muted text-foreground/85 hover:bg-accent',
                                  )}
                                >
                                  {label}
                                </button>
                              </React.Fragment>
                            )
                          })
                        : t('timeline.actions.waiting')}
                    </div>
                    {moveNotice[gi] && (
                      <div className="col-start-3 text-xs text-muted-foreground">{moveNotice[gi]}</div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
        <FrameHitsDialog
          open={frameDialogOpen}
          onOpenChange={setFrameDialogOpen}
          frame={latestHits?.[0]?.frame ?? f}
          hits={latestHits}
          selectedHit={selectedHit}
          names={names}
          chars={chars}
          note={latestHits ? resistanceNotes(trace, latestHits[0].frame, latestHits) : ''}
        />
      </div>
    </TooltipProvider>
  )
}

function LiveStatRow({
  label,
  k,
  rate,
  group,
  chars,
  activeIndex,
  panelCharFocus,
  initialPlayers,
  currentPlayers,
}: any) {
  const t = useT()
  const locale = getLocale()
  const getVal = (p: any, i: number) =>
    group
      ? p.reactions?.[k]
      : k === 'own'
        ? p.stats[elementSlot[chars[i].element]]
        : typeof k === 'number'
          ? p.stats[k]
          : p[k]
  const formatVal = (v: number) => (rate ? pct(v) : k === 'energy' ? dec(v).toString() : fmt(v))

  const title = t(group === 'stellar' ? 'timeline.live.stellarBonus' : 'timeline.live.lunarBonus')
  const category = k && group && k !== 'stellar-conduct-coefficient'
  return (
    <div
      className={cn(
        'grid min-h-6.5 grid-cols-[7.2em_repeat(4,minmax(0,1fr))] items-center gap-1 border-b border-border/45 px-2 text-right transition-colors hover:bg-muted/45',
        group && 'bg-accent/30',
      )}
    >
      <span className={cn('text-left leading-tight', group ? 'py-1 text-primary' : 'text-muted-foreground')}>
        {category && <small className="block text-[0.625rem] font-semibold">{title}</small>}
        {label}
      </span>
      {chars.map((c: any, i: number) => {
        const cur = currentPlayers[i]
        const baseP = initialPlayers[i]
        const colTint =
          panelCharFocus === i
            ? 'bg-[var(--info-soft)]/55'
            : i === activeIndex
              ? `${c.element} bg-[var(--pastel)]/25`
              : ''
        if (!cur || !baseP) {
          return (
            <b key={c.id} className={cn('rounded-sm px-1.5 py-0.5 font-medium text-muted-foreground/70', colTint)}>
              —
            </b>
          )
        }
        const v = getVal(cur, i)
        const base = getVal(baseP, i)
        if (!Number.isFinite(v)) {
          return (
            <b
              key={c.id}
              title={t('timeline.live.notInvolved')}
              className={cn('rounded-sm px-1.5 py-0.5 font-medium text-muted-foreground/70', colTint)}
            >
              —
            </b>
          )
        }
        if (k === 'stellar-conduct-coefficient') {
          const stacks = cur.reactions.stacks
          return (
            <b
              key={c.id}
              title={t('timeline.live.stellarCoeffTip', { name: c.name })}
              className={cn('rounded-sm px-1.5 py-0.5 font-medium tabular-nums', colTint)}
            >
              {(stacks == null ? '' : t('timeline.live.stacks', { count: stacks })) + '×' + Number(v.toFixed(2))}
            </b>
          )
        }
        const delta = v - base
        const displayed = formatVal(v)
        const changed = Number.isFinite(base) && displayed !== formatVal(base)
        const deltaStr = changed ? `${delta > 0 ? '+' : '−'}${formatVal(Math.abs(delta))}` : ''
        const cls = changed
          ? delta > 0
            ? 'font-semibold text-[var(--positive)]'
            : 'font-semibold text-[var(--warning)]'
          : 'font-medium text-foreground'
        const tip =
          t('timeline.live.statTipBase', { name: c.name, label, value: displayed }) +
          (Number.isFinite(base) ? t('timeline.live.statTipOpening', { base: formatVal(base) }) : '') +
          (changed
            ? t('timeline.live.statTipDelta', { sign: delta > 0 ? '+' : '−', delta: formatVal(Math.abs(delta)) })
            : '')
        return (
          <b
            key={c.id}
            title={tip}
            className={cn('rounded-sm px-1.5 py-0.5 whitespace-nowrap tabular-nums', colTint, cls)}
          >
            {k === 'own' ? `${localizeElement(c.element, locale)} ${displayed}` : displayed}
            {changed && (
              <small className="ml-1 hidden text-[0.625rem] font-medium opacity-80 xl:inline">({deltaStr})</small>
            )}
          </b>
        )
      })}
    </div>
  )
}
