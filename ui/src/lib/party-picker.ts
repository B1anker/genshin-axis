import { build } from '@shared/team/builds.ts'
import type { TeamState } from '@shared/team/settings.ts'

export const isTravelerId = (id: string) => /^(aether|lumine)/.test(id)
export const pickerGroup = (id: string) => (isTravelerId(id) ? 'traveler' : id)

/** An empty slot stays in place when a pick is removed, so replacing #1 never changes #2–4. */
export function fillPartySlot(slots: string[], id: string) {
  const index = slots.indexOf('')
  if (index < 0 || !id || slots.some((slot) => pickerGroup(slot) === pickerGroup(id))) return slots
  return slots.with(index, id)
}

/** A batch selection is one team change. Retained characters keep their build, driver and starting energy. */
export function assembleParty(
  state: TeamState,
  ids: string[],
  db: any,
  roster: Record<string, { build?: any }> = {},
): TeamState | null {
  if (ids.length !== 4 || new Set(ids.map(pickerGroup)).size !== 4) return null
  const team = []
  for (const id of ids) {
    const char = db.characters.find((c) => c.id === id)
    if (!char) return null
    const current = state.team.find((member) => member.id === id)
    const saved = roster[id]?.build
    team.push(current ?? (saved?.id === id ? structuredClone(saved) : build(char, db)))
  }
  return withParty(state, team)
}

/** Both the picker and imports must drop settings for members who left. */
export function withParty(
  state: TeamState,
  team: TeamState['team'],
  options?: { empty?: boolean; duration?: number; enemyLevel?: number },
): TeamState {
  const ids = new Set(team.map((member) => member.id))
  const next = { ...state, team, driver: ids.has(state.driver) ? state.driver : '' }
  if (options?.empty != null) {
    next.empty = options.empty
    next.emptyById = {}
  } else if (state.emptyById) {
    next.emptyById = Object.fromEntries(Object.entries(state.emptyById).filter(([id]) => ids.has(id)))
  }
  if (options?.duration) next.duration = options.duration
  if (options?.enemyLevel) next.enemy = { ...state.enemy, level: options.enemyLevel }
  return next
}
