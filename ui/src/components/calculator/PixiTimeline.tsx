import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { hitKind, hitSourceLabel } from '@public/bonuses.ts'
import { hitLevels, turnLabel } from '@public/timeline.ts'
import { fmt } from '@public/ui.ts'

export const MIN_SPAN_FRAMES = 120

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const clock = (f: number) => (f / 60).toFixed(2) + 's'
const SANS_FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'

type ActionTier = 'burst' | 'skill' | 'normal'

function actionTier(a: any): ActionTier {
  const k = String(a?.variant ?? a?.action ?? '')
  if (k === 'burst') return 'burst'
  if (
    k === 'skill' ||
    k === 'hold' ||
    k === 'special_skill' ||
    k === 'danica_entry' ||
    k === 'danica_guard' ||
    k === 'final' ||
    k.startsWith('unseal')
  ) {
    return 'skill'
  }
  return 'normal'
}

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

export function panViewport(
  viewStart: number,
  span: number,
  total: number,
  deltaPx: number,
  widthPx: number
) {
  const maxStart = Math.max(0, total - span)
  return clamp(viewStart - (deltaPx / Math.max(1, widthPx)) * span, 0, maxStart)
}

export function zoomViewport(
  viewStart: number,
  span: number,
  total: number,
  deltaPx: number,
  anchorRatio: number
) {
  const minSpan = Math.min(MIN_SPAN_FRAMES, Math.max(1, total))
  const ratio = clamp(anchorRatio, 0, 1)
  const anchorFrame = viewStart + ratio * span
  const nextSpan = clamp(span * Math.exp(clamp(deltaPx, -320, 320) * 0.002), minSpan, total)
  const nextStart = clamp(anchorFrame - ratio * nextSpan, 0, Math.max(0, total - nextSpan))
  return { start: nextStart, span: nextSpan }
}

export function normalizeWheelDelta(e: { deltaY: number; deltaX: number; deltaMode: number }) {
  const scale = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 300 : 1
  return {
    dy: e.deltaY * scale,
    dx: e.deltaX * scale,
  }
}

export function tickStepSeconds(spanFrames: number, widthPx: number) {
  const pxPerSec = Math.max(1, widthPx) / Math.max(0.1, spanFrames / 60)
  const candidates = [0.2, 0.5, 1, 2, 5, 10, 15, 20, 30]
  const major = candidates.find(step => step * pxPerSec >= 74) ?? 30
  const subdiv = major === 0.2 || major === 2 || major === 20 ? 4 : 5
  return { major, minor: major / subdiv }
}

interface ElementPalette {
  barFill: number
  bar: number
  tone: number
}

const LIGHT_ELEMENTS: Record<string, ElementPalette> = {
  cryo: { barFill: 0xaff2f9, bar: 0x61d9f4, tone: 0x196985 },
  electro: { barFill: 0xe0bfff, bar: 0xc388f6, tone: 0x7942bd },
  hydro: { barFill: 0xd5eafa, bar: 0x509fd9, tone: 0x2b76ad },
  pyro: { barFill: 0xfbe1d5, bar: 0xee8666, tone: 0xb55439 },
  dendro: { barFill: 0xe3f0c7, bar: 0x8abb49, tone: 0x548320 },
  geo: { barFill: 0xf7e9c7, bar: 0xdaa54b, tone: 0x956820 },
  anemo: { barFill: 0xd2f0e8, bar: 0x4dba9a, tone: 0x19856a },
  physical: { barFill: 0xe6ecf0, bar: 0x8a9ba8, tone: 0x4a5b68 },
}

const DARK_ELEMENTS: Record<string, ElementPalette> = {
  cryo: { barFill: 0x1c5260, bar: 0x61d9f4, tone: 0xa4ebf7 },
  electro: { barFill: 0x543a77, bar: 0xc388f6, tone: 0xdfbeff },
  hydro: { barFill: 0x1b3c59, bar: 0x54a4df, tone: 0x8ccbff },
  pyro: { barFill: 0x4c2720, bar: 0xeb7f5f, tone: 0xffb39c },
  dendro: { barFill: 0x2b421d, bar: 0x8bc448, tone: 0xb5e878 },
  geo: { barFill: 0x47361b, bar: 0xdca94c, tone: 0xf2cb7e },
  anemo: { barFill: 0x194239, bar: 0x49be9d, tone: 0x7ce6c7 },
  physical: { barFill: 0x2c3b4d, bar: 0x8fa3b8, tone: 0xd0dce8 },
}

const FX_COLORS_LIGHT: Record<string, number> = {
  skill: 0x6c57ad,
  set: 0x087e79,
  weapon: 0xac6618,
  team: 0x3574b8,
}

const FX_COLORS_DARK: Record<string, number> = {
  skill: 0xa996eb,
  set: 0x38c7bd,
  weapon: 0xe69b45,
  team: 0x6ab0f3,
}

function paletteOf(element: string, dark: boolean): ElementPalette {
  const table = dark ? DARK_ELEMENTS : LIGHT_ELEMENTS
  return table[element] ?? table.physical
}

function fxColorOf(kind: string, tone: string, dark: boolean): number {
  if (tone && LIGHT_ELEMENTS[tone]) {
    if (kind === 'energy' || kind === 'aura') return paletteOf(tone, dark).bar
    return dark ? paletteOf(tone, dark).bar : paletteOf(tone, dark).tone
  }
  if (!tone && kind === 'team') return dark ? 0x7ca6cc : 0x4d7396
  const map = dark ? FX_COLORS_DARK : FX_COLORS_LIGHT
  return map[kind] ?? (dark ? 0x7ca6cc : 0x4d7396)
}

function useDarkClass() {
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  )
  useEffect(() => {
    const root = document.documentElement
    const sync = () => setDark(root.classList.contains('dark'))
    sync()
    const mo = new MutationObserver(sync)
    mo.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => mo.disconnect()
  }, [])
  return dark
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
      anchorY: number
      itemBottom: number
      title: string
      subtitle?: string
    }
  | {
      kind: 'fx'
      jumpFrame: number
      rowKey: string
      rowIdx: number
      spanIdx: number
      tip: string
      detail?: string
    }

interface TooltipState {
  x: number
  y: number
  below?: boolean
  title: string
  subtitle?: string
}

function TimelineTooltip({ tooltip }: { tooltip: TooltipState | null }) {
  if (!tooltip || typeof document === 'undefined') return null
  return createPortal(
    <div
      style={{
        left: tooltip.x + 'px',
        top: tooltip.y + 'px',
        transform: tooltip.below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
      }}
      className="pointer-events-none fixed z-50 w-max max-w-[min(460px,calc(100vw-24px))] rounded-lg bg-[#1b2e40]/95 px-2.5 py-1.5 font-sans text-[11.5px] leading-snug text-white shadow-lg"
    >
      <div className="truncate font-semibold">{tooltip.title}</div>
      {tooltip.subtitle && (
        <div className="mt-0.5 truncate text-[11px] font-normal text-slate-300 tabular-nums">
          {tooltip.subtitle}
        </div>
      )}
    </div>,
    document.body
  )
}

function sameRotationHover(a: HoverTarget | null, b: HoverTarget | null) {
  if (a === b) return true
  if (!a || !b || a.kind !== b.kind) return false
  if (a.kind === 'needle' && b.kind === 'needle') return a.offscreen === b.offscreen
  if (a.kind === 'turn' && b.kind === 'turn') return a.turn === b.turn && a.action === b.action
  if (a.kind === 'hit' && b.kind === 'hit') return a.frame === b.frame && a.seg === b.seg
  return false
}

function sameFxHover(
  a: Extract<HoverTarget, { kind: 'fx' }> | null,
  b: Extract<HoverTarget, { kind: 'fx' }> | null
) {
  if (a === b) return true
  if (!a || !b) return false
  return a.rowIdx === b.rowIdx && a.spanIdx === b.spanIdx
}

interface HitVisualStyle {
  fill: number
  gradTop?: number
  gradBottom?: number
  edge?: number
  core?: number
  glow?: number
  shape: 'pill' | 'star' | 'diamond' | 'dot'
}

