export const clock = (f: number) => (f / 60).toFixed(2) + 's'

export const pct = (v: number) => (v * 100).toFixed(1) + '%'

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

export const isVisible = (e: { start: number; end: number }, start: number, end: number) =>
  e.start < end && e.end > start
