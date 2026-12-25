import { clamp } from './format'

export const MIN_SPAN_FRAMES = 120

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

export function tickStepSeconds(spanFrames: number, widthPx: number) {
  const pxPerSec = Math.max(1, widthPx) / Math.max(0.1, spanFrames / 60)
  const candidates = [0.2, 0.5, 1, 2, 5, 10, 15, 20, 30]
  const major = candidates.find((step) => step * pxPerSec >= 74) ?? 30
  const subdiv = major === 0.2 || major === 2 || major === 20 ? 4 : 5
  return { major, minor: major / subdiv }
}

/** Frames shown at first. */
export const defaultWindow = 20 * 60
