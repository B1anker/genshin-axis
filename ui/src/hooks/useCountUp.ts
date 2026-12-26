import { useEffect, useRef, useState } from 'react'

/** Runs a number up (or down) to each new value. The first value shows at once, as does every value with reduced motion. */
export function useCountUp(value: number, ms = 900) {
  const [shown, setShown] = useState(value)
  const current = useRef(value)
  useEffect(() => {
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
