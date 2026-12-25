import { elementNames } from '../labels.ts'
import { presets, startFlags, type TeamState } from './settings.ts'

export const recordingName = '原片 · 六命冰神打桩'

/** Which bundled team this is, by its members. Gear tells apart two presets of the same four. */
export function presetNameOf(state: TeamState, recording: TeamState) {
  if (JSON.stringify(state.team) === JSON.stringify(recording.team)) return recordingName
  const names = Object.keys(presets).filter((k) => presets[k].join() === state.team.map((c) => c.id).join())
  if (names.length < 2) return names[0] ?? ''
  return names[+state.team[0].pieces.slice(2).every((p) => p.main === 'em')]
}

/** Everything but the team that has to match before two DPS values can be compared. */
export function conditionsOf(state: TeamState) {
  const { level, count, particles, immune, res } = state.enemy
  return JSON.stringify([
    level,
    count,
    count > 1 ? (state.enemy.spacing ?? 1.5) : null,
    particles,
    immune,
    Object.keys(elementNames).map((k) => res[k]),
    state.duration,
    startFlags(state),
    state.delay,
    state.particleDelay ?? 100,
    state.polestarMs ?? 4000,
    !!state.deep,
    state.driver,
  ])
}

/** Put a build into a slot and drop the settings that belonged to whoever left. */
export function replaceMember(state: TeamState, slot: number, build: any): TeamState {
  const prev = state.team[slot]
  const next = { ...build }
  const swapped = prev.id !== next.id
  if (!swapped && prev.technique) next.technique = prev.technique
  const result = { ...state, team: state.team.map((item, i) => (i === slot ? next : item)) }
  if (swapped && prev.id === state.driver) result.driver = ''
  if (state.emptyById) {
    result.emptyById = { ...state.emptyById }
    if (swapped) delete result.emptyById[prev.id]
  }
  return result
}

export function moveMember(state: TeamState, from: number, to: number): TeamState {
  const team = [...state.team]
  const [moved] = team.splice(from, 1)
  team.splice(to, 0, moved)
  return { ...state, team }
}
