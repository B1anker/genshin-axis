import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { FillGradient, GraphicsPath } from 'pixi.js'
import { gameText, getLocale, translate } from '@/lib/i18n'
import { uiScale } from '@/lib/ui-scale'
import { collapseActions, turnLabel } from '@shared/combat/timeline.ts'
import { fmt } from '@shared/format.ts'
import { frostGlint, frostIce } from './FrostSealFrame'
import { CrosshairLine, TimelineTooltip, type TooltipState } from './CanvasOverlays'
import { PlaybackLayer, PlayheadLine } from './PlaybackLayer'
import { clamp, clock } from './format'
import { SEAL_STAR_RADIUS, drawFrostPrism, frostLayout } from './frost'
import { type CritState, hitStyle, layoutHitRows, pickHit, reactionPaths, stackHitRow, timelineHitLabel } from './hits'
import { useDarkClass, useTimelineWheel } from './hooks'
import type { HoverBus } from './hover-bus'
import { SANS_FONT, fxColorOf, mixColor, paletteOf } from './palette'
import { hitFlashes } from './playback'
import { panViewport, tickStepSeconds } from './viewport'
import '@/lib/locales/analysis'

type ActionTier = 'burst' | 'skill' | 'normal'

function tokenTier(tok: string): ActionTier {
  const base = tok.replace(/^续/, '').replace(/×\d+$/, '')
  if (base === 'Q') return 'burst'
  if (
    base === 'E' ||
    base === '长E' ||
    base === '特E' ||
    base === 'E开盾' ||
    base === '自动盾' ||
    base === '劈' ||
    base.startsWith('裁')
  ) {
    return 'skill'
  }
  return 'normal'
}

function hitTagMatchesMove(move: any, hit: any): boolean {
  const tag = hit.tag
  if (tag == null || tag === 0) return true
  if (tag >= 30) {
    // Exclude off-field passive/constellation direct lunar/stellar hits (e.g. "Birgitta (A1)", "C2")
    // while keeping direct Q/E lunar/stellar hits (e.g. Flins's burst).
    const abil = String(hit.ability ?? '')
    return !/\((A\d+|C\d+)\)/i.test(abil)
  }
  const action = String(move?.variant ?? move?.action ?? '')
  if (action === 'burst') return tag === 6
  if (action === 'skill' || action === 'hold' || action === 'special_skill' || action.startsWith('unseal')) {
    return tag === 4 || tag === 5
  }
  if (action === 'attack') return tag === 1 || tag === 38
  if (action === 'charge') return tag === 2 || tag === 39
  if (action === 'high_plunge' || action === 'low_plunge') return tag === 3
  return true
}

function moveMatchesHit(move: any, moveStart: number, moveEnd: number, actorIndex: number, hit: any, frame: number) {
  if (hit.shared || hit.index !== actorIndex) return false
  if (!hitTagMatchesMove(move, hit)) return false
  const origin = hit.sourceFrame ?? frame
  return origin >= moveStart && origin < moveEnd
}

let pixiLoaderPromise: Promise<typeof import('pixi.js')> | null = null

function loadPixi() {
  if (!pixiLoaderPromise) {
    pixiLoaderPromise = (async () => {
      const mod = await import('pixi.js')
      await import('pixi.js/unsafe-eval')
      return mod
    })()
  }
  return pixiLoaderPromise
}

type HoverTarget =
  | { kind: 'needle'; offscreen: boolean }
  | {
      kind: 'turn'
      turn: any
      jumpFrame: number
      action?: any
      anchorY: number
      barBottom: number
      title: string
      subtitle: string
    }
  | {
      kind: 'hit'
      frame: number
      seg: number
      hit: any
      openFrame: boolean
      onBackCard: boolean
      anchorY: number
      itemBottom: number
      title: string
      subtitle?: string
    }
  | {
      kind: 'seal'
      seal: any
      jumpFrame: number
      anchorY: number
      barBottom: number
      title: string
      subtitle: string
    }

function sameRotationHover(a: HoverTarget | null, b: HoverTarget | null) {
  if (a === b) return true
  if (!a || !b || a.kind !== b.kind) return false
  if (a.kind === 'needle' && b.kind === 'needle') return a.offscreen === b.offscreen
  if (a.kind === 'turn' && b.kind === 'turn') return a.turn === b.turn && a.action === b.action
  if (a.kind === 'hit' && b.kind === 'hit') return a.frame === b.frame && a.seg === b.seg
  if (a.kind === 'seal' && b.kind === 'seal') return a.seal === b.seal && a.subtitle === b.subtitle
  return false
}

function laneBarMetrics(laneHeight: number) {
  const scale = uiScale()
  const barH = clamp(Math.round(laneHeight * 0.33), 22 * scale, 29 * scale)
  const barOffsetY = Math.max(4 * scale, Math.round(laneHeight * 0.07))
  return { barH, barOffsetY }
}

