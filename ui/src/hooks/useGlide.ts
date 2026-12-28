import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

/** The container's children slide to their new places when they are reordered, instead of jumping there. */
export function useGlide(ref: RefObject<HTMLElement | null>, order: string) {
  const places = useRef(new WeakMap<Element, [number, number]>())
  const last = useRef(order)
  // Offsets ignore scrolling and any slide still under way.
  const record = () => {
    for (const el of ref.current?.children ?? []) {
      if (el instanceof HTMLElement) places.current.set(el, [el.offsetLeft, el.offsetTop])
    }
  }
  useLayoutEffect(() => {
    const moved = last.current !== order && !matchMedia('(prefers-reduced-motion: reduce)').matches
    last.current = order
    for (const el of moved ? (ref.current?.children ?? []) : []) {
      const place = places.current.get(el)
      if (!place || !(el instanceof HTMLElement)) continue
      const [x, y] = [place[0] - el.offsetLeft, place[1] - el.offsetTop]
      if (!x && !y) continue
      // Moving a node in the page restarts its CSS animations; this mark lets the styles skip its entrance.
      el.dataset.glided = ''
      // Adding to a slide that has not finished keeps the path smooth.
      el.animate([{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], {
        duration: 560,
        easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)',
        composite: 'add',
      })
    }
    record()
  })
  useEffect(() => {
    if (!ref.current) return
    const seen = new ResizeObserver(record)
    seen.observe(ref.current)
    return () => seen.disconnect()
  }, [])
}
