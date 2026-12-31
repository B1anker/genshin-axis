import { gameText, type Locale } from './i18n'
import { pickerGroup } from './party-picker'

const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, '')

export function matchesRosterQuery(char: { id: string; name: string }, query: string, locale: Locale) {
  const q = normalize(query)
  return !q || [char.name, char.id, gameText(char.name, locale)].some((name) => normalize(name).includes(q))
}

/** A different Traveler replaces the current Traveler, but is not itself marked as already on the team. */
export function rosterTarget(team: readonly { id: string }[], id: string) {
  const group = pickerGroup(id)
  const slot = team.findIndex((member) => pickerGroup(member.id) === group)
  return slot < 0 ? null : { slot, current: team[slot].id === id }
}
