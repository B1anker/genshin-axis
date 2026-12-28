import { useLayoutEffect, useRef, useState } from 'react'

/**
 * Runs a number up (or down) to each new value. The first value shows at once unless it is given a `from`.
 * `null` stands for no number yet: it clears the count, and the next value climbs from zero.
 * With reduced motion every value shows at once.
 */
export function useCountUp(value: number | null, ms = 900, from = value ?? 0) {
  const [shown, setShown] = useState(value ?? 0)
  const current = useRef(from)
  // Before the first paint, so the final value does not show ahead of the count.
  useLayoutEffect(() => {
    const start = current.current
    if (value == null || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      current.current = value ?? 0
      setShown(current.current)
      return
    }
    if (start === value) return
    setShown(start)
    const began = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const k = Math.min(1, Math.max(0, (now - began) / ms))
      current.current = k === 1 ? value : start + (value - start) * (1 - (1 - k) ** 4)
      setShown(current.current)
      if (k < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [value, ms])
  return shown
}
