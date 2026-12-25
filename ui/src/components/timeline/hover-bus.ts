export interface HoverBus {
  getFrame: () => number | null
  emit: (frame: number | null) => void
  subscribe: (fn: (frame: number | null) => void) => () => void
}

export function createHoverBus(): HoverBus {
  let frame: number | null = null
  const listeners = new Set<(f: number | null) => void>()
  return {
    getFrame: () => frame,
    emit(next) {
      if (next === frame) return
      frame = next
      for (const fn of listeners) fn(next)
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
  }
}
