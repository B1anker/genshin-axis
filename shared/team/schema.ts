import * as z from 'zod/mini'
import type { TeamState } from './settings.ts'

// Zod speeds itself up with eval, which the page's security policy blocks.
z.config({ jitless: true })

type Catalog = { characters: { id: string }[]; weapons: { id: string }[] }

const idOf = (items: { id: string }[]) => {
  const ids = new Set(items.map(({ id }) => id))
  return z.string().check(z.refine((id) => ids.has(id)))
}
const list = (length: number) => z.array(z.unknown()).check(z.length(length))

const piece = z.looseObject({ subs: z.array(z.array(z.unknown())) })

const team = (catalog: Catalog) =>
  z
    .array(
      z.looseObject({
        id: idOf(catalog.characters),
        weapon: idOf(catalog.weapons),
        level: z.number(),
        cons: z.number(),
        weaponLevel: z.number(),
        refine: z.number(),
        talents: list(3),
        sets: list(2),
        pieces: z.array(piece).check(z.length(5)),
      }),
    )
    .check(z.length(4))

const settings = {
  duration: z.number(),
  iterations: z.number(),
  delay: z.number(),
  enemy: z.looseObject({
    level: z.number(),
    count: z.number(),
    particles: z.number(),
    res: z.record(z.string(), z.unknown()),
  }),
}

/**
 * Whether data from storage or a file has the shape of a team the page can show.
 * Values out of range pass: the user can see and correct those, and the engine names them.
 */
export const isTeamState = (value: unknown, catalog: Catalog): value is TeamState =>
  z.looseObject({ ...settings, team: team(catalog) }).safeParse(value).success

/** A stored team as it was if it can be read, else as much of it as possible on top of `fallback`. */
export function restoreTeam(value: any, catalog: Catalog, fallback: TeamState): TeamState {
  // Always the stored object itself, since a result is matched to its team by the JSON of both.
  if (isTeamState(value, catalog)) return value
  return team(catalog).safeParse(value?.team).success ? { ...fallback, team: value.team } : fallback
}

const record = z.record(z.string(), z.unknown())
export const isRecord = (value: unknown): value is Record<string, any> => record.safeParse(value).success

/** A baseline without a readable team keeps its numbers, like one stored before teams were kept. */
export function readBaseline(value: unknown, catalog: Catalog) {
  if (!isRecord(value) || !z.number().safeParse(value.dps).success) return null
  if (value.state === undefined || isTeamState(value.state, catalog)) return value
  const { state: _state, ...lean } = value
  return lean
}
