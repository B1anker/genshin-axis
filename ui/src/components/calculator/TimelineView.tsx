import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronLeft, ChevronRight, Crosshair, Minus, MousePointer, Plus, Sparkle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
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
  MIN_SPAN_FRAMES,
  PixiEffectsCanvas,
  PixiRotationCanvas,
  computeDamageStack,
  tickStepSeconds,
} from './PixiTimeline'
import { EnergyPanelView } from './EnergyPanels'
import { AuraLogView } from './AuraLogView'
import { auraText } from '@public/aura-log.ts'
import { hitKind, hitLabel, hitSourceLabel, hitSourceName, reactionRows } from '@public/bonuses.ts'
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
const clock = f => (f / 60).toFixed(2) + 's'
const pct = v => (v * 100).toFixed(1) + '%'
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const isVisible = (e, start, end) => e.start < end && e.end > start
const defaultWindow = 20 * 60
const secondsText = frame => Number((frame / 60).toFixed(2))

// Open the first window on a substantial reaction, ignoring low-damage setup hits.
function openingHit(hits) {
  const first = hits.filter(h => h.frame < defaultWindow && h.damage > 0)
  const peak = first.reduce((max, h) => Math.max(max, h.damage), 0)
  return first.find(h => h.reaction && h.damage >= peak / 3) ?? first[0]
}

function TimelineZoom({ start, end, span, minSpan, total, steps, onZoom }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    setHost(document.getElementById('timeline-zoom'))
  }, [])
  const nextWider = steps.find(s => s > span + 1) ?? total
  const nextNarrower = [...steps].reverse().find(s => s < span - 1) ?? minSpan
  const controls = (
    <div className="rotation-zoom">
      <button type="button" aria-label="缩小时间轴" disabled={span >= total - 0.5} onClick={() => onZoom(nextWider)}>
        <Minus />
      </button>
      <span>{secondsText(start)} – {secondsText(end)} s</span>
      <button type="button" aria-label="放大时间轴" disabled={span <= minSpan + 0.5} onClick={() => onZoom(nextNarrower)}>
        <Plus />
      </button>
    </div>
  )
  return host ? createPortal(controls, host) : controls
}

const qLabels = {
  normal: '普通 Q',
  spirit: '战意 Q',
  subtlety: '伤害 Q',
  flash: '强化 Q',
  symphony: '特殊 Q',
  apex: '特殊 Q',
}
const qIndependent = mode => mode === 'symphony' || mode === 'apex'
const qResource = id => (id === 'mavuika' ? '战意' : id === 'skirk' ? '蛇之狡谋' : '元素能量')
const qShortfall = q => (q.value < q.need ? '缺 ' + Math.ceil((q.need - q.value) * 100) / 100 : '')

function qCurrent(v) {
  const rounded = dec(v.value)
  return v.value < v.need && rounded >= v.need ? '<' + v.need : rounded
}

