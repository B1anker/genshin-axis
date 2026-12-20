import React, { useEffect, useMemo, useRef, useState } from 'react'
import { hitKind, hitLabel } from '@public/bonuses.ts'
import { hitLevels, turnLabel } from '@public/timeline.ts'
import { fmt } from '@public/ui.ts'

export const MIN_SPAN_FRAMES = 120

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const clock = (f: number) => (f / 60).toFixed(2) + 's'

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
  if ((kind === 'energy' || kind === 'aura') && tone) {
    return paletteOf(tone, dark).bar
  }
  const map = dark ? FX_COLORS_DARK : FX_COLORS_LIGHT
  return map[kind] ?? (tone ? paletteOf(tone, dark).bar : dark ? 0x5bc0de : 0x287b95)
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
  | { kind: 'turn'; turn: any; jumpFrame: number; tip: string }
  | { kind: 'hit'; frame: number; seg: number; hit: any; tip: string }
  | { kind: 'fx'; jumpFrame: number; rowKey: string; rowIdx: number; spanIdx: number; tip: string }

interface TooltipState {
  x: number
  y: number
  text: string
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

  const totalHeight = Math.max(
    80,
    rulerHeight + chars.length * laneHeight + (hitFrames.length ? damageHeight : 0)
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
      app.stage.addChild(gridGfx, barsGfx, labelsLayer, hitsGfx, needleGfx, badgeText)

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
      }
      drawRef.current()
    })

    return () => {
      disposed = true
      pixiStateRef.current = null
      if (initialized && appInstance) {
        appInstance.destroy(true, { children: true })
      }
    }
  }, [])

  // Precompute hit segment hitboxes for fast drawing & pointer hit-testing
  const visibleHits = useMemo(() => {
    if (!hitFrames.length || width <= 0 || damageHeight <= 0) return []
    const margin = span * 0.02
    const damageTop = rulerHeight + chars.length * laneHeight
    const padY = 4
    const usableH = Math.max(12, damageHeight - padY * 2)
    const rowPitch = Math.min(17, usableH / stackDepth)
    const rowGap = rowPitch >= 10 ? 2 : rowPitch >= 5 ? 1 : 0.5
    const slotH = Math.max(1.2, rowPitch - rowGap)
    const currentFrame = latestHits?.[0]?.frame
    const items: {
      frame: number
      cx: number
      segments: { seg: number; hit: any; y: number; h: number; color: number; active: boolean }[]
    }[] = []
    for (let idx = 0; idx < hitFrames.length; idx++) {
      const entry = hitFrames[idx]
      if (entry.frame < start - margin || entry.frame > end + margin) continue
      const cx = ((entry.frame - start) / span) * width
      const lv = stackLevels[idx] ?? 0
      const slotTop = damageTop + padY + lv * rowPitch + rowGap / 2
      const count = entry.data.length
      const gap = count > 1 && slotH >= count * 2.4 ? (slotH >= count * 5 ? 1 : 0.5) : 0
      const segH = Math.min(14, Math.max(0.8, (slotH - gap * (count - 1)) / count))
      const usedH = segH * count + gap * (count - 1)
      let y = slotTop + (slotH - usedH) / 2
      const segments = entry.data.map((h: any, hi: number) => {
        const el = chars[h.index]?.element
        const kind = hitKind(h)
        const color = el
          ? paletteOf(el, dark).bar
          : kind === 'stellar'
            ? 0x8b5cf6
            : kind === 'lunar'
              ? 0x3b82f6
              : 0x0d9488
        const segObj = {
          seg: hi,
          hit: h,
          y,
          h: segH,
          color,
          active: currentFrame === entry.frame && selectedHit === hi,
        }
        y += segH + gap
        return segObj
      })
      items.push({ frame: entry.frame, cx, segments })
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
    latestHits,
    start,
    end,
    stackLevels,
    stackDepth,
    selectedHit,
    dark,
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
    const ruleColor = dark ? 0xf4f4f7 : 0x303954
    const ruleAlpha = dark ? 0.16 : 0.15
    const pointerColor = dark ? 0xeeb661 : 0xd18a24
    const bgColor = dark ? 0x1a2942 : 0xfcf9f6

    gridGfx.clear()
    barsGfx.clear()
    hitsGfx.clear()
    needleGfx.clear()

    // 1. Horizontal dividers & right border
    gridGfx.moveTo(0, rulerHeight - 0.5).lineTo(width, rulerHeight - 0.5).stroke({
      width: 1,
      color: ruleColor,
      alpha: ruleAlpha * 1.2,
    })
    for (let i = 0; i <= chars.length; i++) {
      const y = rulerHeight + i * laneHeight - 0.5
      gridGfx.moveTo(0, y).lineTo(width, y).stroke({ width: 1, color: ruleColor, alpha: ruleAlpha })
    }
    if (hitFrames.length) {
      gridGfx.moveTo(0, totalHeight - 0.5).lineTo(width, totalHeight - 0.5).stroke({
        width: 1,
        color: ruleColor,
        alpha: ruleAlpha,
      })
    }
    gridGfx.moveTo(width - 0.5, rulerHeight).lineTo(width - 0.5, totalHeight).stroke({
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
    const badgeY = Math.max(3, Math.round(rulerHeight * 0.09))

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
      const tickH = rulerHeight * (isMajor ? 0.25 : 0.14)
      gridGfx
        .moveTo(x, rulerHeight - tickH)
        .lineTo(x, rulerHeight)
        .stroke({ width: 1, color: inkColor, alpha: isMajor ? 0.44 : 0.24 })

      if (isMajor) {
        gridGfx
          .moveTo(x, rulerHeight)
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
        const ly = rulerHeight - tickH - lbl.height - 2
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
    const barH = clamp(Math.round(laneHeight * 0.52), 26, 50)
    const barRadius = clamp(Math.round(barH * 0.22), 5, 11)
    const barFontSize = clamp(Math.round(barH * 0.44), 12, 20)
    const winStart = Math.max(0, Math.floor(start))
    const winEnd = Math.ceil(end)

    for (let i = 0; i < chars.length; i++) {
      const c = chars[i]
      const pal = paletteOf(c.element, dark)
      const laneTop = rulerHeight + i * laneHeight
      const barY = laneTop + Math.round((laneHeight - barH) / 2)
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
            .fill({ color: 0xffffff, alpha: dark ? 0.08 : 0.34 })
        }
        barsGfx.roundRect(x0, barY, w, barH, barRadius).stroke({
          width: isHov ? 2 : isLit ? 1.5 : 1,
          color: isHov ? pointerColor : pal.bar,
          alpha: isHov ? 0.96 : isLit ? 0.8 : 0.42,
        })

        // Sub-action tick marks inside bar
        for (const a of g.actions) {
          if (a.frame < start || a.frame > end) continue
          const ax = ((a.frame - start) / span) * width
          if (ax >= x0 + 1 && ax <= x0 + w - 1) {
            barsGfx
              .moveTo(ax, barY + barH - 6)
              .lineTo(ax, barY + barH - 1)
              .stroke({ width: 1.2, color: pal.tone, alpha: isHov ? 0.78 : 0.32 })
          }
        }

        // Caption layout: show start time + short actions if wide enough, else short actions
        const label = turnLabel(g, winStart, winEnd)
        const withTime = g.start >= start ? `${clock(g.start)}  ${label}` : label
        const txt = acquireText(withTime, {
          size: barFontSize,
          color: inkColor,
          weight: '700',
          italic: true,
        })

        if (txt.width + 14 > w && withTime !== label) {
          txt.text = label
        }

        const guard = g.actions.some(
          (a: any) => a.variant === 'danica_entry' || a.variant === 'danica_guard'
        )
        const hardLimit = guard ? nextX0 : width - 2
        const availSpace = hardLimit - rightCursor
        if (availSpace >= Math.min(txt.width, 18)) {
          const maxLeft = Math.max(0, hardLimit - txt.width)
          const pos = clamp(x0 + (w - txt.width) / 2, Math.min(rightCursor, maxLeft), maxLeft)
          txt.position.set(pos, barY + (barH - txt.height) / 2)
          rightCursor = pos + txt.width + 5

          // End timestamp outside right edge when roomy
          if (g.end <= end && txt.width + 12 <= w) {
            const endTxt = acquireText(clock(g.end), {
              size: Math.max(11, barFontSize - 1),
              color: mutedColor,
              weight: '500',
            })
            if (x0 + w + 6 + endTxt.width + 6 <= nextX0) {
              endTxt.position.set(x0 + w + 6, barY + (barH - endTxt.height) / 2)
              rightCursor = Math.max(rightCursor, x0 + w + 6 + endTxt.width + 8)
            } else {
              endTxt.visible = false
            }
          }
        } else {
          txt.visible = false
        }
      }
    }

    // 4. Hit / Damage markers
    for (const item of visibleHits) {
      for (const seg of item.segments) {
        const isHov = hovered?.kind === 'hit' && hovered.frame === item.frame && hovered.seg === seg.seg
        const r = Math.min(2, seg.h / 2)
        hitsGfx
          .roundRect(item.cx - 3, seg.y, 6, seg.h, r)
          .fill({ color: seg.color, alpha: seg.active || isHov ? 1 : 0.92 })
        if (seg.h >= 3.5) {
          hitsGfx.roundRect(item.cx - 3, seg.y, 6, seg.h, r).stroke({
            width: 1,
            color: 0x000000,
            alpha: 0.14,
          })
        }
        if (seg.active || isHov) {
          hitsGfx.roundRect(item.cx - 4, seg.y - 1, 8, seg.h + 2, Math.min(2.5, r + 1)).stroke({
            width: 2,
            color: pointerColor,
            alpha: 1,
          })
        }
      }
    }

    // 5. Playhead needle + diamond + ruler time badge
    if (inView) {
      const diamondY = rulerHeight * 0.76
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
  })

  function hitTest(localX: number, localY: number): HoverTarget | null {
    if (width <= 0) return null
    // Check ruler playhead badge / diamond
    if (localY <= rulerHeight) {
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

    // Check character lanes
    const charBottom = rulerHeight + chars.length * laneHeight
    if (localY < charBottom) {
      const idx = clamp(Math.floor((localY - rulerHeight) / laneHeight), 0, chars.length - 1)
      const barH = clamp(Math.round(laneHeight * 0.52), 26, 50)
      const barY = rulerHeight + idx * laneHeight + Math.round((laneHeight - barH) / 2)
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
          const label = turnLabel(hitTurn, winStart, winEnd)
          const jumpFrame = Math.min(
            winEnd - 1,
            Math.max(hitTurn.actions[0]?.frame ?? hitTurn.start, winStart)
          )
          return {
            kind: 'turn',
            turn: hitTurn,
            jumpFrame,
            tip: `${clock(hitTurn.start)} – ${clock(hitTurn.end)} · ${chars[idx].name} ${label}`,
          }
        }
      }
      return null
    }

    // Check damage hit lane (snap to nearest hit mark within 9px)
    if (hitFrames.length && localY >= charBottom) {
      let bestItem: (typeof visibleHits)[number] | null = null
      let bestDist = 9
      for (const item of visibleHits) {
        const d = Math.abs(item.cx - localX)
        if (d <= bestDist) {
          // Check vertical proximity to any segment in this mark
          const firstY = item.segments[0].y - 3
          const lastSeg = item.segments[item.segments.length - 1]
          const lastY = lastSeg.y + lastSeg.h + 3
          if (localY >= firstY && localY <= lastY) {
            bestDist = d
            bestItem = item
          }
        }
      }
      if (!bestItem) {
        // Fallback: closest horizontal mark in damage track
        for (const item of visibleHits) {
          const d = Math.abs(item.cx - localX)
          if (d <= 6 && d < bestDist) {
            bestDist = d
            bestItem = item
          }
        }
      }
      if (bestItem) {
        let picked = bestItem.segments[0]
        for (const seg of bestItem.segments) {
          if (localY >= seg.y - 1 && localY <= seg.y + seg.h + 1) {
            picked = seg
            break
          }
        }
        const h = picked.hit
        return {
          kind: 'hit',
          frame: bestItem.frame,
          seg: picked.seg,
          hit: h,
          tip: `${clock(bestItem.frame)} · ${names[h.index]} · ${hitLabel(h)} · ${fmt(h.damage)}`,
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
        height: totalHeight + 'px',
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
        setHovered(target)
        if (target && target.kind !== 'needle') {
          setTooltip({ x: clamp(x, 12, Math.max(12, width - 12)), y: Math.max(8, y - 10), text: target.tip })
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
          const charBottom = rulerHeight + chars.length * laneHeight
          if (y >= charBottom && visibleHits.length) {
            const frameAtX = start + (x / width) * span
            const nearest = visibleHits.reduce((a, b) =>
              Math.abs(b.frame - frameAtX) < Math.abs(a.frame - frameAtX) ? b : a
            )
            if (Math.abs(nearest.cx - x) <= 18) {
              onSelectHit(nearest.frame, nearest.segments[0].hit)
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
      {tooltip && !dragging && (
        <div
          style={{
            left: tooltip.x + 'px',
            top: tooltip.y + 'px',
            transform: 'translate(-50%, -100%)',
          }}
          className="pointer-events-none absolute z-20 max-w-xs rounded-md bg-[#1b2e40]/92 px-2 py-1 text-[11.5px] font-medium whitespace-nowrap text-white shadow-md"
        >
          {tooltip.text}
        </div>
      )}
    </div>
  )
}

const FX_ROW_H = 22

export function PixiEffectsCanvas({
  rowsMeta,
  total,
  start,
  span,
  f,
  hoverFollow,
  onViewportChange,
  onInspectFrame,
}: {
  rowsMeta: {
    rowKey: string
    title: string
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
  onViewportChange: (nextStart: number, nextSpan?: number) => void
  onInspectFrame: (frame: number, focusKey?: string | null) => void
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
    }

    gridGfx.clear()
    spansGfx.clear()
    needleGfx.clear()

    const gridColor = dark ? 0x273b4a : 0xdce7e9
    const { major } = tickStepSeconds(span, width)
    const firstMajor = Math.ceil((start / 60 - 1e-6) / major)
    const lastMajor = Math.floor((end / 60 + 1e-6) / major)
    for (let idx = firstMajor; idx <= lastMajor; idx++) {
      const x = (((idx * major * 60) - start) / span) * width
      if (x >= 0 && x <= width) {
        gridGfx.moveTo(x, 0).lineTo(x, height).stroke({ width: 1, color: gridColor, alpha: 0.9 })
      }
    }
    gridGfx.moveTo(width - 0.5, 0).lineTo(width - 0.5, height).stroke({
      width: 1,
      color: gridColor,
      alpha: 0.9,
    })

    for (let ri = 0; ri < rowsMeta.length; ri++) {
      const row = rowsMeta[ri]
      const y0 = ri * FX_ROW_H
      const color = fxColorOf(row.kind, row.tone, dark)
      for (let gi = 0; gi < row.spans.length; gi++) {
        const g = row.spans[gi]
        if (g.end <= start && !g.instant) continue
        if (g.start >= end) continue
        const isHov = hovered?.rowIdx === ri && hovered.spanIdx === gi
        if (g.instant) {
          const cx = ((g.start - start) / span) * width
          if (cx < -5 || cx > width + 5) continue
          const cy = y0 + FX_ROW_H / 2
          const r = isHov ? 5.5 : 4.5
          spansGfx
            .poly([cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy])
            .fill({ color, alpha: isHov ? 1 : row.isLit ? 0.92 : 0.78 })
        } else {
          const x0 = clamp(((g.start - start) / span) * width, 0, width)
          const x1 = clamp(((g.end - start) / span) * width, 0, width)
          const w = Math.max(2, x1 - x0)
          spansGfx
            .roundRect(x0, y0 + 7, w, 8, 3)
            .fill({ color, alpha: isHov ? 1 : row.isLit ? 0.85 : 0.45 })
        }
      }
    }

    if (f >= start && f <= end) {
      const nx = ((f - start) / span) * width
      needleGfx
        .moveTo(nx, 0)
        .lineTo(nx, height)
        .stroke({ width: 1.5, color: dark ? 0xeeb661 : 0xd18a24, alpha: 0.88 })
    }

    app.renderer.render(app.stage)
  }

  useEffect(() => {
    drawRef.current()
  })

  function hitTestFx(localX: number, localY: number): Extract<HoverTarget, { kind: 'fx' }> | null {
    if (width <= 0 || !rowsMeta.length) return null
    const ri = clamp(Math.floor(localY / FX_ROW_H), 0, rowsMeta.length - 1)
    const row = rowsMeta[ri]
    // Prioritize instant diamonds first so small diamonds on top of bars are easy to pick
    for (let gi = 0; gi < row.spans.length; gi++) {
      const g = row.spans[gi]
      if (!g.instant) continue
      const cx = ((g.start - start) / span) * width
      if (Math.abs(localX - cx) <= 7) {
        return {
          kind: 'fx',
          jumpFrame: g.start,
          rowKey: row.rowKey,
          rowIdx: ri,
          spanIdx: gi,
          tip: `${row.title} · ${clock(g.start)}`,
        }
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
        const target = hitTestFx(x, y)
        setHovered(target)
        if (target) {
          setTooltip({ x: clamp(x, 12, Math.max(12, width - 12)), y: Math.max(8, y - 6), text: target.tip })
        } else {
          setTooltip(null)
        }
        if (hoverFollow && e.pointerType !== 'touch') {
          const ri = clamp(Math.floor(y / FX_ROW_H), 0, Math.max(0, rowsMeta.length - 1))
          const frame = clamp(Math.floor(start + (x / width) * span), 0, Math.max(0, total - 1))
          onInspectFrame(frame, rowsMeta[ri]?.rowKey ?? null)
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
        }
      }}
    >
      {tooltip && !dragging && (
        <div
          style={{
            left: tooltip.x + 'px',
            top: tooltip.y + 'px',
            transform: 'translate(-50%, -100%)',
          }}
          className="pointer-events-none absolute z-20 max-w-xs rounded-md bg-[#1b2e40]/92 px-2 py-1 text-[11.5px] font-medium whitespace-nowrap text-white shadow-md"
        >
          {tooltip.text}
        </div>
      )}
    </div>
  )
}