function hitVisualStyle(hit: any, fallbackElement: string | undefined, dark: boolean): HitVisualStyle {
  const rx = hit.reaction
  if (rx === 'stellar-conduct') {
    if (hit.element === 'cryo') {
      return { shape: 'star', fill: 0xb3f2fb, gradTop: 0xffffff, gradBottom: 0xb3f2fb, edge: 0x4eb5cc, glow: 0x8ee6f8 }
    }
    if (hit.element === 'electro') {
      return { shape: 'star', fill: 0x908dd3, gradTop: 0xffffff, gradBottom: 0x908dd3, edge: 0x5c589e, glow: 0xb2afe6 }
    }
    return { shape: 'star', fill: 0xb3f2fb, gradTop: 0xffffff, gradBottom: 0xb3f2fb, edge: 0x4eb5cc, glow: 0x8ee6f8 }
  }
  if (rx === 'stellar-swirl') {
    return { shape: 'star', fill: 0x9cf2dd, gradTop: 0xffffff, gradBottom: 0x9cf2dd, edge: 0x2e9e86, glow: 0x6ee6ca }
  }
  if (rx === 'lunarcharged') {
    return { shape: 'diamond', fill: 0xb886f8, gradTop: 0xf2eeff, gradBottom: 0xb886f8, edge: 0x5b32a8, glow: 0xc8a8ff }
  }
  if (rx === 'lunarbloom') {
    return { shape: 'diamond', fill: 0x4de8a2, gradTop: 0xe8fffa, gradBottom: 0x4de8a2, edge: 0x1b7a51, glow: 0x88f2c4 }
  }
  if (rx === 'lunarcrystallize') {
    return { shape: 'diamond', fill: 0xffd768, gradTop: 0xfffbe8, gradBottom: 0xffd768, edge: 0xb87a14, glow: 0xffe496 }
  }
  const elem = hit.element || fallbackElement
  const barColor = paletteOf(elem, dark).bar
  if (hitKind(hit) === 'transform') {
    return { shape: 'dot', fill: barColor }
  }
  const amp = rx === 'melt' || rx === 'vaporize' || rx === 'aggravate' || rx === 'spread'
  if (elem === 'cryo') {
    return {
      shape: 'pill',
      fill: 0xb8fcfe,
      edge: 0x5ec6d8,
      glow: 0x7ce9f8,
      core: amp ? 0xffffff : undefined,
    }
  }
  if (elem === 'electro') {
    return {
      shape: 'pill',
      fill: 0xd7a3f9,
      edge: 0x9b5fd6,
      glow: 0xd7a3f9,
      core: amp ? 0xffffff : undefined,
    }
  }
  return {
    shape: 'pill',
    fill: barColor,
    edge: barColor,
    glow: barColor,
    core: amp ? 0xffffff : undefined,
  }
}

function starPoly(cx: number, cy: number, outer: number, inner: number) {
  const pts: number[] = []
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outer : inner
    const a = (i * Math.PI) / 4 - Math.PI / 2
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
  }
  return pts
}

function diamondPoly(cx: number, cy: number, r: number) {
  return [cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy]
}

function laneBarMetrics(laneHeight: number) {
  const barH = clamp(Math.round(laneHeight * 0.38), 24, 36)
  const barOffsetY = Math.max(4, Math.round(laneHeight * 0.07))
  return { barH, barOffsetY }
}

export function computeDamageStack(hitFrames: any[], span: number, width: number, fixedH = 64) {
  if (!hitFrames.length) return { depth: 1, levels: [] as number[], height: 0 }
  const safeW = Math.max(240, width)
  const xs = hitFrames.map(h => (h.frame / Math.max(1, span)) * safeW)
  const { depth, levels } = hitLevels(xs, 7)
  return {
    depth: Math.max(1, depth),
    levels,
    height: fixedH,
  }
}

