import React, { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AuraLogView } from '@/components/calculator/AuraLogView'
import { EnergyPanelView } from '@/components/calculator/EnergyPanels'
import { FrameHitsDialog } from '@/components/calculator/FrameHitsDialog'
import { HitBreakdownCard } from '@/components/calculator/HitBreakdownCard'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getLocale, i18n, useT } from '@/lib/i18n'
import { uiScale } from '@/lib/ui-scale'
import { cn } from '@/lib/utils'
import { auraText } from '@shared/combat/aura.ts'
import { energyTracks } from '@shared/combat/energy-tracks.ts'
import { atFrame, effectRows, mechanicBreakdown, resistanceNotes, turnLabel, turns } from '@shared/combat/timeline.ts'
import { fmt } from '@shared/format.ts'
import { ActionList } from './ActionList'
import { ActiveEffects } from './ActiveEffects'
import { AlwaysOnFilter } from './AlwaysOnFilter'
import { EffectLabel } from './EffectLabel'
import { FX_ROW_H, PixiEffectsCanvas } from './EffectsCanvas'
import { FX_RULER_H, PixiEffectsRuler } from './EffectsRuler'
import { HintTooltip } from './HintTooltip'
import { HitBar } from './HitBar'
import { TimelineLegend, legendFor } from './Legend'
import { type CabinMode, LensBar, type LensMode, type SortMode } from './LensBar'
import { LiveStats } from './LiveStats'
import { MechanicsSummary } from './MechanicsSummary'
import { MemberLabel } from './MemberLabel'
import { PixiRotationCanvas } from './RotationCanvas'
import { SealStatus } from './SealStatus'
import { TimelineToolbar } from './Toolbar'
import { clamp, clock, isVisible } from './format'
import { hitsMatchingEffect, resolveHitEffects } from './hit-effects'
import { type CritState, timelineHitLabel } from './hits'
import { useLaneMetrics } from './hooks'
import { createHoverBus } from './hover-bus'
import { runningDamage, usePlayback } from './playback'
import {
  type RowMeta,
  auraTracks,
  buildActiveIntervals,
  buildRowMeta,
  computeRowCoverage,
  describeRowScope,
  filterUnpinnedRows,
  groupActiveEffects,
  pickSpanJumpFrame,
  rowKeyOf,
} from './rows'
import { typeKeys } from './tones'
import { MIN_SPAN_FRAMES, defaultWindow } from './viewport'
import '@/lib/locales/analysis'

const PINNED_ROW_H = 24

const MAX_PINNED_ROWS = 3

