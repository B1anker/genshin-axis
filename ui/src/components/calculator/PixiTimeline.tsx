import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { FillGradient, Graphics, GraphicsPath } from 'pixi.js'
import { collapseActions, hitLevels, turnLabel } from '@shared/combat/timeline.ts'
import { fmt } from '@shared/format.ts'
import {
  type CritState,
  hitStyle,
  layoutHitRows,
  pickHit,
  reactionPaths,
  stackHitRow,
  timelineHitLabel,
} from './timelineHits'
import { frostGlint, frostIce } from './FrostSealFrame'
import { getLocale, translate, useT } from '@/lib/i18n'
import { uiScale } from '@/lib/ui-scale'
import '@/lib/locales/analysis'

export const MIN_SPAN_FRAMES = 120

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const clock = (f: number) => (f / 60).toFixed(2) + 's'
const SANS_FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'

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

export function panViewport(viewStart: number, span: number, total: number, deltaPx: number, widthPx: number) {
  const maxStart = Math.max(0, total - span)
  return clamp(viewStart - (deltaPx / Math.max(1, widthPx)) * span, 0, maxStart)
}

export function zoomViewport(viewStart: number, span: number, total: number, deltaPx: number, anchorRatio: number) {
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

export type WheelGesture = { kind: 'zoom'; delta: number } | { kind: 'pan'; delta: number } | { kind: 'scroll' }

// Plain vertical wheel scrolls the list/page; Ctrl/Cmd+wheel (or trackpad pinch) or ruler wheel zooms;
// horizontal swipe or Shift+wheel pans.
export function classifyWheelGesture(
  e: {
    deltaX: number
    deltaY: number
    deltaMode: number
    ctrlKey?: boolean
    metaKey?: boolean
    shiftKey?: boolean
  },
  mode: 'ruler' | 'canvas',
): WheelGesture {
  const { dy, dx } = normalizeWheelDelta(e)
  if (mode === 'ruler') {
    if (dy !== 0) return { kind: 'zoom', delta: dy }
    if (dx !== 0) return { kind: 'pan', delta: dx }
    return { kind: 'scroll' }
  }
  if ((e.ctrlKey || e.metaKey) && dy !== 0) {
    return { kind: 'zoom', delta: dy }
  }
  if (e.shiftKey && dy !== 0) {
    return { kind: 'pan', delta: dy }
  }
  if (Math.abs(dx) > 0 && Math.abs(dx) >= Math.abs(dy)) {
    return { kind: 'pan', delta: dx }
  }
  return { kind: 'scroll' }
}

export interface HoverBus {
  getFrame: () => number | null
  emit: (frame: number | null) => void
  subscribe: (fn: (frame: number | null) => void) => () => void
}

export function createHoverBus(): HoverBus {
  let frame: number | null = null
  const listeners = new Set<(f: number | null) => void>()
  return {
    getFrame: () => frame,
    emit(next) {
      if (next === frame) return
      frame = next
      for (const fn of listeners) fn(next)
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
  }
}

function useTimelineWheel(
  ref: React.RefObject<HTMLDivElement | null>,
  state: {
    start: number
    span: number
    total: number
    width: number
    onViewportChange: (nextStart: number, nextSpan?: number) => void
  },
  mode: 'ruler' | 'canvas',
) {
  const stateRef = useRef(state)
  stateRef.current = state

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const st = stateRef.current
      if (st.width <= 0) return
      const gesture = classifyWheelGesture(e, mode)
      if (gesture.kind === 'scroll') return
      e.preventDefault()
      if (gesture.kind === 'zoom') {
        const rect = el.getBoundingClientRect()
        const ratio = clamp((e.clientX - rect.left) / st.width, 0, 1)
        const next = zoomViewport(st.start, st.span, st.total, gesture.delta, ratio)
        st.onViewportChange(next.start, next.span)
      } else {
        const nextStart = panViewport(st.start, st.span, st.total, -gesture.delta, st.width)
        st.onViewportChange(nextStart)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [ref, mode])
}

export function tickStepSeconds(spanFrames: number, widthPx: number) {
  const pxPerSec = Math.max(1, widthPx) / Math.max(0.1, spanFrames / 60)
  const candidates = [0.2, 0.5, 1, 2, 5, 10, 15, 20, 30]
  const major = candidates.find((step) => step * pxPerSec >= 74) ?? 30
  const subdiv = major === 0.2 || major === 2 || major === 20 ? 4 : 5
  return { major, minor: major / subdiv }
}

interface ElementPalette {
  barFill: number
  bar: number
  tone: number
}

const LIGHT_ELEMENTS: Record<string, ElementPalette> = {
  cryo: { barFill: 0xaff2f9, bar: 0x61d9f4, tone: 0x007e9a },
  electro: { barFill: 0xe0bfff, bar: 0xc388f6, tone: 0x8b36cf },
  hydro: { barFill: 0xd5eafa, bar: 0x509fd9, tone: 0x2b76ad },
  pyro: { barFill: 0xfbe1d5, bar: 0xee8666, tone: 0xcd4435 },
  dendro: { barFill: 0xe3f0c7, bar: 0x8abb49, tone: 0x548320 },
  geo: { barFill: 0xf7e9c7, bar: 0xf0c14b, tone: 0x956820 },
  anemo: { barFill: 0xd2f0e8, bar: 0x4dba9a, tone: 0x07855d },
  physical: { barFill: 0xe6ecf0, bar: 0x8a9ba8, tone: 0x4a5b68 },
}

const DARK_ELEMENTS: Record<string, ElementPalette> = {
  cryo: { barFill: 0x1c5260, bar: 0x61d9f4, tone: 0xa4ebf7 },
  electro: { barFill: 0x543a77, bar: 0xc388f6, tone: 0xdfbeff },
  hydro: { barFill: 0x1b3c59, bar: 0x54a4df, tone: 0x8ccbff },
  pyro: { barFill: 0x4c2720, bar: 0xeb7f5f, tone: 0xffb39c },
  dendro: { barFill: 0x2b421d, bar: 0x8bc448, tone: 0xb5e878 },
  geo: { barFill: 0x47361b, bar: 0xf2c65a, tone: 0xf2cb7e },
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

function mixColor(a: number, b: number, t: number): number {
  const ch = (shift: number) => Math.round(((a >> shift) & 0xff) * (1 - t) + ((b >> shift) & 0xff) * t)
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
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

function paletteOf(element: string, dark: boolean): ElementPalette {
  const table = dark ? DARK_ELEMENTS : LIGHT_ELEMENTS
  return table[element] ?? table.physical
}

function fxColorOf(kind: string, tone: string, dark: boolean): number {
  if (tone && LIGHT_ELEMENTS[tone]) {
    return dark ? paletteOf(tone, dark).bar : paletteOf(tone, dark).tone
  }
  if (!tone && kind === 'team') return dark ? 0x7ca6cc : 0x4d7396
  const map = dark ? FX_COLORS_DARK : FX_COLORS_LIGHT
  return map[kind] ?? (dark ? 0x7ca6cc : 0x4d7396)
}

export function useDarkClass() {
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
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
      className="pointer-events-none fixed z-50 w-max max-w-[min(28.75rem,calc(100vw-1.5rem))] rounded-lg bg-[#1b2e40]/95 px-2.5 py-1.5 font-sans text-[0.71875rem] leading-snug text-white shadow-lg"
    >
      <div className="truncate font-semibold">{tooltip.title}</div>
      {tooltip.subtitle && (
        <div className="mt-0.5 truncate text-[0.6875rem] font-normal text-slate-300 tabular-nums">
          {tooltip.subtitle}
        </div>
      )}
    </div>,
    document.body,
  )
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

const SEAL_STAR_MIN_WIDTH = 16
const SEAL_STAR_RADIUS = 7

// Keep the prism anchored to time. Only the snowflake moves to the middle
// of the visible piece. A missing release star must have no click target.
export function frostLayout(
  seal: { start: number; end: number },
  { start, span, total, width }: { start: number; span: number; total: number; width: number },
) {
  const openEnd = seal.end >= total
  const scale = uiScale()
  const x0 = ((seal.start - start) * width) / span
  const x1 = ((Math.min(seal.end, total) - start) * width) / span
  const visibleLeft = Math.max(0, x0)
  const visibleWidth = Math.max(0, Math.min(width, x1) - visibleLeft)
  return {
    x0,
    x1,
    openEnd,
    visibleWidth,
    snowflakeX: visibleWidth >= 24 * scale ? visibleLeft + visibleWidth / 2 : null,
    releaseX: !openEnd && x1 <= width && visibleWidth >= SEAL_STAR_MIN_WIDTH * scale ? x1 : null,
  }
}

// A six-branched ice crystal in the action band leaves the lower hit markers clear.
function drawSnowflake(gfx: Graphics, cx: number, cy: number, r: number, dark: boolean) {
  for (const halo of [true, false]) {
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * i) / 3
      const dx = r * Math.sin(angle)
      const dy = r * Math.cos(angle)
      gfx.moveTo(cx, cy).lineTo(cx + dx, cy + dy)
      for (const dir of [-1, 1]) {
        gfx
          .moveTo(cx + dx * 0.54, cy + dy * 0.54)
          .lineTo(cx + dx * 0.78 + dir * dy * 0.26, cy + dy * 0.78 - dir * dx * 0.26)
      }
    }
    gfx.stroke({
      width: halo ? 3 : 1.4,
      color: dark !== halo ? 0xf0ffff : 0x246da0,
      alpha: halo ? 0.72 : 0.95,
      cap: 'round',
    })
  }
}

function drawFrostPrism(
  gfx: Graphics,
  layout: ReturnType<typeof frostLayout>,
  y0: number,
  y1: number,
  opts: { ice: FillGradient; glint: FillGradient; width: number; dark: boolean; active: boolean; hovered: boolean },
) {
  const { x0, x1, openEnd, visibleWidth, snowflakeX, releaseX } = layout
  const w = x1 - x0
  const h = y1 - y0
  if (w <= 0 || h <= 0) return
  const cy = (y0 + y1) / 2
  const tip = Math.min(h * 0.45, w * 0.16)
  const left = x0 + tip
  const right = openEnd ? x1 : x1 - tip
  const innerW = right - left
  const rim = opts.dark ? 0x80e6ff : 0x52afe3
  const strength = opts.hovered ? 1 : opts.active ? 0.94 : 0.68
  const outline = [left, y0, right, y0, x1, cy, right, y1, left, y1, x0, cy]
  const facet = (points: number[], color: number, alpha: number) =>
    gfx.poly(points).fill({ color, alpha: alpha * strength })
  const glint = (points: number[], alpha = 1) => gfx.poly(points).fill({ fill: opts.glint, alpha: alpha * strength })

  // The empty track needs a little of the reflected blue that the portrait supplies.
  facet(outline, 0x60c5fb, opts.dark ? 0.17 : 0.22)
  gfx.poly(outline).fill({ fill: opts.ice, alpha: strength })
  if (w >= 32) {
    // Narrow bevels at the ends leave the lower hit strip clear.
    for (const sign of [1, -1]) {
      if (sign < 0 && openEnd) continue
      const x = sign > 0 ? left : right
      const t = tip * sign
      const apex = x - t
      glint([apex, cy, x, y0, x + t * 0.78, y0, x - t * 0.16, y0 + h * 0.21, x - t * 0.28, cy])
      facet([apex, cy, x - t * 0.23, cy - h * 0.13, x, y1], 0x59b8ef, 0.28)
      glint([x - t * 0.62, cy + h * 0.2, x + t * 0.28, y1 - h * 0.16, x + t * 1.1, y1, x, y1])
      facet([x, y0, x - t * 0.28, y0 + h * 0.26, x - t * 0.1, cy], 0xf5ffff, 0.85)
    }
  }

  // Keep reflections at crystal scale even when a seal spans several screens.
  if (innerW >= 48) {
    const count = Math.max(1, Math.round(innerW / (h * 5.3)))
    const step = innerW / count
    for (let i = 0; i < count; i++) {
      const x = left + step * i
      if (x > opts.width || x + step < 0) continue
      const a = x + step * (i % 2 ? 0.24 : 0.08)
      const d = Math.min(h * (i % 2 ? 0.75 : 0.55), step * 0.3)
      const b = x + step * (i % 2 ? 0.9 : 0.8)
      facet([a, y0, a + d * 1.24, y0, a + d * 0.63, y0 + h * 0.19, a + d, y1], 0x54b5f2, 0.35)
      glint([a, y0, a + d * 0.8, y0, a + d * 0.46, y0 + h * 0.18, a + d * 1.14, y1, a + d * 0.23, cy])
      facet([a, y0, a + d * 0.16, y0, a + d * 0.34, cy, a + d * 1.14, y1, a + d * 0.23, cy], 0xffffff, 0.78)
      facet([b - d * 0.7, y0, b + d * 0.6, y0, b + d * 0.19, y0 + h * 0.21, b + d * 0.57, y1], 0x58b0ec, 0.35)
      glint([b - d * 0.65, y0, b + d * 0.16, y0, b - d * 0.17, y0 + h * 0.2, b + d * 0.49, y1, b - d * 0.43, cy], 0.72)
      glint([b - d * 1.65, y1, b, y1 - h * 0.16, b - d * 0.46, y1])
      gfx.circle(a + d * 0.81, y0 + h * 0.25, 1.25).fill({ color: 0xffffff, alpha: strength })
      gfx.circle(b - d * 0.65, y0 + h * 0.39, 1).fill({ color: 0xffffff, alpha: strength })
    }
  }

  if (snowflakeX != null) {
    const r = Math.min(10 * uiScale(), h * 0.19, visibleWidth * 0.21)
    drawSnowflake(gfx, snowflakeX, y0 + h * 0.34, r, opts.dark)
  }

  // Soft cyan rim with a bright white core. Reserve the large star for release.
  gfx.poly(outline).stroke({ width: opts.hovered ? 6 : 5, color: rim, alpha: strength * 0.29, join: 'round' })
  gfx.poly(outline).stroke({ width: 3.5, color: rim, alpha: strength * 0.6, join: 'round' })
  gfx.poly(outline).stroke({ width: 1.7, color: 0xf4ffff, alpha: 0.98, join: 'round' })
  if (w > 60) {
    facet(starPoly(left, y0 + 2, 5, 1.4), 0xffffff, 1)
    if (!openEnd) facet(starPoly(right, y1 - 2, 4, 1.3), 0xffffff, 0.98)
  }
  if (releaseX != null) {
    const scale = uiScale()
    const r = (opts.hovered ? SEAL_STAR_RADIUS + 1 : SEAL_STAR_RADIUS) * scale
    gfx.poly(starPoly(releaseX, cy, r + 2 * scale, 4 * scale)).fill({ color: rim, alpha: 0.4 })
    gfx
      .poly(starPoly(releaseX, cy, r, 2.4 * scale))
      .fill(0xffffff)
      .stroke({ width: 1.15 * scale, color: opts.dark ? rim : 0x3884b4 })
  }
}

function sameFxHover(a: Extract<HoverTarget, { kind: 'fx' }> | null, b: Extract<HoverTarget, { kind: 'fx' }> | null) {
  if (a === b) return true
  if (!a || !b) return false
  return a.rowIdx === b.rowIdx && a.spanIdx === b.spanIdx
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

function laneBarMetrics(laneHeight: number) {
  const scale = uiScale()
  const barH = clamp(Math.round(laneHeight * 0.33), 22 * scale, 29 * scale)
  const barOffsetY = Math.max(4 * scale, Math.round(laneHeight * 0.07))
  return { barH, barOffsetY }
}

export function computeDamageStack(hitFrames: any[], span: number, width: number, fixedH = 64, scale = 1) {
  if (!hitFrames.length) return { depth: 1, levels: [] as number[], height: 0 }
  const safeW = Math.max(240 * scale, width)
  const xs = hitFrames.map((h) => (h.frame / Math.max(1, span)) * safeW)
  const { depth, levels } = hitLevels(xs, 7 * scale)
  return {
    depth: Math.max(1, depth),
    levels,
    height: fixedH,
  }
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
          fontFamily: '"Times New Roman", "Songti SC", STSong, serif',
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
    const inView = f >= start && f <= end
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

        barsGfx.roundRect(x0, barY, w, barH, Math.min(w / 2, barRadius)).fill(turnFill)
        if (isHov || isLit) {
          barsGfx.roundRect(x0, barY, w, barH, Math.min(w / 2, barRadius)).stroke({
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
          const txt = acquireText(text, {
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
  ])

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
      <TimelineTooltip tooltip={dragging ? null : tooltip} />
    </div>
  )
}

function hexColor(num: number): string {
  return '#' + num.toString(16).padStart(6, '0')
}

function CrosshairLine({
  hoverBus,
  start,
  span,
}: {
  hoverBus: HoverBus | null | undefined
  start: number
  span: number
}) {
  const lineRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef({ start, span })
  viewRef.current = { start, span }

  useEffect(() => {
    const el = lineRef.current
    if (!el || !hoverBus) return
    const sync = (hf: number | null) => {
      const { start: s, span: sp } = viewRef.current
      if (hf == null || sp <= 0 || hf < s || hf > s + sp) {
        el.style.opacity = '0'
        return
      }
      const pct = ((hf - s) / sp) * 100
      el.style.left = `${pct}%`
      el.style.opacity = '1'
    }
    sync(hoverBus.getFrame())
    return hoverBus.subscribe(sync)
  }, [hoverBus, start, span])

  if (!hoverBus) return null
  return (
    <div
      ref={lineRef}
      aria-hidden="true"
      style={{ opacity: 0 }}
      className="pointer-events-none absolute inset-y-0 z-10 w-0 border-l border-dashed border-foreground/45"
    />
  )
}

export const FX_ROW_H = 26
export const FX_RULER_H = 46

export function PixiEffectsRuler({
  total,
  start,
  span,
  f,
  hoverBus = null,
  onViewportChange,
  onInspectFrame,
  onCenterFrame,
}: {
  total: number
  start: number
  span: number
  f: number
  hoverBus?: HoverBus | null
  onViewportChange: (nextStart: number, nextSpan?: number) => void
  onInspectFrame: (frame: number) => void
  onCenterFrame?: () => void
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const hoverChipRef = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [hovered, setHovered] = useState<{ offscreen: boolean } | null>(null)
  const dark = useDarkClass()

  const end = Math.min(total, start + span)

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

  useTimelineWheel(hostRef, { start, span, total, width, onViewportChange }, 'ruler')

  // Update floating hover timestamp chip without React re-renders
  const rulerViewRef = useRef({ start, span, f })
  rulerViewRef.current = { start, span, f }
  useEffect(() => {
    const chip = hoverChipRef.current
    if (!chip || !hoverBus) return
    const sync = (hf: number | null) => {
      const { start: s, span: sp, f: curF } = rulerViewRef.current
      if (hf == null || sp <= 0 || hf < s || hf > s + sp || Math.abs(hf - curF) <= 1) {
        chip.style.opacity = '0'
        return
      }
      const pct = clamp(((hf - s) / sp) * 100, 3, 97)
      chip.style.left = `${pct}%`
      chip.textContent = (hf / 60).toFixed(2) + 's'
      chip.style.opacity = '1'
    }
    sync(hoverBus.getFrame())
    return hoverBus.subscribe(sync)
  }, [hoverBus, start, span, f])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width <= 0) return
    const k = uiScale()
    const rulerH = FX_RULER_H * k
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const targetW = Math.round(width * dpr)
    const targetH = Math.round(rulerH * dpr)
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW
      canvas.height = targetH
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, rulerH)

    const inkHex = dark ? '244, 244, 247' : '48, 57, 84'
    const ruleColor = dark ? 'rgba(230, 239, 245, 0.15)' : 'rgba(27, 46, 64, 0.15)'
    const pointerColor = dark ? '#f2c65a' : '#f0c14b'
    const bgColor = dark ? '#1a2942' : '#fcf9f6'

    // Bottom horizontal rule matching left header spacer inset 0 -1px
    ctx.beginPath()
    ctx.moveTo(0, rulerH - 0.5)
    ctx.lineTo(width, rulerH - 0.5)
    ctx.strokeStyle = ruleColor
    ctx.lineWidth = Math.max(1, k)
    ctx.stroke()

    const rulerFont = `600 ${12 * k}px ${SANS_FONT}`
    const badgeFont = `600 ${11 * k}px ${SANS_FONT}`
    ctx.font = badgeFont
    const inView = f >= start && f <= end
    const needleX = ((f - start) / span) * width
    const badgeStr = inView
      ? `${(f / 60).toFixed(2)}s`
      : f < start
        ? `← ${(f / 60).toFixed(2)}s`
        : `${(f / 60).toFixed(2)}s →`
    const badgeTextW = ctx.measureText(badgeStr).width
    const badgeW = Math.max(48 * k, badgeTextW + 12 * k)
    const badgeH = 17 * k
    const badgeCenterX = inView
      ? clamp(needleX, badgeW / 2 + 3 * k, Math.max(badgeW / 2 + 3 * k, width - badgeW / 2 - 3 * k))
      : f < start
        ? badgeW / 2 + 4 * k
        : Math.max(badgeW / 2 + 4 * k, width - badgeW / 2 - 4 * k)
    const badgeY = 2 * k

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
      const tickH = (isMajor ? 9 : 4.5) * k
      ctx.beginPath()
      ctx.moveTo(x, rulerH - tickH)
      ctx.lineTo(x, rulerH)
      ctx.strokeStyle = `rgba(${inkHex}, ${isMajor ? 0.44 : 0.24})`
      ctx.lineWidth = Math.max(1, k)
      ctx.stroke()

      if (isMajor) {
        const label = `${Number(sec.toFixed(2))}s`
        const lw = ctx.measureText(label).width
        const lx = clamp(x - lw / 2, 2 * k, Math.max(2 * k, width - lw - 2 * k))
        const lyBottom = rulerH - tickH - 2 * k
        ctx.fillStyle = `rgba(${inkHex}, 0.94)`
        ctx.fillText(label, lx, lyBottom)
      }
    }

    // Playhead needle stub & diamond connecting seamlessly to master & effects tracks
    if (inView) {
      const diamondY = rulerH - 6 * k
      ctx.beginPath()
      ctx.moveTo(needleX, diamondY)
      ctx.lineTo(needleX, rulerH)
      ctx.strokeStyle = pointerColor
      ctx.globalAlpha = 0.95
      ctx.lineWidth = Math.max(1, 2 * k)
      ctx.stroke()
      ctx.globalAlpha = 1

      const d = 4.5 * k
      ctx.beginPath()
      ctx.moveTo(needleX, diamondY - d)
      ctx.lineTo(needleX + d, diamondY)
      ctx.lineTo(needleX, diamondY + d)
      ctx.lineTo(needleX - d, diamondY)
      ctx.closePath()
      ctx.fillStyle = pointerColor
      ctx.fill()
      ctx.strokeStyle = bgColor
      ctx.lineWidth = Math.max(1, 1.2 * k)
      ctx.stroke()
    }

    // The time label sits above the scale, clear of the amber pointer.
    const bx = badgeCenterX - badgeW / 2
    ctx.globalAlpha = inView ? 1 : 0.85
    ctx.beginPath()
    ctx.roundRect(bx, badgeY, badgeW, badgeH, 4 * k)
    ctx.fillStyle = dark ? '#e5efff' : '#1c2e49'
    ctx.fill()
    ctx.globalAlpha = 1

    ctx.font = badgeFont
    ctx.fillStyle = dark ? '#14223a' : '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(badgeStr, badgeCenterX, badgeY + badgeH / 2 + 0.5)
  }, [width, start, end, span, f, dark])

  function hitNeedle(localX: number): { offscreen: boolean } | null {
    if (width <= 0) return null
    const k = uiScale()
    const inView = f >= start && f <= end
    const needleX = ((f - start) / span) * width
    const badgeCenterX = inView
      ? clamp(needleX, 27 * k, Math.max(27 * k, width - 27 * k))
      : f < start
        ? 28 * k
        : Math.max(28 * k, width - 28 * k)
    if (Math.abs(localX - badgeCenterX) <= 32 * k || (inView && Math.abs(localX - needleX) <= 8 * k)) {
      return { offscreen: !inView }
    }
    return null
  }

  function localXOf(e: React.PointerEvent) {
    const rect = hostRef.current?.getBoundingClientRect()
    return rect ? e.clientX - rect.left : 0
  }

  const t = useT()
  const cursorStyle = dragging ? 'grabbing' : hovered ? (hovered.offscreen ? 'pointer' : 'ew-resize') : 'grab'

  return (
    <div
      ref={hostRef}
      style={{ height: FX_RULER_H * uiScale() + 'px', cursor: cursorStyle }}
      className="relative min-w-0 select-none touch-pan-y"
      title={t('pixi.ruler.title')}
      onPointerDown={(e) => {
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
      onPointerMove={(e) => {
        if (width <= 0) return
        const x = localXOf(e)
        const drag = dragRef.current
        if (drag && drag.pointerId === e.pointerId) {
          const dx = e.clientX - drag.startX
          if (!drag.moved && Math.abs(dx) > 4) {
            drag.moved = true
            setDragging(true)
            hoverBus?.emit(null)
          }
          if (drag.mode === 'scrub') {
            const frame = clamp(Math.round(start + (x / width) * span), 0, Math.max(0, total - 1))
            onInspectFrame(frame)
          } else if (drag.moved) {
            onViewportChange(panViewport(drag.initialStart, span, total, dx, width))
          }
          return
        }
        const frame = clamp(Math.floor(start + (x / width) * span), 0, Math.max(0, total - 1))
        hoverBus?.emit(frame)
        const next = hitNeedle(x)
        setHovered((prev) => (prev?.offscreen === next?.offscreen && Boolean(prev) === Boolean(next) ? prev : next))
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
        if (!dragRef.current) {
          setHovered(null)
          hoverBus?.emit(null)
        }
      }}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
      {hoverBus && (
        <div
          ref={hoverChipRef}
          aria-hidden="true"
          style={{ opacity: 0, transform: 'translateX(-50%)' }}
          className="pointer-events-none absolute bottom-0.5 z-20 rounded bg-foreground/85 px-1.5 py-0.5 font-sans text-[0.625rem] font-medium leading-none tabular-nums text-background shadow-xs"
        />
      )}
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
  rowHeight = FX_ROW_H,
  focusedRowKey = null,
  hoveredRowKey = null,
  matchedRowKeys = null,
  hoverBus = null,
  onHoverRowChange,
  onWidthChange,
  onViewportChange,
  onInspectFrame,
}: {
  rowsMeta: {
    rowKey: string
    title: string
    scope?: string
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
  rowHeight?: number
  focusedRowKey?: string | null
  hoveredRowKey?: string | null
  matchedRowKeys?: Set<string> | null
  hoverBus?: HoverBus | null
  onHoverRowChange?: (rowKey: string | null) => void
  onWidthChange?: (w: number) => void
  onViewportChange: (nextStart: number, nextSpan?: number) => void
  onInspectFrame: (frame: number, focusKey?: string | null) => void
  onCenterFrame?: () => void
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [width, setWidth] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [hovered, setHovered] = useState<Extract<HoverTarget, { kind: 'fx' }> | null>(null)
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)
  const dark = useDarkClass()

  const height = Math.max(rowHeight, rowsMeta.length * rowHeight)
  const end = Math.min(total, start + span)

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

  useTimelineWheel(hostRef, { start, span, total, width, onViewportChange }, 'canvas')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || width <= 0 || height <= 0) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const targetW = Math.round(width * dpr)
    const targetH = Math.round(height * dpr)
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW
      canvas.height = targetH
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const k = uiScale()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)

    const ruleRgba = dark ? 'rgba(230, 239, 245, 0.13)' : 'rgba(27, 46, 64, 0.13)'
    const edgeRgba = dark ? 'rgba(230, 239, 245, 0.15)' : 'rgba(27, 46, 64, 0.15)'
    const pointerColor = dark ? '#f2c65a' : '#f0c14b'
    const bandRgba = dark ? 'rgba(255, 255, 255, 0.028)' : 'rgba(48, 57, 84, 0.025)'
    const hlRgba = dark ? 'rgba(145, 213, 244, 0.14)' : 'rgba(54, 103, 142, 0.09)'
    const matchRgba = dark ? 'rgba(238, 182, 97, 0.1)' : 'rgba(209, 138, 36, 0.075)'

    // Vertical major grid lines & right edge matching shared ruler
    const { major } = tickStepSeconds(span, width)
    const firstMajor = Math.ceil((start / 60 - 1e-6) / major)
    const lastMajor = Math.floor((end / 60 + 1e-6) / major)
    ctx.strokeStyle = ruleRgba
    ctx.lineWidth = Math.max(1, k)
    ctx.beginPath()
    for (let idx = firstMajor; idx <= lastMajor; idx++) {
      const x = ((idx * major * 60 - start) / span) * width
      if (x >= 0 && x <= width) {
        ctx.moveTo(x, 0)
        ctx.lineTo(x, height)
      }
    }
    ctx.stroke()

    ctx.strokeStyle = edgeRgba
    ctx.beginPath()
    ctx.moveTo(width - 0.5, 0)
    ctx.lineTo(width - 0.5, height)
    ctx.stroke()

    const hasMatchFocus = Boolean(matchedRowKeys && matchedRowKeys.size > 0)

    for (let ri = 0; ri < rowsMeta.length; ri++) {
      const row = rowsMeta[ri]
      const y0 = ri * rowHeight
      const cy = y0 + rowHeight / 2
      const isRowActive =
        hovered?.rowIdx === ri ||
        (hoveredRowKey != null && row.rowKey === hoveredRowKey) ||
        (focusedRowKey != null && row.rowKey === focusedRowKey)
      const isMatched = Boolean(matchedRowKeys?.has(row.rowKey))

      if (isRowActive) {
        ctx.fillStyle = hlRgba
        ctx.fillRect(0, y0, width, rowHeight)
      } else if (isMatched) {
        ctx.fillStyle = matchRgba
        ctx.fillRect(0, y0, width, rowHeight)
      } else if (ri % 2 === 1) {
        ctx.fillStyle = bandRgba
        ctx.fillRect(0, y0, width, rowHeight)
      }

      const colorHex = hexColor(fxColorOf(row.kind, row.tone, dark))
      const hasBar = row.spans.some((s) => !s.instant)
      const hasInstants = row.spans.some((s) => s.instant)
      const isMixed = hasBar && hasInstants
      const dimFactor = hasMatchFocus && !isMatched && !isRowActive ? 0.58 : 1

      // 1. Continuous duration bars (thin lower ribbon when row also has trigger instants)
      const barH = (isMixed ? 4 : rowHeight <= 22 * k ? 4.5 : 5.5) * k
      const barY = isMixed ? cy + 2.5 * k : y0 + (rowHeight - barH) / 2
      ctx.fillStyle = colorHex
      for (let gi = 0; gi < row.spans.length; gi++) {
        const g = row.spans[gi]
        if (g.instant) continue
        if (g.end <= start || g.start >= end) continue
        const isHov = hovered?.rowIdx === ri && hovered.spanIdx === gi
        const x0 = clamp(((g.start - start) / span) * width, 0, width)
        const x1 = clamp(((g.end - start) / span) * width, 0, width)
        const w = Math.max(2, x1 - x0)
        const baseAlpha = isMixed
          ? isHov
            ? 0.88
            : isRowActive || isMatched
              ? 0.58
              : row.isLit
                ? 0.42
                : 0.25
          : isHov || isRowActive || isMatched
            ? 0.96
            : row.isLit
              ? 0.86
              : 0.46
        ctx.globalAlpha = baseAlpha * dimFactor
        ctx.beginPath()
        ctx.roundRect(x0, barY, w, barH, barH / 2)
        ctx.fill()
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
        const dense = minGap < 10 * k
        for (const { gi, cx } of visibleInstants) {
          const isHov = hovered?.rowIdx === ri && hovered.spanIdx === gi
          const markHex = isHov ? pointerColor : colorHex
          ctx.fillStyle = markHex
          ctx.strokeStyle = markHex
          if (isMixed) {
            if (dense) {
              ctx.globalAlpha = (isHov ? 1 : isRowActive || isMatched ? 0.96 : 0.86) * dimFactor
              ctx.lineWidth = (isHov ? 2.2 : 1.5) * k
              ctx.beginPath()
              ctx.moveTo(cx, cy + 2.5 * k)
              ctx.lineTo(cx, cy - 5.5 * k)
              ctx.stroke()
              if (isHov) {
                ctx.beginPath()
                ctx.arc(cx, cy - 5.5 * k, 1.6 * k, 0, Math.PI * 2)
                ctx.fill()
              }
            } else {
              const dy = cy - 2.5 * k
              const r = (isHov ? 4.4 : 3.4) * k
              ctx.globalAlpha = (isHov ? 1 : 0.72) * dimFactor
              ctx.lineWidth = 1.2 * k
              ctx.beginPath()
              ctx.moveTo(cx, cy + 2.5 * k)
              ctx.lineTo(cx, cy - 2 * k)
              ctx.stroke()
              ctx.globalAlpha = (isHov || isRowActive || isMatched ? 1 : 0.94) * dimFactor
              ctx.beginPath()
              ctx.moveTo(cx, dy - r)
              ctx.lineTo(cx + r, dy)
              ctx.lineTo(cx, dy + r)
              ctx.lineTo(cx - r, dy)
              ctx.closePath()
              ctx.fill()
            }
          } else if (dense) {
            ctx.globalAlpha = (isHov || isRowActive || isMatched ? 1 : row.isLit ? 0.9 : 0.82) * dimFactor
            ctx.lineWidth = (isHov ? 2.2 : 1.6) * k
            ctx.beginPath()
            ctx.moveTo(cx, cy - 5.5 * k)
            ctx.lineTo(cx, cy + 5.5 * k)
            ctx.stroke()
          } else {
            const r = (isHov ? 5 : 4) * k
            ctx.globalAlpha = (isHov || isRowActive || isMatched ? 1 : row.isLit ? 0.94 : 0.82) * dimFactor
            ctx.beginPath()
            ctx.moveTo(cx, cy - r)
            ctx.lineTo(cx + r, cy)
            ctx.lineTo(cx, cy + r)
            ctx.lineTo(cx - r, cy)
            ctx.closePath()
            ctx.fill()
          }
        }
      }
    }

    ctx.globalAlpha = 1
    if (f >= start && f <= end) {
      const nx = ((f - start) / span) * width
      ctx.strokeStyle = pointerColor
      ctx.globalAlpha = 0.95
      ctx.lineWidth = 2 * k
      ctx.beginPath()
      ctx.moveTo(nx, 0)
      ctx.lineTo(nx, height)
      ctx.stroke()
      ctx.globalAlpha = 1
    }
  }, [
    width,
    height,
    rowHeight,
    rowsMeta,
    total,
    start,
    end,
    span,
    f,
    hovered,
    hoveredRowKey,
    focusedRowKey,
    matchedRowKeys,
    dark,
  ])

  function hitTestFx(localX: number, localY: number): Extract<HoverTarget, { kind: 'fx' }> | null {
    if (width <= 0 || !rowsMeta.length) return null
    const ri = clamp(Math.floor(localY / rowHeight), 0, rowsMeta.length - 1)
    const row = rowsMeta[ri]
    const hasBar = row.spans.some((s) => !s.instant)
    // Pick nearest instant trigger within 6px (all triggers remain hoverable/clickable)
    const hitRadius = 6 * uiScale()
    let bestInstant: { gi: number; g: { start: number; end: number }; dist: number } | null = null
    for (let gi = 0; gi < row.spans.length; gi++) {
      const g = row.spans[gi]
      if (!g.instant) continue
      const cx = ((g.start - start) / span) * width
      const dist = Math.abs(localX - cx)
      if (dist <= hitRadius && (!bestInstant || dist < bestInstant.dist)) {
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
        tip: `${row.title} · ${hasBar ? translate(getLocale(), 'pixi.fx.triggerPrefix') : ''}${clock(bestInstant.g.start)}`,
        detail:
          row.scope && row.detail && !row.detail.startsWith(row.scope)
            ? `${row.scope} · ${row.detail}`
            : row.detail || row.scope || '',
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
          detail:
            row.scope && row.detail && !row.detail.startsWith(row.scope)
              ? `${row.scope} · ${row.detail}`
              : row.detail || row.scope || '',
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
      onPointerDown={(e) => {
        if (e.button !== 0 || width <= 0) return
        dragRef.current = {
          pointerId: e.pointerId,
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
          if (drag.moved) {
            const nextStart = panViewport(drag.initialStart, span, total, dx, width)
            onViewportChange(nextStart)
          }
          return
        }
        const pointerFrame = clamp(Math.floor(start + (x / width) * span), 0, Math.max(0, total - 1))
        hoverBus?.emit(pointerFrame)
        const ri = rowsMeta.length ? clamp(Math.floor(y / rowHeight), 0, rowsMeta.length - 1) : -1
        const nextRowKey = ri >= 0 ? rowsMeta[ri].rowKey : null
        if (nextRowKey !== lastHoverRowKeyRef.current) {
          lastHoverRowKeyRef.current = nextRowKey
          onHoverRowChange?.(nextRowKey)
        }
        const target = hitTestFx(x, y)
        setHovered((prev) => (sameFxHover(prev, target) ? prev : target))
        if (target) {
          const rect = hostRef.current?.getBoundingClientRect()
          if (rect) {
            const rowTop = rect.top + target.rowIdx * rowHeight
            const rowBottom = rowTop + rowHeight
            const below = rowTop < 64 || target.rowIdx === 0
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
          onInspectFrame(pointerFrame, ri >= 0 ? rowsMeta[ri].rowKey : null)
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
        const target = hitTestFx(x, y)
        if (target) {
          onInspectFrame(target.jumpFrame, target.rowKey)
        } else {
          const ri = clamp(Math.floor(y / rowHeight), 0, Math.max(0, rowsMeta.length - 1))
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
          hoverBus?.emit(null)
          if (lastHoverRowKeyRef.current !== null) {
            lastHoverRowKeyRef.current = null
            onHoverRowChange?.(null)
          }
        }
      }}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
      <CrosshairLine hoverBus={hoverBus} start={start} span={span} />
      <TimelineTooltip tooltip={dragging ? null : tooltip} />
    </div>
  )
}