export function PixiRotationCanvas({
  chars,
  names,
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
  stackDepth,
  stackLevels,
  rowSpan,
  onViewportChange,
  onInspectFrame,
  onSelectHit,
  onCenterFrame,
}: {
  chars: any[]
  names: string[]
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
  stackDepth: number
  stackLevels: number[]
  rowSpan: number
  onViewportChange: (nextStart: number, nextSpan?: number) => void
  onInspectFrame: (frame: number, focusKey?: string | null) => void
  onSelectHit: (frame: number, hit: any) => void
  onCenterFrame: () => void
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [hovered, setHovered] = useState<HoverTarget | null>(null)
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)
  const dark = useDarkClass()

  const resolvedRowBottoms = useMemo(
    () =>
      rowBottoms && rowBottoms.length === chars.length + 1
        ? rowBottoms
        : [rulerHeight, ...chars.map((_, i) => rulerHeight + (i + 1) * laneHeight)],
    [rowBottoms, chars.length, rulerHeight, laneHeight]
  )
  const resolvedRulerH = resolvedRowBottoms[0] ?? rulerHeight
  const charBottom = resolvedRowBottoms[chars.length] ?? rulerHeight + chars.length * laneHeight
  const fallbackHeight = charBottom + (hitFrames.length ? damageHeight : 0)
  const totalHeight = Math.max(
    80,
    totalHeightOverride && totalHeightOverride > 0 ? totalHeightOverride : fallbackHeight
  )
  const end = Math.min(total, start + span)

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
    gradients: Map<string, any>
  } | null>(null)

  const drawRef = useRef<() => void>(() => {})
  const wheelStateRef = useRef({ start, span, total, width, onViewportChange })
  wheelStateRef.current = { start, span, total, width, onViewportChange }

  const dragRef = useRef<{
    pointerId: number
    mode: 'pan' | 'scrub'
    startX: number
    initialStart: number
    moved: boolean
  } | null>(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const sync = () => setWidth(el.clientWidth)
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Non-passive wheel listener so mouse wheel zooms timeline without scrolling page
  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const st = wheelStateRef.current
      if (st.width <= 0) return
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const ratio = clamp((e.clientX - rect.left) / st.width, 0, 1)
      const { dy, dx } = normalizeWheelDelta(e)
      if (dy !== 0) {
        const next = zoomViewport(st.start, st.span, st.total, dy, ratio)
        st.onViewportChange(next.start, next.span)
      } else if (dx !== 0) {
        const nextStart = panViewport(st.start, st.span, st.total, -dx, st.width)
        st.onViewportChange(nextStart)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Initialize PixiJS Application once on client mount
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let disposed = false
    let initialized = false
    let appInstance: any = null

    loadPixi().then(async PIXI => {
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
          fontFamily: '"Times New Roman", "Songti SC", STSong, serif',
          fontSize: 13,
          fontWeight: '600',
          fill: 0xffffff,
        },
      })
      badgeText.anchor.set(0.5, 0.5)
      app.stage.addChild(gridGfx, barsGfx, hitsGfx, labelsLayer, needleGfx, badgeText)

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

  // Precompute global peak damage and per-turn totals for visual scaling and tooltips
  const peakDamage = useMemo(() => {
    let peak = 0
    for (let i = 0; i < hitFrames.length; i++) {
      const data = hitFrames[i].data
      for (let j = 0; j < data.length; j++) {
        const d = Number(data[j].damage) || 0
        if (d > peak) peak = d
      }
    }
    return peak > 0 ? peak : 1
  }, [hitFrames])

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

  // Precompute bounded 2-row per-lane hit markers with spatial clustering and damage-scaled sizing
  const visibleHits = useMemo(() => {
    if (!hitFrames.length || width <= 0) return []
    const margin = span * 0.02
    const damageTop = charBottom
    const resolvedDamageH = Math.max(0, totalHeight - damageTop)
    const currentFrame = latestHits?.[0]?.frame
    const CLUSTER_DX = 8
    const items: {
      lane: number
      frame: number
      cx: number
      seg: number
      hit: any
      y: number
      h: number
      stripTop: number
      stripBottom: number
      rowPitch: number
      dmgScale: number
      clusterCount: number
      clusterDamage: number
      folded: boolean
      hiddenCount: number
      style: HitVisualStyle
      crit: boolean
      active: boolean
    }[] = []

    const laneCount = chars.length + (damageHeight > 0 ? 1 : 0)
    const laneBuckets: { frame: number; cx: number; seg: number; hit: any }[][] =
      Array.from({ length: laneCount }, () => [])

    for (let idx = 0; idx < hitFrames.length; idx++) {
      const entry = hitFrames[idx]
      if (entry.frame < start - margin || entry.frame > end + margin) continue
      const cx = ((entry.frame - start) / span) * width
      for (let hi = 0; hi < entry.data.length; hi++) {
        const h = entry.data[hi]
        const lane = h.shared ? chars.length : clamp(h.index ?? 0, 0, Math.max(0, chars.length - 1))
        if (lane >= laneCount) continue
        laneBuckets[lane].push({ frame: entry.frame, cx, seg: hi, hit: h })
      }
    }

    const shapeRank = (shape: HitVisualStyle['shape']) =>
      shape === 'star' || shape === 'diamond' ? 2 : shape === 'pill' ? 1 : 0

    for (let lane = 0; lane < laneCount; lane++) {
      const list = laneBuckets[lane]
      if (!list.length) continue
      list.sort((a, b) => a.cx - b.cx || (Number(b.hit.damage) || 0) - (Number(a.hit.damage) || 0))

      const laneTop = lane < chars.length ? resolvedRowBottoms[lane] : damageTop
      const laneBottom = lane < chars.length ? resolvedRowBottoms[lane + 1] : totalHeight
      const thisLaneH = Math.max(1, laneBottom - laneTop)
      const { barH, barOffsetY } = laneBarMetrics(thisLaneH)
      const stripTop = lane < chars.length ? laneTop + barOffsetY + barH + 3 : damageTop + 3
      const stripBottom = Math.max(stripTop + 12, laneBottom - 3)
      const stripH = Math.max(12, stripBottom - stripTop)
      const maxRows = stripH >= 20 ? 2 : 1

      // Non-chained spatial buckets anchored on first item cx
      const spatialBuckets: (typeof list)[] = []
      for (let i = 0; i < list.length; i++) {
        const entry = list[i]
        const last = spatialBuckets.at(-1)
        if (last && entry.cx - last[0].cx <= CLUSTER_DX) {
          last.push(entry)
        } else {
          spatialBuckets.push([entry])
        }
      }

      const kept: {
        entry: (typeof list)[number]
        style: HitVisualStyle
        row: number
        clusterCount: number
        clusterDamage: number
        folded: boolean
        hiddenCount: number
        active: boolean
      }[] = []

      for (const bucket of spatialBuckets) {
        const bucketCount = bucket.length
        const bucketDamage = bucket.reduce((s, e) => s + (Number(e.hit.damage) || 0), 0)
        if (bucketCount <= maxRows) {
          for (let r = 0; r < bucketCount; r++) {
            const entry = bucket[r]
            kept.push({
              entry,
              style: hitVisualStyle(entry.hit, chars[entry.hit.index]?.element, dark),
              row: r,
              clusterCount: 1,
              clusterDamage: Number(entry.hit.damage) || 0,
              folded: false,
              hiddenCount: 0,
              active: currentFrame === entry.frame && selectedHit === entry.seg,
            })
          }
        } else {
          const decorated = bucket.map(entry => ({
            entry,
            style: hitVisualStyle(entry.hit, chars[entry.hit.index]?.element, dark),
            active: currentFrame === entry.frame && selectedHit === entry.seg,
          }))
          decorated.sort(
            (a, b) =>
              Number(b.active) - Number(a.active) ||
              shapeRank(b.style.shape) - shapeRank(a.style.shape) ||
              (Number(b.entry.hit.damage) || 0) - (Number(a.entry.hit.damage) || 0)
          )
          const slot0 = decorated[0]
          if (maxRows === 1) {
            kept.push({
              ...slot0,
              row: 0,
              clusterCount: bucketCount,
              clusterDamage: bucketDamage,
              folded: true,
              hiddenCount: bucketCount - 1,
            })
          } else {
            kept.push({
              ...slot0,
              row: 0,
              clusterCount: bucketCount,
              clusterDamage: bucketDamage,
              folded: false,
              hiddenCount: 0,
            })
            const slot1 =
              decorated.slice(1).find(d => d.style.shape !== slot0.style.shape) ?? decorated[1]
            kept.push({
              ...slot1,
              row: 1,
              clusterCount: bucketCount,
              clusterDamage: bucketDamage,
              folded: true,
              hiddenCount: bucketCount - 2,
            })
          }
        }
      }

      const rowCount = kept.some(k => k.row > 0) ? 2 : 1
      const rowPitch = rowCount === 1 ? Math.min(13, stripH) : Math.min(13.5, stripH / 2)
      const bandTop = stripTop + Math.max(0, (stripH - rowPitch * rowCount) / 2)
      const baseH = clamp(rowPitch - 2, 5.5, 9.5)

      for (const k of kept) {
        const y = bandTop + k.row * rowPitch + (rowPitch - baseH) / 2
        const dmgScale =
          0.78 + 0.28 * Math.sqrt(clamp((Number(k.entry.hit.damage) || 0) / peakDamage, 0, 1))
        items.push({
          lane,
          frame: k.entry.frame,
          cx: k.entry.cx,
          seg: k.entry.seg,
          hit: k.entry.hit,
          y,
          h: baseH,
          stripTop,
          stripBottom: lane < chars.length ? stripBottom : damageTop + resolvedDamageH - 3,
          rowPitch,
          dmgScale,
          clusterCount: k.clusterCount,
          clusterDamage: k.clusterDamage,
          folded: k.folded,
          hiddenCount: k.hiddenCount,
          style: k.style,
          crit: !!k.entry.hit.crit,
          active: k.active,
        })
      }
    }
    return items
  }, [
    hitFrames,
    width,
    damageHeight,
    span,
    rulerHeight,
    chars,
    laneHeight,
    resolvedRowBottoms,
    charBottom,
    totalHeight,
    latestHits,
    start,
    end,
    selectedHit,
    dark,
    peakDamage,
  ])

  drawRef.current = () => {
    const ctx = pixiStateRef.current
    if (!ctx || width <= 0 || totalHeight <= 0) return
    const { app, PIXI, gridGfx, barsGfx, hitsGfx, needleGfx, labelsLayer, textPool, badgeText } = ctx

    const res = Math.min(window.devicePixelRatio || 1, 2)
    if (
      app.renderer.width !== Math.round(width * res) ||
      app.renderer.height !== Math.round(totalHeight * res)
    ) {
      app.renderer.resolution = res
      app.renderer.resize(width, totalHeight)
      const canvas = app.canvas as HTMLCanvasElement
      canvas.style.width = '100%'
      canvas.style.height = '100%'
    }

    let poolIdx = 0
    const acquireText = (
      str: string,
      opts: { size: number; color: number; weight?: string; italic?: boolean; family?: string }
    ) => {
      let t = textPool[poolIdx]
      if (!t) {
        t = new PIXI.Text({
          text: str,
          style: {
            fontFamily: opts.family ?? '"Times New Roman", "Songti SC", STSong, serif',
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
        const fam = opts.family ?? '"Times New Roman", "Songti SC", STSong, serif'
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
      poolIdx++
      return t
    }

    const inkColor = dark ? 0xf4f4f7 : 0x303954
    const mutedColor = dark ? 0xb3c6dc : 0x5f687d
    const ruleColor = dark ? 0xe6eff5 : 0x1b2e40
    const ruleAlpha = 0.15
    const pointerColor = dark ? 0xeeb661 : 0xd18a24
    const bgColor = dark ? 0x1a2942 : 0xfcf9f6

    gridGfx.clear()
    barsGfx.clear()
    hitsGfx.clear()
    needleGfx.clear()

    // 1. Horizontal dividers & right border (one line per row bottom matching CSS inset 0 -1px)
    for (const bottom of resolvedRowBottoms) {
      const y = bottom - 0.5
      gridGfx.moveTo(0, y).lineTo(width, y).stroke({ width: 1, color: ruleColor, alpha: ruleAlpha })
    }
    if (damageHeight > 0 && hitFrames.length) {
      gridGfx.moveTo(0, totalHeight - 0.5).lineTo(width, totalHeight - 0.5).stroke({
        width: 1,
        color: ruleColor,
        alpha: ruleAlpha,
      })
    }
    gridGfx.moveTo(width - 0.5, resolvedRulerH).lineTo(width - 0.5, totalHeight).stroke({
      width: 1,
      color: ruleColor,
      alpha: ruleAlpha,
    })

    // Playhead horizontal badge box calculated early so ruler labels don't collide
    const rulerFontSize = clamp(Math.round(width * 0.0135), 11, 17)
    const inView = f >= start && f <= end
    const needleX = ((f - start) / span) * width
    const badgeStr = inView
      ? `${(f / 60).toFixed(2)} s`
      : f < start
        ? `← ${(f / 60).toFixed(2)} s`
        : `${(f / 60).toFixed(2)} s →`
    if (badgeText.style.fontSize !== rulerFontSize) badgeText.style.fontSize = rulerFontSize
    if (badgeText.text !== badgeStr) badgeText.text = badgeStr
    const badgePadX = 8
    const badgeW = Math.max(rulerFontSize * 4.1, badgeText.width + badgePadX * 2)
    const badgeH = Math.round(rulerFontSize * 1.55)
    const badgeCenterX = inView
      ? clamp(needleX, badgeW / 2 + 3, Math.max(badgeW / 2 + 3, width - badgeW / 2 - 3))
      : f < start
        ? badgeW / 2 + 4
        : Math.max(badgeW / 2 + 4, width - badgeW / 2 - 4)
    const badgeY = Math.max(3, Math.round(resolvedRulerH * 0.09))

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
      const tickH = resolvedRulerH * (isMajor ? 0.25 : 0.14)
      gridGfx
        .moveTo(x, resolvedRulerH - tickH)
        .lineTo(x, resolvedRulerH)
        .stroke({ width: 1, color: inkColor, alpha: isMajor ? 0.44 : 0.24 })

      if (isMajor) {
        gridGfx
          .moveTo(x, resolvedRulerH)
          .lineTo(x, totalHeight)
          .stroke({ width: 1, color: ruleColor, alpha: ruleAlpha * 0.85 })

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
          ly < badgeY + badgeH + 2 &&
          lx + lw > badgeCenterX - badgeW / 2 - 4 &&
          lx < badgeCenterX + badgeW / 2 + 4
        lbl.position.set(lx, ly)
        lbl.alpha = overlapsBadge ? 0.2 : 0.9
      }
    }

    // 3. Character Action Turn Bars
    const winStart = Math.max(0, Math.floor(start))
    const winEnd = Math.ceil(end)

    for (let i = 0; i < chars.length; i++) {
      const c = chars[i]
      const pal = paletteOf(c.element, dark)
      const laneTop = resolvedRowBottoms[i]
      const thisLaneH = Math.max(1, resolvedRowBottoms[i + 1] - laneTop)
      const { barH, barOffsetY } = laneBarMetrics(thisLaneH)
      const barRadius = clamp(Math.round(barH * 0.24), 5, 8)
      const barFontSize = clamp(Math.round(barH * 0.43), 11, 13.5)
      const barY = laneTop + barOffsetY
      const charTurns = groups.filter(g => g.index === i && g.end > start && g.start < end)
      let rightCursor = 2

      for (let ti = 0; ti < charTurns.length; ti++) {
        const g = charTurns[ti]
        const nextTurn = charTurns[ti + 1]
        const x0 = clamp(((g.start - start) / span) * width, 0, width)
        const x1 = clamp(((g.end - start) / span) * width, 0, width)
        const w = Math.max(2.5, x1 - x0)
        const nextX0 = nextTurn ? clamp(((nextTurn.start - start) / span) * width, 0, width) : width - 2
        const isLit = g.start <= f && f < g.end
        const isHov = hovered?.kind === 'turn' && hovered.turn === g
        const hoveredAction = isHov && hovered?.kind === 'turn' ? hovered.action : null

        barsGfx.roundRect(x0, barY, w, barH, barRadius).fill({ color: pal.barFill })
        if (w > 4) {
          barsGfx
            .roundRect(
              x0 + 1,
              barY + 1,
              w - 2,
              Math.max(3, Math.round(barH * 0.34)),
              Math.max(2, barRadius - 1)
            )
            .fill({ color: 0xffffff, alpha: dark ? 0.06 : 0.22 })
        }
        barsGfx.roundRect(x0, barY, w, barH, barRadius).stroke({
          width: isHov ? 2 : isLit ? 1.5 : 1,
          color: isHov ? pointerColor : pal.bar,
          alpha: isHov ? 0.96 : isLit ? 0.8 : 0.42,
        })

        // Tiered sub-action tick marks along bar bottom edge
        for (const a of g.actions) {
          if (a.frame < start || a.frame > end) continue
          const ax = ((a.frame - start) / span) * width
          if (ax < x0 + 1 || ax > x0 + w - 1) continue
          const tier = actionTier(a)
          const isActHov = hoveredAction === a
          const tickH =
            tier === 'burst'
              ? clamp(Math.round(barH * 0.34), 7, 10)
              : tier === 'skill'
                ? clamp(Math.round(barH * 0.22), 5, 7)
                : 3.5
          const tickW = isActHov ? 2.4 : tier === 'burst' ? 2 : tier === 'skill' ? 1.4 : 1
          const tickColor = isActHov ? pointerColor : pal.tone
          const tickAlpha = isActHov
            ? 1
            : tier === 'burst'
              ? 0.92
              : tier === 'skill'
                ? isHov
                  ? 0.85
                  : 0.56
                : isHov
                  ? 0.45
                  : 0.22
          barsGfx
            .moveTo(ax, barY + barH - tickH)
            .lineTo(ax, barY + barH - 1)
            .stroke({ width: tickW, color: tickColor, alpha: tickAlpha })
          if (tier === 'burst' || isActHov) {
            barsGfx
              .circle(ax, barY + barH - tickH - 1, 2)
              .fill({ color: tickColor, alpha: isActHov ? 1 : 0.92 })
          }
        }

        // Sans-serif token badges inside action bar (with compact fallback when narrow)
        const label = turnLabel(g, winStart, winEnd)
        const tokens = label.split(' ').filter(Boolean)
        const savedPoolIdx = poolIdx
        const tokenSpecs = tokens.map(tok => {
          const tier = tokenTier(tok)
          const padX = tier === 'burst' ? 5 : tier === 'skill' ? 4 : 0
          const txt = acquireText(tok, {
            family: SANS_FONT,
            size: barFontSize,
            color:
              tier === 'burst' ? (dark ? 0x0e161d : 0xffffff) : tier === 'skill' ? pal.tone : inkColor,
            weight: tier === 'burst' ? '700' : tier === 'skill' ? '600' : '500',
            italic: false,
          })
          return { tok, tier, padX, txt }
        })
        const tokenGap = 4
        const totalTokenW =
          tokenSpecs.reduce((s, sp) => s + sp.txt.width + sp.padX * 2, 0) +
          Math.max(0, tokenSpecs.length - 1) * tokenGap
        const textCenterY = barY + (barH - 4) / 2
        const pillH = Math.min(barH - 8, barFontSize + 5)
        const pillY = textCenterY - pillH / 2
        const idealLeft = x0 + (w - totalTokenW) / 2

        if (tokenSpecs.length > 0 && totalTokenW + 10 <= w && idealLeft >= rightCursor) {
          let curX = idealLeft
          for (const sp of tokenSpecs) {
            const boxW = sp.txt.width + sp.padX * 2
            if (sp.tier === 'burst') {
              barsGfx
                .roundRect(curX, pillY, boxW, pillH, 4)
                .fill({ color: pal.tone, alpha: 0.95 })
            } else if (sp.tier === 'skill') {
              barsGfx
                .roundRect(curX, pillY, boxW, pillH, 4)
                .fill({ color: pal.tone, alpha: dark ? 0.22 : 0.14 })
            }
            sp.txt.position.set(curX + sp.padX, textCenterY - sp.txt.height / 2)
            curX += boxW + tokenGap
          }
          rightCursor = idealLeft + totalTokenW + 6
        } else {
          for (let p = savedPoolIdx; p < poolIdx; p++) textPool[p].visible = false
          poolIdx = savedPoolIdx

          const txt = acquireText(label, {
            family: SANS_FONT,
            size: barFontSize,
            color: inkColor,
            weight: '600',
            italic: false,
          })
          const guard = g.actions.some(
            (a: any) => a.variant === 'danica_entry' || a.variant === 'danica_guard'
          )
          const hardLimit = guard ? nextX0 : width - 2
          const availSpace = hardLimit - rightCursor
          if (availSpace >= Math.min(txt.width, 18)) {
            const maxLeft = Math.max(0, hardLimit - txt.width)
            const pos = clamp(x0 + (w - txt.width) / 2, Math.min(rightCursor, maxLeft), maxLeft)
            txt.position.set(pos, textCenterY - txt.height / 2)
            rightCursor = pos + txt.width + 5
          } else {
            txt.visible = false
          }
        }
      }
    }

    // 4. Hit / Damage markers inside each character lane (and shared lane when present)
    const getGradient = (top: number, bottom: number) => {
      const key = `${top.toString(16)}-${bottom.toString(16)}`
      let g = ctx.gradients.get(key)
      if (!g) {
        g = new PIXI.FillGradient({
          type: 'linear',
          start: { x: 0, y: 0 },
          end: { x: 0, y: 1 },
          colorStops: [
            { offset: 0, color: top },
            { offset: 1, color: bottom },
          ],
          textureSpace: 'local',
        })
        ctx.gradients.set(key, g)
      }
      return g
    }

    const lastBadgeRight: Record<number, number> = {}
    for (const item of visibleHits) {
      const isHov = hovered?.kind === 'hit' && hovered.frame === item.frame && hovered.seg === item.seg
      const { style, crit, active, dmgScale, folded, hiddenCount } = item
      const cy = item.y + item.h / 2
      const maxHalfH = Math.max(
        2,
        Math.min(cy - item.stripTop, item.stripBottom - cy, (item.rowPitch - 1) / 2)
      )
      const relDmg = clamp((Number(item.hit.damage) || 0) / peakDamage, 0, 1)
      const lowAlphaBoost = active || isHov ? 1 : 0.72 + 0.28 * Math.sqrt(relDmg)
      const laneTone =
        item.lane < chars.length
          ? paletteOf(chars[item.lane].element, dark).tone
          : (style.edge ?? style.fill)
      const isFolded = folded && hiddenCount > 0

      if (style.shape === 'star' || style.shape === 'diamond') {
        const rawR = (crit ? clamp(item.h * 0.62, 4.6, 6.2) : clamp(item.h * 0.5, 3.8, 5.0)) * dmgScale
        const r = Math.min(rawR, maxHalfH)
        const poly =
          style.shape === 'star'
            ? (cx: number, y: number, rad: number) => starPoly(cx, y, rad, rad * 0.42)
            : (cx: number, y: number, rad: number) => diamondPoly(cx, y, rad)
        const alpha = active || isHov ? 1 : (crit ? 1 : 0.48) * lowAlphaBoost
        if (isFolded) {
          const dy = Math.min(1.5, Math.max(0, item.stripBottom - (cy + r)))
          hitsGfx
            .poly(poly(item.cx + 2.5, cy + dy, r))
            .fill({ color: bgColor, alpha: 0.95 })
            .stroke({ width: 1.25, color: laneTone, alpha: 0.85 })
        }
        if (style.gradTop != null && style.gradBottom != null) {
          hitsGfx
            .poly(poly(item.cx, cy, r))
            .fill({ fill: getGradient(style.gradTop, style.gradBottom), alpha })
        } else {
          hitsGfx.poly(poly(item.cx, cy, r)).fill({ color: style.fill, alpha })
        }
        if (style.edge != null) {
          hitsGfx.poly(poly(item.cx, cy, r)).stroke({
            width: crit ? 0.9 : 0.8,
            color: style.edge,
            alpha: dark ? 0.5 : 0.75,
          })
        }
        if (active || isHov) {
          const hr = Math.min(r + 2.2, maxHalfH + 1)
          hitsGfx.poly(poly(item.cx, cy, hr)).stroke({ width: 1.8, color: pointerColor, alpha: 1 })
        }
      } else if (style.shape === 'dot') {
        const r = Math.min(clamp(item.h * 0.36, 2.6, 3.6) * dmgScale, maxHalfH)
        const alpha = active || isHov ? 1 : 0.78 * lowAlphaBoost
        if (isFolded) {
          const dy = Math.min(1.5, Math.max(0, item.stripBottom - (cy + r)))
          hitsGfx
            .circle(item.cx + 2.5, cy + dy, r)
            .fill({ color: bgColor, alpha: 0.95 })
            .stroke({ width: 1.25, color: laneTone, alpha: 0.85 })
        }
        hitsGfx.circle(item.cx, cy, r).fill({ color: style.fill, alpha })
        if (active || isHov) {
          hitsGfx
            .circle(item.cx, cy, Math.min(r + 2, maxHalfH + 1))
            .stroke({ width: 1.8, color: pointerColor, alpha: 1 })
        }
      } else {
        const w = crit ? 5.5 : 4.8
        const rawH = (crit ? item.h : Math.max(4.8, item.h * 0.84)) * dmgScale
        const h = Math.min(rawH, maxHalfH * 2)
        const py = cy - h / 2
        const rad = Math.min(2, h / 2)
        const alpha = active || isHov ? 1 : (crit ? 0.96 : 0.36) * lowAlphaBoost
        if (isFolded) {
          const dy = Math.min(1.5, Math.max(0, item.stripBottom - (cy + h / 2)))
          hitsGfx
            .roundRect(item.cx - w / 2 + 2.5, py + dy, w, h, rad)
            .fill({ color: bgColor, alpha: 0.95 })
            .stroke({ width: 1.25, color: laneTone, alpha: 0.85 })
        }
        hitsGfx
          .roundRect(item.cx - w / 2, py, w, h, rad)
          .fill({ color: style.fill, alpha })
        hitsGfx
          .roundRect(item.cx - w / 2, py, w, h, rad)
          .stroke({
            width: 0.85,
            color: style.edge ?? style.fill,
            alpha: crit ? (dark ? 0.45 : 0.72) : 0.62,
          })
        if (style.core != null && h >= 4) {
          hitsGfx.circle(item.cx, cy, 1.1).fill({ color: style.core, alpha: 0.9 })
        }
        if (active || isHov) {
          const pad = Math.min(1.5, Math.max(0.5, maxHalfH - h / 2 + 1))
          hitsGfx
            .roundRect(item.cx - w / 2 - 1.5, py - pad, w + 3, h + pad * 2, Math.min(2.5, rad + 1))
            .stroke({ width: 1.8, color: pointerColor, alpha: 1 })
        }
      }

      if (isFolded) {
        const badgeTxt = acquireText(`+${hiddenCount}`, {
          family: SANS_FONT,
          size: 8.5,
          weight: '700',
          color: dark ? 0x0e161d : 0xffffff,
          italic: false,
        })
        const pillW = Math.max(14, badgeTxt.width + 6)
        const pillH = Math.min(11, Math.max(8, item.stripBottom - item.stripTop))
        const pillX = item.cx + (style.shape === 'pill' ? 4.5 : 6)
        const pillY = clamp(cy - pillH / 2, item.stripTop, item.stripBottom - pillH)
        const prevRight = lastBadgeRight[item.lane] ?? -Infinity
        if (pillX >= prevRight && pillX + pillW <= width - 2) {
          hitsGfx
            .roundRect(pillX, pillY, pillW, pillH, pillH / 2)
            .fill({ color: laneTone, alpha: 0.92 })
            .stroke({ width: 1, color: bgColor, alpha: 0.85 })
          badgeTxt.position.set(
            pillX + (pillW - badgeTxt.width) / 2,
            pillY + (pillH - badgeTxt.height) / 2
          )
          lastBadgeRight[item.lane] = pillX + pillW + 2
        } else {
          badgeTxt.visible = false
        }
      }
    }

    // 5. Playhead needle + diamond + ruler time badge
    if (inView) {
      const diamondY = resolvedRulerH * 0.76
      needleGfx
        .moveTo(needleX, diamondY)
        .lineTo(needleX, totalHeight)
        .stroke({ width: 2, color: pointerColor, alpha: 0.95 })

      const d = 5.5
      needleGfx
        .poly([needleX, diamondY - d, needleX + d, diamondY, needleX, diamondY + d, needleX - d, diamondY])
        .fill({ color: pointerColor })
        .stroke({ width: 1.5, color: bgColor })
    }

    needleGfx
      .roundRect(badgeCenterX - badgeW / 2, badgeY, badgeW, badgeH, 5)
      .fill({ color: 0xb4751a, alpha: inView ? 1 : 0.85 })
      .stroke({ width: 1, color: 0xd9a457 })
    badgeText.position.set(badgeCenterX, badgeY + badgeH / 2)

    for (let i = poolIdx; i < textPool.length; i++) {
      textPool[i].visible = false
    }

    app.renderer.render(app.stage)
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
    peakDamage,
    total,
    start,
    span,
    f,
    hovered,
    resolvedRowBottoms,
    resolvedRulerH,
    damageHeight,
    dark,
  ])

  function hitTest(localX: number, localY: number): HoverTarget | null {
    if (width <= 0) return null
    // Check ruler playhead badge / diamond
    if (localY <= resolvedRulerH) {
      const inView = f >= start && f <= end
      const needleX = ((f - start) / span) * width
      const badgeW = 68
      const badgeCenterX = inView
        ? clamp(needleX, badgeW / 2 + 3, Math.max(badgeW / 2 + 3, width - badgeW / 2 - 3))
        : f < start
          ? badgeW / 2 + 4
          : Math.max(badgeW / 2 + 4, width - badgeW / 2 - 4)
      if (
        Math.abs(localX - badgeCenterX) <= badgeW / 2 + 4 ||
        (inView && Math.abs(localX - needleX) <= 9)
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

    if (hitFrames.length) {
      let bestItem: (typeof visibleHits)[number] | null = null
      let bestDist = Infinity
      for (const item of visibleHits) {
        if (item.lane !== laneIdx) continue
        const dx = Math.abs(item.cx - localX)
        const hitBadge =
          item.folded && item.hiddenCount > 0 && localX >= item.cx - 8 && localX <= item.cx + 22
        if (!hitBadge && dx > 8) continue
        if (localY < item.y - 3 || localY > item.y + item.h + 3) continue
        const dist = dx + Math.abs(item.y + item.h / 2 - localY)
        if (dist < bestDist) {
          bestDist = dist
          bestItem = item
        }
      }
      if (bestItem) {
        const h = bestItem.hit
        const parts = [
          clock(bestItem.frame),
          h.shared ? '多人共算' : '',
          hitSourceLabel(h, chars[h.index]),
          fmt(h.damage),
          h.crit ? '暴击' : '',
        ].filter(Boolean)
        const subtitle =
          bestItem.clusterCount > 1
            ? bestItem.folded && bestItem.hiddenCount > 0
              ? `另折叠 ${bestItem.hiddenCount} 段命中 · 同处共 ${bestItem.clusterCount} 段（合计 ${fmt(bestItem.clusterDamage)}，滚轮放大展开）`
              : `同处共 ${bestItem.clusterCount} 段命中 · 合计 ${fmt(bestItem.clusterDamage)}`
            : undefined
        return {
          kind: 'hit',
          frame: bestItem.frame,
          seg: bestItem.seg,
          hit: h,
          anchorY: bestItem.y,
          itemBottom: bestItem.y + bestItem.h,
          title: parts.join(' · '),
          subtitle,
        }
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
          g =>
            g.index === idx &&
            g.end > start &&
            g.start < end &&
            ((frameAtX >= g.start && frameAtX <= g.end) ||
              Math.abs(((clamp(g.start, start, end) - start) / span) * width - localX) <= 3)
        )
        if (hitTurn) {
          const winStart = Math.max(0, Math.floor(start))
          const winEnd = Math.ceil(end)
          const jumpFrame = Math.min(
            winEnd - 1,
            Math.max(hitTurn.actions[0]?.frame ?? hitTurn.start, winStart)
          )
          let activeAction: any = undefined
          let bestActDist = 10
          for (const a of hitTurn.actions) {
            if (a.frame < start || a.frame > end) continue
            const ax = ((a.frame - start) / span) * width
            const d = Math.abs(ax - localX)
            if (d <= bestActDist) {
              bestActDist = d
              activeAction = a
            }
          }
          const dur = ((hitTurn.end - hitTurn.start) / 60).toFixed(2)
          const st = turnStats.get(hitTurn) ?? { damage: 0, count: 0 }
          return {
            kind: 'turn',
            turn: hitTurn,
            jumpFrame,
            action: activeAction,
            anchorY: barY,
            barBottom: barY + barH,
            title: `${clock(hitTurn.start)} – ${clock(hitTurn.end)}（驻场 ${dur}s）`,
            subtitle:
              st.count > 0
                ? `本段总伤害 ${fmt(st.damage)} · ${st.count} 次命中`
                : '本段无直接命中',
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
      onPointerDown={e => {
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
      onPointerMove={e => {
        if (width <= 0) return
        const { x, y } = localCoords(e)
        const drag = dragRef.current
        if (drag && drag.pointerId === e.pointerId) {
          const dx = e.clientX - drag.startX
          if (!drag.moved && Math.abs(dx) > 4) {
            drag.moved = true
            setDragging(true)
            setTooltip(null)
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
        setHovered(prev => (sameRotationHover(prev, target) ? prev : target))
        if (target && (target.kind === 'turn' || target.kind === 'hit')) {
          const rect = hostRef.current?.getBoundingClientRect()
          if (rect) {
            const anchorTop = rect.top + target.anchorY
            const anchorBottom =
              rect.top + (target.kind === 'turn' ? target.barBottom : target.itemBottom)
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
            onSelectHit(target.frame, target.hit)
          } else {
            const frame = clamp(Math.floor(start + (x / width) * span), 0, Math.max(0, total - 1))
            onInspectFrame(frame)
          }
        }
      }}
      onPointerUp={e => {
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
          onSelectHit(target.frame, target.hit)
        } else if (target?.kind === 'turn') {
          onInspectFrame(target.jumpFrame)
        } else {
          // If clicking in damage track near any visible hit, snap to closest visible hit frame
          if (y >= charBottom && visibleHits.length) {
            const frameAtX = start + (x / width) * span
            const nearest = visibleHits.reduce((a, b) =>
              Math.abs(b.frame - frameAtX) < Math.abs(a.frame - frameAtX) ? b : a
            )
            if (Math.abs(nearest.cx - x) <= 18) {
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
          setTooltip(null)
        }
      }}
    >
      <TimelineTooltip tooltip={dragging ? null : tooltip} />
    </div>
  )
}

export const FX_ROW_H = 26
export const FX_RULER_H = 44

export function PixiEffectsRuler({
  total,
  start,
  span,
  f,
  onViewportChange,
  onInspectFrame,
  onCenterFrame,
}: {
  total: number
  start: number
  span: number
  f: number
  onViewportChange: (nextStart: number, nextSpan?: number) => void
  onInspectFrame: (frame: number) => void
  onCenterFrame?: () => void
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [width, setWidth] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [hovered, setHovered] = useState<{ offscreen: boolean } | null>(null)
  const dark = useDarkClass()

  const end = Math.min(total, start + span)
  const wheelStateRef = useRef({ start, span, total, width, onViewportChange })
  wheelStateRef.current = { start, span, total, width, onViewportChange }

  const dragRef = useRef<{
    pointerId: number
    mode: 'pan' | 'scrub'
    startX: number
    initialStart: number
    moved: boolean
  } | null>(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const sync = () => setWidth(el.clientWidth)
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const st = wheelStateRef.current
      if (st.width <= 0) return
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const ratio = clamp((e.clientX - rect.left) / st.width, 0, 1)
      const { dy, dx } = normalizeWheelDelta(e)
      if (dy !== 0) {
        const next = zoomViewport(st.start, st.span, st.total, dy, ratio)
        st.onViewportChange(next.start, next.span)
      } else if (dx !== 0) {
        const nextStart = panViewport(st.start, st.span, st.total, -dx, st.width)
        st.onViewportChange(nextStart)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width <= 0) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const targetW = Math.round(width * dpr)
    const targetH = Math.round(FX_RULER_H * dpr)
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW
      canvas.height = targetH
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, FX_RULER_H)

    const inkHex = dark ? '244, 244, 247' : '48, 57, 84'
    const ruleColor = dark ? 'rgba(230, 239, 245, 0.15)' : 'rgba(27, 46, 64, 0.15)'
    const pointerColor = dark ? '#eeb661' : '#d18a24'
    const bgColor = dark ? '#1a2942' : '#fcf9f6'

    // Bottom horizontal rule matching left header spacer inset 0 -1px
    ctx.beginPath()
    ctx.moveTo(0, FX_RULER_H - 0.5)
    ctx.lineTo(width, FX_RULER_H - 0.5)
    ctx.strokeStyle = ruleColor
    ctx.lineWidth = 1
    ctx.stroke()

    const rulerFont = `500 11px ${SANS_FONT}`
    const badgeFont = `600 11px ${SANS_FONT}`
    ctx.font = badgeFont
    const inView = f >= start && f <= end
    const needleX = ((f - start) / span) * width
    const badgeStr = inView
      ? `${(f / 60).toFixed(2)}s`
      : f < start
        ? `← ${(f / 60).toFixed(2)}s`
        : `${(f / 60).toFixed(2)}s →`
    const badgeTextW = ctx.measureText(badgeStr).width
    const badgeW = Math.max(48, badgeTextW + 12)
    const badgeH = 17
    const badgeCenterX = inView
      ? clamp(needleX, badgeW / 2 + 3, Math.max(badgeW / 2 + 3, width - badgeW / 2 - 3))
      : f < start
        ? badgeW / 2 + 4
        : Math.max(badgeW / 2 + 4, width - badgeW / 2 - 4)
    const badgeY = 3

    // World-time major and minor ticks & labels
    const startSec = start / 60
    const endSec = end / 60
    const { major, minor } = tickStepSeconds(span, width)
    const firstIdx = Math.ceil((startSec - 1e-6) / minor)
    const lastIdx = Math.floor((endSec + 1e-6) / minor)
    const majorEvery = Math.round(major / minor)

    ctx.font = rulerFont
    ctx.textBaseline = 'bottom'
    ctx.textAlign = 'left'
    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const sec = idx * minor
      const x = ((sec * 60 - start) / span) * width
      if (x < -0.5 || x > width + 0.5) continue
      const isMajor = idx % majorEvery === 0
      const tickH = isMajor ? 10 : 5
      ctx.beginPath()
      ctx.moveTo(x, FX_RULER_H - tickH)
      ctx.lineTo(x, FX_RULER_H)
      ctx.strokeStyle = `rgba(${inkHex}, ${isMajor ? 0.44 : 0.24})`
      ctx.lineWidth = 1
      ctx.stroke()

      if (isMajor) {
        const label = `${Number(sec.toFixed(2))}s`
        const lw = ctx.measureText(label).width
        const lx = clamp(x - lw / 2, 2, Math.max(2, width - lw - 2))
        const lyBottom = FX_RULER_H - tickH - 3
        const lyTop = lyBottom - 12
        const overlapsBadge =
          lyTop < badgeY + badgeH + 2 &&
          lx + lw > badgeCenterX - badgeW / 2 - 4 &&
          lx < badgeCenterX + badgeW / 2 + 4
        ctx.fillStyle = `rgba(${inkHex}, ${overlapsBadge ? 0.2 : 0.88})`
        ctx.fillText(label, lx, lyBottom)
      }
    }

    // Playhead needle stub & diamond connecting cleanly to PixiEffectsCanvas
    if (inView) {
      const diamondY = FX_RULER_H * 0.82
      ctx.beginPath()
      ctx.moveTo(needleX, diamondY)
      ctx.lineTo(needleX, FX_RULER_H)
      ctx.strokeStyle = pointerColor
      ctx.globalAlpha = 0.92
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.globalAlpha = 1

      const d = 4.5
      ctx.beginPath()
      ctx.moveTo(needleX, diamondY - d)
      ctx.lineTo(needleX + d, diamondY)
      ctx.lineTo(needleX, diamondY + d)
      ctx.lineTo(needleX - d, diamondY)
      ctx.closePath()
      ctx.fillStyle = pointerColor
      ctx.fill()
      ctx.strokeStyle = bgColor
      ctx.lineWidth = 1.2
      ctx.stroke()
    }

    // Amber playhead badge
    const bx = badgeCenterX - badgeW / 2
    ctx.globalAlpha = inView ? 1 : 0.85
    ctx.beginPath()
    ctx.roundRect(bx, badgeY, badgeW, badgeH, 4)
    ctx.fillStyle = '#b4751a'
    ctx.fill()
    ctx.strokeStyle = '#d9a457'
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.globalAlpha = 1

    ctx.font = badgeFont
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(badgeStr, badgeCenterX, badgeY + badgeH / 2 + 0.5)
  }, [width, start, end, span, f, dark])

  function hitNeedle(localX: number): { offscreen: boolean } | null {
    if (width <= 0) return null
    const inView = f >= start && f <= end
    const needleX = ((f - start) / span) * width
    const badgeCenterX = inView
      ? clamp(needleX, 27, Math.max(27, width - 27))
      : f < start
        ? 28
        : Math.max(28, width - 28)
    if (
      Math.abs(localX - badgeCenterX) <= 32 ||
      (inView && Math.abs(localX - needleX) <= 8)
    ) {
      return { offscreen: !inView }
    }
    return null
  }

  function localXOf(e: React.PointerEvent) {
    const rect = hostRef.current?.getBoundingClientRect()
    return rect ? e.clientX - rect.left : 0
  }

  const cursorStyle = dragging
    ? 'grabbing'
    : hovered
      ? hovered.offscreen
        ? 'pointer'
        : 'ew-resize'
      : 'grab'

  return (
    <div
      ref={hostRef}
      style={{ height: FX_RULER_H + 'px', cursor: cursorStyle }}
      className="relative min-w-0 select-none touch-pan-y"
      onPointerDown={e => {
        if (e.button !== 0 || width <= 0) return
        const x = localXOf(e)
        const target = hitNeedle(x)
        const scrub = !!target && !target.offscreen
        dragRef.current = {
          pointerId: e.pointerId,
          mode: scrub ? 'scrub' : 'pan',
          startX: e.clientX,
          initialStart: start,
          moved: false,
        }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e => {
        if (width <= 0) return
        const x = localXOf(e)
        const drag = dragRef.current
        if (drag && drag.pointerId === e.pointerId) {
          const dx = e.clientX - drag.startX
          if (!drag.moved && Math.abs(dx) > 4) {
            drag.moved = true
            setDragging(true)
          }
          if (drag.mode === 'scrub') {
            const frame = clamp(Math.round(start + (x / width) * span), 0, Math.max(0, total - 1))
            onInspectFrame(frame)
          } else if (drag.moved) {
            onViewportChange(panViewport(drag.initialStart, span, total, dx, width))
          }
          return
        }
        const next = hitNeedle(x)
        setHovered(prev =>
          prev?.offscreen === next?.offscreen && Boolean(prev) === Boolean(next) ? prev : next
        )
      }}
      onPointerUp={e => {
        const drag = dragRef.current
        if (!drag || drag.pointerId !== e.pointerId) return
        dragRef.current = null
        setDragging(false)
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId)
        }
        if (drag.moved || width <= 0) return
        const x = localXOf(e)
        const target = hitNeedle(x)
        if (target?.offscreen) {
          onCenterFrame?.()
        } else {
          const frame = clamp(Math.floor(start + (x / width) * span), 0, Math.max(0, total - 1))
          onInspectFrame(frame)
        }
      }}
      onPointerCancel={() => {
        dragRef.current = null
        setDragging(false)
      }}
      onPointerLeave={() => {
        if (!dragRef.current) setHovered(null)
      }}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  )
}

export function PixiEffectsCanvas({
  rowsMeta,
  total,
  start,
  span,
  f,
  hoverFollow,
  focusedRowKey = null,
  hoveredRowKey = null,
  onHoverRowChange,
  onWidthChange,
  onViewportChange,
  onInspectFrame,
}: {
  rowsMeta: {
    rowKey: string
    title: string
    detail?: string
    kind: string
    tone: string
    isLit: boolean
    spans: { start: number; end: number; instant: boolean }[]
  }[]
  total: number
  start: number
  span: number
  f: number
  hoverFollow: boolean
  focusedRowKey?: string | null
  hoveredRowKey?: string | null
  onHoverRowChange?: (rowKey: string | null) => void
  onWidthChange?: (w: number) => void
  onViewportChange: (nextStart: number, nextSpan?: number) => void
  onInspectFrame: (frame: number, focusKey?: string | null) => void
  onCenterFrame?: () => void
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [hovered, setHovered] = useState<Extract<HoverTarget, { kind: 'fx' }> | null>(null)
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)
  const dark = useDarkClass()

  const height = Math.max(FX_ROW_H, rowsMeta.length * FX_ROW_H)
  const end = Math.min(total, start + span)

  const pixiRef = useRef<{ app: any; gridGfx: any; spansGfx: any; needleGfx: any } | null>(null)
  const drawRef = useRef<() => void>(() => {})
  const wheelStateRef = useRef({ start, span, total, width, onViewportChange })
  wheelStateRef.current = { start, span, total, width, onViewportChange }

  const dragRef = useRef<{
    pointerId: number
    startX: number
    initialStart: number
    moved: boolean
  } | null>(null)
  const lastHoverRowKeyRef = useRef<string | null>(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const sync = () => {
      setWidth(el.clientWidth)
      onWidthChange?.(el.clientWidth)
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [onWidthChange])

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const st = wheelStateRef.current
      if (st.width <= 0) return
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const ratio = clamp((e.clientX - rect.left) / st.width, 0, 1)
      const { dy, dx } = normalizeWheelDelta(e)
      if (dy !== 0) {
        const next = zoomViewport(st.start, st.span, st.total, dy, ratio)
        st.onViewportChange(next.start, next.span)
      } else if (dx !== 0) {
        const nextStart = panViewport(st.start, st.span, st.total, -dx, st.width)
        st.onViewportChange(nextStart)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let disposed = false
    let initialized = false
    let appInstance: any = null

    loadPixi().then(async PIXI => {
      if (disposed) return
      const app = new PIXI.Application()
      appInstance = app
      await app.init({
        width: Math.max(10, host.clientWidth || 400),
        height,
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
      const spansGfx = new PIXI.Graphics()
      const needleGfx = new PIXI.Graphics()
      app.stage.addChild(gridGfx, spansGfx, needleGfx)
      pixiRef.current = { app, gridGfx, spansGfx, needleGfx }
      drawRef.current()
    })

    return () => {
      disposed = true
      pixiRef.current = null
      if (initialized && appInstance) {
        appInstance.destroy(true, { children: true })
      }
    }
  }, [])

  drawRef.current = () => {
    const ctx = pixiRef.current
    if (!ctx || width <= 0 || height <= 0) return
    const { app, gridGfx, spansGfx, needleGfx } = ctx

    const res = Math.min(window.devicePixelRatio || 1, 2)
    if (
      app.renderer.width !== Math.round(width * res) ||
      app.renderer.height !== Math.round(height * res)
    ) {
      app.renderer.resolution = res
      app.renderer.resize(width, height)
      const canvas = app.canvas as HTMLCanvasElement
      canvas.style.width = '100%'
      canvas.style.height = '100%'
    }

    gridGfx.clear()
    spansGfx.clear()
    needleGfx.clear()

    const ruleColor = dark ? 0xe6eff5 : 0x1b2e40
    const ruleAlpha = 0.15
    const pointerColor = dark ? 0xeeb661 : 0xd18a24

    // Vertical major grid lines & right edge matching PixiEffectsRuler
    const { major } = tickStepSeconds(span, width)
    const firstMajor = Math.ceil((start / 60 - 1e-6) / major)
    const lastMajor = Math.floor((end / 60 + 1e-6) / major)
    for (let idx = firstMajor; idx <= lastMajor; idx++) {
      const x = ((idx * major * 60 - start) / span) * width
      if (x >= 0 && x <= width) {
        gridGfx
          .moveTo(x, 0)
          .lineTo(x, height)
          .stroke({ width: 1, color: ruleColor, alpha: ruleAlpha * 0.85 })
      }
    }
    gridGfx.moveTo(width - 0.5, 0).lineTo(width - 0.5, height).stroke({
      width: 1,
      color: ruleColor,
      alpha: ruleAlpha,
    })

    const bandColor = dark ? 0xffffff : 0x0f172a
    const hlColor = dark ? 0x4fd1c5 : 0x087b73

    for (let ri = 0; ri < rowsMeta.length; ri++) {
      const row = rowsMeta[ri]
      const y0 = ri * FX_ROW_H
      const cy = y0 + FX_ROW_H / 2
      const isRowActive =
        hovered?.rowIdx === ri ||
        (hoveredRowKey != null && row.rowKey === hoveredRowKey) ||
        (focusedRowKey != null && row.rowKey === focusedRowKey)

      if (isRowActive) {
        gridGfx.rect(0, y0, width, FX_ROW_H).fill({ color: hlColor, alpha: dark ? 0.14 : 0.09 })
      } else if (ri % 2 === 1) {
        gridGfx.rect(0, y0, width, FX_ROW_H).fill({ color: bandColor, alpha: dark ? 0.025 : 0.022 })
      }

      const color = fxColorOf(row.kind, row.tone, dark)
      const hasBar = row.spans.some(s => !s.instant)
      const hasInstants = row.spans.some(s => s.instant)
      const isMixed = hasBar && hasInstants

      // 1. Continuous duration bars (thin lower ribbon when row also has trigger instants)
      const barH = isMixed ? 4 : 5
      const barY = isMixed ? cy + 2.5 : y0 + (FX_ROW_H - barH) / 2
      for (let gi = 0; gi < row.spans.length; gi++) {
        const g = row.spans[gi]
        if (g.instant) continue
        if (g.end <= start || g.start >= end) continue
        const isHov = hovered?.rowIdx === ri && hovered.spanIdx === gi
        const x0 = clamp(((g.start - start) / span) * width, 0, width)
        const x1 = clamp(((g.end - start) / span) * width, 0, width)
        const w = Math.max(2, x1 - x0)
        spansGfx
          .roundRect(x0, barY, w, barH, barH / 2)
          .fill({
            color,
            alpha: isMixed
              ? isHov
                ? 0.85
                : isRowActive
                  ? 0.55
                  : row.isLit
                    ? 0.42
                    : 0.25
              : isHov || isRowActive
                ? 1
                : row.isLit
                  ? 0.88
                  : 0.45,
          })
      }

      // 2. Instant trigger markers (ALL visible triggers rendered — never suppressed on mixed rows)
      const visibleInstants: { gi: number; cx: number }[] = []
      for (let gi = 0; gi < row.spans.length; gi++) {
        const g = row.spans[gi]
        if (!g.instant || g.start < start || g.start >= end) continue
        const cx = ((g.start - start) / span) * width
        if (cx < -5 || cx > width + 5) continue
        visibleInstants.push({ gi, cx })
      }
      if (visibleInstants.length) {
        let minGap = Infinity
        for (let i = 1; i < visibleInstants.length; i++) {
          minGap = Math.min(minGap, visibleInstants[i].cx - visibleInstants[i - 1].cx)
        }
        const dense = minGap < 10
        for (const { gi, cx } of visibleInstants) {
          const isHov = hovered?.rowIdx === ri && hovered.spanIdx === gi
          const markColor = isHov ? pointerColor : color
          if (isMixed) {
            if (dense) {
              spansGfx
                .moveTo(cx, cy + 2.5)
                .lineTo(cx, cy - 5.5)
                .stroke({
                  width: isHov ? 2.2 : 1.5,
                  color: markColor,
                  alpha: isHov ? 1 : isRowActive ? 0.96 : 0.86,
                })
              if (isHov) {
                spansGfx.circle(cx, cy - 5.5, 1.6).fill({ color: markColor, alpha: 1 })
              }
            } else {
              const dy = cy - 2.5
              const r = isHov ? 4.6 : 3.5
              spansGfx
                .moveTo(cx, cy + 2.5)
                .lineTo(cx, cy - 2)
                .stroke({ width: 1.2, color: markColor, alpha: isHov ? 1 : 0.72 })
              spansGfx
                .poly([cx, dy - r, cx + r, dy, cx, dy + r, cx - r, dy])
                .fill({ color: markColor, alpha: isHov || isRowActive ? 1 : 0.94 })
            }
          } else if (dense) {
            spansGfx
              .moveTo(cx, cy - 5.5)
              .lineTo(cx, cy + 5.5)
              .stroke({
                width: isHov ? 2.2 : 1.6,
                color: markColor,
                alpha: isHov || isRowActive ? 1 : row.isLit ? 0.9 : 0.82,
              })
          } else {
            const r = isHov ? 5.2 : 4.2
            spansGfx
              .poly([cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy])
              .fill({ color: markColor, alpha: isHov || isRowActive ? 1 : row.isLit ? 0.94 : 0.82 })
          }
        }
      }
    }

    if (f >= start && f <= end) {
      const nx = ((f - start) / span) * width
      needleGfx
        .moveTo(nx, 0)
        .lineTo(nx, height)
        .stroke({ width: 1.5, color: pointerColor, alpha: 0.92 })
    }

    app.renderer.render(app.stage)
  }

  useEffect(() => {
    drawRef.current()
  }, [
    width,
    height,
    rowsMeta,
    total,
    start,
    span,
    f,
    hovered,
    hoveredRowKey,
    focusedRowKey,
    dark,
  ])

  function hitTestFx(localX: number, localY: number): Extract<HoverTarget, { kind: 'fx' }> | null {
    if (width <= 0 || !rowsMeta.length) return null
    const ri = clamp(Math.floor(localY / FX_ROW_H), 0, rowsMeta.length - 1)
    const row = rowsMeta[ri]
    const hasBar = row.spans.some(s => !s.instant)
    // Pick nearest instant trigger within 6px (all triggers remain hoverable/clickable)
    let bestInstant: { gi: number; g: { start: number; end: number }; dist: number } | null = null
    for (let gi = 0; gi < row.spans.length; gi++) {
      const g = row.spans[gi]
      if (!g.instant) continue
      const cx = ((g.start - start) / span) * width
      const dist = Math.abs(localX - cx)
      if (dist <= 6 && (!bestInstant || dist < bestInstant.dist)) {
        bestInstant = { gi, g, dist }
      }
    }
    if (bestInstant) {
      return {
        kind: 'fx',
        jumpFrame: bestInstant.g.start,
        rowKey: row.rowKey,
        rowIdx: ri,
        spanIdx: bestInstant.gi,
        tip: `${row.title} · ${hasBar ? '触发 ' : ''}${clock(bestInstant.g.start)}`,
        detail: row.detail ?? '',
      }
    }
    const frameAtX = start + (localX / width) * span
    for (let gi = 0; gi < row.spans.length; gi++) {
      const g = row.spans[gi]
      if (g.instant) continue
      if (frameAtX >= g.start && frameAtX <= g.end) {
        return {
          kind: 'fx',
          jumpFrame: Math.max(Math.floor(start), g.start),
          rowKey: row.rowKey,
          rowIdx: ri,
          spanIdx: gi,
          tip: `${row.title} · ${clock(g.start)} – ${clock(g.end)}`,
          detail: row.detail ?? '',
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

  return (
    <div
      ref={hostRef}
      style={{ height: height + 'px', cursor: dragging ? 'grabbing' : hovered ? 'pointer' : 'grab' }}
      className="relative min-w-0 select-none touch-pan-y"
      onPointerDown={e => {
        if (e.button !== 0 || width <= 0) return
        dragRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          initialStart: start,
          moved: false,
        }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e => {
        if (width <= 0) return
        const { x, y } = localCoords(e)
        const drag = dragRef.current
        if (drag && drag.pointerId === e.pointerId) {
          const dx = e.clientX - drag.startX
          if (!drag.moved && Math.abs(dx) > 4) {
            drag.moved = true
            setDragging(true)
            setTooltip(null)
          }
          if (drag.moved) {
            const nextStart = panViewport(drag.initialStart, span, total, dx, width)
            onViewportChange(nextStart)
          }
          return
        }
        const ri = rowsMeta.length
          ? clamp(Math.floor(y / FX_ROW_H), 0, rowsMeta.length - 1)
          : -1
        const nextRowKey = ri >= 0 ? rowsMeta[ri].rowKey : null
        if (nextRowKey !== lastHoverRowKeyRef.current) {
          lastHoverRowKeyRef.current = nextRowKey
          onHoverRowChange?.(nextRowKey)
        }
        const target = hitTestFx(x, y)
        setHovered(prev => (sameFxHover(prev, target) ? prev : target))
        if (target) {
          const rect = hostRef.current?.getBoundingClientRect()
          if (rect) {
            const rowTop = rect.top + target.rowIdx * FX_ROW_H
            const rowBottom = rowTop + FX_ROW_H
            const below = rowTop < 64
            const ty = below ? rowBottom + 6 : rowTop - 6
            const vw = typeof window !== 'undefined' ? window.innerWidth : 1200
            const pad = Math.min(200, vw / 2)
            const tx = clamp(e.clientX, pad, Math.max(pad, vw - pad))
            setTooltip({
              x: tx,
              y: ty,
              below,
              title: target.tip,
              subtitle: target.detail || undefined,
            })
          }
        } else {
          setTooltip(null)
        }
        if (hoverFollow && e.pointerType !== 'touch') {
          const frame = clamp(Math.floor(start + (x / width) * span), 0, Math.max(0, total - 1))
          onInspectFrame(frame, ri >= 0 ? rowsMeta[ri].rowKey : null)
        }
      }}
      onPointerUp={e => {
        const drag = dragRef.current
        if (!drag || drag.pointerId !== e.pointerId) return
        dragRef.current = null
        setDragging(false)
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId)
        }
        if (drag.moved || width <= 0) return
        const { x, y } = localCoords(e)
        const target = hitTestFx(x, y)
        if (target) {
          onInspectFrame(target.jumpFrame, target.rowKey)
        } else {
          const ri = clamp(Math.floor(y / FX_ROW_H), 0, Math.max(0, rowsMeta.length - 1))
          const frame = clamp(Math.floor(start + (x / width) * span), 0, Math.max(0, total - 1))
          onInspectFrame(frame, rowsMeta[ri]?.rowKey ?? null)
        }
      }}
      onPointerCancel={() => {
        dragRef.current = null
        setDragging(false)
      }}
      onPointerLeave={() => {
        if (!dragRef.current) {
          setHovered(null)
          setTooltip(null)
          if (lastHoverRowKeyRef.current !== null) {
            lastHoverRowKeyRef.current = null
            onHoverRowChange?.(null)
          }
        }
      }}
    >
      <TimelineTooltip tooltip={dragging ? null : tooltip} />
    </div>
  )
}
