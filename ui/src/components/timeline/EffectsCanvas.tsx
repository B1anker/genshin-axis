import React, { useEffect, useRef, useState } from 'react'
import { getLocale, translate } from '@/lib/i18n'
import { uiScale } from '@/lib/ui-scale'
import { CrosshairLine, TimelineTooltip, type TooltipState } from './CanvasOverlays'
import { PlayheadLine } from './PlaybackLayer'
import { clamp, clock } from './format'
import { useDarkClass, useTimelineWheel } from './hooks'
import type { HoverBus } from './hover-bus'
import { fxColorOf, hexColor } from './palette'
import { panViewport, tickStepSeconds } from './viewport'
import '@/lib/locales/analysis'

interface EffectHover {
  jumpFrame: number
  rowKey: string
  rowIdx: number
  spanIdx: number
  tip: string
  detail?: string
}

function sameFxHover(a: EffectHover | null, b: EffectHover | null) {
  if (a === b) return true
  if (!a || !b) return false
  return a.rowIdx === b.rowIdx && a.spanIdx === b.spanIdx
}

export const FX_ROW_H = 26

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
  playhead = null,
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
  /** Set during playback, when it draws the pointer. */
  playhead?: HoverBus | null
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
  const [hovered, setHovered] = useState<EffectHover | null>(null)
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
    if (!playhead && f >= start && f <= end) {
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
    playhead,
  ])

  function hitTestFx(localX: number, localY: number): EffectHover | null {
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
      <PlayheadLine playhead={playhead} start={start} span={span} />
      <TimelineTooltip tooltip={dragging ? null : tooltip} />
    </div>
  )
}