function auraTracks(sample, chars, total) {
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
  const [f, setF] = useState(firstHit?.frame ?? 0)
  const [span, setSpan] = useState(() => Math.min(defaultWindow, total))
  const [viewStart, setViewStart] = useState(0)
  const [hoverFollow, setHoverFollow] = useState(false)
  const [jumpInput, setJumpInput] = useState('')
  const [filter, setFilter] = useState(
    available && chars.some(c => c.id === 'mavuika') ? 'aura' : 'all'
  )
  const [chosenHit, setChosenHit] = useState(firstHit)
  const [focusedRowKey, setFocusedRowKey] = useState<string | null>(null)
  const [hoveredRowKey, setHoveredRowKey] = useState<string | null>(null)
  const [hideAlways, setHideAlways] = useState(true)
  const [alwaysExpanded, setAlwaysExpanded] = useState(false)
  const [fxTrackWidth, setFxTrackWidth] = useState(760)
  const [frameDialogOpen, setFrameDialogOpen] = useState(false)
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [moreStatsOpen, setMoreStatsOpen] = useState(false)
  const [moveNotice, setMoveNotice] = useState({})
  const [moveCounters, setMoveCounters] = useState({})
  const [trackMetrics, setTrackMetrics] = useState<{
    rulerH: number
    laneH: number
    trackW: number
    rowBottoms: number[]
    totalH: number
  }>({ rulerH: 68, laneH: 72, trackW: 760, rowBottoms: [], totalH: 0 })

  const lanesRef = useRef<HTMLDivElement | null>(null)
  const rulerRowRef = useRef<HTMLDivElement | null>(null)
  const memberRowRefs = useRef<(HTMLDivElement | null)[]>([])
  const sharedRowRef = useRef<HTMLDivElement | null>(null)
  const effectsRef = useRef<HTMLDivElement | null>(null)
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
    const skips = (sample.energy?.players ?? []).flatMap(p => p.skips ?? [])
    skips.sort((a, b) => a.frame - b.frame)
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
        .filter(e => Number.isInteger(e.frame) && e.frame >= 0 && e.frame < total && chars[e.index] && Object.hasOwn(decisionsLabel, e.kind))
        .sort((a, b) => a.frame - b.frame),
    [sample.recovery, total, chars]
  )

  useEffect(() => {
    setF(firstHit?.frame ?? 0)
    setViewStart(0)
    setSpan(Math.min(defaultWindow, total))
    setChosenHit(firstHit)
    setFilter(available && chars.some(c => c.id === 'mavuika') ? 'aura' : 'all')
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

  // Respond to external cross-tab jump requests (from Energy, Aura, Hits, or DPS chart)
  useEffect(() => {
    if (!jumpRequest) return
    const target = clamp(Math.round(jumpRequest.frame), 0, limit)
    if (jumpRequest.filter && (jumpRequest.filter === 'all' || available)) {
      setFilter(jumpRequest.filter)
    }
    setF(target)
    setHoverFollow(false)
    setViewStart(clamp(Math.round(target - effectiveSpan / 2), 0, maxStart))
    lanesRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [jumpRequest?.nonce])

  const pageGroups = useMemo(
    () => groups.filter(g => isVisible(g, start, end)),
    [groups, start, end]
  )
  const liveRows = useMemo(() => effectRows(effects, start, end), [effects, start, end])
  const activeTracks = useMemo(() => ledgers[filter] ?? effects, [ledgers, filter, effects])
  const rows = useMemo(
    () =>
      ledgers[filter]
        ? effectRows(activeTracks, start, end)
        : liveRows.filter(r => filter === 'all' || r.kind === filter),
    [ledgers, filter, activeTracks, start, end, liveRows]
  )
  const choices = useMemo(() => {
    const list = Object.entries({ all: '全部', ...typesMap }).filter(
      ([k]) => k === 'all' || k === filter || liveRows.some(r => r.kind === k)
    )
    if (available) list.push(['energy', '能量'], ['aura', '元素底'])
    return list
  }, [filter, liveRows, available])

  const pageHits = useMemo(
    () => hitFrames.filter(h => h.frame >= start && h.frame < end),
    [hitFrames, start, end]
  )
  const latestHits = useMemo(() => atFrame(hitFrames, f), [hitFrames, f])

  const selectedHit = Math.max(0, latestHits?.indexOf(chosenHit) ?? 0)

  const hasSharedHits = useMemo(
    () => hitFrames.some(e => e.data.some(h => h.shared)),
    [hitFrames]
  )
  const sharedLaneHeight = hasSharedHits ? 30 : 0
  const rotationRowCount = 1 + chars.length + (hasSharedHits ? 1 : 0)

  useLayoutEffect(() => {
    const container = lanesRef.current
    if (!container) return
    const measure = () => {
      const rulerEl = rulerRowRef.current
      if (!rulerEl) return
      const rulerRect = rulerEl.getBoundingClientRect()
      const top0 = rulerRect.top
      const rulerH = rulerRect.height || 68
      const firstMemberRect = memberRowRefs.current[0]?.getBoundingClientRect()
      const laneH = firstMemberRect?.height || 72
      const labelW = firstMemberRect?.width || rulerRect.width || 180
      const trackW = Math.max(200, container.clientWidth - labelW)
      const rowBottoms = [
        rulerRect.bottom - top0,
        ...chars.map((_, i) => {
          const el = memberRowRefs.current[i]
          return el ? el.getBoundingClientRect().bottom - top0 : rulerH + (i + 1) * laneH
        }),
      ]
      const sharedRect = hasSharedHits ? sharedRowRef.current?.getBoundingClientRect() : null
      const totalH = sharedRect
        ? sharedRect.bottom - top0
        : (rowBottoms.at(-1) ?? rulerH + chars.length * laneH)
      setTrackMetrics(prev => {
        const sameBottoms =
          prev.rowBottoms.length === rowBottoms.length &&
          prev.rowBottoms.every((v, i) => Math.abs(v - rowBottoms[i]) < 0.01)
        if (
          Math.abs(prev.rulerH - rulerH) < 0.01 &&
          Math.abs(prev.laneH - laneH) < 0.01 &&
          Math.abs(prev.trackW - trackW) < 0.01 &&
          Math.abs(prev.totalH - totalH) < 0.01 &&
          sameBottoms
        ) {
          return prev
        }
        return { rulerH, laneH, trackW, rowBottoms, totalH }
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(container)
    return () => ro.disconnect()
  }, [chars.length, hasSharedHits])

  const fixedDamageHeight = clamp(Math.round(trackMetrics.laneH * 0.88), 56, 72)
  const quantizedSpan = Math.max(1, Math.round(effectiveSpan / 8) * 8)
  const quantizedWidth = Math.max(200, Math.round(trackMetrics.trackW / 16) * 16)
  const damageStack = useMemo(
    () => computeDamageStack(hitFrames, quantizedSpan, quantizedWidth, fixedDamageHeight),
    [hitFrames, quantizedSpan, quantizedWidth, fixedDamageHeight]
  )

  const isLedgerFilter = filter === 'energy' || filter === 'aura'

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
      const cov = computeRowCoverage(r.spans, start, end)
      if (cov.isAlwaysOn) set.add([r.kind, r.source, r.label].join('/'))
    }
    return set
  }, [liveRows, start, end])

  const fxRowsMeta = useMemo(
    () =>
      rows.map(row => {
        const rowKey = [row.kind, row.source, row.label].join('/')
        const ownerName = row.source != null ? chars[row.source]?.name ?? '' : ''
        const owner =
          row.source == null || row.label.startsWith(ownerName + ' · ')
            ? ''
            : ownerName + ' · '
        const title = owner + row.label
        const repeated = rows.some(r => r !== row && r.label === row.label)
        const baseLabel = row.label.replace(/ · ([24])件套/, ' $1件')
        const strippedLabel =
          !repeated && ownerName && baseLabel.startsWith(ownerName + ' · ')
            ? baseLabel.slice(ownerName.length + 3)
            : (repeated ? owner : '') + baseLabel
        const tone =
          row.kind === 'aura' && elementSlot[row.key]
            ? row.key
            : row.source != null
              ? chars[row.source].element
              : ''
        const tintKey = tone && fxElementTint[tone] ? tone : 'team'
        const isLit = row.items.some(e => e.start <= f && f < e.end)
        const cov = computeRowCoverage(row.spans, start, end)
        const detail =
          row.items.find(e => e.detail)?.detail ?? row.detail ?? ''
        const isAlwaysOn = !isLedgerFilter && cov.isAlwaysOn
        return {
          row,
          rowKey,
          title,
          label: strippedLabel,
          detail,
          kind: row.kind,
          kindBadge: kindBadges[row.kind] ?? '效',
          tone,
          tintKey,
          isLit,
          spans: row.spans,
          cov,
          isAlwaysOn,
        }
      }),
    [rows, chars, f, start, end, isLedgerFilter]
  )

  const alwaysRows = useMemo(
    () => (isLedgerFilter ? [] : fxRowsMeta.filter(m => m.isAlwaysOn)),
    [fxRowsMeta, isLedgerFilter]
  )
  const dynamicRows = useMemo(
    () => (isLedgerFilter ? fxRowsMeta : fxRowsMeta.filter(m => !m.isAlwaysOn)),
    [fxRowsMeta, isLedgerFilter]
  )
  const shouldFoldAlways =
    !isLedgerFilter && hideAlways && alwaysRows.length > 0 && dynamicRows.length > 0
  const displayedFxRows = useMemo(
    () =>
      shouldFoldAlways
        ? alwaysExpanded
          ? [...dynamicRows, ...alwaysRows]
          : dynamicRows
        : fxRowsMeta,
    [shouldFoldAlways, alwaysExpanded, dynamicRows, alwaysRows, fxRowsMeta]
  )

  const fxRulerTicks = useMemo(() => {
    const { major } = tickStepSeconds(effectiveSpan, Math.max(240, fxTrackWidth))
    const firstIdx = Math.ceil((start / 60 - 1e-6) / major)
    const lastIdx = Math.floor((end / 60 + 1e-6) / major)
    const ticks: { sec: number; pct: number }[] = []
    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const sec = Number((idx * major).toFixed(2))
      const pctPos = ((sec * 60 - start) / effectiveSpan) * 100
      if (pctPos >= -0.5 && pctPos <= 100.5) {
        ticks.push({ sec, pct: pctPos })
      }
    }
    return ticks
  }, [start, end, effectiveSpan, fxTrackWidth])

  const highlightedOwnerIndex = useMemo(() => {
    const activeKey = hoveredRowKey || focusedRowKey
    if (!activeKey) return null
    const found = fxRowsMeta.find(m => m.rowKey === activeKey)
    return found?.row.source != null ? found.row.source : null
  }, [hoveredRowKey, focusedRowKey, fxRowsMeta])

  function inspectFrame(next, focusKey = null, centerView = false) {
    const clamped = clamp(Math.round(next), 0, limit)
    setF(clamped)
    setFocusedRowKey(focusKey)
    if (centerView || clamped < start || clamped >= end) {
      setViewStart(clamp(Math.round(clamped - effectiveSpan / 2), 0, maxStart))
    }
  }

  function jumpWithFilter(which, frame) {
    setFilter(which)
    setHoverFollow(false)
    inspectFrame(frame, null, true)
    lanesRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  function openFrameModal() {
    if (!latestHits) return
    setHoverFollow(false)
    inspectFrame(latestHits[0].frame)
    setFrameDialogOpen(true)
  }

  function handleJumpSubmit(e) {
    e.preventDefault()
    const raw = jumpInput.trim().toLowerCase()
    if (!raw) return
    let target = null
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

  const currentAction = useMemo(() => actions.findLast(a => a.frame <= f), [actions, f])
  const activeIndex = available ? atFrame(trace.active, f) : currentAction?.index
  const activeEffects = useMemo(
    () => activeTracks.filter(e => e.start <= f && f < e.end),
    [activeTracks, f]
  )

  const groupedActiveEffects = useMemo(() => {
    const grouped = new Map()
    const priority = e => (focusedRowKey && [e.kind, e.source, e.label].join('/') === focusedRowKey ? 1 : 0)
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
      isLedgerFilter
        ? groupedActiveEffects
        : groupedActiveEffects.filter(
            list => !alwaysRowKeySet.has([list[0].kind, list[0].source, list[0].label].join('/'))
          ),
    [groupedActiveEffects, isLedgerFilter, alwaysRowKeySet]
  )
  const activeAlwaysEffects = useMemo(
    () =>
      isLedgerFilter
        ? []
        : groupedActiveEffects.filter(list =>
            alwaysRowKeySet.has([list[0].kind, list[0].source, list[0].label].join('/'))
          ),
    [groupedActiveEffects, isLedgerFilter, alwaysRowKeySet]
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
    () => (available ? trace.players.map(s => s[0].data) : []),
    [available, trace]
  )
  const currentPlayers = useMemo(
    () => (available ? trace.players.map(s => atFrame(s, f)) : []),
    [available, trace, f]
  )

  const selectedHitObj = latestHits?.[selectedHit]

  const prevHitFrame = useMemo(() => hitFrames.findLast(h => h.frame < f), [hitFrames, f])
  const nextHitFrame = useMemo(() => hitFrames.find(h => h.frame > f), [hitFrames, f])

  const seals = useMemo(
    () => (sample.effects ?? []).filter(e => e.key === 'anastasya-sealed'),
    [sample.effects]
  )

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

  const hitElement = selectedHitObj?.element
  const stellar = selectedHitObj && hitKind(selectedHitObj) === 'stellar'
  const winStartInt = Math.max(0, Math.floor(start))
  const winEndInt = Math.ceil(end)

  return (
    <div className="rotation-view">
      <TimelineZoom
        start={start}
        end={end}
        span={effectiveSpan}
        minSpan={minSpan}
        total={total}
        steps={zoomSteps}
        onZoom={zoomTo}
      />
      <div
        ref={lanesRef}
        {...keyboardInteraction}
        aria-label="角色动作与增益时间轴"
        className="tl-lanes rotation-tracks rotation-grid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div ref={rulerRowRef} className="col-start-1 rotation-ruler-spacer">
          <b className="sr-only">角色动作</b>
        </div>

        {chars.map((c, i) => (
          <div
            key={c.id}
            ref={el => {
              memberRowRefs.current[i] = el
              if (memberRowRefs.current.length > chars.length) {
                memberRowRefs.current.length = chars.length
              }
            }}
            className={cn('col-start-1 rotation-member', c.element)}
          >
            <div className="rotation-member-label" title={c.name}>
              <Avatar char={c} className="rotation-face" />
              <div className="min-w-0">
                <strong className="block truncate">{compactName(c.name)}</strong>
                <span className="rotation-share">
                  <ElementIcon element={c.element} className="rotation-element" />
                  {shares[c.id] != null && `${shares[c.id].toFixed(1)}%`}
                </span>
              </div>
            </div>
          </div>
        ))}

        {hasSharedHits && (
          <div
            ref={sharedRowRef}
            className="col-start-1 flex items-center justify-end pr-3 text-xs font-medium text-muted-foreground shadow-[inset_0_-1px_0_var(--track-rule)]"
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
          rulerHeight={trackMetrics.rulerH}
          laneHeight={trackMetrics.laneH}
          rowBottoms={trackMetrics.rowBottoms}
          totalHeightOverride={trackMetrics.totalH}
          damageHeight={sharedLaneHeight}
          stackDepth={damageStack.depth}
          stackLevels={damageStack.levels}
          rowSpan={rotationRowCount}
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
            return data.map((h, hi) => (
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

      {hitFrames.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 pt-1.5 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <i className="inline-block h-2.5 w-1.5 rounded-[1px] bg-[#b8fcfe] ring-1 ring-[#5ec6d8]" />
            竖条 常规直伤（元素原色）
          </span>
          <span className="inline-flex items-center gap-1">
            <b className="text-[#7bdcf2]">✦</b>
            <b className="text-[#908dd3]">✦</b>
            <b className="text-[#6ee6ca]">✦</b>
            星反应（冰超导 / 雷超导 / 星扩散）
          </span>
          <span className="inline-flex items-center gap-1">
            <b className="text-[#b886f8]">◆</b>
            <b className="text-[#4de8a2]">◆</b>
            <b className="text-[#ffd768]">◆</b>
            月反应（月感电 / 月绽放 / 月结晶）
          </span>
          <span>● 剧变反应</span>
          <span className="inline-flex items-center gap-1">
            <i className="inline-block h-2.5 w-1.5 rounded-[1px] bg-[#b8fcfe] ring-1 ring-[#5ec6d8]" />
            实心 = 暴击
          </span>
          <span className="inline-flex items-center gap-1">
            <i className="inline-block h-2 w-1 rounded-[1px] bg-[#b8fcfe]/35 ring-1 ring-[#5ec6d8]/60" />
            半透小点 = 未暴击
          </span>
        </div>
      )}

      {hitFrames.length > 0 && (
        <div className="rotation-readout">
          <img src="/lab-star.webp" alt="" />
          <button
            type="button"
            aria-label="上一命中帧"
            disabled={!prevHitFrame}
            className="rotation-step"
            onClick={() => inspectFrame(prevHitFrame.frame)}
          >
            <ChevronLeft />
          </button>
          {selectedHitObj ? (
            <button
              type="button"
              title="查看本击完整计算"
              onClick={openFrameModal}
              className={cn('rotation-selected', hitElement, stellar && 'stellar')}
            >
              <time>{(selectedHitObj.frame / 60).toFixed(2)} s</time>
              <span>{selectedHitObj.shared ? '多人共算' : names[selectedHitObj.index]}</span>
              <span
                className="rotation-reaction"
                title={hitSourceLabel(selectedHitObj, chars[selectedHitObj.index])}
              >
                {stellar
                  ? <Sparkle aria-hidden="true" className="rotation-element" fill="currentColor" />
                  : <ElementIcon element={hitElement} className="rotation-element" />}
                {!selectedHitObj.shared && hitKind(selectedHitObj) === 'ordinary'
                  ? hitSourceName(selectedHitObj, chars[selectedHitObj.index]) +
                    (reactions[selectedHitObj.reaction] ? ' · ' + reactions[selectedHitObj.reaction] : '')
                  : hitLabel(selectedHitObj)}
              </span>
              <b>{fmt(selectedHitObj.damage)}</b>
            </button>
          ) : (
            <button type="button" onClick={() => inspectFrame(hitFrames[0].frame)}>
              首击 {clock(hitFrames[0].frame)}
            </button>
          )}
          <button
            type="button"
            aria-label="下一命中帧"
            disabled={!nextHitFrame}
            className="rotation-step"
            onClick={() => inspectFrame(nextHitFrame.frame)}
          >
            <ChevronRight />
          </button>
          <img src="/lab-star.webp" alt="" />
        </div>
      )}

      <div className="rotation-details space-y-4">
        {hitFrames.length > 0 && (
          <div
            id="hitFocus"
            onKeyDown={keyboardInteraction.onKeyDown}
            className="rounded-2xl border border-border/90 bg-card px-4 py-3 text-xs shadow-[0_1px_2px_rgba(27,46,64,0.04)]"
          >
            {!latestHits || !selectedHitObj ? (
              <div className="flex min-h-[100px] items-center justify-center gap-2 text-muted-foreground">
                <span>悬停命中刻线查看伤害公式，点击锁定。</span>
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
                onSelectHit={h => {
                  setChosenHit(h)
                  inspectFrame(latestHits[0].frame)
                }}
                onDetail={openFrameModal}
              />
            )}
          </div>
        )}

        {recoveryRows.length > 0 && (
          <Collapsible open={recoveryOpen} onOpenChange={setRecoveryOpen} className="pb-1">
            <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-primary hover:underline">
              <ChevronDown
                className={cn('size-4 transition-transform duration-150', recoveryOpen && 'rotate-180')}
              />
              本场动态调整 · {recoveryRows.length} 次
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-2">
              <div className="text-xs text-muted-foreground">
                点击记录锁定决策帧。能量为该角色出招前的数值，在途按前台接球预估，尚未到账。
                {recoveryRows.some(r => r.kind === 'favonius') && '队友缺能也可能触发西风补 A。'}
              </div>
              <div className="max-h-60 space-y-1 overflow-y-auto rounded-xl border border-border p-1.5 thin-scrollbar">
                {recoveryRows.map(({ frame, kind, index, energy, max, incoming }, idx) => {
                  const now = energy < max && Number(energy.toFixed(2)) >= max ? '<' + max : Number(energy.toFixed(2))
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => jumpWithFilter(available ? 'energy' : 'all', frame)}
                      className="grid w-full cursor-pointer grid-cols-[90px_1fr] sm:grid-cols-[123px_1.3fr_1fr] items-center gap-x-3 gap-y-0.5 rounded-lg px-2.5 py-1.5 text-left text-xs odd:bg-muted/70 hover:bg-[#e4f5f2] transition-colors"
                    >
                      <span className="font-medium text-primary">
                        {clock(frame)} <small className="font-normal text-muted-foreground">{frame} 帧</small>
                      </span>
                      <span className="flex flex-wrap gap-x-2">
                        <b className={cn(chars[index].element, 'text-[var(--tone)] min-w-[78px]')}>
                          {compactName(chars[index].name)}
                        </b>
                        <span>{decisionsLabel[kind]}</span>
                      </span>
                      <span className="col-span-2 sm:col-span-1 flex gap-3 text-muted-foreground">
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

        {/* Block 1: Unified Frame & Viewport Control Bar */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2 text-xs">
            <div className="w-26 shrink-0">
              <Select
                value={matchedZoomStep != null ? String(matchedZoomStep) : '__custom__'}
                onValueChange={v => {
                  if (v !== '__custom__') zoomTo(Number(v))
                }}
              >
                <SelectTrigger size="sm" aria-label="时间轴缩放" className="h-8 text-xs">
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
            <Button
              variant={hoverFollow ? 'secondary' : 'outline'}
              size="xs"
              aria-pressed={hoverFollow}
              title="开启后鼠标移动自动跟随帧；关闭时左右拖动平移时间轴、点击定位帧"
              onClick={() => setHoverFollow(v => !v)}
              className="h-8 text-xs"
            >
              <MousePointer className="size-3.5" />
              {hoverFollow ? '悬停跟随：开' : '点击定位 / 拖动平移'}
            </Button>
            {peakHit && (
              <Button
                variant="ghost"
                size="xs"
                title={`跳至本场最高单次伤害 (${fmt(peakHit.damage)})`}
                onClick={() => jumpWithFilter('all', peakHit.frame)}
                className="h-8 text-xs text-primary"
              >
                <Crosshair className="size-3.5" />
                最高伤 {clock(peakHit.frame)}
              </Button>
            )}
            {firstSkippedQ && (
              <Button
                variant="ghost"
                size="xs"
                title={`跳至首次 Q 未就绪 (${chars[firstSkippedQ.index]?.name})`}
                onClick={() => jumpWithFilter(available ? 'energy' : 'all', firstSkippedQ.frame)}
                className="h-8 text-xs text-[#a65618]"
              >
                首次漏Q {clock(firstSkippedQ.frame)}
              </Button>
            )}
            <div className="ml-auto flex items-center gap-1 whitespace-nowrap">
              <Button
                variant="outline"
                size="icon-xs"
                aria-label="向左平移视口"
                title="向左平移半屏"
                disabled={start === 0}
                onClick={() => pan(-1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <b className="min-w-20 text-center text-xs font-semibold tabular-nums">
                {Number((start / 60).toFixed(1))} – {Number((end / 60).toFixed(1))} s
              </b>
              <Button
                variant="outline"
                size="icon-xs"
                aria-label="向右平移视口"
                title="向右平移半屏"
                disabled={end >= total}
                onClick={() => pan(1)}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>

            <div className="flex w-full flex-wrap items-center gap-2 border-t border-border/70 pt-2">
              <span className="shrink-0 font-semibold tabular-nums text-primary">
                {clock(f)} · {f} 帧
              </span>
              <Button
                variant="outline"
                size="icon-xs"
                aria-label="上一帧"
                disabled={f === 0}
                onClick={() => inspectFrame(f - 1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Slider
                aria-label="选中帧"
                min={0}
                max={limit}
                step={1}
                value={[f]}
                onValueChange={([val]) => inspectFrame(val)}
                className="min-w-[120px] flex-1"
              />
              <Button
                variant="outline"
                size="icon-xs"
                aria-label="下一帧"
                disabled={f === limit}
                onClick={() => inspectFrame(f + 1)}
              >
                <ChevronRight className="size-4" />
              </Button>
              <form onSubmit={handleJumpSubmit} className="flex items-center gap-1">
                <Input
                  value={jumpInput}
                  onChange={e => setJumpInput(e.target.value)}
                  placeholder="跳至秒/F帧"
                  aria-label="跳转至指定秒数或帧号"
                  className="h-7 w-22 px-2 text-xs"
                />
                <Button type="submit" variant="outline" size="xs" className="h-7 px-2">
                  跳转
                </Button>
              </form>
              {latestHits && (
                <button
                  type="button"
                  onClick={openFrameModal}
                  className="cursor-pointer whitespace-nowrap font-medium text-primary hover:underline"
                >
                  {latestHits[0].frame === f ? '本帧' : '上次 ' + clock(latestHits[0].frame)} ·{' '}
                  {latestHits.length} 次命中 ›
                </button>
              )}
            </div>
          </div>

          {summary.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span>本轮样本 · 点击定位首次触发</span>
              {summary.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => jumpWithFilter('all', r.frame)}
                  className="cursor-pointer rounded-md bg-[#eef7f5] px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-[#d9efeb] hover:underline"
                >
                  {r.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Block 2: Full-Width Effects Timeline Card */}
        <div
          ref={effectsRef}
          {...keyboardInteraction}
          aria-label="增益效果时间轴"
          className="rounded-2xl border border-border bg-[#f5f8f9] p-3.5 text-xs space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {/* Effect Filter Tabs + Hide Always-On Toggle */}
          <div className="fx-tabs flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {choices.map(([k, label]) => {
                const count = tabCounts[k]
                const active = filter === k
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(k)}
                    className={cn(
                      'cursor-pointer rounded-md px-2.5 py-1 text-xs transition-colors',
                      active
                        ? 'bg-[#d9efeb] font-semibold text-[#076960]'
                        : 'text-muted-foreground hover:bg-white/70 hover:text-foreground'
                    )}
                  >
                    {label}
                    {count != null && count > 0 && (
                      <span className="ml-1 tabular-nums opacity-75">{count}</span>
                    )}
                  </button>
                )
              })}
            </div>
            {!isLedgerFilter && alwaysRows.length > 0 && (
              <button
                type="button"
                aria-pressed={hideAlways}
                onClick={() => setHideAlways(v => !v)}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                  hideAlways
                    ? 'border-primary/40 bg-[#d9efeb] text-[#076960]'
                    : 'border-border bg-white text-muted-foreground hover:text-foreground'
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
            )}
          </div>

          {/* Expandable Single-Row Always-On Capsule Bar */}
          {shouldFoldAlways && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/80 bg-white/80 px-2.5 py-1.5">
              <button
                type="button"
                aria-expanded={alwaysExpanded}
                onClick={() => setAlwaysExpanded(v => !v)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-xs font-semibold text-foreground hover:text-primary"
              >
                <ChevronDown
                  className={cn('size-3.5 text-muted-foreground transition-transform', !alwaysExpanded && '-rotate-90')}
                />
                <span>常驻生效 ({alwaysRows.length})</span>
              </button>
              <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 thin-scrollbar">
                {alwaysRows.map(meta => {
                  const isActive = hoveredRowKey === meta.rowKey || focusedRowKey === meta.rowKey
                  return (
                    <button
                      key={meta.rowKey}
                      type="button"
                      title={meta.detail ? `${meta.title} · ${meta.detail}` : meta.title}
                      onMouseEnter={() => setHoveredRowKey(meta.rowKey)}
                      onMouseLeave={() => setHoveredRowKey(null)}
                      onClick={() =>
                        setFocusedRowKey(prev => (prev === meta.rowKey ? null : meta.rowKey))
                      }
                      className={cn(
                        'inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11.5px] transition-colors',
                        isActive
                          ? 'border-primary bg-[#d9efeb] font-medium text-[#076960]'
                          : 'border-border bg-white text-foreground hover:border-primary/50'
                      )}
                    >
                      <span
                        className={cn(
                          'inline-flex size-4 items-center justify-center rounded text-[10px] font-semibold',
                          fxElementTint[meta.tintKey]
                        )}
                      >
                        {meta.kindBadge}
                      </span>
                      <span>{meta.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Aligned Seconds Ruler + Rows + PixiEffectsCanvas */}
          {displayedFxRows.length ? (
            <div className="space-y-0.5">
              <div className="grid grid-cols-[156px_minmax(0,1fr)] sm:grid-cols-[236px_minmax(0,1fr)] items-center border-b border-border/80 pb-1">
                <div className="flex items-center justify-between pr-2.5 text-[11px] text-muted-foreground">
                  <span>{isLedgerFilter ? '追踪轨道' : '效果轨道'}</span>
                  <span className="tabular-nums">{displayedFxRows.length} 行</span>
                </div>
                <div className="relative h-4 min-w-0">
                  {fxRulerTicks.map(tick => (
                    <span
                      key={tick.sec}
                      style={{ left: `${tick.pct.toFixed(2)}%` }}
                      className={cn(
                        'pointer-events-none absolute top-0 font-mono text-[11px] tabular-nums text-muted-foreground',
                        tick.pct <= 0.5
                          ? 'translate-x-0'
                          : tick.pct >= 99.5
                            ? '-translate-x-full'
                            : '-translate-x-1/2'
                      )}
                    >
                      {tick.sec}s
                    </span>
                  ))}
                  {f >= start && f <= end && (
                    <span
                      style={{ left: `${(((f - start) / effectiveSpan) * 100).toFixed(2)}%` }}
                      className="pointer-events-none absolute -top-0.5 -translate-x-1/2 rounded bg-[#b4751a] px-1 text-[10.5px] font-semibold tabular-nums leading-4 text-white shadow-sm"
                    >
                      {clock(f)}
                    </span>
                  )}
                </div>
              </div>

              <div className="max-h-[460px] overflow-y-auto overflow-x-hidden pr-0.5 thin-scrollbar">
                <div className="grid grid-cols-[156px_minmax(0,1fr)] sm:grid-cols-[236px_minmax(0,1fr)] items-start">
                  <div className="min-w-0">
                    {displayedFxRows.map((meta, ri) => {
                      const isActive =
                        hoveredRowKey === meta.rowKey || focusedRowKey === meta.rowKey
                      const uptimeText =
                        meta.cov.instantCount > 0 && meta.cov.uptimePct === 0
                          ? `触发 ${meta.cov.instantCount}`
                          : `${meta.cov.uptimePct}%`
                      const uptimeCls =
                        meta.cov.instantCount > 0 && meta.cov.uptimePct === 0
                          ? 'bg-muted text-muted-foreground'
                          : meta.cov.uptimePct < 70
                            ? 'bg-[#fff3dc] text-[#9d5316] font-semibold'
                            : meta.cov.hasGap
                              ? 'bg-[#e3f3f1] text-[#08736e]'
                              : 'text-muted-foreground'
                      return (
                        <div
                          key={`${meta.rowKey}-${ri}`}
                          style={{ height: `${FX_ROW_H}px` }}
                          onMouseEnter={() => setHoveredRowKey(meta.rowKey)}
                          onMouseLeave={() => setHoveredRowKey(null)}
                          className={cn(
                            'fx-row flex items-center rounded-l px-1 transition-colors',
                            `fx-${meta.kind}`,
                            meta.tone,
                            meta.isLit && 'lit',
                            ri % 2 === 1 && 'bg-foreground/[0.02]',
                            isActive && 'bg-primary/10'
                          )}
                        >
                          <button
                            type="button"
                            title={meta.detail ? `${meta.title}\n${meta.detail}` : meta.title}
                            onClick={() => inspectFrame(meta.row.start, meta.rowKey)}
                            className="fx-name flex w-full min-w-0 cursor-pointer items-center justify-between gap-1.5 pr-1.5 text-left text-[11.5px]"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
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
                                  'truncate',
                                  meta.isLit || isActive
                                    ? 'font-semibold text-foreground'
                                    : 'text-[#506274]'
                                )}
                              >
                                {meta.label}
                              </span>
                            </span>
                            {!isLedgerFilter && (
                              <span
                                className={cn(
                                  'hidden shrink-0 rounded px-1 py-0.5 text-[10.5px] tabular-nums leading-none sm:inline-block',
                                  uptimeCls
                                )}
                              >
                                {uptimeText}
                              </span>
                            )}
                          </button>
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
                    onHoverRowChange={setHoveredRowKey}
                    onWidthChange={setFxTrackWidth}
                    onViewportChange={updateViewport}
                    onInspectFrame={(frame, key) => inspectFrame(frame, key ?? null)}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="py-4 text-center text-xs text-muted-foreground">
              这段时间没有相应的效果记录。
            </div>
          )}

          {/* Footer hint + Ledger shortcuts */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2">
            <div className="text-[11.5px] leading-relaxed text-muted-foreground">
              {filter === 'energy'
                ? 'Q 色条表示资源与冷却就绪，微粒色条表示飞行时间。菱形/刻线标记施放、接球或直接回能。支持左右拖动与滚轮缩放。'
                : filter === 'aura'
                  ? '色条表示每个目标帧末的元素底，菱形/刻线标出触发反应的人和时刻。支持左右拖动与滚轮缩放。'
                  : '左右拖动平移，滚轮缩放，点击定位帧。快捷键：←/→ 逐帧、Shift+←/→ 步进 15 帧、[/] 上下命中帧。'}
            </div>
            {available && (
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="xs"
                  className="bg-[#edf6f5] text-[#11736c] hover:bg-[#ddf1ee]"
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
                  className="bg-[#edf6f5] text-[#11736c] hover:bg-[#ddf1ee]"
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
        </div>

        {/* Block 3: Full-Width 2-Column Live Panel Diagnostics */}
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {/* Left Card: Spacious 4-Column Live Stats & Burst Panel */}
          <aside className="min-w-0 rounded-2xl border border-border bg-white p-4 text-xs space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-[15px] font-semibold">实时面板</strong>
              <b className="tabular-nums text-primary">{clock(f)} · {f} 帧</b>
              <span className="ml-auto text-[#43566a]">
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
                        i === activeIndex ? 'bg-[var(--tone)] text-white' : 'text-[var(--tone)]',
                        highlightedOwnerIndex === i && 'ring-2 ring-primary ring-offset-1'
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
                  <div className="border-t border-[#edf1f3] pt-0.5">
                    {['Q 资源', 'Q 冷却', 'Q 状态'].map((rowLabel, rowKind) => (
                      <div
                        key={rowLabel}
                        className="grid min-h-6 grid-cols-[6.8em_repeat(4,minmax(0,1fr))] items-center border-b border-[#edf1f3] px-1.5 text-right"
                      >
                        <span className="text-left text-muted-foreground">{rowLabel}</span>
                        {chars.map((c, i) => {
                          const q = atFrame(trace.bursts[i], f)
                          const inCast = sample.energy.players[i].pending.some(
                            ([a, b]) => f >= a && f < b
                          )
                          const small = qIndependent(q.mode)
                          const seal = seals.find(
                            e => e.recipient === i && e.start <= f && f < e.end
                          )
                          if (rowKind === 0) {
                            return (
                              <span
                                key={c.id}
                                title={`${qResource(c.id)} ${Number(q.value.toFixed(2))} / ${q.max}，${qLabels[q.mode]} 需要 ${q.need}`}
                                className="whitespace-nowrap pl-1 font-medium"
                              >
                                <span>{qCurrent(q)}/{q.max}</span>
                                <div className="mt-0.5 h-[3px] w-full overflow-hidden rounded-full bg-[#e4eaee]">
                                  <div
                                    className={cn(
                                      'h-full rounded-full transition-[width]',
                                      q.value >= q.need ? 'bg-[#08765d]' : 'bg-[#7b96a8]'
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
                              ? 'text-[#08765d]'
                              : !inCast && q.value < q.need
                                ? 'text-[#a65618]'
                                : ''
                          if (seal) {
                            const meter = atFrame(trace.seal ?? [], f)
                            statusText = meter ? `封存 ${meter.progress}/${meter.total}` : '封存中'
                            statusCls = 'text-[#a65618]'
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
                  <i className="not-italic font-semibold text-[#007b55]">绿升</i> /{' '}
                  <em className="not-italic font-semibold text-[#bf510f]">橙降</em>（较开场）· — 表示未涉及
                </div>
              </div>
            ) : (
              <div className="rounded-lg bg-[#fff7e7] px-3 py-2 text-xs text-[#815c2b]">
                {trace.warning ?? '本次回放缺少完整面板。'}
              </div>
            )}
          </aside>

          {/* Right Card: Enemy Status + Directly Open Active Effects Breakdown */}
          <section className="min-w-0 rounded-2xl border border-border bg-white p-4 text-xs space-y-3">
            {available && (
              <div className="space-y-1.5 rounded-lg bg-muted px-3 py-2.5 text-[#576878]">
                {Object.entries(trace.enemies).map(([id, row]) => {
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
                          className="min-w-0 truncate rounded bg-[#e3f3f1] px-1.5 py-0.5 font-semibold tabular-nums text-[#08736e]"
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
                              className="shrink-0 whitespace-nowrap rounded border border-[#bfe2dd] bg-white px-1.5 py-0.5 font-semibold tabular-nums text-[#08736e]"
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
                  <div className="text-[11px] text-[#9d5316]">{resistanceNotes(trace, f, latestHits)}</div>
                )}
              </div>
            )}

            {/* Directly Open Active Effects Section */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="text-[14px] font-semibold text-foreground">当前帧生效效果</strong>
                <span className="text-xs text-muted-foreground tabular-nums">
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
                          'rounded bg-[color-mix(in_srgb,var(--fx)_12%,white)] px-1.5 py-0.5 text-[10px] font-semibold not-italic tabular-nums text-[var(--fx)]'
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
                      {!isLedgerFilter && activeAlwaysEffects.length > 0 && (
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
                          const effectNames = new Set(
                            list
                              .map(item => {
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
                            new Set(list.map(x => x.recipient)).size === 4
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
                                  ? 'border-primary bg-[#eef7f5]'
                                  : 'border-border bg-white hover:border-primary/50'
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
                                  {e.detail && (
                                    <span className="ml-1.5 font-normal text-[#506274]">
                                      {e.detail}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-muted-foreground tabular-nums">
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
                    <div className="border-t border-border/70 pt-2.5 space-y-1.5">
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
                          return (
                            <button
                              key={i}
                              type="button"
                              title={e.detail ? `${e.label} · ${e.detail}` : e.label}
                              onMouseEnter={() => setHoveredRowKey(rowKey)}
                              onMouseLeave={() => setHoveredRowKey(null)}
                              onClick={() =>
                                setFocusedRowKey(prev => (prev === rowKey ? null : rowKey))
                              }
                              className={cn(
                                'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px] transition-colors',
                                fxElementTint[tintKey],
                                isActive ? 'border-primary ring-1 ring-primary/40 font-semibold' : 'border-transparent hover:border-primary/40'
                              )}
                            >
                              <span>{e.label}</span>
                            </button>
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
          面板取单轮样本每帧结束时的数值，每秒 60
          帧。图中仅列出可识别的效果。点击「查看公式」核对命中时的快照、增益和实际伤害。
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

            <div ref={auraSectionRef} className="mt-5 border-t border-border pt-5 space-y-3">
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
        <div className="pt-2 space-y-2">
          <h3 className="text-[15px] font-semibold">动作明细</h3>
          <div className="divide-y divide-[#edf1f3]">
            {pageGroups.map((g, gi) => {
              const c = chars[g.index]
              const moves = collapseActions(
                g.actions.filter(x => x.frame >= winStartInt && x.frame < winEndInt)
              )
              return (
                <div
                  key={gi}
                  className={cn(
                    c.element,
                    'grid grid-cols-[56px_72px_1fr] sm:grid-cols-[78px_100px_1fr] items-center gap-y-1 py-2 text-[13px]'
                  )}
                >
                  <time className="text-muted-foreground">
                    {g.start < start ? '延续' : clock(g.start)}
                  </time>
                  <strong className="text-[var(--tone)]">{c.name}</strong>
                  <div className="flex flex-wrap items-center gap-1.5 text-[#8497a6]">
                    {moves.length
                      ? moves.map((a, mi) => {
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
                                      .map((v, k) => (k === idx ? '[' + clock(v) + ']' : clock(v)))
                                      .join('、')}`,
                                  }))
                                  inspectFrame(a.frames[idx], null, true)
                                  lanesRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                                }}
                                className={cn(
                                  'cursor-pointer rounded-md px-2 py-1 text-xs transition-all active:scale-95',
                                  a.action === 'burst'
                                    ? 'bg-[var(--tone)] text-white hover:brightness-110'
                                    : a.action === 'skill'
                                      ? 'bg-[var(--pastel)] text-[var(--tone)] hover:brightness-95'
                                      : 'bg-[#f2f5f7] text-[#43566a] hover:bg-[#e5ecf0]'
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
  )
}

function LiveStatRow({ label, k, rate, group, chars, initialPlayers, currentPlayers }) {
  const getVal = (p, i) =>
    group
      ? p.reactions?.[k]
      : k === 'own'
        ? p.stats[elementSlot[chars[i].element]]
        : typeof k === 'number'
          ? p.stats[k]
          : p[k]
  const formatVal = v => (rate ? pct(v) : k === 'energy' ? dec(v).toString() : fmt(v))

  const title = group === 'stellar' ? '星反应增伤' : '月反应增伤'
  const category = k && group && k !== 'stellar-conduct-coefficient'
  return (
    <div
      className={cn(
        'grid min-h-6 grid-cols-[6.8em_repeat(4,minmax(0,1fr))] items-center border-b border-[#edf1f3] px-1.5 text-right',
        group && 'bg-[color-mix(in_srgb,var(--bonus,#087b73)_4%,white)]'
      )}
    >
      <span
        className={cn(
          'text-left leading-tight',
          group ? 'py-1 text-[#087b73]' : 'text-muted-foreground'
        )}
      >
        {category && <small className="block text-[10px] font-semibold">{title}</small>}
        {label}
      </span>
      {chars.map((c, i) => {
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
        const cls = changed ? (delta > 0 ? 'text-[#007b55] font-semibold' : 'text-[#bf510f] font-semibold') : 'font-medium'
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
