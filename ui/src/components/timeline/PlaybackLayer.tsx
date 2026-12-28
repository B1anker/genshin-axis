import { useEffect, useRef } from 'react'
import { uiScale } from '@/lib/ui-scale'
import { fmt } from '@shared/format.ts'
import { clamp } from './format'
import { useDarkClass } from './hooks'
import type { HoverBus } from './hover-bus'
import { hexColor, paletteOf } from './palette'
import type { Flash } from './playback'

interface Window {
  start: number
  span: number
}

/** Calls `draw` with each position of the playhead, and with null once playback stops. */
function usePlayhead(playhead: HoverBus | null, draw: (frame: number | null) => void) {
  const latest = useRef(draw)
  latest.current = draw
  // A new window or size moves everything, so each render draws the current position again.
  useEffect(() => {
    latest.current(playhead?.getFrame() ?? null)
  })
  useEffect(() => playhead?.subscribe((frame) => latest.current(frame)), [playhead])
}

/** The moving pointer. What is still to come stays muted behind it. */
export function PlayheadLine({ playhead, start, span }: Window & { playhead: HoverBus | null }) {
  const ref = useRef<HTMLDivElement | null>(null)
  usePlayhead(playhead, (frame) => {
    const el = ref.current
    if (!el) return
    el.hidden = frame == null || frame >= start + span
    if (!el.hidden) el.style.left = `${Math.max(0, ((frame - start) / span) * 100)}%`
    el.classList.toggle('is-ahead', frame != null && frame < start)
  })
  return <div ref={ref} hidden aria-hidden="true" className="tl-playhead" />
}

const FLASH_SECONDS = 0.7
const LABEL_SECONDS = 1.15

/** Fixed per hit, so a flash looks the same at every frame it is drawn. */
const jitter = (seed: number) => {
  const x = Math.sin(seed * 127.1) * 43758.5453
  return x - Math.floor(x)
}

function drawFlash(g: CanvasRenderingContext2D, flash: Flash, age: number, k: number, dark: boolean, element: string) {
  const { x, y, size, weight, hit } = flash
  const { bar, tone } = paletteOf(element, dark)
  const color = hexColor(bar)
  const fade = 1 - age
  const out = 1 - fade ** 3

  const glow = size * 0.6 + (14 + 34 * weight) * k
  const light = g.createRadialGradient(x, y, 0, x, y, glow)
  light.addColorStop(0, '#fff')
  light.addColorStop(0.25, color)
  light.addColorStop(1, `${color}00`)
  g.globalAlpha = fade ** 2 * (0.4 + 0.5 * weight)
  g.fillStyle = light
  g.fillRect(x - glow, y - glow, glow * 2, glow * 2)

  g.globalAlpha = fade * (0.55 + 0.45 * weight)
  g.strokeStyle = hexColor(dark ? bar : tone)
  g.lineWidth = Math.max(0.5, fade * (1.4 + 2.2 * weight) * k)
  g.beginPath()
  g.arc(x, y, size * 0.4 + out * (9 + 38 * weight) * k, 0, Math.PI * 2)
  g.stroke()

  const rays = 3 + Math.round(9 * weight) + (hit.crit ? 3 : 0)
  g.strokeStyle = color
  g.lineCap = 'round'
  g.lineWidth = (1 + 1.6 * weight) * fade * k
  g.beginPath()
  for (let i = 0; i < rays; i++) {
    const seed = flash.frame * 7 + x + i * 13
    const angle = ((i + jitter(seed)) / rays) * Math.PI * 2
    const reach = size * 0.4 + out * (12 + 48 * weight * (0.5 + jitter(seed + 1))) * k
    const tail = Math.max(0, reach - (4 + 12 * weight) * fade * k)
    g.moveTo(x + Math.cos(angle) * tail, y + Math.sin(angle) * tail)
    g.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach)
  }
  g.stroke()
}

/** Everything that happens on the character lanes during playback: the turn filling up, hits and their damage. */
export function PlaybackLayer({
  playhead,
  start,
  span,
  width,
  height,
  speed,
  flashes,
  turn,
  chars,
}: Window & {
  playhead: HoverBus | null
  width: number
  height: number
  speed: number
  flashes: Flash[]
  /** The bar of whoever is on the field. */
  turn: { start: number; end: number; element: string; y: number; h: number } | null
  chars: any[]
}) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const dark = useDarkClass()
  usePlayhead(playhead, (frame) => {
    const canvas = ref.current
    if (!canvas) return
    canvas.hidden = frame == null
    const g = frame == null || width <= 0 ? null : canvas.getContext('2d')
    if (!g) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const w = Math.round(width * dpr)
    const h = Math.round(height * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.globalAlpha = 1
    g.clearRect(0, 0, width, height)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const k = uiScale()
    const at = (f: number) => ((f - start) / span) * width

    if (turn && frame >= turn.start && frame < turn.end) {
      const { bar } = paletteOf(turn.element, dark)
      const from = Math.max(0, at(turn.start))
      const to = clamp(at(frame), 0, width)
      if (to > from) {
        const fill = g.createLinearGradient(Math.max(from, to - 120 * k), 0, to, 0)
        fill.addColorStop(0, `${hexColor(bar)}55`)
        fill.addColorStop(1, `${hexColor(bar)}d9`)
        g.fillStyle = fill
        g.beginPath()
        g.roundRect(from, turn.y, to - from, turn.h, Math.min(6 * k, (to - from) / 2))
        g.fill()
      }
    }

    const age = (flash: Flash) => (frame - flash.frame) / 60 / speed
    const recent = flashes.filter((flash) => age(flash) >= 0 && age(flash) < LABEL_SECONDS)
    const elementOf = (hit: any) => hit.element || chars[hit.index]?.element
    for (const flash of recent) {
      const a = age(flash) / FLASH_SECONDS
      if (a < 1) drawFlash(g, flash, a, k, dark, elementOf(flash.hit))
    }

    // Numbers go on top of every flash.
    const family = getComputedStyle(canvas).fontFamily
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    for (const flash of recent) {
      if (!flash.labelled) continue
      const a = age(flash) / LABEL_SECONDS
      const pop = a < 0.12 ? 0.6 + (a / 0.12) * 0.6 : 1.2 - Math.min(0.2, (a - 0.12) * 1.6)
      const text = fmt(flash.hit.damage) + (flash.hit.crit ? '!' : '')
      g.font = `800 ${(13 + 13 * flash.weight) * pop * k}px ${family}`
      const half = g.measureText(text).width / 2 + 3 * k
      const x = clamp(flash.x, half, Math.max(half, width - half))
      const y = Math.max(12 * k, flash.y - flash.size * 0.6 - (10 + 24 * (1 - (1 - a) ** 3)) * k)
      g.globalAlpha = Math.min(1, (1 - a) * 2.5)
      g.lineWidth = 4 * k
      g.strokeStyle = dark ? '#101a2b' : '#fff'
      g.strokeText(text, x, y)
      g.fillStyle = hexColor(paletteOf(elementOf(flash.hit), dark).tone)
      g.fillText(text, x, y)
    }
    g.globalAlpha = 1
  })
  return <canvas ref={ref} hidden aria-hidden="true" className="tl-playback" />
}
