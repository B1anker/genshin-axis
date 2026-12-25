import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clamp } from './format'
import { classifyWheelGesture, panViewport, zoomViewport } from './viewport'

export function useTimelineWheel(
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

/** Where each character's lane starts and ends, so the canvas lines up with the labels. */
export function useLaneMetrics(memberCount: number, hasSharedHits: boolean) {
  const lanesRef = useRef<HTMLDivElement | null>(null)
  const memberRowRefs = useRef<(HTMLDivElement | null)[]>([])
  const sharedRowRef = useRef<HTMLDivElement | null>(null)
  const [metrics, setMetrics] = useState<{
    laneH: number
    trackW: number
    labelW: number
    rowBottoms: number[]
    totalH: number
  }>({ laneH: 64, labelW: 220, trackW: 760, rowBottoms: [], totalH: 0 })

  useLayoutEffect(() => {
    const container = lanesRef.current
    if (!container) return
    const measure = () => {
      const firstMemberRect = memberRowRefs.current[0]?.getBoundingClientRect()
      if (!firstMemberRect || !container.clientWidth) return
      const top0 = firstMemberRect.top
      const laneH = firstMemberRect.height || 64
      const labelW = firstMemberRect.width || 220
      const trackW = Math.max(200, container.clientWidth - labelW)
      const rowBottoms = [
        0,
        ...Array.from({ length: memberCount }, (_, i) => {
          const el = memberRowRefs.current[i]
          return el ? el.getBoundingClientRect().bottom - top0 : (i + 1) * laneH
        }),
      ]
      const sharedRect = hasSharedHits ? sharedRowRef.current?.getBoundingClientRect() : null
      const totalH = sharedRect ? sharedRect.bottom - top0 : (rowBottoms.at(-1) ?? memberCount * laneH)
      setMetrics((prev) => {
        const sameBottoms =
          prev.rowBottoms.length === rowBottoms.length &&
          prev.rowBottoms.every((v, i) => Math.abs(v - rowBottoms[i]) < 0.01)
        if (
          Math.abs(prev.laneH - laneH) < 0.01 &&
          prev.labelW === labelW &&
          Math.abs(prev.trackW - trackW) < 0.01 &&
          Math.abs(prev.totalH - totalH) < 0.01 &&
          sameBottoms
        ) {
          return prev
        }
        return { laneH, labelW, trackW, rowBottoms, totalH }
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(container)
    return () => ro.disconnect()
  }, [memberCount, hasSharedHits])

  return { lanesRef, memberRowRefs, sharedRowRef, metrics }
}