export function PixiRotationCanvas({
  chars,
  groups,
  hitFrames,
  total,
  start,
  span,
  f,
  selectedHit,
  latestHits,
  hoverFollow,
  rulerHeight,
  laneHeight,
  rowBottoms,
  totalHeightOverride,
  damageHeight,
  rowSpan,
  projectedSpans = null,
  projectedKind = 'team',
  projectedTone = '',
  activeIndex = null,
  highlightedOwnerIndex = null,
  highlightedHits = null,
  critFocus = null,
  seals = [],
  sealSeries = null,
  hoverBus = null,
  playhead = null,
  speed = 1,
  peakDamage = 0,
  onViewportChange,
  onInspectFrame,
  onSelectHit,
  onCenterFrame,
}: {
  chars: any[]
  groups: any[]
  hitFrames: any[]
  total: number
  start: number
  span: number
  f: number
  selectedHit: number
  latestHits: any[] | undefined
  hoverFollow: boolean
  rulerHeight: number
  laneHeight: number
  rowBottoms?: number[]
  totalHeightOverride?: number
  damageHeight: number
  rowSpan: number
  projectedSpans?: { start: number; end: number; instant: boolean }[] | null
  projectedKind?: string
  projectedTone?: string
  activeIndex?: number | null
  highlightedOwnerIndex?: number | null
  highlightedHits?: Set<any> | null
  critFocus?: CritState | null
  seals?: { start: number; end: number; source?: number | null; recipient?: number | null; label?: string }[]
  sealSeries?: { frame: number; data: { progress: number; total: number } }[] | null
  hoverBus?: HoverBus | null
  /** Set during playback. It then draws the pointer, and `f` only says whose turn it is. */
  playhead?: HoverBus | null
  speed?: number
  /** The biggest hit of the fight, which flashes the brightest. */
  peakDamage?: number
  onViewportChange: (nextStart: number, nextSpan?: number) => void
  onInspectFrame: (frame: number, focusKey?: string | null) => void
  onSelectHit: (frame: number, hit: any, via?: 'hover' | 'overflow') => void
  onCenterFrame: () => void
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [hovered, setHovered] = useState<HoverTarget | null>(null)
  const [stickySnap, setStickySnap] = useState<{ turn: any; action: any } | null>(null)
  const stickyBoundsRef = useRef<{
    turn: any
    action: any
    barTop: number
    barBottom: number
    boxX: number
    boxY: number
    boxW: number
    boxH: number
  } | null>(null)
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)
  const dark = useDarkClass()
  const uiK = uiScale()

  const resolvedRowBottoms = useMemo(
    () =>
      rowBottoms && rowBottoms.length === chars.length + 1
        ? rowBottoms
        : [rulerHeight, ...chars.map((_, i) => rulerHeight + (i + 1) * laneHeight)],
    [rowBottoms, chars.length, rulerHeight, laneHeight],
  )
  const resolvedRulerH = resolvedRowBottoms[0] ?? rulerHeight
  const hasInternalRuler = resolvedRulerH > 0
  const charBottom = resolvedRowBottoms[chars.length] ?? rulerHeight + chars.length * laneHeight
  const fallbackHeight = charBottom + (hitFrames.length ? damageHeight : 0)
  const totalHeight = Math.max(
    80 * uiK,
    totalHeightOverride && totalHeightOverride > 0 ? totalHeightOverride : fallbackHeight,
  )
  const end = Math.min(total, start + span)
  // Temporarily hide the ice-crystal overlays on character lanes without affecting seal data/tracks.
  const visibleSeals = useMemo(() => [] as { seal: any; layout: ReturnType<typeof frostLayout> }[], [])

  const pixiStateRef = useRef<{
    app: any
    PIXI: any
    gridGfx: any
    barsGfx: any
    hitsGfx: any
    needleGfx: any
    labelsLayer: any
    textPool: any[]
    badgeText: any
    gradients: Map<typeof frostIce, FillGradient>
    shapes: Map<string, GraphicsPath>
  } | null>(null)

  const drawRef = useRef<() => void>(() => {})

  const dragRef = useRef<{
    pointerId: number
    mode: 'pan' | 'scrub'
    startX: number
    initialStart: number
    moved: boolean
  } | null>(null)
  const snapAnimRef = useRef<{
    turn: any
    lineX: number
    pillX: number
    pillW: number
    hasPill: boolean
    boxX: number
    boxY: number
    boxW: number
    boxH: number
    hasBox: boolean
    lastTime: number
    raf: number | null
  }>({
    turn: null,
    lineX: 0,
    pillX: 0,
    pillW: 0,
    hasPill: false,
    boxX: 0,
    boxY: 0,
    boxW: 0,
    boxH: 0,
    hasBox: false,
    lastTime: 0,
    raf: null,
  })

  useEffect(() => {
    return () => {
      if (snapAnimRef.current.raf != null) {
        cancelAnimationFrame(snapAnimRef.current.raf)
        snapAnimRef.current.raf = null
      }
    }
  }, [])

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const sync = () => setWidth(el.clientWidth)
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useTimelineWheel(hostRef, { start, span, total, width, onViewportChange }, 'canvas')

  // Initialize PixiJS Application once on client mount
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let disposed = false
    let initialized = false
    let appInstance: any = null

    loadPixi().then(async (PIXI) => {
      if (disposed) return
      const app = new PIXI.Application()
      appInstance = app
      await app.init({
        width: Math.max(10, host.clientWidth || 600),
        height: totalHeight,
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoStart: false,
        preference: 'webgl',
      })
      initialized = true
      if (disposed) {
        app.destroy(true, { children: true })
        return
      }
      app.ticker.stop()
      const canvas = app.canvas as HTMLCanvasElement
      canvas.style.display = 'block'
      canvas.style.width = '100%'
      canvas.style.height = '100%'
      host.appendChild(canvas)

      const gridGfx = new PIXI.Graphics()
      const barsGfx = new PIXI.Graphics()
      const labelsLayer = new PIXI.Container()
      const hitsGfx = new PIXI.Graphics()
      const needleGfx = new PIXI.Graphics()
      const badgeText = new PIXI.Text({
        text: '',
        style: {
          fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
          fontSize: 13,
          fontWeight: '600',
          fill: 0xffffff,
        },
      })
      badgeText.anchor.set(0.5, 0.5)
      app.stage.addChild(gridGfx, barsGfx, needleGfx, hitsGfx, labelsLayer, badgeText)

      pixiStateRef.current = {
        app,
        PIXI,
        gridGfx,
        barsGfx,
        hitsGfx,
        needleGfx,
        labelsLayer,
        textPool: [],
        badgeText,
        gradients: new Map(),
        shapes: new Map(),
      }
      drawRef.current()
    })

    return () => {
      disposed = true
      const grads = pixiStateRef.current?.gradients
      if (grads) {
        for (const g of grads.values()) {
          try {
            g.destroy?.()
          } catch {}
        }
        grads.clear()
      }
      pixiStateRef.current = null
      if (initialized && appInstance) {
        appInstance.destroy(true, { children: true })
      }
    }
  }, [])

  const turnStats = useMemo(() => {
    const map = new Map<any, { damage: number; count: number }>()
    if (!groups.length || !hitFrames.length) return map
    const findFirstIdx = (frame: number) => {
      let lo = 0
      let hi = hitFrames.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (hitFrames[mid].frame < frame) lo = mid + 1
        else hi = mid
      }
      return lo
    }
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi]
      let damage = 0
      let count = 0
      for (let idx = findFirstIdx(g.start); idx < hitFrames.length; idx++) {
        const entry = hitFrames[idx]
        if (entry.frame >= g.end) break
        for (let hi = 0; hi < entry.data.length; hi++) {
          const h = entry.data[hi]
          if (!h.shared && h.index === g.index) {
            damage += Number(h.damage) || 0
            count += 1
          }
        }
      }
      map.set(g, { damage, count })
    }
    return map
  }, [groups, hitFrames])

  // Use the same centres for drawing and pointer selection, even for simultaneous hits.
  const visibleHits = useMemo(() => {
    const k = uiK
    const rows = layoutHitRows(
      hitFrames,
      start,
      span,
      width,
      chars.length,
      latestHits?.[selectedHit],
      highlightedHits,
      critFocus,
      k,
    )
    return rows.flatMap((row, i) => {
      if (!row.length) return []
      const lane = row[0].lane
      const shared = lane === chars.length
      const top = resolvedRowBottoms[lane]
      const bottom = shared ? totalHeight : resolvedRowBottoms[lane + 1]
      const { barH, barOffsetY } = laneBarMetrics(bottom - top)
      const stripTop = shared ? top : top + barOffsetY + barH + 2 * k
      const pitch = (bottom - stripTop - 2 * k) / (shared ? 1 : 2)
      const cy = stripTop + pitch * ((i % 2) + 0.5) + k
      return stackHitRow(row, cy, pitch, width, k).map((item) => {
        const { hit, shape, state } = item
        const element = hit.element || chars[hit.index]?.element
        const paint = hitStyle(shape, element, hit.transformReaction || hit.reaction, state, dark)
        return { ...item, paint }
      })
    })
  }, [
    hitFrames,
    dark,
    start,
    span,
    width,
    chars,
    latestHits,
    selectedHit,
    highlightedHits,
    critFocus,
    resolvedRowBottoms,
    totalHeight,
    uiK,
  ])

  drawRef.current = () => {
    const ctx = pixiStateRef.current
    if (!ctx || width <= 0 || totalHeight <= 0) return
    const k = uiScale()
    const { app, PIXI, gridGfx, barsGfx, hitsGfx, needleGfx, labelsLayer, textPool, badgeText } = ctx

    const res = Math.min(window.devicePixelRatio || 1, 2)
    if (app.renderer.width !== Math.round(width * res) || app.renderer.height !== Math.round(totalHeight * res)) {
      app.renderer.resolution = res
      app.renderer.resize(width, totalHeight)
      const canvas = app.canvas as HTMLCanvasElement
      canvas.style.width = '100%'
      canvas.style.height = '100%'
    }

    let poolIdx = 0
    const acquireText = (
      str: string,
      opts: { size: number; color: number; weight?: string; italic?: boolean; family?: string },
    ) => {
      let t = textPool[poolIdx]
      if (!t) {
        t = new PIXI.Text({
          text: str,
          style: {
            fontFamily:
              opts.family ??
              '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
            fontSize: opts.size,
            fontWeight: opts.weight ?? '500',
            fontStyle: opts.italic ? 'italic' : 'normal',
            fill: opts.color,
          },
        })
        labelsLayer.addChild(t)
        textPool.push(t)
      } else {
        const s = t.style
        const fam =
          opts.family ?? '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'
        const wt = opts.weight ?? '500'
        const st = opts.italic ? 'italic' : 'normal'
        if (s.fontFamily !== fam) s.fontFamily = fam
        if (s.fontSize !== opts.size) s.fontSize = opts.size
        if (s.fontWeight !== wt) s.fontWeight = wt
        if (s.fontStyle !== st) s.fontStyle = st
        if (s.fill !== opts.color) s.fill = opts.color
        if (t.text !== str) t.text = str
        t.visible = true
      }
      t.alpha = 1
      t.scale.set(1)
      poolIdx++
      return t
    }

    const inkColor = dark ? 0xf4f4f7 : 0x303954
    const ruleColor = dark ? 0xe6eff5 : 0x1b2e40
    const ruleAlpha = 0.1
    const pointerColor = dark ? 0xf2c65a : 0xf0c14b
    const bgColor = dark ? 0x1a2942 : 0xfcf9f6

    gridGfx.clear()
    barsGfx.clear()
    hitsGfx.clear()
    needleGfx.clear()

    // 1. Alternating lane bands (matches buff row zebra), then projected windows + highlighted owner
    const bandColor = dark ? 0xffffff : 0x303954
    const bandAlpha = dark ? 0.028 : 0.02
    for (let i = 0; i < chars.length; i++) {
      if (i !== activeIndex && i % 2 === 0) continue
      const top = resolvedRowBottoms[i]
      const bottom = resolvedRowBottoms[i + 1]
      if (bottom > top)
        gridGfx
          .rect(0, top, width, bottom - top)
          .fill(
            i === activeIndex
              ? { color: pointerColor, alpha: dark ? 0.1 : 0.08 }
              : { color: bandColor, alpha: bandAlpha },
          )
    }
    if (chars.length % 2 === 1 && totalHeight > charBottom) {
      gridGfx.rect(0, charBottom, width, totalHeight - charBottom).fill({ color: bandColor, alpha: bandAlpha })
    }
    if (highlightedOwnerIndex != null && highlightedOwnerIndex >= 0 && highlightedOwnerIndex < chars.length) {
      const hlTop = resolvedRowBottoms[highlightedOwnerIndex]
      const hlBottom = resolvedRowBottoms[highlightedOwnerIndex + 1]
      const hlPal = paletteOf(chars[highlightedOwnerIndex].element, dark)
      gridGfx
        .rect(0, hlTop, width, Math.max(0, hlBottom - hlTop))
        .fill({ color: hlPal.bar, alpha: dark ? 0.09 : 0.075 })
    }

    if (projectedSpans && projectedSpans.length > 0) {
      const projColor = fxColorOf(projectedKind, projectedTone, dark)
      const bandTop = resolvedRulerH
      const bandH = Math.max(0, totalHeight - bandTop)
      for (let i = 0; i < projectedSpans.length; i++) {
        const s = projectedSpans[i]
        if (s.instant) {
          if (s.start < start || s.start >= end) continue
          const sx = ((s.start - start) / span) * width
          gridGfx
            .moveTo(sx, bandTop)
            .lineTo(sx, totalHeight)
            .stroke({ width: 1.5, color: projColor, alpha: dark ? 0.55 : 0.45 })
        } else {
          if (s.end <= start || s.start >= end) continue
          const x0 = clamp(((s.start - start) / span) * width, 0, width)
          const x1 = clamp(((s.end - start) / span) * width, 0, width)
          const bw = Math.max(2, x1 - x0)
          gridGfx.rect(x0, bandTop, bw, bandH).fill({ color: projColor, alpha: dark ? 0.14 : 0.1 })
          gridGfx
            .moveTo(x0, bandTop)
            .lineTo(x0 + bw, bandTop)
            .stroke({ width: 2, color: projColor, alpha: dark ? 0.65 : 0.5 })
          if (s.start >= start && s.start <= end) {
            gridGfx
              .moveTo(x0, bandTop)
              .lineTo(x0, totalHeight)
              .stroke({ width: 1, color: projColor, alpha: dark ? 0.35 : 0.28 })
          }
          if (s.end >= start && s.end <= end) {
            gridGfx
              .moveTo(x1, bandTop)
              .lineTo(x1, totalHeight)
              .stroke({ width: 1, color: projColor, alpha: dark ? 0.35 : 0.28 })
          }
        }
      }
    }

    // 1b. Right border only; lanes are separated by alternating bands instead of horizontal rules
    gridGfx
      .moveTo(width - 0.5, resolvedRulerH)
      .lineTo(width - 0.5, totalHeight)
      .stroke({
        width: 1,
        color: ruleColor,
        alpha: ruleAlpha,
      })

    // Playhead horizontal badge box calculated early so ruler labels don't collide
    const rulerFontSize = clamp(Math.round(width * 0.0135), 11 * k, 17 * k)
    const inView = !playhead && f >= start && f <= end
    const needleX = ((f - start) / span) * width
    const badgeStr = inView
      ? `${(f / 60).toFixed(2)} s`
      : f < start
        ? `← ${(f / 60).toFixed(2)} s`
        : `${(f / 60).toFixed(2)} s →`
    if (badgeText.style.fontSize !== rulerFontSize) badgeText.style.fontSize = rulerFontSize
    if (badgeText.text !== badgeStr) badgeText.text = badgeStr
    const badgePadX = 8 * k
    const badgeW = Math.max(rulerFontSize * 4.1, badgeText.width + badgePadX * 2)
    const badgeH = Math.round(rulerFontSize * 1.55)
    const badgeCenterX = inView
      ? clamp(needleX, badgeW / 2 + 3 * k, Math.max(badgeW / 2 + 3 * k, width - badgeW / 2 - 3 * k))
      : f < start
        ? badgeW / 2 + 4 * k
        : Math.max(badgeW / 2 + 4 * k, width - badgeW / 2 - 4 * k)
    const badgeY = Math.max(3 * k, Math.round(resolvedRulerH * 0.09))

    // 2. World-time ruler ticks & vertical grid lines
    const startSec = start / 60
    const endSec = end / 60
    const { major, minor } = tickStepSeconds(span, width)
    const firstIdx = Math.ceil((startSec - 1e-6) / minor)
    const lastIdx = Math.floor((endSec + 1e-6) / minor)
    const majorEvery = Math.round(major / minor)

    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const sec = idx * minor
      const x = ((sec * 60 - start) / span) * width
      if (x < -0.5 || x > width + 0.5) continue
      const isMajor = idx % majorEvery === 0
      if (hasInternalRuler) {
        const tickH = resolvedRulerH * (isMajor ? 0.25 : 0.14)
        gridGfx
          .moveTo(x, resolvedRulerH - tickH)
          .lineTo(x, resolvedRulerH)
          .stroke({ width: 1, color: inkColor, alpha: isMajor ? 0.44 : 0.24 })
      }

      if (isMajor) {
        gridGfx
          .moveTo(x, resolvedRulerH)
          .lineTo(x, totalHeight)
          .stroke({ width: 1, color: ruleColor, alpha: ruleAlpha * 0.35 })

        if (hasInternalRuler) {
          const tickH = resolvedRulerH * 0.25
          const labelText = `${Number(sec.toFixed(2))}s`
          const lbl = acquireText(labelText, {
            size: rulerFontSize,
            color: inkColor,
            weight: '500',
          })
          const lw = lbl.width
          const lx = clamp(x - lw / 2, 2, Math.max(2, width - lw - 2))
          const ly = resolvedRulerH - tickH - lbl.height - 2
          // Fade if directly overlapping the amber playhead badge vertically and horizontally
          const overlapsBadge =
            ly < badgeY + badgeH + 2 && lx + lw > badgeCenterX - badgeW / 2 - 4 && lx < badgeCenterX + badgeW / 2 + 4
          lbl.position.set(lx, ly)
          lbl.alpha = overlapsBadge ? 0.2 : 0.9
        }
      }
    }

    // A swap happens at the shared boundary of two turns. Keep its guide behind the data.
    const barCenter = (lane: number) => {
      const top = resolvedRowBottoms[lane]
      const { barH, barOffsetY } = laneBarMetrics(resolvedRowBottoms[lane + 1] - top)
      return top + barOffsetY + barH / 2
    }
    for (let i = 1; i < groups.length; i++) {
      const prev = groups[i - 1]
      const next = groups[i]
      if (prev.index === next.index || next.start <= start || next.start >= end) continue
      if (!chars[prev.index] || !chars[next.index]) continue
      const x = ((next.start - start) / span) * width
      const a = barCenter(prev.index)
      const b = barCenter(next.index)
      for (let y = Math.min(a, b); y < Math.max(a, b); y += 6) {
        gridGfx.moveTo(x, y).lineTo(x, Math.min(y + 3, Math.max(a, b)))
      }
      gridGfx.stroke({ color: dark ? 0xadc1dd : 0x678099, alpha: 0.53, width: 1 })
    }

    // 3. Character Action Turn Bars
    const anim = snapAnimRef.current
    const animNow = performance.now()
    const animDt = anim.lastTime ? Math.min(0.05, Math.max(0.004, (animNow - anim.lastTime) / 1000)) : 0.016
    const animFactor = 1 - Math.exp(-animDt * 22)
    let animNeedsFrame = false
    const lerpSnap = (from: number, to: number) => {
      const diff = to - from
      if (Math.abs(diff) < 0.4) return to
      animNeedsFrame = true
      return from + diff * animFactor
    }
    const snappedTurn =
      hovered?.kind === 'turn' && hovered.action ? { turn: hovered.turn, action: hovered.action } : stickySnap
    const activeTurnForAnim = snappedTurn?.turn ?? null
    const sameAnimTurn = Boolean(activeTurnForAnim && anim.turn === activeTurnForAnim)
    if (!activeTurnForAnim) {
      anim.turn = null
      anim.hasPill = false
      anim.hasBox = false
      anim.lastTime = 0
      stickyBoundsRef.current = null
    } else {
      anim.turn = activeTurnForAnim
      anim.lastTime = animNow
    }

    const winStart = Math.max(0, Math.floor(start))
    const winEnd = Math.ceil(end)

    for (let i = 0; i < chars.length; i++) {
      const c = chars[i]
      const pal = paletteOf(c.element, dark)
      // The turn always uses the lighter tint. Only the burst label gets a solid badge.
      const turnFill = dark ? pal.bar : pal.barFill
      const turnTone = dark ? pal.barFill : pal.tone
      const laneTop = resolvedRowBottoms[i]
      const thisLaneH = Math.max(1, resolvedRowBottoms[i + 1] - laneTop)
      const { barH, barOffsetY } = laneBarMetrics(thisLaneH)
      const barRadius = clamp(Math.round(barH * 0.24), 5 * k, 8 * k)
      const barFontSize = clamp(Math.round(barH * 0.5), 11 * k, 14 * k)
      const barY = laneTop + barOffsetY
      const charTurns = groups.filter((g) => g.index === i && g.end > start && g.start < end)

      for (const g of charTurns) {
        const x0 = clamp(((g.start - start) / span) * width, 0, width)
        const x1 = clamp(((g.end - start) / span) * width, 0, width)
        const w = Math.max(2.5, x1 - x0)
        const isLit = g.start <= f && f < g.end
        const isHov = (hovered?.kind === 'turn' && hovered.turn === g) || snappedTurn?.turn === g
        const hoveredAction = snappedTurn?.turn === g ? snappedTurn.action : null
        const accentColor = pal.bar
        const textColor = dark ? turnTone : mixColor(accentColor, turnTone, 0.45)

        const lean = Math.min(w / 3, barRadius)
        const plate = [x0 + lean, barY, x0 + w, barY, x0 + w - lean, barY + barH, x0, barY + barH]
        barsGfx.poly(plate).fill(turnFill)
        // A darker foot, like the edge under the party banners.
        barsGfx
          .poly([
            x0 + lean / 6,
            barY + barH - 2.5 * k,
            x0 + w - lean * 0.85,
            barY + barH - 2.5 * k,
            x0 + w - lean,
            barY + barH,
            x0,
            barY + barH,
          ])
          .fill({ color: turnTone, alpha: 0.55 })
        if (isHov || isLit) {
          barsGfx.poly(plate).stroke({
            width: isHov ? 1.8 : 1.3,
            color: isHov ? accentColor : dark ? pal.tone : pal.bar,
            alpha: 0.95,
          })
        }

        // Keep the bar clean at rest; when hovering, smoothly slide the vertical snap guide to the nearest action.
        if (hoveredAction && hoveredAction.frame >= start && hoveredAction.frame <= end) {
          const targetLineX = clamp(((hoveredAction.frame - start) / span) * width, x0 + 1, x0 + w - 1)
          const ax = sameAnimTurn ? lerpSnap(anim.lineX, targetLineX) : targetLineX
          anim.lineX = ax
          barsGfx
            .moveTo(ax, barY + 1)
            .lineTo(ax, barY + barH - 1)
            .stroke({ width: 1.8, color: accentColor, alpha: 0.9 })
        }

        // Fit the same styled tokens at every zoom. Never merge E and Q into a single label.
        const visibleActions = g.actions.filter((a) => a.frame >= winStart && a.frame < winEnd)
        const moves = visibleActions.length > 0 ? collapseActions(visibleActions) : []
        const activeTokenIdx =
          hoveredAction && moves.length > 0 ? moves.findIndex((m) => m.frames.includes(hoveredAction.frame)) : -1
        const token = (text: string, idx: number) => {
          const tier = tokenTier(text)
          const isBurst = tier === 'burst'
          const txt = acquireText(gameText(text), {
            family: SANS_FONT,
            size: barFontSize,
            color: textColor,
            weight: isBurst ? '700' : tier === 'skill' ? '600' : '500',
          })
          return { burst: isBurst, txt, idx }
        }
        const tokens = turnLabel(g, winStart, winEnd).split(' ').filter(Boolean)
        let specs = tokens.map((text, idx) => token(text, idx))
        const available = w - (w < 20 * k ? 2 * k : 4 * k)
        const measure = (gap: number) => specs.reduce((sum, sp) => sum + sp.txt.width, gap * (specs.length - 1))
        const tight = measure(5 * k) > available
        const gap = tight ? 2 * k : 5 * k
        const minScale = (10 * k) / barFontSize
        let textWidth = measure(gap)
        if (textWidth * minScale > available && specs.length > 1) {
          // Retain the opening sequence through Q when possible, e.g. “E Q …”.
          const burst = specs.findIndex((sp) => sp.burst)
          const keep = Math.max(1, burst + 1)
          if (keep < specs.length) {
            for (const sp of specs.splice(keep)) sp.txt.visible = false
            specs.push(token('…', -1))
          }
          if (measure(gap) * minScale > available) {
            const single = specs[Math.max(0, burst)]
            for (const sp of specs) sp.txt.visible = sp === single
            specs = [single]
          }
          textWidth = measure(gap)
        }
        const singleBurst = specs.length === 1 && specs[0].burst
        if (textWidth * (singleBurst ? (8 * k) / barFontSize : minScale) > available) {
          for (const sp of specs) sp.txt.visible = false
          // A sliver of a turn can be narrower than the Q glyph itself.
          if (singleBurst && w >= 4 * k)
            barsGfx.roundRect(x0 + w / 2 - 1.5 * k, barY + barH / 2 - 4 * k, 3 * k, 8 * k, 1.5 * k).fill(turnTone)
          continue
        }

        const scale = Math.min(1, available / textWidth)
        const textCenterY = barY + barH / 2
        const pillH = Math.min(barH - 6 * k, barFontSize * scale + 5 * k)
        let curX = x0 + (w - textWidth * scale) / 2
        for (const { txt, idx } of specs) {
          txt.scale.set(scale)
          const boxW = txt.width
          const isTokenActive = activeTokenIdx !== -1 && idx === activeTokenIdx
          if (isTokenActive) {
            const padX = Math.max(2 * k, 3 * scale * k)
            const targetPillX = curX - padX
            const targetPillW = boxW + padX * 2
            const px = sameAnimTurn && anim.hasPill ? lerpSnap(anim.pillX, targetPillX) : targetPillX
            const pw = sameAnimTurn && anim.hasPill ? lerpSnap(anim.pillW, targetPillW) : targetPillW
            anim.pillX = px
            anim.pillW = pw
            anim.hasPill = true
            barsGfx
              .roundRect(px, textCenterY - pillH / 2, pw, pillH, 4 * k)
              .fill({ color: accentColor, alpha: dark ? 0.28 : 0.16 })
              .stroke({ width: 1, color: textColor, alpha: 0.75 })
          }
          txt.position.set(curX, textCenterY - txt.height / 2)
          curX += boxW + gap * scale
        }
      }
    }

    // Both the frost and damage gradients have stable, module-level stops.
    const getGradient = (stops: typeof frostIce) => {
      let g = ctx.gradients.get(stops)
      if (!g) {
        g = new PIXI.FillGradient({
          type: 'linear',
          start: { x: 0, y: 0 },
          end: { x: 0, y: 1 },
          colorStops: stops,
          textureSpace: 'local',
        })
        ctx.gradients.set(stops, g)
      }
      return g
    }

    // Draw on the grid, below both the foreground actions and the off-field hits.
    if (visibleSeals.length > 0) {
      const ice = getGradient(frostIce)
      const glint = getGradient(frostGlint)
      for (const { seal: s, layout } of visibleSeals) {
        const lane = s.recipient
        if (lane == null || lane < 0 || lane >= chars.length) continue
        // Let the canvas clip the real prism so its facets stay fixed when panning.
        drawFrostPrism(gridGfx, layout, resolvedRowBottoms[lane] + 3, resolvedRowBottoms[lane + 1] - 3, {
          ice,
          glint,
          width,
          dark,
          active: s.start <= f && f < s.end,
          hovered: hovered?.kind === 'seal' && hovered.seal === s,
        })
      }
    }

    // 4. Hit / Damage markers inside each character lane (and shared lane when present)
    const hasHitHighlight = Boolean(highlightedHits && highlightedHits.size > 0)
    const hoveredActionHits = new Set<any>()
    let hoveredActionTone = pointerColor
    if (snappedTurn) {
      const hTurn = snappedTurn.turn
      const hAction = snappedTurn.action
      const hPal = paletteOf(chars[hTurn.index].element, dark)
      hoveredActionTone = hPal.bar
      const hVisibleActions = hTurn.actions.filter((a: any) => a.frame >= winStart && a.frame < winEnd)
      const hMoves = hVisibleActions.length > 0 ? collapseActions(hVisibleActions) : []
      const hIdx = hMoves.findIndex((m: any) => m.frames.includes(hAction.frame))
      if (hIdx !== -1) {
        const move = hMoves[hIdx]
        const moveStart = move.frames[0]
        const moveEnd = hIdx + 1 < hMoves.length ? hMoves[hIdx + 1].frames[0] : hTurn.end
        let minLeft = Infinity
        let maxRight = -Infinity
        let minY = Infinity
        let maxBottom = -Infinity
        for (const item of visibleHits) {
          const hitMatch =
            moveMatchesHit(move, moveStart, moveEnd, hTurn.index, item.hit, item.frame) ||
            item.cards.some((c) => moveMatchesHit(move, moveStart, moveEnd, hTurn.index, c.point.hit, c.point.frame))
          if (!hitMatch) continue
          hoveredActionHits.add(item.hit)
          if (item.lane === hTurn.index) {
            minLeft = Math.min(minLeft, item.left)
            maxRight = Math.max(maxRight, item.right)
            minY = Math.min(minY, item.y)
            maxBottom = Math.max(maxBottom, item.y + item.h)
          }
        }
        if (hoveredActionHits.size > 0 && Number.isFinite(minLeft)) {
          const boxPadX = 4 * k
          const boxPadY = 3 * k
          const targetBoxX = minLeft - boxPadX
          const targetBoxY = minY - boxPadY
          const targetBoxW = maxRight - minLeft + boxPadX * 2
          const targetBoxH = maxBottom - minY + boxPadY * 2
          const bx = sameAnimTurn && anim.hasBox ? lerpSnap(anim.boxX, targetBoxX) : targetBoxX
          const by = sameAnimTurn && anim.hasBox ? lerpSnap(anim.boxY, targetBoxY) : targetBoxY
          const bw = sameAnimTurn && anim.hasBox ? lerpSnap(anim.boxW, targetBoxW) : targetBoxW
          const bh = sameAnimTurn && anim.hasBox ? lerpSnap(anim.boxH, targetBoxH) : targetBoxH
          anim.boxX = bx
          anim.boxY = by
          anim.boxW = bw
          anim.boxH = bh
          anim.hasBox = true
          const laneTop = resolvedRowBottoms[hTurn.index]
          const thisLaneH = Math.max(1, resolvedRowBottoms[hTurn.index + 1] - laneTop)
          const { barH, barOffsetY } = laneBarMetrics(thisLaneH)
          stickyBoundsRef.current = {
            turn: hTurn,
            action: hAction,
            barTop: laneTop + barOffsetY,
            barBottom: laneTop + barOffsetY + barH,
            boxX: targetBoxX,
            boxY: targetBoxY,
            boxW: targetBoxW,
            boxH: targetBoxH,
          }
          hitsGfx
            .roundRect(bx, by, bw, bh, 5 * k)
            .fill({ color: hoveredActionTone, alpha: dark ? 0.16 : 0.09 })
            .stroke({ width: 1.3 * k, color: hoveredActionTone, alpha: 0.9 })
        } else {
          anim.hasBox = false
          stickyBoundsRef.current = null
        }
      }
    }
    const hasHoveredActionHits = hoveredActionHits.size > 0
    const projHaloColor = fxColorOf(projectedKind, projectedTone, dark)
    const pathAt = (data: string, cx: number, cy: number, scale: number) => {
      let path = ctx.shapes.get(data)
      if (!path) {
        path = new PIXI.GraphicsPath(data)
        ctx.shapes.set(data, path)
      }
      return hitsGfx.setTransform(scale, 0, 0, scale, cx, cy).path(path).resetTransform()
    }

    for (const item of visibleHits) {
      const { hit, shape, cx, h, w, paint, y, active, cards } = item
      const cy = y + h / 2
      const isHov =
        hovered?.kind === 'hit' && (hovered.hit === hit || cards.some((card) => card.point.hit === hovered.hit))
      const matched = highlightedHits?.has(hit)
      const inHoveredMove = hoveredActionHits.has(hit)
      const alpha =
        item.dimmed && !isHov
          ? 0.14
          : (hasHitHighlight && !matched && !active && !isHov) ||
              (hasHoveredActionHits && !inHoveredMove && !active && !isHov)
            ? 0.35
            : 1
      const direct = shape === 'bar' || shape === 'physical'
      const scale = direct || shape === 'dot' ? 1 : h / 16
      const drawGlyph = (cx: number, opacity: number) => {
        const ink = (color: typeof paint.fill) =>
          typeof color === 'string' ? { color, alpha: opacity } : { fill: getGradient(color), alpha: opacity }
        if (shape === 'physical') {
          const dx = h * 0.16
          const line = () => hitsGfx.moveTo(cx - dx, y + h - w / 2).lineTo(cx + dx, y + w / 2)
          line().stroke({ ...ink(paint.edge), width: w + paint.stroke, cap: 'round' })
          line().stroke({ ...ink(paint.fill), width: w - paint.stroke, cap: 'round' })
        } else {
          if (shape === 'bar') {
            const inset = paint.stroke / 2
            hitsGfx.roundRect(cx - w / 2 + inset, y + inset, w - paint.stroke, h - paint.stroke, w / 2 - inset)
          } else if (shape === 'dot') {
            hitsGfx.circle(cx, cy, h / 2)
          } else {
            pathAt(reactionPaths[shape], cx, cy, scale)
          }
          hitsGfx.fill(ink(paint.fill))
          if (paint.stroke) hitsGfx.stroke({ ...ink(paint.edge), width: paint.stroke, join: 'round' })
        }
      }
      // Paint the same silhouette from back to front. Keep the full gradient
      // and the actual hit's reaction details on the foreground face.
      for (let i = cards.length - 1; i >= 0; i--) {
        const card = cards[i]
        drawGlyph(card.cx, alpha * card.alpha)
      }
      drawGlyph(cx, alpha)
      for (const detail of paint.details) {
        pathAt(detail.path, cx, cy, scale).stroke({
          color: detail.color,
          width: detail.width * scale,
          cap: 'round',
          join: 'round',
          alpha,
        })
      }
      if (
        shape === 'bar' &&
        (hit.reaction === 'melt' ||
          hit.reaction === 'vaporize' ||
          hit.reaction === 'aggravate' ||
          hit.reaction === 'spread')
      ) {
        hitsGfx.circle(cx, cy, 1.3 * k).fill({ color: paint.accent, alpha })
      }
      if (isHov || (!item.dimmed && (matched || active))) {
        const pad = direct ? 2 * k : 1.5 * k
        hitsGfx
          .roundRect(item.left - pad, y - k, item.right - item.left + 2 * pad, h + 2 * k, direct ? 3 * k : h / 2)
          .stroke({ width: 1.3 * k, color: isHov || active ? inkColor : projHaloColor, alpha: 0.84 })
      }
    }

    // 5. Interrupt the needle at hit markers so their silhouettes stay visible.
    if (inView) {
      const topY = hasInternalRuler ? resolvedRulerH * 0.76 : 0
      let from = topY
      const crossings = visibleHits.filter((item) => needleX >= item.left - 2 * k && needleX <= item.right + 2 * k)
      for (const item of crossings.sort((a, b) => a.y - b.y)) {
        const to = item.y - 2 * k
        if (to > from) needleGfx.moveTo(needleX, from).lineTo(needleX, to)
        from = Math.max(from, item.y + item.h + 2 * k)
      }
      if (from < totalHeight) needleGfx.moveTo(needleX, from).lineTo(needleX, totalHeight)
      needleGfx.stroke({ width: 1.6 * k, color: pointerColor, alpha: 0.95 })

      if (hasInternalRuler) {
        const d = 5.5 * k
        needleGfx
          .poly([needleX, topY - d, needleX + d, topY, needleX, topY + d, needleX - d, topY])
          .fill({ color: pointerColor })
          .stroke({ width: 1.5 * k, color: bgColor })
      }
    }

    if (hasInternalRuler) {
      badgeText.visible = true
      needleGfx
        .roundRect(badgeCenterX - badgeW / 2, badgeY, badgeW, badgeH, 5 * k)
        .fill({ color: dark ? 0xe5b84b : 0xd9a832, alpha: inView ? 1 : 0.85 })
        .stroke({ width: k, color: dark ? 0xf2c65a : 0xf0c14b })
      badgeText.position.set(badgeCenterX, badgeY + badgeH / 2)
    } else {
      badgeText.visible = false
    }

    for (let i = poolIdx; i < textPool.length; i++) {
      textPool[i].visible = false
    }

    app.renderer.render(app.stage)

    if (animNeedsFrame && anim.raf == null) {
      anim.raf = requestAnimationFrame(() => {
        anim.raf = null
        drawRef.current()
      })
    } else if (!animNeedsFrame && anim.raf != null) {
      cancelAnimationFrame(anim.raf)
      anim.raf = null
    }
  }

  useEffect(() => {
    drawRef.current()
  }, [
    width,
    totalHeight,
    chars,
    groups,
    hitFrames,
    visibleHits,
    total,
    start,
    span,
    f,
    hovered,
    stickySnap,
    resolvedRowBottoms,
    resolvedRulerH,
    damageHeight,
    projectedSpans,
    projectedKind,
    projectedTone,
    activeIndex,
    highlightedOwnerIndex,
    highlightedHits,
    visibleSeals,
    dark,
    uiK,
    playhead,
  ])

  const flashes = useMemo(
    () => (playhead ? hitFlashes(visibleHits, peakDamage, 72 * uiK) : []),
    [playhead, visibleHits, peakDamage, uiK],
  )
  const playedTurn = playhead ? groups.find((g) => g.start <= f && f < g.end) : null
  const playedLane = playedTurn && {
    top: resolvedRowBottoms[playedTurn.index],
    ...laneBarMetrics(resolvedRowBottoms[playedTurn.index + 1] - resolvedRowBottoms[playedTurn.index]),
  }

  function hitTest(localX: number, localY: number): HoverTarget | null {
    if (width <= 0) return null
    // Check internal ruler playhead badge / diamond (only when ruler is rendered inside this canvas)
    if (hasInternalRuler && localY <= resolvedRulerH) {
      const inView = f >= start && f <= end
      const needleX = ((f - start) / span) * width
      const badgeW = 68 * uiK
      const badgeCenterX = inView
        ? clamp(needleX, badgeW / 2 + 3 * uiK, Math.max(badgeW / 2 + 3 * uiK, width - badgeW / 2 - 3 * uiK))
        : f < start
          ? badgeW / 2 + 4 * uiK
          : Math.max(badgeW / 2 + 4 * uiK, width - badgeW / 2 - 4 * uiK)
      if (
        Math.abs(localX - badgeCenterX) <= badgeW / 2 + 4 * uiK ||
        (inView && Math.abs(localX - needleX) <= 9 * uiK)
      ) {
        return { kind: 'needle', offscreen: !inView }
      }
      return null
    }

    // Determine lane & check damage hit markers first
    let laneIdx = chars.length
    if (localY < charBottom) {
      laneIdx = 0
      for (let i = 0; i < chars.length; i++) {
        if (localY >= resolvedRowBottoms[i]) laneIdx = i
      }
    }

    const picked = pickHit(visibleHits, laneIdx, localX, localY, uiScale())
    if (picked) {
      const { item: bestItem, folded, openFrame } = picked
      const { hit: h, frame, seg } = folded ?? bestItem
      const { clusterCount, clusterDamage, sameFrame } = bestItem.cluster
      const locale = getLocale()
      const more = openFrame
        ? translate(locale, 'pixi.hit.openFrame')
        : folded
          ? translate(locale, 'pixi.hit.locateSeg')
          : ''
      const subtitle =
        clusterCount > 1
          ? translate(locale, 'pixi.hit.cluster', {
              kind: translate(locale, sameFrame ? 'pixi.hit.sameFrame' : 'pixi.hit.nearFrame'),
              count: clusterCount,
              damage: fmt(clusterDamage),
              more,
            })
          : undefined
      return {
        kind: 'hit',
        openFrame,
        onBackCard: !!folded,
        frame,
        seg,
        hit: h,
        anchorY: bestItem.y - 4,
        itemBottom: bestItem.y + bestItem.h,
        title: clock(frame) + ' · ' + timelineHitLabel(h, chars[h.index]),
        subtitle,
      }
    }

    // Check character turn bar
    if (localY < charBottom) {
      const idx = laneIdx
      const laneTop = resolvedRowBottoms[idx]
      const thisLaneH = Math.max(1, resolvedRowBottoms[idx + 1] - laneTop)
      const { barH, barOffsetY } = laneBarMetrics(thisLaneH)
      const barY = laneTop + barOffsetY
      if (localY >= barY - 2 && localY <= barY + barH + 2) {
        const frameAtX = start + (localX / width) * span
        const hitTurn = groups.find(
          (g) =>
            g.index === idx &&
            g.end > start &&
            g.start < end &&
            ((frameAtX >= g.start && frameAtX <= g.end) ||
              Math.abs(((clamp(g.start, start, end) - start) / span) * width - localX) <= 3),
        )
        if (hitTurn) {
          const winStart = Math.max(0, Math.floor(start))
          const winEnd = Math.ceil(end)
          const jumpFrame = Math.min(winEnd - 1, Math.max(hitTurn.actions[0]?.frame ?? hitTurn.start, winStart))
          let activeAction: any = undefined
          let bestActDist = Infinity
          for (const a of hitTurn.actions) {
            if (a.frame < start || a.frame > end) continue
            const ax = ((a.frame - start) / span) * width
            const d = Math.abs(ax - localX)
            if (d < bestActDist) {
              bestActDist = d
              activeAction = a
            }
          }
          const dur = ((hitTurn.end - hitTurn.start) / 60).toFixed(2)
          const locale = getLocale()
          let title = translate(locale, 'pixi.turn.title', {
            start: clock(hitTurn.start),
            end: clock(hitTurn.end),
            dur,
            label: turnLabel(hitTurn, winStart, winEnd),
          })
          let subtitle = ''
          if (activeAction) {
            const hVisibleActions = hitTurn.actions.filter((a: any) => a.frame >= winStart && a.frame < winEnd)
            const hMoves = hVisibleActions.length > 0 ? collapseActions(hVisibleActions) : []
            const hIdx = hMoves.findIndex((m: any) => m.frames.includes(activeAction.frame))
            if (hIdx !== -1) {
              const tokens = turnLabel(hitTurn, winStart, winEnd).split(' ').filter(Boolean)
              const move = hMoves[hIdx]
              const rawToken = tokens[hIdx] ?? ''
              const baseToken = rawToken.replace(/×\d+$/, '') || rawToken
              const step = move.frames.indexOf(activeAction.frame) + 1
              const label = move.frames.length > 1 ? `${baseToken} ${step}/${move.frames.length}` : baseToken
              const moveStart = move.frames[0]
              const moveEnd = hIdx + 1 < hMoves.length ? hMoves[hIdx + 1].frames[0] : hitTurn.end
              let moveDamage = 0
              let moveCount = 0
              for (const entry of hitFrames) {
                for (const h of entry.data) {
                  if (moveMatchesHit(move, moveStart, moveEnd, hitTurn.index, h, entry.frame)) {
                    moveDamage += Number(h.damage) || 0
                    moveCount += 1
                  }
                }
              }
              title = `${label} · ${clock(activeAction.frame)}`
              subtitle =
                moveCount > 0
                  ? translate(locale, 'pixi.turn.moveSub', { damage: fmt(moveDamage), count: moveCount })
                  : translate(locale, 'pixi.turn.moveNoHit')
            }
          }
          if (!subtitle) {
            const st = turnStats.get(hitTurn) ?? { damage: 0, count: 0 }
            subtitle =
              st.count > 0
                ? translate(locale, 'pixi.turn.totalSub', { damage: fmt(st.damage), count: st.count })
                : translate(locale, 'pixi.turn.totalNoHit')
          }
          return {
            kind: 'turn',
            turn: hitTurn,
            jumpFrame,
            action: activeAction,
            anchorY: barY,
            barBottom: barY + barH,
            title,
            subtitle,
          }
        }
      }

      // Hits and actions take precedence over ice in the same lane.
      if (visibleSeals.length > 0) {
        const frameAtX = start + (localX / width) * span
        const starHit = (SEAL_STAR_RADIUS + 1) * uiScale()
        const release =
          Math.abs(localY - (laneTop + thisLaneH / 2)) <= starHit
            ? visibleSeals.find(
                ({ seal, layout }) =>
                  seal.recipient === idx && layout.releaseX != null && Math.abs(layout.releaseX - localX) <= starHit,
              )
            : undefined
        const hitSeal = (
          release ??
          visibleSeals.find(({ seal }) => seal.recipient === idx && frameAtX >= seal.start && frameAtX < seal.end)
        )?.seal
        if (hitSeal) {
          const dur = ((hitSeal.end - hitSeal.start) / 60).toFixed(2)
          const selfSeal = hitSeal.source != null && hitSeal.recipient === hitSeal.source
          let meterText = ''
          if (!release && sealSeries?.length) {
            let l = 0
            let r = sealSeries.length
            const fProbe = Math.floor(frameAtX)
            while (l < r) {
              const mid = (l + r) >>> 1
              if (sealSeries[mid].frame <= fProbe) l = mid + 1
              else r = mid
            }
            const meter = sealSeries[l - 1]?.data
            if (meter && Number.isFinite(meter.total)) {
              meterText = translate(getLocale(), 'pixi.seal.progress', {
                progress: meter.progress,
                total: meter.total,
              })
            }
          }
          const locale = getLocale()
          return {
            kind: 'seal',
            seal: hitSeal,
            jumpFrame: release ? hitSeal.end : Math.floor(frameAtX),
            anchorY: laneTop + 3,
            barBottom: resolvedRowBottoms[idx + 1] - 3,
            title: translate(locale, 'pixi.seal.title', {
              kind: translate(locale, selfSeal ? 'pixi.seal.selfTitle' : 'pixi.seal.otherTitle'),
              name: chars[idx]?.name ?? '',
              start: clock(hitSeal.start),
              end: clock(hitSeal.end),
              dur,
            }),
            subtitle: release
              ? translate(locale, 'pixi.seal.releaseSub', { time: clock(hitSeal.end), frame: hitSeal.end })
              : translate(locale, 'pixi.seal.bodySub', { progress: meterText }),
          }
        }
      }
    }
    return null
  }

  function localCoords(e: React.PointerEvent) {
    const rect = hostRef.current?.getBoundingClientRect()
    if (!rect) return { x: 0, y: 0 }
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  const cursorStyle = dragging
    ? 'grabbing'
    : hovered?.kind === 'needle'
      ? hovered.offscreen
        ? 'pointer'
        : 'ew-resize'
      : hovered
        ? 'pointer'
        : 'grab'

  return (
    <div
      ref={hostRef}
      style={{
        height: '100%',
        minHeight: 0,
        cursor: cursorStyle,
        gridColumn: 2,
        gridRow: `1 / span ${rowSpan}`,
      }}
      className="relative min-w-0 select-none touch-pan-y"
      onPointerDown={(e) => {
        if (e.button !== 0 || width <= 0) return
        const { x, y } = localCoords(e)
        const target = hitTest(x, y)
        const scrubNeedle = target?.kind === 'needle' && !target.offscreen
        dragRef.current = {
          pointerId: e.pointerId,
          mode: scrubNeedle ? 'scrub' : 'pan',
          startX: e.clientX,
          initialStart: start,
          moved: false,
        }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (width <= 0) return
        const { x, y } = localCoords(e)
        const drag = dragRef.current
        if (drag && drag.pointerId === e.pointerId) {
          const dx = e.clientX - drag.startX
          if (!drag.moved && Math.abs(dx) > 4) {
            drag.moved = true
            setDragging(true)
            setTooltip(null)
            hoverBus?.emit(null)
          }
          if (drag.mode === 'scrub') {
            const frame = clamp(Math.round(start + (x / width) * span), 0, Math.max(0, total - 1))
            onInspectFrame(frame)
          } else if (drag.moved) {
            const nextStart = panViewport(drag.initialStart, span, total, dx, width)
            onViewportChange(nextStart)
          }
          return
        }

        const target = hitTest(x, y)
        const sb = stickyBoundsRef.current
        const insideSticky =
          sb != null && x >= sb.boxX - 4 && x <= sb.boxX + sb.boxW + 4 && y >= sb.barTop && y <= sb.boxY + sb.boxH + 4
        if (target?.kind === 'turn' && target.action) {
          setStickySnap((prev) =>
            prev?.turn === target.turn && prev?.action === target.action
              ? prev
              : { turn: target.turn, action: target.action },
          )
        } else if (!insideSticky) {
          setStickySnap((prev) => (prev ? null : prev))
        }
        const pointerFrame =
          target?.kind === 'hit'
            ? target.frame
            : target?.kind === 'seal'
              ? target.jumpFrame
              : clamp(Math.floor(start + (x / width) * span), 0, Math.max(0, total - 1))
        hoverBus?.emit(pointerFrame)
        setHovered((prev) => (sameRotationHover(prev, target) ? prev : target))
        if (target && (target.kind === 'turn' || target.kind === 'hit' || target.kind === 'seal')) {
          const rect = hostRef.current?.getBoundingClientRect()
          if (rect) {
            const anchorTop = rect.top + target.anchorY
            const anchorBottom = rect.top + (target.kind === 'hit' ? target.itemBottom : target.barBottom)
            const below = anchorTop < 64
            const ty = below ? anchorBottom + 6 : anchorTop - 6
            const vw = typeof window !== 'undefined' ? window.innerWidth : 1200
            const pad = Math.min(200, vw / 2)
            const tx = clamp(e.clientX, pad, Math.max(pad, vw - pad))
            setTooltip({ x: tx, y: ty, below, title: target.title, subtitle: target.subtitle })
          }
        } else {
          setTooltip(null)
        }

        if (hoverFollow && e.pointerType !== 'touch') {
          if (target?.kind === 'hit') {
            if (!target.onBackCard) onSelectHit(target.frame, target.hit, 'hover')
          } else {
            onInspectFrame(pointerFrame)
          }
        }
      }}
      onPointerUp={(e) => {
        const drag = dragRef.current
        if (!drag || drag.pointerId !== e.pointerId) return
        dragRef.current = null
        setDragging(false)
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId)
        }
        if (drag.moved || width <= 0) return

        const { x, y } = localCoords(e)
        const target = hitTest(x, y)
        if (target?.kind === 'needle' && target.offscreen) {
          onCenterFrame()
        } else if (target?.kind === 'hit') {
          onSelectHit(target.frame, target.hit, target.openFrame ? 'overflow' : undefined)
        } else if (target?.kind === 'turn') {
          onInspectFrame(target.jumpFrame)
        } else if (target?.kind === 'seal') {
          const sealRowKey = target.seal.source != null ? `skill/${target.seal.source}/封存` : null
          onInspectFrame(target.jumpFrame, sealRowKey)
        } else {
          // If clicking in damage track near any visible hit, snap to closest visible hit frame
          if (y >= charBottom && visibleHits.length) {
            const frameAtX = start + (x / width) * span
            const nearest = visibleHits
              .filter((item) => item.hit.shared)
              .reduce<(typeof visibleHits)[number] | null>(
                (a, b) => (!a || Math.abs(b.frame - frameAtX) < Math.abs(a.frame - frameAtX) ? b : a),
                null,
              )
            if (nearest && Math.abs(nearest.cx - x) <= 18) {
              onSelectHit(nearest.frame, nearest.hit)
              return
            }
          }
          const frame = clamp(Math.floor(start + (x / width) * span), 0, Math.max(0, total - 1))
          onInspectFrame(frame)
        }
      }}
      onPointerCancel={() => {
        dragRef.current = null
        setDragging(false)
      }}
      onPointerLeave={() => {
        if (!dragRef.current) {
          setHovered(null)
          setStickySnap(null)
          stickyBoundsRef.current = null
          setTooltip(null)
          hoverBus?.emit(null)
        }
      }}
    >
      <CrosshairLine hoverBus={hoverBus} start={start} span={span} />
      <PlayheadLine playhead={playhead} start={start} span={span} />
      <PlaybackLayer
        playhead={playhead}
        start={start}
        span={span}
        width={width}
        height={totalHeight}
        speed={speed}
        flashes={flashes}
        turn={
          playedTurn && {
            start: playedTurn.start,
            end: playedTurn.end,
            element: chars[playedTurn.index]?.element,
            y: playedLane.top + playedLane.barOffsetY,
            h: playedLane.barH,
          }
        }
        chars={chars}
      />
      <TimelineTooltip tooltip={dragging ? null : tooltip} />
    </div>
  )
}
