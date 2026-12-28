import { useEffect, useRef, useState } from 'react'

/**
 * Runs a number up (or down) to each new value. The first value shows at once, as does every value with reduced motion.
 * `null` stands for no number yet: it clears the count, and the next value climbs from zero.
 */
export function useCountUp(value: number | null, ms = 900) {
  const [shown, setShown] = useState(value ?? 0)
  const current = useRef(value ?? 0)
  useEffect(() => {
    if (value == null) {
      current.current = 0
      setShown(0)
      return
    }
    const from = current.current
    if (from === value) return
    const span = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : ms
    const start = performance.now()
    let frame = requestAnimationFrame(function step(now) {
      const k = Math.min(1, Math.max(0, (now - start) / span))
      current.current = k === 1 ? value : from + (value - from) * (1 - (1 - k) ** 4)
      setShown(current.current)
      if (k < 1) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [value, ms])
  return shown
}
