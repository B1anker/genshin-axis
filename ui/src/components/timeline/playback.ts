import { useEffect, useRef, useState } from 'react'
import { clamp } from './format'
import type { stackHitRow } from './hits'
import type { HoverBus } from './hover-bus'

export const SPEEDS = [0.5, 1, 2, 4]

/** Between two refreshes of the panels. The playhead itself moves on every screen refresh. */
const PANEL_MS = 80

/** The longest step after a stall, so that playback never jumps over a part of the fight. */
const MAX_STEP_MS = 100

export interface PlaybackView {
  start: number
  span: number
  total: number
}

/** Starts from the beginning on an untouched timeline or at the end; otherwise continues from the user's position. */
export function playbackStartFrame(frame: number, limit: number, explored: boolean): number {
  return !explored || frame >= limit ? 0 : frame
}

/** Turns the page as the playhead leaves the window on the right. A window panned elsewhere stays where it is. */
export function turnPage(from: number, to: number, { start, span, total }: PlaybackView) {
  const end = start + span
  if (from < start || from >= end || to < end) return null
  return clamp(Math.round(to - span * 0.04), 0, Math.max(0, total - span))
}

/** Damage dealt up to each frame that has hits, for `atFrame`. Shared reactions only count for the team. */
export function runningDamage(hitFrames: { frame: number; data: any[] }[], members: number) {
  let total = 0
  const byMember = Array<number>(members).fill(0)
  return hitFrames.map(({ frame, data }) => {
    for (const hit of data) {
      total += hit.damage
      if (!hit.shared && hit.index < members) byMember[hit.index] += hit.damage
    }
    return { frame, data: { total, byMember: [...byMember] } }
  })
}

export interface Flash {
  frame: number
  x: number
  y: number
  /** Height of the marker it bursts from. */
  size: number
  hit: any
  /** 0 to 1, the root of the share of the fight's biggest hit. */
  weight: number
  /** Whether its damage floats up. Only the biggest hit of each neighbourhood gets one. */
  labelled: boolean
}

/** One flash per hit that the chart draws. A crowded marker only keeps its three biggest hits, so smaller ones stay dark. */
export function hitFlashes(items: ReturnType<typeof stackHitRow>, peak: number, labelGap: number): Flash[] {
  const flashes = items.flatMap((item) => {
    const flash = (frame: number, x: number, hit: any) => ({
      frame,
      x,
      y: item.y + item.h / 2,
      size: item.h,
      hit,
      weight: Math.sqrt(Math.min(1, hit.damage / Math.max(1, peak))),
      labelled: false,
    })
    return [
      flash(item.frame, item.cx, item.hit),
      ...item.behind.map((point, i) => flash(point.frame, item.cards[i]?.cx ?? item.cx, point.hit)),
    ]
  })
  const placed: Flash[] = []
  for (const flash of flashes.toSorted((a, b) => b.weight - a.weight)) {
    if (flash.weight < 0.22) break
    if (placed.some((p) => Math.abs(p.x - flash.x) < labelGap && Math.abs(p.y - flash.y) < labelGap / 2)) continue
    flash.labelled = true
    placed.push(flash)
  }
  return flashes.sort((a, b) => a.frame - b.frame)
}

/** Plays the fight. `bus` carries the exact position on every screen refresh, `onFrame` a coarser one for the panels. */
export function usePlayback({
  bus,
  view,
  onFrame,
  onTurnPage,
  onEnd,
  isHidden,
}: {
  bus: HoverBus
  view: PlaybackView
  onFrame: (frame: number) => void
  onTurnPage: (start: number) => void
  /** Playback stopped by itself, on this frame. */
  onEnd: (frame: number) => void
  isHidden: () => boolean
}) {
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const position = useRef(0)
  const latest = useRef({ view, onFrame, onTurnPage, onEnd, isHidden })
  latest.current = { view, onFrame, onTurnPage, onEnd, isHidden }

  useEffect(() => {
    if (!playing) return
    let last: number | null = null
    let painted = 0
    let raf = requestAnimationFrame(function step(now) {
      const { view, onFrame, onTurnPage, onEnd, isHidden } = latest.current
      const limit = Math.max(0, view.total - 1)
      const from = position.current
      const ms = last == null ? 0 : Math.min(MAX_STEP_MS, now - last)
      last = now
      const to = (position.current = Math.min(limit, from + (ms / 1000) * 60 * speed))
      const page = turnPage(from, to, view)
      if (page != null) onTurnPage(page)
      bus.emit(to)
      const refresh = now - painted >= PANEL_MS
      if (to >= limit || (refresh && isHidden())) {
        onEnd(Math.floor(to))
        setPlaying(false)
        return
      }
      if (refresh) {
        painted = now
        onFrame(Math.floor(to))
      }
      raf = requestAnimationFrame(step)
    })
    return () => {
      cancelAnimationFrame(raf)
      bus.emit(null)
    }
  }, [playing, speed, bus])

  return {
    playing,
    speed,
    setSpeed,
    play(frame: number) {
      position.current = frame
      setPlaying(true)
    },
    /** Stops and returns the frame it stopped on. */
    stop() {
      setPlaying(false)
      return Math.floor(position.current)
    },
  }
}
