import React, { useEffect, useRef, useState } from 'react'
import { useT } from '@/lib/i18n'
import { uiScale } from '@/lib/ui-scale'
import { clamp } from './format'
import { useDarkClass, useTimelineWheel } from './hooks'
import type { HoverBus } from './hover-bus'
import { SANS_FONT } from './palette'
import { panViewport, tickStepSeconds } from './viewport'
import '@/lib/locales/analysis'

export const FX_RULER_H = 46

export function PixiEffectsRuler({
  total,
  start,
  span,
  f,
  hoverBus = null,
  playhead = null,
  onViewportChange,
  onInspectFrame,
  onCenterFrame,
}: {
  total: number
  start: number
  span: number
  f: number
  hoverBus?: HoverBus | null
  /** Set during playback. It then moves the pointer instead of `f`. */
  playhead?: HoverBus | null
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

  function draw(f: number) {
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
  }
  const drawRef = useRef(draw)
  drawRef.current = draw
  useEffect(() => {
    drawRef.current(playhead?.getFrame() ?? f)
  }, [width, start, end, span, f, dark, playhead])
  useEffect(
    () =>
      playhead?.subscribe((frame) => {
        if (frame != null) drawRef.current(frame)
      }),
    [playhead],
  )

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
