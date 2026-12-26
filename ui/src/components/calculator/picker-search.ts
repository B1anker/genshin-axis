import { aliases } from '@shared/team/roster.ts'

/** 0 for the whole name, 1 for its start, 2 for a part of it, -1 for no match. `query` is lower case without spaces. */
export function matchRank(char: { id: string; name: string }, query: string) {
  if (!query) return 0
  const names = [char.id, char.name.replaceAll(' ', '').toLowerCase(), ...(aliases[char.id]?.split(' ') ?? [])]
  if (names.includes(query)) return 0
  if (names.some((name) => name.startsWith(query))) return 1
  return names.some((name) => name.includes(query)) ? 2 : -1
}

/**
 * Where an arrow key moves the focus in a grid filled row by row, skipping
 * characters that cannot be picked. Returns -1 when moving up out of the grid,
 * and null for keys that do not move.
 */
export function gridStep(key: string, from: number, columns: number, enabled: boolean[]): number | null {
  const seek = (start: number, step: number) => {
    for (let i = start; i >= 0 && i < enabled.length; i += step) if (enabled[i]) return i
    return -1
  }
  const orStay = (i: number) => (i < 0 ? from : i)
  switch (key) {
    case 'ArrowLeft':
      return orStay(seek(from - 1, -1))
    case 'ArrowRight':
      return orStay(seek(from + 1, 1))
    case 'ArrowUp':
      return seek(from - columns, -columns)
    case 'ArrowDown': {
      const below = seek(from + columns, columns)
      if (below >= 0) return below
      // The last row may be too short to have a character right below.
      const last = seek(enabled.length - 1, -1)
      return Math.floor(last / columns) > Math.floor(from / columns) ? last : from
    }
    case 'Home':
      return orStay(seek(0, 1))
    case 'End':
      return orStay(seek(enabled.length - 1, -1))
    default:
      return null
  }
}