// Open the first window on a substantial reaction, ignoring low-damage setup hits.
function openingHit(hits: any[]) {
  const first = hits.filter((h) => h.frame < defaultWindow && h.damage > 0)
  const peak = first.reduce((max, h) => Math.max(max, h.damage), 0)
  return first.find((h) => h.reaction && h.damage >= peak / 3) ?? first[0]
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
  const playbackBus = useMemo(() => createHoverBus(), [])
  const [f, setF] = useState(firstHit?.frame ?? 0)
  const [span, setSpan] = useState(() => Math.min(defaultWindow, total))
  const [viewStart, setViewStart] = useState(0)
  const [hoverFollow, setHoverFollow] = useState(false)
  const [critFocus, setCritFocus] = useState<CritState | null>(null)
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
  const [panelCharFocus, setPanelCharFocus] = useState<number | null>(null)
  const [effectKindFilter, setEffectKindFilter] = useState<string>('all')
  const [spanCycleCounts, setSpanCycleCounts] = useState<Record<string, number>>({})
  const dockRef = useRef<HTMLDivElement | null>(null)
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
  const { legendItems, critItems } = useMemo(() => legendFor(hitFrames), [hitFrames, locale])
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

  const [playedOut, setPlayedOut] = useState(false)
  const playback = usePlayback({
    bus: playbackBus,
    view: { start, span: effectiveSpan, total },
    // The pointer must keep moving while the panels below catch up.
    onFrame: (frame) => startTransition(() => setF(frame)),
    onTurnPage: setViewStart,
    onEnd(frame) {
      setF(frame)
      setPlayedOut(true)
    },
    isHidden: () => !dockRef.current?.checkVisibility(),
  })
  const { playing } = playback
  const playhead = playing ? playbackBus : null
  // The view opens on a notable hit. Until the user moves from there, playing starts at the beginning.
  const explored = useRef(false)
  useEffect(() => {
    playback.stop()
    explored.current = false
    setPlayedOut(false)
  }, [sample])
  const damageSoFar = useMemo(() => runningDamage(hitFrames, chars.length), [hitFrames, chars.length])
  // The final totals stay until the pointer moves away from the end.
  const dealt = playing || (playedOut && f === limit) ? (atFrame(damageSoFar, f) ?? { total: 0, byMember: [] }) : null

  function togglePlay() {
    if (playing) {
      setF(playback.stop())
      return
    }
    const from = !explored.current || f >= limit ? 0 : f
    explored.current = true
    setHoverFollow(false)
    // The rows of a single hit would change with every hit that passes.
    setHitOnly(false)
    setFocusedRowKey(null)
    setF(from)
    if (from < start || from >= end) setViewStart(clamp(Math.round(from - effectiveSpan * 0.04), 0, maxStart))
    playback.play(from)
  }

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
    playback.stop()
    explored.current = true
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
  const currentHit = !playing && selectedHitObj?.frame === f ? selectedHitObj : null

  // Fixed pixel metrics follow the root font-size so large screens scale the whole timeline.
  const uiK = uiScale()
  const hasSharedHits = useMemo(() => hitFrames.some((e) => e.data.some((h: any) => h.shared)), [hitFrames])
  const sharedLaneHeight = hasSharedHits ? 28 * uiK : 0
  const rotationRowCount = chars.length + (hasSharedHits ? 1 : 0)

  const { lanesRef, memberRowRefs, sharedRowRef, metrics: trackMetrics } = useLaneMetrics(chars.length, hasSharedHits)
  const alwaysRowKeySet = useMemo(() => {
    const set = new Set<string>()
    for (const r of liveRows) {
      const cov = computeRowCoverage(r.spans, 0, total)
      if (cov.isAlwaysOn) set.add(rowKeyOf(r))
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
      const rowKey = rowKeyOf(row)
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
        rowKey: rowKeyOf(row),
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
    playback.stop()
    explored.current = true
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

  function toggleFocus(rowKey: string) {
    setFocusedRowKey((prev) => (prev === rowKey ? null : rowKey))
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
  // The lane chart is slow to redraw. While the playhead covers the pointer, it only needs to know whose turn it is.
  const laneFrame = playing ? (groups.find((g) => g.start <= f && f < g.end)?.start ?? 0) : f

  const activeEffects = useMemo(
    () => groupActiveEffects(activeTracks, f, focusedRowKey),
    [activeTracks, f, focusedRowKey],
  )
  const activeAlwaysEffects = isLedgerLens ? [] : activeEffects.filter((list) => alwaysRowKeySet.has(rowKeyOf(list[0])))
  const activeDynamicEffects = activeEffects.filter((list) => !activeAlwaysEffects.includes(list))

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

  const effectLabel = (meta: RowMeta, index: number, pinned = false) => (
    <EffectLabel
      key={meta.rowKey}
      meta={meta}
      index={index}
      height={pinned ? pinnedHeight : rowHeight}
      f={f}
      pinned={pinned}
      capped={pinnedKeys.length === MAX_PINNED_ROWS}
      narrow={narrowLabels}
      focused={focusedRowKey === meta.rowKey}
      hovered={hoveredRowKey === meta.rowKey}
      match={matchedHitMap.get(meta.rowKey)}
      hasHit={!!currentHit}
      isHitView={isHitView}
      onHover={(on) => setHoveredRowKey(on ? meta.rowKey : null)}
      onFocus={() => toggleFocus(meta.rowKey)}
      onLocate={() => jumpToRowSpan(meta)}
      onTogglePin={() => togglePin(meta.rowKey)}
    />
  )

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
        togglePlay()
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
            data-playing={playing || undefined}
            className="timeline-dock-shell focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <TimelineToolbar
              seconds={seconds}
              total={total}
              start={start}
              end={end}
              span={effectiveSpan}
              f={f}
              peakHit={peakHit}
              skippedBurst={firstSkippedQ && { frame: firstSkippedQ.frame, name: chars[firstSkippedQ.index]?.name }}
              hoverFollow={hoverFollow}
              showSeals={seals.length > 0}
              playing={playing}
              speed={playback.speed}
              onTogglePlay={togglePlay}
              onSpeed={playback.setSpeed}
              onZoom={zoomTo}
              onPan={pan}
              onInspectFrame={(frame) => inspectFrame(frame)}
              onJump={(frame) => {
                setHoverFollow(false)
                inspectFrame(frame, null, true)
              }}
              onPeakHit={() => selectHit(peakHit, false, true)}
              onSkippedBurst={() => jumpWithFilter(available ? 'energy' : 'all', firstSkippedQ.frame)}
              onToggleFollow={toggleFollow}
            />

            {/* Single Shared Time Ruler (100% X-aligned with Master + Pinned + Sub-tracks) */}
            <div className="timeline-axis-grid timeline-axis-sync bg-card">
              <div
                style={{ height: `${FX_RULER_H * uiK}px` }}
                className="relative flex items-end justify-between border-r border-border/60 px-2.5 pb-1.5 text-[0.6875rem] text-muted-foreground shadow-[inset_0_-0.0625rem_0_var(--track-rule)]"
              >
                {dealt ? (
                  <span className="flex min-w-0 flex-col gap-1 leading-none">
                    <span className="truncate">{t('timeline.dealtSoFar')}</span>
                    <strong className="text-[0.9375rem] font-bold leading-none tabular-nums text-foreground">
                      {fmt(dealt.total)}
                    </strong>
                  </span>
                ) : activeSeal ? (
                  <SealStatus
                    seal={activeSeal}
                    count={activeSealByChar.size}
                    meter={sealMeterAtF}
                    total={total}
                    onLocate={() => inspectSeal(f, activeSealKey)}
                    onRelease={() => inspectSeal(activeSeal.end, activeSealKey)}
                  />
                ) : (
                  <span className="truncate font-figure text-sm font-bold text-foreground xl:text-base">
                    {t('timeline.header.title')}
                  </span>
                )}
                {!activeSeal && !dealt && (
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
                playhead={playhead}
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
                    <MemberLabel
                      char={c}
                      share={shares[c.id]}
                      damage={dealt ? (dealt.byMember[i] ?? 0) : undefined}
                      seal={activeSeal}
                      selfSealed={selfSeal}
                      meter={sealMeterAtF}
                      selected={isSelectedChar}
                      onToggle={() => {
                        setSelectedCharFilter(isSelectedChar ? null : i)
                        if (!isSelectedChar && cabinMode === 'collapsed') setCabinMode('compact')
                      }}
                    />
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
                groups={groups}
                activeIndex={activeSealByChar.has(activeIndex) ? null : activeIndex}
                hitFrames={hitFrames}
                total={total}
                start={start}
                span={effectiveSpan}
                f={laneFrame}
                playhead={playhead}
                speed={playback.speed}
                peakDamage={peakHit?.damage}
                selectedHit={selectedHit}
                latestHits={currentHit ? latestHits : undefined}
                hoverFollow={hoverFollow}
                rulerHeight={0}
                laneHeight={trackMetrics.laneH}
                rowBottoms={trackMetrics.rowBottoms}
                totalHeightOverride={trackMetrics.totalH}
                damageHeight={sharedLaneHeight}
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
                  {pinnedRowsMeta.map((meta, i) => effectLabel(meta, i, true))}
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
                  playhead={playhead}
                  onHoverRowChange={setHoveredRowKey}
                  onViewportChange={updateViewport}
                  onInspectFrame={(frame, key) => inspectFrame(frame, key ?? null)}
                />
              </div>
            )}

            <LensBar
              available={available}
              activeLens={activeLens}
              isHitView={isHitView}
              mode={cabinMode}
              owner={selectedCharFilter != null ? names[selectedCharFilter] : undefined}
              activeLabels={activeDynamicEffects.map((list) => list[0].label)}
              enemyAura={firstEnemyAura}
              kind={buffKind}
              counts={tabCounts}
              sortMode={sortMode}
              alwaysRows={
                alwaysRows.length > 0 && (
                  <AlwaysOnFilter
                    rows={alwaysRows}
                    hidden={hideAlways}
                    activeKeys={[hoveredRowKey, focusedRowKey]}
                    matches={matchedHitMap}
                    onHiddenChange={setHideAlways}
                    onHoverRow={setHoveredRowKey}
                    onFocusRow={toggleFocus}
                  />
                )
              }
              hasHit={!!currentHit}
              matchCount={matchedHitMap.size}
              visibleMatches={visibleMatches}
              pinnedInScope={pinnedInScope}
              rowCount={displayedFxRows.length}
              inViewCount={activeInViewCount}
              onLens={(next) => {
                setLens(next)
                if (next === 'buff' && hitOnly) setHoverFollow(false)
                if (cabinMode === 'collapsed') setCabinMode('compact')
              }}
              onHitView={showScope}
              onKind={setBuffKind}
              onSort={setSortMode}
              onMode={(next) => {
                setCustomCabinHeight(null)
                setCabinMode(next)
              }}
              onClearOwner={() => setSelectedCharFilter(null)}
            />

            {/* Sub-Track Cabin Body (Independent Vertical Scroll, Pixel-Exact X Alignment) */}
            {cabinMode !== 'collapsed' && (
              <div className="border-t border-border/60 bg-card">
                {isHitView && currentHit && (
                  <HitBar
                    f={f}
                    hit={currentHit}
                    hits={latestHits}
                    selectedHit={selectedHit}
                    chars={chars}
                    names={names}
                    onField={activeIndex}
                    matchCount={matchedHitMap.size}
                    unmatched={unmatched}
                    onSelectHit={(h) => selectHit(h)}
                  />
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
                        {displayedFxRows.map((meta, i) => effectLabel(meta, i))}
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
                        playhead={playhead}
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
            <MechanicsSummary
              summary={summary}
              recovery={recoveryRows}
              chars={chars}
              showLedgers={available}
              ledgersElsewhere={!!onOpenLedgerTab}
              onSummary={(frame) => jumpWithFilter('all', frame)}
              onRecovery={(frame) => jumpWithFilter(available ? 'energy' : 'all', frame)}
              onLedger={(kind) => {
                const section = kind === 'energy' ? energySectionRef : auraSectionRef
                if (onOpenLedgerTab) onOpenLedgerTab(kind)
                else section.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
              }}
            />
          )}

          {/* 2-Column Live Panel Diagnostics (Unified Semantic Theme Tokens) */}
          <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-[minmax(0,1.06fr)_minmax(0,0.94fr)]">
            <LiveStats
              sample={sample}
              available={available}
              chars={chars}
              seals={seals}
              f={f}
              limit={limit}
              activeIndex={activeIndex}
              action={currentAction}
              highlightedOwner={highlightedOwnerIndex}
              focusedChar={panelCharFocus}
              onFocusChar={setPanelCharFocus}
              onInspectFrame={(frame) => inspectFrame(frame, focusedRowKey)}
            />
            <ActiveEffects
              trace={trace}
              available={available}
              chars={chars}
              f={f}
              hitsAtFrame={currentHit ? latestHits : undefined}
              energyEvents={sample.energy?.events}
              effects={activeEffects}
              alwaysEffects={activeAlwaysEffects}
              isLedgerLens={isLedgerLens}
              scopes={scopeByRowKey}
              matches={matchedHitMap}
              hoveredRowKey={hoveredRowKey}
              focusedRowKey={focusedRowKey}
              focusedChar={panelCharFocus}
              kindFilter={effectKindFilter}
              setKindFilter={setEffectKindFilter}
              onFocusChar={setPanelCharFocus}
              onHoverRow={setHoveredRowKey}
              onFocusRow={toggleFocus}
            />
          </div>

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

          <ActionList
            turns={pageGroups}
            chars={chars}
            start={start}
            end={end}
            onJump={(frame) => {
              inspectFrame(frame, null, true)
              dockRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
            }}
          />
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
