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
  Sparkles,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Avatar, compactName } from '@/components/common/GenshinMedia'
import { FrameHitsDialog } from './FrameHitsDialog'
import { HitBreakdownCard } from './HitBreakdownCard'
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
} from './PixiTimeline'
import { EnergyPanelView } from './EnergyPanels'
import { AuraLogView } from './AuraLogView'
import { auraText } from '@public/aura-log.ts'
import { formatEffectDetail } from '@public/effect-labels.ts'
import { hitSourceLabel, reactionRows } from '@public/bonuses.ts'
import { energyTracks } from '@public/energy.ts'
import {
  actionTitle,
  atFrame,
  collapseActions,
  effectRows,
  mechanicBreakdown,
  resistanceNotes,
  turnLabel,
  turns,
} from '@public/timeline.ts'
import { dec, elementNames, fmt, reactions } from '@public/ui.ts'

const typesMap = { skill: '技能', set: '圣遗物', weapon: '武器', team: '队伍' }
const kindBadges = { skill: '技', set: '圣', weapon: '武', team: '队', energy: '能', aura: '底' }
const PINNED_ROW_H = 22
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
  end: number
) {
  const spanLen = Math.max(0, end - start)
  const visibleNonInstant = spans.filter(s => !s.instant && s.end > start && s.start < end)
  const covered = visibleNonInstant.reduce(
    (sum, s) => sum + Math.max(0, Math.min(end, s.end) - Math.max(start, s.start)),
    0
  )
  const ratio = spanLen > 0 ? covered / spanLen : 0
  const uptimePct = Math.round(ratio * 100)
  const instantCount = spans.filter(s => s.instant && s.start >= start && s.start <= end).length
  const hasGap = visibleNonInstant.length > 1
  const isAlwaysOn =
    instantCount === 0 && !hasGap && visibleNonInstant.length === 1 && ratio >= 0.96
  return { ratio, uptimePct, instantCount, hasGap, isAlwaysOn }
}

export function filterUnpinnedRows<T extends { rowKey: string }>(
  rows: T[],
  pinnedKeySet: ReadonlySet<string>
): T[] {
  if (pinnedKeySet.size === 0) return rows
  return rows.filter(m => !pinnedKeySet.has(m.rowKey))
}

function formatRowUptime(meta: {
  inViewport: boolean
  cov: ReturnType<typeof computeRowCoverage>
}) {
  const text = !meta.inViewport
    ? '—'
    : meta.cov.instantCount > 0 && meta.cov.uptimePct === 0
      ? `×${meta.cov.instantCount}`
      : `${meta.cov.uptimePct}%`
  const cls = !meta.inViewport
    ? 'text-muted-foreground/60'
    : meta.cov.instantCount > 0 && meta.cov.uptimePct === 0
      ? 'bg-muted text-muted-foreground'
      : meta.cov.uptimePct < 70
        ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold'
        : meta.cov.hasGap
          ? 'bg-accent text-accent-foreground'
          : 'text-muted-foreground'
  const tooltip = !meta.inViewport
    ? '当前视口内未生效'
    : meta.cov.instantCount > 0 && meta.cov.uptimePct === 0
      ? `当前视口内触发 ${meta.cov.instantCount} 次`
      : `当前视口内覆盖率 ${meta.cov.uptimePct}%${meta.cov.hasGap ? '（存在断档）' : ''}`
  return { text, cls, tooltip }
}

function buildActiveIntervals(
  activeSeries: { frame: number; data: number }[] | null | undefined,
  groups: { index: number; start: number; end: number }[],
  total: number
) {
  const raw = activeSeries?.length
    ? activeSeries.map((pt, i) => ({
        index: pt.data,
        start: pt.frame,
        end: activeSeries[i + 1]?.frame ?? total,
      }))
    : groups.map(g => ({ index: g.index, start: g.start, end: g.end }))
  return raw.filter(iv => iv.end > iv.start).sort((a, b) => a.start - b.start)
}

export function describeRowScope(
  row: { kind: string; source?: number | null; shield?: boolean; items?: any[] },
  chars: { name: string }[],
  activeIntervals: { index: number; start: number; end: number }[]
): string {
  if (row.kind === 'energy' || row.kind === 'aura') return ''
  if (row.shield || row.items?.some((e: any) => e.shield)) return ''
  const charItems = (row.items ?? []).filter(
    (e: any) => e.recipient != null && Number.isFinite(e.start) && Number.isFinite(e.end) && e.end > e.start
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
    if (
      row.source != null &&
      chars.length > 2 &&
      cur.size === chars.length - 1 &&
      !cur.has(row.source)
    ) {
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

  if (fullTeamFrames / totalFrames >= 0.7) return '全队'
  if (teammatesFrames / totalFrames >= 0.7) {
    return hasActiveInfo && offOnlyRatio >= 0.85 ? '后台队友' : '其余队友'
  }

  const allRecipients = [...recipientSet].sort((a, b) => a - b)
  if (allRecipients.length >= 2) {
    if (hasActiveInfo && hasOnRatio >= 0.7 && (onOnlyRatio >= 0.45 || avgConcurrent <= 1.5)) {
      return '前台角色'
    }
    if (hasActiveInfo && offOnlyRatio >= 0.85) {
      return '后台角色'
    }
    const label = allRecipients
      .map(idx => compactName(chars[idx]?.name ?? ''))
      .filter(Boolean)
      .join('、')
    if (!label) return ''
    if (hasActiveInfo && onOnlyRatio >= 0.99) return `前台 · ${label}`
    if (hasActiveInfo && offOnlyRatio >= 0.99) return `后台 · ${label}`
    return label
  }

  const only = allRecipients[0]
  if (only === row.source) {
    if (hasActiveInfo && onOnlyRatio >= 0.99) return '自身（前台）'
    if (hasActiveInfo && offOnlyRatio >= 0.99) return '自身（后台）'
    return '自身'
  }
  const recName = compactName(chars[only]?.name ?? '')
  if (hasActiveInfo && onOnlyRatio >= 0.99) return recName ? `前台 · ${recName}` : '前台角色'
  if (hasActiveInfo && offOnlyRatio >= 0.99) return recName ? `后台 · ${recName}` : '后台角色'
  return recName
}

function renderScopeDetail(scope: string, detail: string) {
  if (!scope && !detail) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px] leading-snug text-slate-200">
      {scope && (
        <span className="inline-flex shrink-0 items-center rounded bg-white/14 px-1.5 py-0.5 text-[10px] font-medium leading-none text-sky-200">
          {scope}
        </span>
      )}
      {detail && <span>{detail}</span>}
    </div>
  )
}

function normalizeEffectLabel(label: string, ownerName: string) {
  let s = String(label ?? '').replace(/ · ([24])件套/, ' $1件').trim()
  if (ownerName && s.startsWith(ownerName + ' · ')) {
    s = s.slice(ownerName.length + 3)
  }
  return s
}

export interface HitEffectMatch {
  detail: string
  isSnapshot: boolean
}

// Pair a selected hit's recorded applied modifiers (including snapshots) with effect timeline rows.
export function matchHitEffects(
  hit: any,
  rowsMeta: { rowKey: string; kind: string; row: any }[],
  chars: any[]
): Map<string, HitEffectMatch> {
  const matched = new Map<string, HitEffectMatch>()
  if (!hit || !rowsMeta.length) return matched

  const mods: any[] = []
  if (Array.isArray(hit.applied)) mods.push(...hit.applied)
  if (hit.shared && Array.isArray(hit.contributors)) {
    for (const c of hit.contributors) {
      if (Array.isArray(c?.applied)) mods.push(...c.applied)
    }
  }
  if (!mods.length) return matched

  const byKey = new Map<string, any[]>()
  const bySig = new Map<string, any>()
  for (const m of mods) {
    if (!m) continue
    if (m.key) {
      const list = byKey.get(m.key)
      if (list) list.push(m)
      else byKey.set(m.key, [m])
    }
    const ownerName = m.source != null ? (chars[m.source]?.name ?? '') : ''
    const norm = normalizeEffectLabel(m.label ?? '', ownerName)
    if (norm) {
      bySig.set(`${m.kind ?? ''}/${m.source ?? ''}/${norm}`, m)
      if (m.source == null) bySig.set(`${m.kind ?? ''}/*/${norm}`, m)
    }
  }

  for (const meta of rowsMeta) {
    if (meta.kind === 'energy' || meta.kind === 'aura') continue
    const row = meta.row
    let found: any = null
    for (const item of row.items ?? []) {
      const candidates = item.key ? byKey.get(item.key) : null
      if (!candidates) continue
      found = candidates.find(
        m => m.source == null || row.source == null || m.source === row.source
      )
      if (found) break
    }
    if (!found) {
      const ownerName = row.source != null ? (chars[row.source]?.name ?? '') : ''
      const norm = normalizeEffectLabel(row.label ?? '', ownerName)
      found =
        bySig.get(`${meta.kind}/${row.source ?? ''}/${norm}`) ??
        bySig.get(`${meta.kind}/*/${norm}`) ??
        null
    }
    if (found) {
      const activeAtHit = (row.items ?? []).some(
        (e: any) => e.start <= hit.frame && hit.frame < e.end
      )
      matched.set(meta.rowKey, {
        detail: String(found.detail ?? ''),
        isSnapshot: !activeAtHit,
      })
    }
  }
  return matched
}

// Inverse attribution: find hits in the current viewport that actually consumed a hovered/focused buff row.
export function hitsMatchingEffect(
  hitFrames: { frame: number; data: any[] }[],
  start: number,
  end: number,
  rowMeta: { rowKey: string; kind: string; row: any } | null,
  chars: any[]
): Set<any> | null {
  if (!rowMeta || rowMeta.kind === 'energy' || rowMeta.kind === 'aura') return null
  const row = rowMeta.row
  const itemKeys = new Set<string>()
  for (const item of row.items ?? []) {
    if (item?.key) itemKeys.add(item.key)
  }
  const ownerName = row.source != null ? (chars[row.source]?.name ?? '') : ''
  const rowNorm = normalizeEffectLabel(row.label ?? '', ownerName)
  const matched = new Set<any>()

  const modMatches = (m: any) => {
    if (!m) return false
    if (m.key && itemKeys.has(m.key)) {
      if (m.source == null || row.source == null || m.source === row.source) return true
    }
    if (m.kind && m.kind !== rowMeta.kind) return false
    if (m.source != null && row.source != null && m.source !== row.source) return false
    const modOwner = m.source != null ? (chars[m.source]?.name ?? '') : ''
    const modNorm = normalizeEffectLabel(m.label ?? '', modOwner)
    return Boolean(modNorm && modNorm === rowNorm)
  }

  for (const entry of hitFrames) {
    if (entry.frame < start || entry.frame > end) continue
    for (const h of entry.data) {
      let ok = Array.isArray(h.applied) && h.applied.some(modMatches)
      if (!ok && h.shared && Array.isArray(h.contributors)) {
        ok = h.contributors.some((c: any) => Array.isArray(c?.applied) && c.applied.some(modMatches))
      }
      if (ok) matched.add(h)
    }
  }
  return matched.size > 0 ? matched : null
}

