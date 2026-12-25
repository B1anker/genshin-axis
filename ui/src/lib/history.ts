const limit = 20

export interface History<T> {
  present: T
  past: T[]
  future: T[]
}

const keep = <T>(list: T[], item: T) => [...list.slice(1 - limit), item]

export const startHistory = <T>(present: T): History<T> => ({ present, past: [], future: [] })

export const commit = <T>({ present, past }: History<T>, next: T): History<T> => ({
  present: next,
  past: keep(past, present),
  future: [],
})

export function undo<T>(history: History<T>): History<T> {
  const { present, past, future } = history
  if (!past.length) return history
  return { present: past.at(-1), past: past.slice(0, -1), future: keep(future, present) }
}

export function redo<T>(history: History<T>): History<T> {
  const { present, past, future } = history
  if (!future.length) return history
  return { present: future.at(-1), past: keep(past, present), future: future.slice(0, -1) }
}