// Pick the most relevant span to jump to (preferring viewport/nearest span and cycling on repeats)
// instead of yanking the user back to the start of the fight.
export function pickSpanJumpFrame(
  spans: { start: number; end: number; instant: boolean }[],
  currentFrame: number,
  viewStart: number,
  viewEnd: number,
  cycleOffset = 0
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
  const chosenIdx =
    cycleOffset > 0 ? (baseIdx + cycleOffset) % spans.length : baseIdx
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
const resistanceKeys = ['def', 'pyro', 'hydro', 'dendro', 'electro', 'cryo', 'anemo', 'geo', 'physical']
const clock = (f: number) => (f / 60).toFixed(2) + 's'
const pct = (v: number) => (v * 100).toFixed(1) + '%'
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const isVisible = (e: { start: number; end: number }, start: number, end: number) =>
  e.start < end && e.end > start
const defaultWindow = 20 * 60

// Open the first window on a substantial reaction, ignoring low-damage setup hits.
function openingHit(hits: any[]) {
  const first = hits.filter(h => h.frame < defaultWindow && h.damage > 0)
  const peak = first.reduce((max, h) => Math.max(max, h.damage), 0)
  return first.find(h => h.reaction && h.damage >= peak / 3) ?? first[0]
}

const qLabels = {
  normal: '普通 Q',
  spirit: '战意 Q',
  subtlety: '伤害 Q',
  flash: '强化 Q',
  symphony: '特殊 Q',
  apex: '特殊 Q',
}
const qIndependent = (mode: string) => mode === 'symphony' || mode === 'apex'
const qResource = (id: string) => (id === 'mavuika' ? '战意' : id === 'skirk' ? '蛇之狡谋' : '元素能量')
const qShortfall = (q: any) => (q.value < q.need ? '缺 ' + Math.ceil((q.need - q.value) * 100) / 100 : '')

function qCurrent(v: any) {
  const rounded = dec(v.value)
  return v.value < v.need && rounded >= v.need ? '<' + v.need : rounded
}

function auraTracks(sample: any, chars: any[], total: number) {
  const tracks = []
  for (const [id, series] of Object.entries<any[]>(sample.trace.auras ?? {})) {
    const open = new Map()
    for (const { frame, data } of series) {
      const active = new Set((data ?? []).map(x => x.split(':')[0]))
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
            label: `目标 ${id} · ${name}底`,
            start: frame,
            end: total,
            detail: '帧末附着',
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

const decisionsLabel = {
  favonius: '西风可触发，补 A',
  finish: '接近满能，补 A',
  swap: '提前切人接球',
  pickup: '开 Q 前等球',
  cd: '能量已满，等 Q 冷却',
}

export function summarizeRowDetail(
  row: any,
  f: number,
  isLedger: boolean,
  energyEvents?: any[]
): string {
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
  energyEvents?: any[]
) {
  const shortLabels = rowList.map(row => {
    const ownerName = row.source != null ? (chars[row.source]?.name ?? '') : ''
    const baseLabel = row.label.replace(/ · ([24])件套/, ' $1件')
    return ownerName && baseLabel.startsWith(ownerName + ' · ')
      ? baseLabel.slice(ownerName.length + 3)
      : baseLabel
  })
  const shortCounts = new Map<string, number>()
  for (const s of shortLabels) {
    shortCounts.set(s, (shortCounts.get(s) ?? 0) + 1)
  }

  return rowList.map((row, idx) => {
    const rowKey = [row.kind, row.source, row.label].join('/')
    const ownerName = row.source != null ? (chars[row.source]?.name ?? '') : ''
    const shortOwner = ownerName ? compactName(ownerName) : ''
    const owner =
      row.source == null || row.label.startsWith(ownerName + ' · ') ? '' : ownerName + ' · '
    const title = owner + row.label
    const shortLabel = shortLabels[idx]
    const repeated = (shortCounts.get(shortLabel) ?? 0) > 1
    const strippedLabel =
      repeated && shortOwner ? `${shortOwner} · ${shortLabel}` : shortLabel
    const tone =
      row.kind === 'aura' && elementSlot[row.key]
        ? row.key
        : row.source != null
          ? chars[row.source]?.element ?? ''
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
      kindBadge: kindBadges[row.kind] ?? '效',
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

function FrostSealFrame({ label }: { label: string }) {
  const gradId = React.useId()
  return (
    <svg
      aria-label={label}
      viewBox="0 0 240 68"
      preserveAspectRatio="none"
      className="rotation-frost-frame"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--frost-fill-a)" />
          <stop offset="52%" stopColor="var(--frost-fill-b)" />
          <stop offset="100%" stopColor="var(--frost-fill-c)" />
        </linearGradient>
      </defs>
      {/* Translucent beveled crystal prism fill */}
      <polygon
        points="8,34 18,4 222,4 232,34 222,64 18,64"
        fill={`url(#${gradId})`}
      />
      {/* Diagonal crystal refraction slash (matching in-game glass facet) */}
      <polygon
        points="76,5 94,5 120,63 102,63"
        fill="var(--frost-sheen)"
      />
      <line
        x1="76"
        y1="5"
        x2="102"
        y2="63"
        stroke="var(--frost-core)"
        strokeOpacity="0.62"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      {/* Outer cyan glow + crisp middle rim + bright white inner crystal edge */}
      <polygon
        points="8,34 18,4 222,4 232,34 222,64 18,64"
        fill="none"
        stroke="var(--frost-glow)"
        strokeWidth="4.2"
        strokeOpacity="0.45"
        strokeLinejoin="miter"
        vectorEffect="non-scaling-stroke"
      />
      <polygon
        points="8,34 18,4 222,4 232,34 222,64 18,64"
        fill="none"
        stroke="var(--frost-rim)"
        strokeWidth="1.8"
        strokeLinejoin="miter"
        vectorEffect="non-scaling-stroke"
      />
      <polygon
        points="10,34 19,6 221,6 230,34 221,62 19,62"
        fill="none"
        stroke="var(--frost-core)"
        strokeWidth="0.9"
        strokeOpacity="0.9"
        strokeLinejoin="miter"
        vectorEffect="non-scaling-stroke"
      />
      {/* Corner crystal shard facets */}
      <polyline
        points="18,4 27,13 15,11"
        fill="none"
        stroke="var(--frost-core)"
        strokeWidth="1.1"
        strokeOpacity="0.85"
        vectorEffect="non-scaling-stroke"
      />
      <polyline
        points="18,64 27,55 15,57"
        fill="none"
        stroke="var(--frost-core)"
        strokeWidth="1.1"
        strokeOpacity="0.85"
        vectorEffect="non-scaling-stroke"
      />
      <polyline
        points="222,4 213,13 225,11"
        fill="none"
        stroke="var(--frost-core)"
        strokeWidth="1.1"
        strokeOpacity="0.85"
        vectorEffect="non-scaling-stroke"
      />
      <polyline
        points="222,64 213,55 225,57"
        fill="none"
        stroke="var(--frost-core)"
        strokeWidth="1.1"
        strokeOpacity="0.85"
        vectorEffect="non-scaling-stroke"
      />
      {/* Left & right 4-pointed sparkling ice stars + satellite glints */}
      <path
        d="M7,23 L9,31.4 L15,34 L9,36.6 L7,45 L5,36.6 L0,34 L5,31.4 Z"
        fill="var(--frost-core)"
        stroke="var(--frost-rim)"
        strokeWidth="0.9"
        vectorEffect="non-scaling-stroke"
      />
      <polygon
        points="4,23 6,25.6 4,28.2 2,25.6"
        fill="var(--frost-core)"
        fillOpacity="0.85"
      />
      <path
        d="M233,24 L235,31.6 L240,34 L235,36.4 L233,44 L231,36.4 L226,34 L231,31.6 Z"
        fill="var(--frost-core)"
        stroke="var(--frost-rim)"
        strokeWidth="0.9"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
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
  const [jumpInput, setJumpInput] = useState('')
  const [lens, setLens] = useState<LensMode>('buff')
  const [buffKind, setBuffKind] = useState<string>('all')
  const [hitOnly, setHitOnly] = useState(false)
  const [sortMode, setSortMode] = useState<SortMode>('char')
  const [selectedCharFilter, setSelectedCharFilter] = useState<number | null>(null)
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
  const [moveNotice, setMoveNotice] = useState<Record<number, string>>({})
  const [moveCounters, setMoveCounters] = useState<Record<string, number>>({})
  const [spanCycleCounts, setSpanCycleCounts] = useState<Record<string, number>>({})
  const [trackMetrics, setTrackMetrics] = useState<{
    laneH: number
    trackW: number
    rowBottoms: number[]
    totalH: number
  }>({ laneH: 64, trackW: 760, rowBottoms: [], totalH: 0 })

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
  const peakHit = useMemo(
    () =>
      sample.hits.reduce(
        (best, h) => (h.damage > (best?.damage ?? 0) ? h : best),
        null
      ),
    [sample.hits]
  )
  const firstSkippedQ = useMemo(() => {
    const skips = (sample.energy?.players ?? []).flatMap((p: any) => p.skips ?? [])
    skips.sort((a: any, b: any) => a.frame - b.frame)
    return skips[0] ?? null
  }, [sample.energy])
  const names = useMemo(() => chars.map(c => c.name), [chars])
  const summary = useMemo(
    () => (available ? mechanicBreakdown(sample, chars, seconds) : []),
    [available, sample, chars, seconds]
  )
  const ledgers = useMemo(
    () => ({
      energy: available ? energyTracks(sample.energy, chars) : [],
      aura: available ? auraTracks(sample, chars, total) : [],
    }),
    [available, sample, chars, total]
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
            Object.hasOwn(decisionsLabel, e.kind)
        )
        .sort((a: any, b: any) => a.frame - b.frame),
    [sample.recovery, total, chars]
  )

  useEffect(() => {
    setF(firstHit?.frame ?? 0)
    setViewStart(0)
    setSpan(Math.min(defaultWindow, total))
    setChosenHit(firstHit)
    setLens('buff')
    setBuffKind('all')
    setHitOnly(false)
    setSelectedCharFilter(null)
    setFocusedRowKey(null)
    setPinnedKeys([])
    setSpanCycleCounts({})
  }, [sample])

  const minSpan = Math.min(MIN_SPAN_FRAMES, Math.max(1, total))
  const effectiveSpan = clamp(span, minSpan, total)
  const maxStart = Math.max(0, total - effectiveSpan)
  const start = clamp(viewStart, 0, maxStart)
  const end = Math.min(start + effectiveSpan, total)
  const zoomSteps = [MIN_SPAN_FRAMES, 300, 600, defaultWindow]
    .filter(step => step < total)
    .concat(total)
  const matchedZoomStep = zoomSteps.find(step => Math.abs(step - effectiveSpan) <= 1)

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
    if (code === 'energy' && available) {
      setLens('energy')
    } else if (code === 'aura' && available) {
      setLens('aura')
    } else {
      setLens('buff')
      setBuffKind(code in typesMap ? code : 'all')
    }
  }

  // Respond to external cross-tab jump requests (from Energy, Aura, Hits, or DPS chart)
  useEffect(() => {
    if (!jumpRequest) return
    const target = clamp(Math.round(jumpRequest.frame), 0, limit)
    if (jumpRequest.filter) {
      applyFilterCode(jumpRequest.filter)
      if (cabinMode === 'collapsed') setCabinMode('compact')
    }
    setF(target)
    setHoverFollow(false)
    setViewStart(clamp(Math.round(target - effectiveSpan / 2), 0, maxStart))
    dockRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [jumpRequest?.nonce])

  const pageGroups = useMemo(
    () => groups.filter(g => isVisible(g, start, end)),
    [groups, start, end]
  )
  const liveRows = useMemo(() => effectRows(effects, 0, total), [effects, total])
  const energyRows = useMemo(
    () => (available ? effectRows(ledgers.energy, 0, total) : []),
    [available, ledgers.energy, total]
  )
  const auraRows = useMemo(
    () => (available ? effectRows(ledgers.aura, 0, total) : []),
    [available, ledgers.aura, total]
  )

  const activeLens: LensMode = available ? lens : 'buff'
  const isLedgerLens = activeLens === 'energy' || activeLens === 'aura'
  const activeTracks = useMemo(
    () => (activeLens === 'energy' ? ledgers.energy : activeLens === 'aura' ? ledgers.aura : effects),
    [activeLens, ledgers, effects]
  )

  const pageHits = useMemo(
    () => hitFrames.filter(h => h.frame >= start && h.frame < end),
    [hitFrames, start, end]
  )
  const latestHits = useMemo(() => atFrame(hitFrames, f), [hitFrames, f])
  const selectedHit = Math.max(0, latestHits?.indexOf(chosenHit) ?? 0)
  const selectedHitObj = latestHits?.[selectedHit]

  const hasSharedHits = useMemo(
    () => hitFrames.some(e => e.data.some((h: any) => h.shared)),
    [hitFrames]
  )
  const sharedLaneHeight = hasSharedHits ? 28 : 0
  const rotationRowCount = chars.length + (hasSharedHits ? 1 : 0)

  // Measure Master Pane lane heights (no internal ruler; ruler lives in shared header above)
  useLayoutEffect(() => {
    const container = lanesRef.current
    if (!container) return
    const measure = () => {
      const firstMemberRect = memberRowRefs.current[0]?.getBoundingClientRect()
      if (!firstMemberRect) return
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
      const totalH = sharedRect
        ? sharedRect.bottom - top0
        : (rowBottoms.at(-1) ?? chars.length * laneH)
      setTrackMetrics(prev => {
        const sameBottoms =
          prev.rowBottoms.length === rowBottoms.length &&
          prev.rowBottoms.every((v, i) => Math.abs(v - rowBottoms[i]) < 0.01)
        if (
          Math.abs(prev.laneH - laneH) < 0.01 &&
          Math.abs(prev.trackW - trackW) < 0.01 &&
          Math.abs(prev.totalH - totalH) < 0.01 &&
          sameBottoms
        ) {
          return prev
        }
        return { laneH, trackW, rowBottoms, totalH }
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(container)
    return () => ro.disconnect()
  }, [chars.length, hasSharedHits])

  const fixedDamageHeight = clamp(Math.round(trackMetrics.laneH * 0.88), 52, 68)
  const quantizedSpan = Math.max(1, Math.round(effectiveSpan / 8) * 8)
  const quantizedWidth = Math.max(200, Math.round(trackMetrics.trackW / 16) * 16)
  const damageStack = useMemo(
    () => computeDamageStack(hitFrames, quantizedSpan, quantizedWidth, fixedDamageHeight),
    [hitFrames, quantizedSpan, quantizedWidth, fixedDamageHeight]
  )

  const buffKindChoices = useMemo(() => {
    return Object.entries({ all: '全部', ...typesMap }).filter(
      ([k]) => k === 'all' || k === buffKind || liveRows.some(r => r.kind === k)
    )
  }, [buffKind, liveRows])

  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = { all: liveRows.length }
    for (const r of liveRows) {
      counts[r.kind] = (counts[r.kind] ?? 0) + 1
    }
    return counts
  }, [liveRows])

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
    [available, trace.active, groups, total]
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
    () =>
      buildRowMeta(
        liveRows,
        chars,
        f,
        start,
        end,
        total,
        false,
        scopeByRowKey,
        sample.energy?.events
      ),
    [liveRows, chars, f, start, end, total, scopeByRowKey, sample.energy?.events]
  )
  const energyRowsMeta = useMemo(
    () => buildRowMeta(energyRows, chars, f, start, end, total, true),
    [energyRows, chars, f, start, end, total]
  )
  const auraRowsMeta = useMemo(
    () => buildRowMeta(auraRows, chars, f, start, end, total, true),
    [auraRows, chars, f, start, end, total]
  )

  const allMetaByKey = useMemo(() => {
    const map = new Map<string, ReturnType<typeof buildRowMeta>[number]>()
    for (const list of [buffRowsMeta, energyRowsMeta, auraRowsMeta]) {
      for (const m of list) map.set(m.rowKey, m)
    }
    return map
  }, [buffRowsMeta, energyRowsMeta, auraRowsMeta])

  const activeLensRowsMeta = useMemo(() => {
    if (activeLens === 'energy') return energyRowsMeta
    if (activeLens === 'aura') return auraRowsMeta
    return buffKind === 'all' ? buffRowsMeta : buffRowsMeta.filter(m => m.kind === buffKind)
  }, [activeLens, buffKind, buffRowsMeta, energyRowsMeta, auraRowsMeta])

  // Match selected hit's applied modifiers to effect rows
  const matchedHitMap = useMemo(
    () => matchHitEffects(selectedHitObj, buffRowsMeta, chars),
    [selectedHitObj, buffRowsMeta, chars]
  )
  const matchedRowKeys = useMemo(
    () => (activeLens === 'buff' && matchedHitMap.size > 0 ? new Set(matchedHitMap.keys()) : null),
    [activeLens, matchedHitMap]
  )

  const alwaysRows = useMemo(
    () => (isLedgerLens ? [] : activeLensRowsMeta.filter(m => m.isAlwaysOn)),
    [activeLensRowsMeta, isLedgerLens]
  )

  const pinnedRowsMeta = useMemo(
    () =>
      pinnedKeys
        .map(k => allMetaByKey.get(k))
        .filter((m): m is NonNullable<typeof m> => Boolean(m)),
    [pinnedKeys, allMetaByKey]
  )

  const pinnedKeySet = useMemo(
    () => new Set(pinnedRowsMeta.map(m => m.rowKey)),
    [pinnedRowsMeta]
  )

  const filteredFxRows = useMemo(() => {
    let list = isLedgerLens
      ? activeLensRowsMeta
      : hideAlways && !hitOnly
        ? activeLensRowsMeta.filter(m => !m.isAlwaysOn)
        : activeLensRowsMeta

    if (selectedCharFilter != null) {
      list = list.filter(
        m =>
          m.row.source === selectedCharFilter ||
          m.row.items?.some((e: any) => e.recipient === selectedCharFilter)
      )
    }

    if (!isLedgerLens && hitOnly && matchedHitMap.size > 0) {
      list = activeLensRowsMeta.filter(m => matchedHitMap.has(m.rowKey))
      if (selectedCharFilter != null) {
        list = list.filter(
          m =>
            m.row.source === selectedCharFilter ||
            m.row.items?.some((e: any) => e.recipient === selectedCharFilter)
        )
      }
    }

    const sorted = [...list]
    if (sortMode === 'char') {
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
  }, [
    activeLensRowsMeta,
    isLedgerLens,
    hideAlways,
    hitOnly,
    matchedHitMap,
    selectedCharFilter,
    sortMode,
  ])

  const displayedFxRows = useMemo(
    () => filterUnpinnedRows(filteredFxRows, pinnedKeySet),
    [filteredFxRows, pinnedKeySet]
  )

  const hasHiddenPinnedInFilter = filteredFxRows.length > 0 && displayedFxRows.length === 0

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

  const computedCabinMaxH = useMemo(() => {
    if (cabinMode === 'collapsed') return 0
    if (customCabinHeight != null) return customCabinHeight
    const natural = Math.max(3, displayedFxRows.length) * FX_ROW_H + 4
    return cabinMode === 'expanded' ? Math.min(430, natural) : Math.min(182, natural)
  }, [cabinMode, customCabinHeight, displayedFxRows.length])

  const activeInViewCount = useMemo(
    () => displayedFxRows.filter(m => m.inViewport).length,
    [displayedFxRows]
  )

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

  function jumpToRowSpan(meta: ReturnType<typeof buildRowMeta>[number]) {
    const cycle = spanCycleCounts[meta.rowKey] ?? 0
    const picked = pickSpanJumpFrame(meta.spans, f, start, end, cycle)
    if (!picked) return
    setSpanCycleCounts(prev => ({ ...prev, [meta.rowKey]: cycle + 1 }))
    inspectFrame(picked.frame, meta.rowKey, picked.frame < start || picked.frame >= end)
  }

  function togglePin(rowKey: string) {
    setHoveredRowKey(prev => (prev === rowKey ? null : prev))
    setPinnedKeys(prev => {
      if (prev.includes(rowKey)) return prev.filter(k => k !== rowKey)
      return [...prev.slice(-(MAX_PINNED_ROWS - 1)), rowKey]
    })
  }

  function jumpWithFilter(which: string, frame: number) {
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
      const next = clamp(Math.round(startH + (ev.clientY - startY)), 96, 520)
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
  const activeEffects = useMemo(
    () => activeTracks.filter((e: any) => e.start <= f && f < e.end),
    [activeTracks, f]
  )

  const groupedActiveEffects = useMemo(() => {
    const grouped = new Map()
    const priority = (e: any) =>
      focusedRowKey && [e.kind, e.source, e.label].join('/') === focusedRowKey ? 1 : 0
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
            list => !alwaysRowKeySet.has([list[0].kind, list[0].source, list[0].label].join('/'))
          ),
    [groupedActiveEffects, isLedgerLens, alwaysRowKeySet]
  )
  const activeAlwaysEffects = useMemo(
    () =>
      isLedgerLens
        ? []
        : groupedActiveEffects.filter(list =>
            alwaysRowKeySet.has([list[0].kind, list[0].source, list[0].label].join('/'))
          ),
    [groupedActiveEffects, isLedgerLens, alwaysRowKeySet]
  )

  // Live stats table data
  const reactionBonusRows = useMemo(() => (available ? reactionRows(sample) : []), [available, sample])
  const liveStatMeta = useMemo(() => {
    if (!available) return { main: [], more: [] }
    const fields = reactionBonusRows.some(([, k]) => k === 'stellar-conduct')
      ? [['极星辉域', 'stellar-conduct-coefficient', false, 'stellar']]
      : []
    const main = [
      ['攻击力', 5],
      ['元素精通', 8],
      ['暴击率', 9, true],
      ['暴击伤害', 10, true],
      ['普通元素增伤', 'own', true],
      ['通用增伤', 21, true],
      ...fields,
      ...reactionBonusRows,
      ['充能效率', 7, true],
      ['当前生命', 'hp'],
    ]
    const more = [
      ['生命上限', 3],
      ['防御力', 2],
      ['治疗加成', 11, true],
      ['攻速加成', 20, true],
      ...Object.entries(elementSlot).map(([e, i]) => [elementNames[e] + '伤加成', i, true]),
    ]
    return { main, more }
  }, [available, reactionBonusRows])

  const initialPlayers = useMemo(
    () => (available ? trace.players.map((s: any) => s[0].data) : []),
    [available, trace]
  )
  const currentPlayers = useMemo(
    () => (available ? trace.players.map((s: any) => atFrame(s, f)) : []),
    [available, trace, f]
  )

  const prevHitFrame = useMemo(() => hitFrames.findLast(h => h.frame < f), [hitFrames, f])
  const nextHitFrame = useMemo(() => hitFrames.find(h => h.frame > f), [hitFrames, f])

  const seals = useMemo(
    () => (sample.effects ?? []).filter((e: any) => e.key === 'anastasya-sealed'),
    [sample.effects]
  )
  const sealMeterAtF = useMemo(
    () => (available && trace.seal?.length ? atFrame(trace.seal, f) : null),
    [available, trace.seal, f]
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

  const highlightedHits = useMemo(
    () => hitsMatchingEffect(hitFrames, start, end, projectedRow, chars),
    [hitFrames, start, end, projectedRow, chars]
  )

  const firstEnemyAura = useMemo(() => {
    if (!available || !trace.auras) return ''
    const firstKey = Object.keys(trace.auras)[0]
    if (!firstKey) return ''
    return auraText(atFrame(trace.auras[firstKey], f))
  }, [available, trace.auras, f])

  const keyboardInteraction: React.HTMLAttributes<HTMLDivElement> = {
    tabIndex: 0,
    onKeyDown(e) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const step = e.shiftKey ? 15 : 1
        inspectFrame(f + (e.key === 'ArrowLeft' ? -step : step))
      } else if (e.key === '[' && prevHitFrame) {
        e.preventDefault()
        inspectFrame(prevHitFrame.frame)
      } else if (e.key === ']' && nextHitFrame) {
        e.preventDefault()
        inspectFrame(nextHitFrame.frame)
      } else if (e.key === ' ' && e.target === e.currentTarget) {
        e.preventDefault()
        setHoverFollow(v => !v)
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
          aria-label="角色动作与增益时间轴"
          className="timeline-dock-shell focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {/* Unified Single-Row Control Toolbar */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border bg-muted/55 px-2.5 py-1.5 text-xs">
            <div className="w-24 shrink-0">
              <Select
                value={matchedZoomStep != null ? String(matchedZoomStep) : '__custom__'}
                onValueChange={v => {
                  if (v !== '__custom__') zoomTo(Number(v))
                }}
              >
                <SelectTrigger size="sm" aria-label="时间轴缩放" className="h-7 bg-card text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {matchedZoomStep == null && (
                    <SelectItem value="__custom__" disabled>
                      {Number((effectiveSpan / 60).toFixed(1))} 秒
                    </SelectItem>
                  )}
                  {zoomSteps.map(step => (
                    <SelectItem key={step} value={String(step)}>
                      {step === total ? `全场 (${seconds}s)` : `${step / 60} 秒`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-0.5 whitespace-nowrap">
              <HintTooltip content="向左平移半屏">
                <Button
                  variant="outline"
                  size="icon-xs"
                  aria-label="向左平移视口"
                  disabled={start === 0}
                  onClick={() => pan(-1)}
                  className="size-7 bg-card"
                >
                  <ChevronLeft className="size-3.5" />
                </Button>
              </HintTooltip>
              <b className="min-w-[74px] text-center text-[11.5px] font-semibold tabular-nums text-foreground">
                {Number((start / 60).toFixed(1))}–{Number((end / 60).toFixed(1))}s
              </b>
              <HintTooltip content="向右平移半屏">
                <Button
                  variant="outline"
                  size="icon-xs"
                  aria-label="向右平移视口"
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
            <div className="flex min-w-[200px] flex-1 items-center gap-1.5">
              <span className="shrink-0 font-semibold tabular-nums text-primary">
                {clock(f)} <small className="font-normal text-muted-foreground">{f}帧</small>
              </span>
              <Button
                variant="outline"
                size="icon-xs"
                aria-label="上一帧"
                disabled={f === 0}
                onClick={() => inspectFrame(f - 1)}
                className="size-6 bg-card"
              >
                <ChevronLeft className="size-3.5" />
              </Button>
              <Slider
                aria-label="选中帧"
                min={0}
                max={limit}
                step={1}
                value={[f]}
                onValueChange={([val]) => inspectFrame(val)}
                className="min-w-[84px] flex-1"
              />
              <Button
                variant="outline"
                size="icon-xs"
                aria-label="下一帧"
                disabled={f === limit}
                onClick={() => inspectFrame(f + 1)}
                className="size-6 bg-card"
              >
                <ChevronRight className="size-3.5" />
              </Button>
              <form onSubmit={handleJumpSubmit} className="hidden items-center gap-1 md:flex">
                <Input
                  value={jumpInput}
                  onChange={e => setJumpInput(e.target.value)}
                  placeholder="秒 / F帧"
                  aria-label="跳转至指定秒数或帧号"
                  className="h-7 w-18 bg-card px-2 text-xs"
                />
              </form>
            </div>

            {/* Quick actions + Hover Follow + Legend Popover */}
            <div className="flex flex-wrap items-center gap-1">
              {peakHit && (
                <HintTooltip content={`跳至本场最高单次伤害 (${fmt(peakHit.damage)})`}>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => jumpWithFilter('all', peakHit.frame)}
                    className="h-7 px-2 text-xs text-primary"
                  >
                    <Crosshair className="size-3.5" />
                    最高伤 {clock(peakHit.frame)}
                  </Button>
                </HintTooltip>
              )}
              {firstSkippedQ && (
                <HintTooltip content={`跳至首次 Q 未就绪 (${chars[firstSkippedQ.index]?.name})`}>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => jumpWithFilter(available ? 'energy' : 'all', firstSkippedQ.frame)}
                    className="h-7 px-2 text-xs text-amber-700 dark:text-amber-400"
                  >
                    首次漏Q {clock(firstSkippedQ.frame)}
                  </Button>
                </HintTooltip>
              )}
              <HintTooltip content="开启后鼠标移动自动跟随帧；关闭时拖动平移、点击锁定帧">
                <Button
                  variant={hoverFollow ? 'secondary' : 'outline'}
                  size="xs"
                  aria-pressed={hoverFollow}
                  onClick={() => setHoverFollow(v => !v)}
                  className={cn('h-7 px-2 text-xs', !hoverFollow && 'bg-card')}
                >
                  <MousePointer className="size-3" />
                  <span className="hidden sm:inline">{hoverFollow ? '悬停跟随' : '点击定位'}</span>
                </Button>
              </HintTooltip>
              <Popover>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        size="xs"
                        aria-label="图例与操作说明"
                        className="h-7 bg-card px-2 text-xs text-muted-foreground hover:text-foreground"
                      >
                        <HelpCircle className="size-3.5" />
                        <span className="hidden lg:inline">图例</span>
                      </Button>
                    </PopoverTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="top">命中图例与快捷操作</TooltipContent>
                </Tooltip>
                <PopoverContent align="end" className="w-80 space-y-2.5 p-3.5 text-xs">
                  <div className="font-semibold text-foreground">命中标记图例</div>
                  <div className="space-y-1.5 text-[11.5px] text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <i className="inline-block h-3 w-1.5 rounded-[1px] bg-[#b8fcfe] ring-1 ring-[#5ec6d8]" />
                      <span>竖条：常规直伤（元素原色，大小反映伤害量）</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex gap-0.5">
                        <b className="text-[#7bdcf2]">✦</b>
                        <b className="text-[#908dd3]">✦</b>
                        <b className="text-[#6ee6ca]">✦</b>
                      </span>
                      <span>星反应（冰超导 / 雷超导 / 星扩散）</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex gap-0.5">
                        <b className="text-[#b886f8]">◆</b>
                        <b className="text-[#4de8a2]">◆</b>
                        <b className="text-[#ffd768]">◆</b>
                      </span>
                      <span>月反应（月感电 / 月绽放 / 月结晶）</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span>● 剧变反应 · 实心 = 暴击 · 半透 = 未暴击</span>
                    </div>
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
                        <span>冰晶封存框：安娜丝塔夏 Q 封存区间（无法切入，右端星标为解封帧）</span>
                      </div>
                    )}
                  </div>
                  <div className="border-t border-border pt-2 text-[11px] leading-relaxed text-muted-foreground">
                    <b className="text-foreground">操作手势：</b>标尺滚轮或 Ctrl/⌘+滚轮（双指捏合）缩放；左键拖拽或横滑平移；普通滚轮正常纵滚轨道列表。快捷键：<kbd>←/→</kbd> 逐帧、<kbd>Shift+←/→</kbd> 15帧、<kbd>[/]</kbd> 上下命中。
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {/* Single Shared Time Ruler (100% X-aligned with Master + Pinned + Sub-tracks) */}
          <div className="timeline-axis-grid timeline-axis-sync bg-background/70">
            <div
              style={{ height: `${FX_RULER_H}px` }}
              className="flex items-end justify-between border-r border-border/60 px-2.5 pb-1.5 text-[11px] text-muted-foreground shadow-[inset_0_-1px_0_var(--track-rule)]"
            >
              <span className="truncate font-medium">角色动作与命中</span>
              {selectedCharFilter != null ? (
                <button
                  type="button"
                  onClick={() => setSelectedCharFilter(null)}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded bg-accent px-1.5 py-0.5 text-[10.5px] font-medium text-accent-foreground hover:brightness-95"
                >
                  {compactName(chars[selectedCharFilter]?.name ?? '')}
                  <X className="size-3" />
                </button>
              ) : (
                <span className="hidden text-[10.5px] opacity-75 sm:inline">点击角色筛选</span>
              )}
            </div>
            <PixiEffectsRuler
              total={total}
              start={start}
              span={effectiveSpan}
              f={f}
              hoverBus={hoverBus}
              onViewportChange={updateViewport}
              onInspectFrame={frame => inspectFrame(frame)}
              onCenterFrame={() =>
                setViewStart(clamp(Math.round(f - effectiveSpan / 2), 0, maxStart))
              }
            />
          </div>

          {/* Master Pane: 4 Character Action & Hit Lanes (+ optional Shared Lane) */}
          <div
            ref={lanesRef}
            className="tl-lanes rotation-tracks timeline-axis-grid timeline-axis-sync"
          >
            {chars.map((c, i) => {
              const isSelectedChar = selectedCharFilter === i
              const isOwnerHl = highlightedOwnerIndex === i
              const activeSeal = activeSealByChar.get(i)
              const selfSeal = activeSeal && activeSeal.source === i
              return (
                <div
                  key={c.id}
                  ref={el => {
                    memberRowRefs.current[i] = el
                    if (memberRowRefs.current.length > chars.length) {
                      memberRowRefs.current.length = chars.length
                    }
                  }}
                  className={cn(
                    'col-start-1 rotation-member relative border-r border-border/60',
                    c.element,
                    activeSeal && 'rotation-member-sealed',
                    isSelectedChar && 'bg-accent/70',
                    !isSelectedChar && !activeSeal && isOwnerHl && 'bg-primary/[0.07]'
                  )}
                >
                  {activeSeal && (
                    <FrostSealFrame label={selfSeal ? '慈爱自封中' : '冰封封存中'} />
                  )}
                  <HintTooltip
                    side="top"
                    align="start"
                    contentClassName="max-w-[280px] space-y-1"
                    content={
                      <>
                        {activeSeal && (
                          <div className="font-medium text-sky-200">
                            {selfSeal ? '慈爱自封中' : '冰封封存中'}（{clock(activeSeal.start)} –{' '}
                            {clock(activeSeal.end)}
                            {sealMeterAtF
                              ? `，解封 ${sealMeterAtF.progress}/${sealMeterAtF.total}`
                              : ''}
                            ）
                          </div>
                        )}
                        <div className="text-[11px] text-slate-200">
                          点击筛选 {c.name} 相关轨道{isSelectedChar ? '（再次点击取消）' : ''}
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
                      className="rotation-member-label relative z-10 cursor-pointer"
                    >
                    <Avatar
                      char={c}
                      className={cn('rotation-face', activeSeal && 'rotation-face-sealed')}
                    />
                    <div className="min-w-0 flex-1">
                      <strong className="flex items-center gap-1 truncate">
                        <span className="truncate">{compactName(c.name)}</span>
                        {isSelectedChar && (
                          <span className="shrink-0 rounded bg-primary/15 px-1 text-[10px] font-sans font-semibold text-primary">
                            筛
                          </span>
                        )}
                      </strong>
                      <span className="rotation-share">
                        <ElementIcon element={c.element} className="rotation-element" />
                        {shares[c.id] != null && `${shares[c.id].toFixed(1)}%`}
                        {activeSeal && sealMeterAtF && (
                          <span className="rotation-seal-pill ml-0.5 shrink-0 font-sans text-[10px] font-semibold not-italic leading-none tabular-nums">
                            {sealMeterAtF.progress}/{sealMeterAtF.total}
                          </span>
                        )}
                      </span>
                    </div>
                  </button>
                  </HintTooltip>
                </div>
              )
            })}

            {hasSharedHits && (
              <div
                ref={sharedRowRef}
                className="col-start-1 flex items-center justify-end border-r border-border/60 pr-2.5 text-xs font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--track-rule)]"
                style={{ height: sharedLaneHeight + 'px' }}
              >
                共算反应
              </div>
            )}

            <PixiRotationCanvas
              chars={chars}
              names={names}
              groups={groups}
              hitFrames={hitFrames}
              total={total}
              start={start}
              span={effectiveSpan}
              f={f}
              selectedHit={selectedHit}
              latestHits={latestHits}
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
              seals={seals}
              sealSeries={available ? trace.seal ?? null : null}
              hoverBus={hoverBus}
              onViewportChange={updateViewport}
              onInspectFrame={frame => inspectFrame(frame)}
              onSelectHit={(frame, hit) => {
                setChosenHit(hit)
                setF(clamp(Math.round(frame), 0, limit))
              }}
              onCenterFrame={() =>
                setViewStart(clamp(Math.round(f - effectiveSpan / 2), 0, maxStart))
              }
            />

            <div className="sr-only">
              {pageGroups.map(g => {
                const c = chars[g.index]
                const label = turnLabel(g, winStartInt, winEndInt)
                const title = `${clock(g.start)} – ${clock(g.end)} · ${c.name} ${label}`
                const jump = Math.min(
                  winEndInt - 1,
                  Math.max(g.actions[0]?.frame ?? g.start, winStartInt)
                )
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
                const isCurrent = latestHits?.[0]?.frame === frame
                return data.map((h: any, hi: number) => (
                  <button
                    key={`${frame}-${hi}`}
                    type="button"
                    aria-pressed={isCurrent && selectedHit === hi ? 'true' : undefined}
                    aria-label={`${clock(frame)} ${names[h.index]} ${hitSourceLabel(h, chars[h.index])} ${fmt(h.damage)}`}
                    onClick={() => {
                      inspectFrame(frame)
                      setChosenHit(h)
                    }}
                  />
                ))
              })}
            </div>
          </div>

          {/* Optional Pinned Tracks Strip (stays visible even when sub-track cabin is collapsed or lens changes) */}
          {pinnedRowsMeta.length > 0 && (
            <div className="timeline-axis-grid timeline-axis-sync border-t border-border bg-accent/25">
              <div className="min-w-0 border-r border-border/60">
                {pinnedRowsMeta.map(meta => {
                  const isActive =
                    hoveredRowKey === meta.rowKey || focusedRowKey === meta.rowKey
                  const isFocused = focusedRowKey === meta.rowKey
                  const isLedgerRow = meta.kind === 'energy' || meta.kind === 'aura'
                  const hitMatch = !isLedgerRow ? matchedHitMap.get(meta.rowKey) : undefined
                  const uptime = formatRowUptime(meta)
                  return (
                    <div
                      key={`pin-${meta.rowKey}`}
                      style={{ height: `${PINNED_ROW_H}px` }}
                      onMouseEnter={() => setHoveredRowKey(meta.rowKey)}
                      onMouseLeave={() => setHoveredRowKey(null)}
                      className={cn(
                        'group flex min-w-0 items-center gap-0.5 pl-1.5 pr-1 text-[11px] transition-colors',
                        hitMatch && !isActive && 'bg-amber-500/[0.07]',
                        isActive && 'bg-primary/12'
                      )}
                    >
                      <Pin className="size-3 shrink-0 text-primary" />
                      <HintTooltip
                        side="top"
                        align="start"
                        contentClassName="max-w-[300px] space-y-1"
                        content={
                          <>
                            <div className="font-semibold text-white">{meta.title}</div>
                            {renderScopeDetail(meta.scope, meta.detail)}
                            {hitMatch && (
                              <div
                                className={cn(
                                  'text-[11px] font-medium leading-snug',
                                  hitMatch.isSnapshot ? 'text-purple-300' : 'text-amber-300'
                                )}
                              >
                                本击生效{hitMatch.isSnapshot ? '（锁面板快照）' : ''}
                                {hitMatch.detail ? `：${hitMatch.detail}` : ''}
                              </div>
                            )}
                            <div className="border-t border-white/12 pt-1 text-[10.5px] text-slate-300/85">
                              单击锁定投影生效区间 · 双击跳至最近触发点
                            </div>
                          </>
                        }
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setFocusedRowKey(prev =>
                              prev === meta.rowKey ? null : meta.rowKey
                            )
                          }
                          onDoubleClick={() => jumpToRowSpan(meta)}
                          className="fx-name flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-left"
                        >
                          <span
                            className={cn(
                              'inline-flex size-3.5 shrink-0 items-center justify-center rounded text-[9.5px] font-semibold',
                              fxElementTint[meta.tintKey]
                            )}
                          >
                            {meta.kindBadge}
                          </span>
                          <span
                            className={cn(
                              'min-w-0 flex-1 truncate',
                              meta.isLit || isActive || hitMatch
                                ? 'font-semibold text-foreground'
                                : 'font-medium text-foreground'
                            )}
                          >
                            {meta.label}
                          </span>
                          {hitMatch && (
                            <span
                              className={cn(
                                'hidden shrink-0 rounded px-1 py-0.5 text-[9.5px] font-semibold leading-none sm:inline-block',
                                hitMatch.isSnapshot
                                  ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300'
                                  : 'bg-amber-500/18 text-amber-800 dark:text-amber-300'
                              )}
                            >
                              {hitMatch.isSnapshot ? '快照' : '本击'}
                            </span>
                          )}
                        </button>
                      </HintTooltip>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <div
                          className={cn(
                            'items-center',
                            isFocused
                              ? 'flex'
                              : 'hidden group-hover:flex group-focus-within:flex'
                          )}
                        >
                          <HintTooltip content="定位到当前视口内/最近的生效点（多次点击循环）">
                            <button
                              type="button"
                              aria-label={`定位 ${meta.label} 触发点`}
                              onClick={() => jumpToRowSpan(meta)}
                              className="inline-grid size-5 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-primary"
                            >
                              <LocateFixed className="size-3" />
                            </button>
                          </HintTooltip>
                        </div>
                        <HintTooltip content="取消置顶">
                          <button
                            type="button"
                            aria-label={`取消置顶 ${meta.label}`}
                            onClick={() => togglePin(meta.rowKey)}
                            className="inline-grid size-5 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <PinOff className="size-3" />
                          </button>
                        </HintTooltip>
                      </div>
                      {!isLedgerRow && (
                        <HintTooltip content={uptime.tooltip}>
                          <span
                            className={cn(
                              'ml-0.5 hidden shrink-0 rounded px-1 py-0.5 text-[10.5px] tabular-nums leading-none sm:inline-block',
                              uptime.cls
                            )}
                          >
                            {uptime.text}
                          </span>
                        </HintTooltip>
                      )}
                    </div>
                  )
                })}
              </div>
              <PixiEffectsCanvas
                rowsMeta={pinnedRowsMeta}
                total={total}
                start={start}
                span={effectiveSpan}
                f={f}
                rowHeight={PINNED_ROW_H}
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
              aria-label="附属轨道视角"
              className="inline-flex shrink-0 items-center rounded-lg border border-border/80 bg-background/80 p-0.5"
            >
              {(
                [
                  ['buff', '增益效果'] as [LensMode, string],
                  ...(available
                    ? ([['energy', '能量'], ['aura', '元素底']] as [LensMode, string][])
                    : []),
                ]
              ).map(([k, label]) => {
                const active = activeLens === k
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setLens(k)
                      if (cabinMode === 'collapsed') setCabinMode('compact')
                    }}
                    className={cn(
                      'cursor-pointer rounded-md px-2 py-0.5 text-[11.5px] transition-colors',
                      active
                        ? 'bg-accent font-semibold text-accent-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {label}
                  </button>
                )
              })}
            </div>

            {cabinMode === 'collapsed' ? (
              <button
                type="button"
                onClick={() => {
                  setCustomCabinHeight(null)
                  setCabinMode('compact')
                }}
                className="flex min-w-0 flex-1 items-center gap-2 truncate text-left text-[11.5px] text-muted-foreground hover:text-foreground"
              >
                <span className="shrink-0 font-medium text-foreground">
                  本帧 {activeDynamicEffects.length} 项波动生效
                </span>
                {activeDynamicEffects.slice(0, 3).map((list, idx) => (
                  <span
                    key={idx}
                    className="hidden truncate rounded bg-card px-1.5 py-0.5 text-[11px] text-foreground/85 ring-1 ring-border sm:inline-block"
                  >
                    {list[0].label}
                  </span>
                ))}
                {firstEnemyAura && firstEnemyAura !== '无' && (
                  <span className="hidden shrink-0 rounded bg-accent px-1.5 py-0.5 text-[11px] font-medium text-accent-foreground md:inline-block">
                    元素底 {firstEnemyAura}
                  </span>
                )}
              </button>
            ) : (
              <>
                {/* Level 2: Buff Sub-Filters */}
                {activeLens === 'buff' && (
                  <div className="flex flex-wrap items-center gap-1">
                    {buffKindChoices.map(([k, label]) => {
                      const count = tabCounts[k]
                      const active = buffKind === k && !hitOnly
                      return (
                        <button
                          key={k}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setBuffKind(k)
                            setHitOnly(false)
                          }}
                          className={cn(
                            'cursor-pointer rounded-md px-2 py-0.5 text-[11.5px] transition-colors',
                            active
                              ? 'bg-accent font-semibold text-accent-foreground'
                              : 'text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground'
                          )}
                        >
                          {label}
                          {count != null && count > 0 && (
                            <span className="ml-1 tabular-nums opacity-75">{count}</span>
                          )}
                        </button>
                      )
                    })}

                    {matchedHitMap.size > 0 && (
                      <HintTooltip content="仅展示当前选中命中实际吃到的增益（含锁面板快照）">
                        <button
                          type="button"
                          aria-pressed={hitOnly}
                          onClick={() => setHitOnly(v => !v)}
                          className={cn(
                            'inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11.5px] font-medium transition-colors',
                            hitOnly
                              ? 'border-amber-500/60 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              : 'border-border bg-card text-muted-foreground hover:border-amber-500/40 hover:text-foreground'
                          )}
                        >
                          <Sparkles className="size-3" />
                          本击相关
                          <span className="tabular-nums opacity-80">{matchedHitMap.size}</span>
                        </button>
                      </HintTooltip>
                    )}

                    {/* Sort Mode Cycle */}
                    <HintTooltip content="切换轨道排序方式：按角色分组 / 按覆盖率升序 / 按首次触发时间">
                      <button
                        type="button"
                        onClick={() =>
                          setSortMode(prev =>
                            prev === 'char' ? 'uptime' : prev === 'uptime' ? 'time' : 'char'
                          )
                        }
                        className="cursor-pointer rounded-md border border-border/80 bg-card px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                      >
                        排序：{sortMode === 'char' ? '按角色' : sortMode === 'uptime' ? '覆盖率↑' : '按时间'}
                      </button>
                    </HintTooltip>

                    {/* Always-On Toggle + Popover (zero extra vertical bar) */}
                    {alwaysRows.length > 0 && (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          aria-pressed={hideAlways}
                          onClick={() => setHideAlways(v => !v)}
                          className={cn(
                            'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
                            hideAlways
                              ? 'bg-accent text-accent-foreground'
                              : 'bg-foreground/[0.05] text-muted-foreground hover:text-foreground'
                          )}
                        >
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              hideAlways ? 'bg-primary' : 'bg-muted-foreground/50'
                            )}
                          />
                          隐藏常驻
                        </button>
                        {hideAlways && (
                          <Popover>
                            <PopoverTrigger asChild>
                              <button
                                type="button"
                                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                              >
                                常驻生效 ({alwaysRows.length})
                                <ChevronDown className="size-3 text-muted-foreground" />
                              </button>
                            </PopoverTrigger>
                            <PopoverContent align="start" className="w-80 space-y-2 p-3 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-foreground">
                                  全场常驻生效 ({alwaysRows.length})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setHideAlways(false)}
                                  className="text-[11px] font-medium text-primary hover:underline"
                                >
                                  在轨道中展开
                                </button>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {alwaysRows.map(meta => {
                                  const isActive =
                                    hoveredRowKey === meta.rowKey || focusedRowKey === meta.rowKey
                                  const isMatched = matchedHitMap.has(meta.rowKey)
                                  return (
                                    <HintTooltip
                                      key={meta.rowKey}
                                      contentClassName="max-w-[280px] space-y-0.5"
                                      content={
                                        <>
                                          <div className="font-semibold text-white">{meta.title}</div>
                                          {renderScopeDetail(meta.scope, meta.detail)}
                                        </>
                                      }
                                    >
                                      <button
                                        type="button"
                                        onMouseEnter={() => setHoveredRowKey(meta.rowKey)}
                                        onMouseLeave={() => setHoveredRowKey(null)}
                                        onClick={() =>
                                          setFocusedRowKey(prev =>
                                            prev === meta.rowKey ? null : meta.rowKey
                                          )
                                        }
                                        className={cn(
                                          'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors',
                                          isActive
                                            ? 'border-primary bg-accent font-medium text-accent-foreground'
                                            : isMatched
                                              ? 'border-amber-500/60 bg-amber-500/10 text-foreground'
                                              : 'border-border bg-card text-foreground hover:border-primary/50'
                                        )}
                                      >
                                        <span
                                          className={cn(
                                            'inline-flex size-4 items-center justify-center rounded text-[9.5px] font-semibold',
                                            fxElementTint[meta.tintKey]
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
                  <span className="text-[11px] text-muted-foreground">
                    {activeLens === 'energy'
                      ? 'Q 就绪窗口与微粒飞行 · 菱形标施放/接球'
                      : '目标帧末元素底 · 菱形标反应触发'}
                  </span>
                )}
              </>
            )}

            {/* Right: Row Counter + 3-State Height Mode Switch */}
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              {cabinMode !== 'collapsed' && (
                <span className="hidden text-[11px] tabular-nums text-muted-foreground md:inline">
                  {activeInViewCount < displayedFxRows.length
                    ? `${activeInViewCount}/${displayedFxRows.length} 行`
                    : `${displayedFxRows.length} 行`}
                </span>
              )}
              <div
                role="group"
                aria-label="附属轨道高度"
                className="inline-flex items-center rounded-lg border border-border/80 bg-background/80 p-0.5"
              >
                {(
                  [
                    ['collapsed', '收起'],
                    ['compact', '紧凑'],
                    ['expanded', '展开'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={cabinMode === mode}
                    onClick={() => {
                      setCustomCabinHeight(null)
                      setCabinMode(mode)
                    }}
                    className={cn(
                      'cursor-pointer rounded-md px-2 py-0.5 text-[11px] transition-colors',
                      cabinMode === mode
                        ? 'bg-accent font-semibold text-accent-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Sub-Track Cabin Body (Independent Vertical Scroll, Pixel-Exact X Alignment) */}
          {cabinMode !== 'collapsed' && (
            <div className="border-t border-border/60 bg-card">
              {displayedFxRows.length > 0 ? (
                <>
                  <div
                    ref={subScrollRef}
                    style={{ maxHeight: `${computedCabinMaxH}px` }}
                    className="overflow-y-auto overflow-x-hidden thin-scrollbar"
                  >
                    <div className="timeline-axis-grid items-start">
                      <div className="min-w-0 border-r border-border/60">
                        {displayedFxRows.map((meta, ri) => {
                          const isActive =
                            hoveredRowKey === meta.rowKey || focusedRowKey === meta.rowKey
                          const isFocused = focusedRowKey === meta.rowKey
                          const hitMatch = !isLedgerLens ? matchedHitMap.get(meta.rowKey) : undefined
                          const uptime = formatRowUptime(meta)
                          return (
                            <div
                              key={`${meta.rowKey}-${ri}`}
                              style={{ height: `${FX_ROW_H}px` }}
                              onMouseEnter={() => setHoveredRowKey(meta.rowKey)}
                              onMouseLeave={() => setHoveredRowKey(null)}
                              className={cn(
                                'fx-row group relative flex items-center pl-1.5 pr-1 transition-colors',
                                `fx-${meta.kind}`,
                                meta.tone,
                                meta.isLit && 'lit',
                                ri % 2 === 1 && 'bg-foreground/[0.02]',
                                hitMatch && !isActive && 'bg-amber-500/[0.07]',
                                isActive && 'bg-primary/12',
                                !meta.inViewport && !isActive && !hitMatch && 'opacity-45 hover:opacity-100'
                              )}
                            >
                              {/* Character-group subtle left accent bar */}
                              <i
                                aria-hidden="true"
                                className={cn(
                                  'mr-1.5 h-3.5 w-[2.5px] shrink-0 rounded-full',
                                  fxElementBorder[meta.tintKey],
                                  isActive || hitMatch ? 'opacity-100' : 'opacity-45'
                                )}
                              />
                              <HintTooltip
                                side="top"
                                align="start"
                                contentClassName="max-w-[300px] space-y-1"
                                content={
                                  <>
                                    <div className="font-semibold text-white">{meta.title}</div>
                                    {renderScopeDetail(meta.scope, meta.detail)}
                                    {hitMatch && (
                                      <div
                                        className={cn(
                                          'text-[11px] font-medium leading-snug',
                                          hitMatch.isSnapshot ? 'text-purple-300' : 'text-amber-300'
                                        )}
                                      >
                                        本击生效{hitMatch.isSnapshot ? '（锁面板快照）' : ''}
                                        {hitMatch.detail ? `：${hitMatch.detail}` : ''}
                                      </div>
                                    )}
                                    <div className="border-t border-white/12 pt-1 text-[10.5px] text-slate-300/85">
                                      单击锁定投影生效区间 · 双击跳至最近触发点
                                    </div>
                                  </>
                                }
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFocusedRowKey(prev =>
                                      prev === meta.rowKey ? null : meta.rowKey
                                    )
                                  }
                                  onDoubleClick={() => jumpToRowSpan(meta)}
                                  className="fx-name flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-left text-[11.5px]"
                                >
                                  <span
                                    className={cn(
                                      'inline-flex size-4 shrink-0 items-center justify-center rounded text-[10px] font-semibold',
                                      fxElementTint[meta.tintKey]
                                    )}
                                  >
                                    {meta.kindBadge}
                                  </span>
                                  <span
                                    className={cn(
                                      'min-w-0 flex-1 truncate',
                                      meta.isLit || isActive || hitMatch
                                        ? 'font-semibold text-foreground'
                                        : 'text-muted-foreground'
                                    )}
                                  >
                                    {meta.label}
                                  </span>
                                  {hitMatch && (
                                    <span
                                      className={cn(
                                        'hidden shrink-0 rounded px-1 py-0.5 text-[9.5px] font-semibold leading-none sm:inline-block',
                                        hitMatch.isSnapshot
                                          ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300'
                                          : 'bg-amber-500/18 text-amber-800 dark:text-amber-300'
                                      )}
                                    >
                                      {hitMatch.isSnapshot ? '快照' : '本击'}
                                    </span>
                                  )}
                                </button>
                              </HintTooltip>

                              {/* Hover micro-actions: Jump to nearest span + Pin */}
                              <div
                                className={cn(
                                  'shrink-0 items-center gap-0.5',
                                  isFocused
                                    ? 'flex'
                                    : 'hidden group-hover:flex group-focus-within:flex'
                                )}
                              >
                                <HintTooltip content="定位到当前视口内/最近的生效点（多次点击循环）">
                                  <button
                                    type="button"
                                    aria-label={`定位 ${meta.label} 触发点`}
                                    onClick={() => jumpToRowSpan(meta)}
                                    className="inline-grid size-5 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-primary"
                                  >
                                    <LocateFixed className="size-3" />
                                  </button>
                                </HintTooltip>
                                <HintTooltip content="置顶到主轴正下方（跨视角保持可见）">
                                  <button
                                    type="button"
                                    aria-label={`置顶 ${meta.label}`}
                                    onClick={() => togglePin(meta.rowKey)}
                                    className="inline-grid size-5 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                                  >
                                    <Pin className="size-3" />
                                  </button>
                                </HintTooltip>
                              </div>

                              {!isLedgerLens && (
                                <HintTooltip content={uptime.tooltip}>
                                  <span
                                    className={cn(
                                      'ml-0.5 hidden shrink-0 rounded px-1 py-0.5 text-[10.5px] tabular-nums leading-none sm:inline-block',
                                      uptime.cls
                                    )}
                                  >
                                    {uptime.text}
                                  </span>
                                </HintTooltip>
                              )}
                            </div>
                          )
                        })}
                      </div>
                      <PixiEffectsCanvas
                        rowsMeta={displayedFxRows}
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
                  </div>

                  {/* Subtle bottom drag handle to freely resize sub-track cabin */}
                  <HintTooltip content="上下拖拽调整附属轨道高度">
                    <div
                      role="separator"
                      aria-orientation="horizontal"
                      aria-label="拖拽调整附属轨道区高度"
                      onPointerDown={startCabinResize}
                      className="flex h-2.5 cursor-row-resize items-center justify-center border-t border-border/50 bg-muted/35 hover:bg-accent/60"
                    >
                      <span className="h-0.5 w-10 rounded-full bg-border" />
                    </div>
                  </HintTooltip>
                </>
              ) : (
                <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
                  <span>
                    {hasHiddenPinnedInFilter
                      ? '符合条件的轨道均已置顶到上方。'
                      : '当前筛选条件下没有对应的轨道记录。'}
                  </span>
                  {(hitOnly || selectedCharFilter != null) && (
                    <button
                      type="button"
                      onClick={() => {
                        setHitOnly(false)
                        setSelectedCharFilter(null)
                      }}
                      className="font-medium text-primary hover:underline"
                    >
                      重置筛选
                    </button>
                  )}
                </div>
              )}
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
            className="rounded-2xl border border-border bg-card px-4 py-2.5 text-xs shadow-[0_1px_2px_rgba(27,46,64,0.04)]"
          >
            {!latestHits || !selectedHitObj ? (
              <div className="flex min-h-[76px] items-center justify-center gap-2 text-muted-foreground">
                <span>点击上方命中刻线查看伤害公式，悬停可跨轴对齐。</span>
                <button
                  type="button"
                  onClick={() => inspectFrame(hitFrames[0].frame)}
                  className="cursor-pointer font-semibold text-primary hover:underline"
                >
                  首击 {clock(hitFrames[0].frame)} ›
                </button>
              </div>
            ) : (
              <HitBreakdownCard
                hit={selectedHitObj}
                hits={latestHits}
                selectedHit={selectedHit}
                frame={latestHits[0].frame}
                chars={chars}
                names={names}
                hasPrev={Boolean(prevHitFrame)}
                hasNext={Boolean(nextHitFrame)}
                onPrevHit={() => prevHitFrame && inspectFrame(prevHitFrame.frame)}
                onNextHit={() => nextHitFrame && inspectFrame(nextHitFrame.frame)}
                onSelectHit={h => {
                  setChosenHit(h)
                  inspectFrame(latestHits[0].frame)
                }}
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
                  <span>本轮样本 · 首次触发</span>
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
                    动态调整 · {recoveryRows.length} 次
                  </CollapsibleTrigger>
                  <CollapsibleContent className="mt-2 w-full space-y-2">
                    <div className="text-xs text-muted-foreground">
                      点击记录锁定决策帧。能量为该角色出招前的数值，在途按前台接球预估，尚未到账。
                      {recoveryRows.some((r: any) => r.kind === 'favonius') && '队友缺能也可能触发西风补 A。'}
                    </div>
                    <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-border bg-card p-1.5 thin-scrollbar">
                      {recoveryRows.map(({ frame, kind, index, energy, max, incoming }: any, idx: number) => {
                        const now =
                          energy < max && Number(energy.toFixed(2)) >= max
                            ? '<' + max
                            : Number(energy.toFixed(2))
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => jumpWithFilter(available ? 'energy' : 'all', frame)}
                            className="grid w-full cursor-pointer grid-cols-[90px_1fr] items-center gap-x-3 gap-y-0.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors odd:bg-muted/65 hover:bg-accent sm:grid-cols-[123px_1.3fr_1fr]"
                          >
                            <span className="font-medium text-primary">
                              {clock(frame)} <small className="font-normal text-muted-foreground">{frame} 帧</small>
                            </span>
                            <span className="flex flex-wrap gap-x-2">
                              <b className={cn(chars[index].element, 'min-w-[78px] text-[var(--tone)]')}>
                                {compactName(chars[index].name)}
                              </b>
                              <span className="text-foreground">{decisionsLabel[kind]}</span>
                            </span>
                            <span className="col-span-2 flex gap-3 text-muted-foreground sm:col-span-1">
                              {max > 0 ? (
                                <>
                                  <span>能量 {now} / {max}</span>
                                  <span>在途 {Number(incoming.toFixed(2))}</span>
                                </>
                              ) : (
                                '不使用元素能量'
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
                  能量与爆发 {onOpenLedgerTab ? '→' : '↓'}
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    if (onOpenLedgerTab) onOpenLedgerTab('aura')
                    else auraSectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
                  }}
                >
                  元素底与反应 {onOpenLedgerTab ? '→' : '↓'}
                </Button>
              </div>
            )}
          </div>
        )}

        {/* 2-Column Live Panel Diagnostics (Unified Semantic Theme Tokens) */}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {/* Left Card: 4-Column Live Stats & Burst Panel */}
          <aside className="min-w-0 space-y-2.5 rounded-2xl border border-border bg-card p-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-[15px] font-semibold text-foreground">实时面板</strong>
              <b className="tabular-nums text-primary">{clock(f)} · {f} 帧</b>
              <span className="ml-auto text-muted-foreground">
                {chars[activeIndex]?.name ?? ''}　
                {currentAction
                  ? `${clock(currentAction.frame)}　${actionTitle(currentAction, chars)}`
                  : '开场'}
              </span>
            </div>

            {available ? (
              <div className="space-y-0.5">
                <div className="grid grid-cols-[6.8em_repeat(4,minmax(0,1fr))] items-center rounded-md bg-muted px-1.5 py-1 text-center font-semibold">
                  <span className="text-left font-medium text-muted-foreground">角色</span>
                  {chars.map((c, i) => (
                    <span
                      key={c.id}
                      className={cn(
                        c.element,
                        'truncate rounded px-1 py-0.5 leading-tight transition-shadow',
                        i === activeIndex
                          ? 'bg-[var(--tone)] text-white dark:bg-[var(--tone)]/25 dark:text-[var(--tone)] dark:ring-1 dark:ring-[var(--tone)]/60'
                          : 'text-[var(--tone)]',
                        highlightedOwnerIndex === i && 'ring-2 ring-primary ring-offset-1 ring-offset-card'
                      )}
                    >
                      {compactName(c.name)}
                    </span>
                  ))}
                </div>

                {liveStatMeta.main.map(([label, k, rate, group], idx) => (
                  <LiveStatRow
                    key={idx}
                    label={label}
                    k={k}
                    rate={rate}
                    group={group}
                    chars={chars}
                    initialPlayers={initialPlayers}
                    currentPlayers={currentPlayers}
                  />
                ))}

                {/* Live Burst status */}
                {sample.energy && (
                  <div className="border-t border-border/70 pt-0.5">
                    {['Q 资源', 'Q 冷却', 'Q 状态'].map((rowLabel, rowKind) => (
                      <div
                        key={rowLabel}
                        className="grid min-h-6 grid-cols-[6.8em_repeat(4,minmax(0,1fr))] items-center border-b border-border/50 px-1.5 text-right"
                      >
                        <span className="text-left text-muted-foreground">{rowLabel}</span>
                        {chars.map((c, i) => {
                          const q = atFrame(trace.bursts[i], f)
                          const inCast = sample.energy.players[i].pending.some(
                            ([a, b]: [number, number]) => f >= a && f < b
                          )
                          const small = qIndependent(q.mode)
                          const seal = seals.find(
                            (e: any) => e.recipient === i && e.start <= f && f < e.end
                          )
                          if (rowKind === 0) {
                            return (
                              <span
                                key={c.id}
                                title={`${qResource(c.id)} ${Number(q.value.toFixed(2))} / ${q.max}，${qLabels[q.mode]} 需要 ${q.need}`}
                                className="whitespace-nowrap pl-1 font-medium"
                              >
                                <span>{qCurrent(q)}/{q.max}</span>
                                <div className="mt-0.5 h-[3px] w-full overflow-hidden rounded-full bg-muted">
                                  <div
                                    className={cn(
                                      'h-full rounded-full transition-[width]',
                                      q.value >= q.need
                                        ? 'bg-emerald-600 dark:bg-emerald-400'
                                        : 'bg-muted-foreground/50'
                                    )}
                                    style={{ width: `${Math.min(100, Math.max(0, (q.value / (q.max || 1)) * 100))}%` }}
                                  />
                                </div>
                              </span>
                            )
                          }
                          if (rowKind === 1) {
                            return (
                              <span
                                key={c.id}
                                title={`普通 Q 冷却。${small ? '当前特殊 Q 独立结算。' : ''}${q.until > f ? `按当前冷却将于 ${clock(q.until)} 结束。` : ''}`}
                                className="whitespace-nowrap font-medium"
                              >
                                {inCast ? '待起算' : q.until > f ? clock(q.until - f) : '0s'}
                              </span>
                            )
                          }
                          let statusText = inCast
                            ? '施放中'
                            : q.ready
                              ? q.mode === 'flash'
                                ? '强化就绪'
                                : small
                                  ? '小Q就绪'
                                  : '就绪'
                              : q.charges < 1 && !small
                                ? '冷却中'
                                : qShortfall(q) || '未就绪'
                          let statusCls =
                            !inCast && q.ready
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : !inCast && q.value < q.need
                                ? 'text-amber-700 dark:text-amber-400'
                                : ''
                          if (seal) {
                            const meter = atFrame(trace.seal ?? [], f)
                            statusText = meter ? `封存 ${meter.progress}/${meter.total}` : '封存中'
                            statusCls = 'text-amber-700 dark:text-amber-400'
                          }
                          return (
                            <span key={c.id} className={cn('whitespace-nowrap font-medium', statusCls)}>
                              {statusText}
                            </span>
                          )
                        })}
                      </div>
                    ))}
                  </div>
                )}

                <Collapsible open={moreStatsOpen} onOpenChange={setMoreStatsOpen} className="pt-1.5">
                  <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline">
                    <ChevronDown
                      className={cn('size-3.5 transition-transform', moreStatsOpen && 'rotate-180')}
                    />
                    全部元素伤害、生命上限与防御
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
                        initialPlayers={initialPlayers}
                        currentPlayers={currentPlayers}
                      />
                    ))}
                  </CollapsibleContent>
                </Collapsible>

                <div
                  className="pt-1 text-[11px] leading-relaxed text-muted-foreground"
                  title="绿色、橙色表示较开场提高、降低。星、月反应增伤单列，不含精通、独立倍率与特定招式加成。— 表示本轮未涉及或缺少记录。"
                >
                  <i className="not-italic font-semibold text-emerald-700 dark:text-emerald-400">绿升</i> /{' '}
                  <em className="not-italic font-semibold text-amber-700 dark:text-amber-400">橙降</em>（较开场）· — 表示未涉及
                </div>
              </div>
            ) : (
              <div className="rounded-lg bg-amber-500/12 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                {trace.warning ?? '本次回放缺少完整面板。'}
              </div>
            )}
          </aside>

          {/* Right Card: Enemy Status + Current Frame Active Effects Breakdown */}
          <section className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4 text-xs">
            {available && (
              <div className="space-y-1.5 rounded-lg bg-muted/75 px-3 py-2.5 text-muted-foreground">
                {Object.entries<any>(trace.enemies).map(([id, row]) => {
                  const cur = atFrame(row, f)
                  const base = row[0].data
                  const changed = resistanceKeys.flatMap((e, i) => {
                    const label = i === 0 ? '防御修正' : elementNames[e] + '抗'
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
                    .map((e, i) => (i === 0 ? '防御修正' : elementNames[e] + '抗') + ' ' + pct(cur[i]))
                    .join('　')
                  const bottom = trace.auras?.[id]
                    ? auraText(atFrame(trace.auras[id], f))
                    : '未记录'
                  return (
                    <div key={id} title={full} className="space-y-1.5 text-[11.5px]">
                      <div className="flex min-h-6 items-center gap-2">
                        <span className="shrink-0 font-medium text-foreground">目标 {id}</span>
                        <span
                          title={`元素底 ${bottom}`}
                          className="min-w-0 truncate rounded bg-accent px-1.5 py-0.5 font-semibold tabular-nums text-accent-foreground"
                        >
                          元素底 {bottom}
                        </span>
                      </div>
                      <div className="flex min-h-6 flex-nowrap items-center gap-1.5 overflow-x-auto thin-scrollbar">
                        {changed.length ? (
                          changed.map(ch => (
                            <span
                              key={ch.label}
                              title={ch.tip}
                              className="shrink-0 whitespace-nowrap rounded border border-border bg-card px-1.5 py-0.5 font-semibold tabular-nums text-primary"
                            >
                              {ch.label} {ch.value}
                            </span>
                          ))
                        ) : (
                          <span className="shrink-0 text-muted-foreground">抗性与防御无变化</span>
                        )}
                      </div>
                    </div>
                  )
                })}
                {resistanceNotes(trace, f, latestHits) && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-400">
                    {resistanceNotes(trace, f, latestHits)}
                  </div>
                )}
              </div>
            )}

            {/* Current Frame Active Effects */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="text-[14px] font-semibold text-foreground">当前帧生效效果</strong>
                <span className="text-xs tabular-nums text-muted-foreground">
                  · {groupedActiveEffects.length}
                </span>
                {groupedActiveEffects.length > 0 && (
                  <span className="ml-auto flex flex-wrap items-center gap-1">
                    {Object.entries(
                      groupedActiveEffects.reduce<Record<string, number>>((acc, list) => {
                        const k = list[0].kind
                        acc[k] = (acc[k] ?? 0) + 1
                        return acc
                      }, {})
                    ).map(([k, count]) => (
                      <i
                        key={k}
                        className={cn(
                          `fx-${k}`,
                          'rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold not-italic tabular-nums text-foreground/85'
                        )}
                      >
                        {typesMap[k] ?? (k === 'energy' ? '能量' : '附着')} {count}
                      </i>
                    ))}
                  </span>
                )}
              </div>

              {groupedActiveEffects.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-muted-foreground">
                  此帧没有记录到额外效果。
                </div>
              ) : (
                <>
                  {activeDynamicEffects.length > 0 && (
                    <div className="space-y-1.5">
                      {!isLedgerLens && activeAlwaysEffects.length > 0 && (
                        <div className="text-[11px] font-medium text-muted-foreground">
                          当前活跃波动项 ({activeDynamicEffects.length})
                        </div>
                      )}
                      <div className="max-h-72 space-y-1.5 overflow-y-auto pr-0.5 thin-scrollbar">
                        {activeDynamicEffects.map((list, i) => {
                          const e = list[0]
                          const rowKey = [e.kind, e.source, e.label].join('/')
                          const tone =
                            e.kind === 'aura' && elementSlot[e.key]
                              ? e.key
                              : e.source != null
                                ? chars[e.source]?.element ?? 'team'
                                : 'team'
                          const tintKey = fxElementTint[tone] ? tone : 'team'
                          const isActive = hoveredRowKey === rowKey || focusedRowKey === rowKey
                          const isHitMatch = !isLedgerLens && matchedHitMap.has(rowKey)
                          const effectNames = new Set(
                            list
                              .map((item: any) => {
                                const by = item.source == null ? '' : chars[item.source]?.name
                                const dst =
                                  item.recipient != null && item.recipient !== item.source
                                    ? chars[item.recipient]?.name
                                    : ''
                                return [by, dst, item.target != null ? '目标 ' + item.target : '']
                                  .filter(Boolean)
                                  .join(' → ')
                              })
                              .filter(Boolean)
                          )
                          const who =
                            e.target == null &&
                            list.length >= 4 &&
                            new Set(list.map((x: any) => x.recipient)).size === 4
                              ? (e.source != null ? chars[e.source].name + ' → ' : '') + '全队'
                              : [...effectNames].join('、')
                          const timeStr =
                            e.end - e.start === 1 ? '瞬时' : `${clock(e.start)} – ${clock(e.end)}`
                          return (
                            <button
                              key={i}
                              type="button"
                              onMouseEnter={() => setHoveredRowKey(rowKey)}
                              onMouseLeave={() => setHoveredRowKey(null)}
                              onClick={() =>
                                setFocusedRowKey(prev => (prev === rowKey ? null : rowKey))
                              }
                              className={cn(
                                'flex w-full cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-left leading-snug transition-colors',
                                isActive
                                  ? 'border-primary bg-accent/70'
                                  : isHitMatch
                                    ? 'border-amber-500/45 bg-amber-500/[0.06] hover:border-primary/50'
                                    : 'border-border bg-background/60 hover:border-primary/50'
                              )}
                            >
                              <span
                                className={cn(
                                  'mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded text-[11px] font-semibold',
                                  fxElementTint[tintKey]
                                )}
                              >
                                {kindBadges[e.kind] ?? '效'}
                              </span>
                              <div className="min-w-0 flex-1 break-words">
                                <div className="font-medium text-foreground">
                                  {e.label}
                                  {isHitMatch && (
                                    <span className="ml-1.5 rounded bg-amber-500/18 px-1 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                      本击生效
                                    </span>
                                  )}
                                  {e.detail && (
                                    <span className="ml-1.5 font-normal text-muted-foreground">
                                      {formatEffectDetail(e, sample.energy?.events)}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] tabular-nums text-muted-foreground">
                                  {who && <span>{who}</span>}
                                  <span>{timeStr}</span>
                                </div>
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {activeAlwaysEffects.length > 0 && (
                    <div className="space-y-1.5 border-t border-border/70 pt-2.5">
                      <div className="text-[11px] font-medium text-muted-foreground">
                        常驻加成摘要 ({activeAlwaysEffects.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {activeAlwaysEffects.map((list, i) => {
                          const e = list[0]
                          const rowKey = [e.kind, e.source, e.label].join('/')
                          const tone =
                            e.source != null ? chars[e.source]?.element ?? 'team' : 'team'
                          const tintKey = fxElementTint[tone] ? tone : 'team'
                          const isActive = hoveredRowKey === rowKey || focusedRowKey === rowKey
                          const scope = scopeByRowKey.get(rowKey) ?? ''
                          return (
                            <HintTooltip
                              key={i}
                              contentClassName="max-w-[280px] space-y-0.5"
                              content={
                                <>
                                  <div className="font-semibold text-white">{e.label}</div>
                                  {renderScopeDetail(
                                    scope,
                                    formatEffectDetail(e, sample.energy?.events)
                                  )}
                                </>
                              }
                            >
                              <button
                                type="button"
                                onMouseEnter={() => setHoveredRowKey(rowKey)}
                                onMouseLeave={() => setHoveredRowKey(null)}
                                onClick={() =>
                                  setFocusedRowKey(prev => (prev === rowKey ? null : rowKey))
                                }
                                className={cn(
                                  'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px] transition-colors',
                                  fxElementTint[tintKey],
                                  isActive
                                    ? 'border-primary font-semibold ring-1 ring-primary/40'
                                    : 'border-transparent hover:border-primary/40'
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

        <div className="text-xs leading-relaxed text-muted-foreground">
          面板取单轮样本每帧结束时的数值，每秒 60 帧。悬停或锁定下方轨道可在主轴背景投射生效区间；点击「完整公式」核对命中时的快照、增益和实际伤害。
        </div>

        {available && embedLedgers && (
          <>
            <div ref={energySectionRef}>
              <EnergyPanelView
                sample={sample}
                chars={chars}
                onJump={frame => jumpWithFilter('energy', frame)}
              />
            </div>

            <div ref={auraSectionRef} className="mt-5 space-y-3 border-t border-border pt-5">
              <h3 className="text-base font-semibold">元素底与反应</h3>
              <AuraLogView
                hits={sample.hits}
                chars={chars}
                totalFrames={total}
                onJump={frame => jumpWithFilter('aura', frame)}
                actions={actions}
              />
            </div>
          </>
        )}

        {/* Action Sequence Breakdown */}
        <div className="space-y-2 pt-2">
          <h3 className="text-[15px] font-semibold">动作明细</h3>
          <div className="divide-y divide-border/60">
            {pageGroups.map((g, gi) => {
              const c = chars[g.index]
              const moves = collapseActions(
                g.actions.filter((x: any) => x.frame >= winStartInt && x.frame < winEndInt)
              )
              return (
                <div
                  key={gi}
                  className={cn(
                    c.element,
                    'grid grid-cols-[56px_72px_1fr] items-center gap-y-1 py-2 text-[13px] sm:grid-cols-[78px_100px_1fr]'
                  )}
                >
                  <time className="text-muted-foreground">
                    {g.start < start ? '延续' : clock(g.start)}
                  </time>
                  <strong className="text-[var(--tone)]">{c.name}</strong>
                  <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                    {moves.length
                      ? moves.map((a: any, mi: number) => {
                          const label =
                            actionTitle(a, chars) +
                            (a.frames.length > 1 ? ' ×' + a.frames.length : '')
                          return (
                            <React.Fragment key={mi}>
                              {mi > 0 && <span>›</span>}
                              <button
                                type="button"
                                title={a.frames.map(clock).join('、')}
                                onClick={() => {
                                  const moveId = `${gi}-${mi}`
                                  const idx = (moveCounters[moveId] ?? 0) % a.frames.length
                                  setMoveCounters(m => ({ ...m, [moveId]: idx + 1 }))
                                  setMoveNotice(n => ({
                                    ...n,
                                    [gi]: `${label}　${a.frames
                                      .map((v: number, k: number) =>
                                        k === idx ? '[' + clock(v) + ']' : clock(v)
                                      )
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
                                      : 'bg-muted text-foreground/85 hover:bg-accent'
                                )}
                              >
                                {label}
                              </button>
                            </React.Fragment>
                          )
                        })
                      : '等待下一动作'}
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

function LiveStatRow({ label, k, rate, group, chars, initialPlayers, currentPlayers }: any) {
  const getVal = (p: any, i: number) =>
    group
      ? p.reactions?.[k]
      : k === 'own'
        ? p.stats[elementSlot[chars[i].element]]
        : typeof k === 'number'
          ? p.stats[k]
          : p[k]
  const formatVal = (v: number) => (rate ? pct(v) : k === 'energy' ? dec(v).toString() : fmt(v))

  const title = group === 'stellar' ? '星反应增伤' : '月反应增伤'
  const category = k && group && k !== 'stellar-conduct-coefficient'
  return (
    <div
      className={cn(
        'grid min-h-6 grid-cols-[6.8em_repeat(4,minmax(0,1fr))] items-center border-b border-border/50 px-1.5 text-right',
        group && 'bg-accent/35'
      )}
    >
      <span
        className={cn(
          'text-left leading-tight',
          group ? 'py-1 text-primary' : 'text-muted-foreground'
        )}
      >
        {category && <small className="block text-[10px] font-semibold">{title}</small>}
        {label}
      </span>
      {chars.map((c: any, i: number) => {
        const cur = currentPlayers[i]
        const baseP = initialPlayers[i]
        if (!cur || !baseP) return <b key={c.id}>—</b>
        const v = getVal(cur, i)
        const base = getVal(baseP, i)
        if (!Number.isFinite(v)) {
          return (
            <b key={c.id} title="本轮未涉及或缺少记录" className="font-medium">
              —
            </b>
          )
        }
        if (k === 'stellar-conduct-coefficient') {
          const stacks = cur.reactions.stacks
          return (
            <b key={c.id} title={`${c.name} · 星超导独立倍率，不与增伤相加`} className="font-medium">
              {(stacks == null ? '' : stacks + '层 ') + '×' + Number(v.toFixed(2))}
            </b>
          )
        }
        const delta = v - base
        const displayed = formatVal(v)
        const changed = Number.isFinite(base) && displayed !== formatVal(base)
        const cls = changed
          ? delta > 0
            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
            : 'font-semibold text-amber-700 dark:text-amber-400'
          : 'font-medium'
        const tip =
          `${c.name} · ${label} ${displayed}` +
          (Number.isFinite(base) ? `，开场 ${formatVal(base)}` : '') +
          (changed ? `，变化 ${delta > 0 ? '+' : '−'}${formatVal(Math.abs(delta))}` : '')
        return (
          <b key={c.id} title={tip} className={cn('whitespace-nowrap', cls)}>
            {k === 'own' ? `${elementNames[c.element]} ${displayed}` : displayed}
          </b>
        )
      })}
    </div>
  )
}
