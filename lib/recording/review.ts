// Corrections a person makes to what read:log read from a recording. The review
// page writes them to review.json, and read:log applies them before its replay.
// log.json always keeps the original readings, so an edit names the reading it is
// about, and one that no longer exists is reported instead of hitting another row.

export interface ReadHit {
  time: number | null
  name: string | null
  id: string | null
  damage: number | null
  element: string | null
  others?: number[]
  first: { frame: number; pts: number; row: number } | null
  last?: { frame: number; pts: number; row: number } | null
  flags: string[]
}
export interface ReadCast {
  action: 'E' | 'Q'
  slot: number
  name: string | null
  id: string | null
  frame: number | null
  pts: number
  icon: number | null
  cooldown: number | null
  status: string
  reason: string
}
export interface Shown {
  name: string
  total: number
  sum: number
  hits: number
}
export interface Hidden {
  name: string
  from: number
  to: number
  damage: number
}
export interface Totals {
  shown: Shown[]
  hidden: Hidden[]
  fixes: { time: number; name: string; from: number; to: number }[]
}
export interface Log {
  run: number
  start: number | null
  hits: ReadHit[]
  totals?: Totals
  field?: {
    party: (string | null)[]
    stretches: { slot: number; name: string | null; id: string | null; pts: number; end: number }[]
    casts: ReadCast[]
  } | null
}

export interface HitKey {
  time: number | null
  name: string | null
  damage: number | null
  nth: number // among readings that are equal in all three, from 0
}
export interface HitValue {
  time: number
  name: string
  id: string | null
  damage: number
  element: string
}
export interface CastKey {
  frame: number
  slot: number
  action: 'E' | 'Q'
}
export type Edit =
  | { kind: 'hit'; key: HitKey; to: HitValue | null } // null: there was no such hit
  | { kind: 'new-hit'; to: HitValue }
  | { kind: 'cast'; key: CastKey; to: { time: number } | null } // null: nothing was cast
  | { kind: 'new-cast'; to: { time: number; slot: number; action: 'E' | 'Q' } }
  | { kind: 'skip'; key: { name: string; from: number } } // hidden damage nobody can see
export interface Review {
  version: 1
  run: number
  edits: Edit[]
}

export function hitKeys(hits: ReadHit[]): HitKey[] {
  const seen = new Map<string, number>()
  return hits.map(({ time, name, damage }) => {
    const text = [time, name, damage].join('|')
    const nth = seen.get(text) ?? 0
    seen.set(text, nth + 1)
    return { time, name, damage, nth }
  })
}
export const castKey = ({ frame, slot, action }: CastKey): CastKey => ({ frame, slot, action })
const text = (key: HitKey | CastKey) =>
  JSON.stringify('nth' in key ? [key.time, key.name, key.damage, key.nth] : [key.frame, key.slot, key.action])

/** The edit about one reading. */
export const hitEdit = (edits: Edit[], key: HitKey) =>
  edits.find((e): e is Extract<Edit, { kind: 'hit' }> => e.kind === 'hit' && text(e.key) === text(key))
export const castEdit = (edits: Edit[], key: CastKey) =>
  edits.find((e): e is Extract<Edit, { kind: 'cast' }> => e.kind === 'cast' && text(e.key) === text(key))
export const skipEdit = (edits: Edit[], { name, from }: { name: string; from: number }) =>
  edits.find((e) => e.kind === 'skip' && e.key.name === name && e.key.from === from)

/** The readings with the edits applied. `missed` holds edits about readings that are gone. */
export function applyReview<H extends ReadHit, C extends ReadCast>(
  { hits, start, field }: { hits: H[]; start: number | null; field?: { party?: any[]; stretches?: any[]; casts: C[] } },
  edits: Edit[],
) {
  const missed: Edit[] = []
  const keys = new Map(hitKeys(hits).map((k, i) => [text(k), i]))
  const kept: (H | null)[] = [...hits]
  // Edited times and new hits go where the clock puts them. The rest keep their order.
  const moved: H[] = []
  for (const e of edits) {
    if (e.kind === 'new-hit') {
      moved.push({
        units: 0,
        reads: 0,
        share: 1,
        timeShare: 1,
        others: [],
        first: null,
        last: null,
        flags: [],
        ...e.to,
      } as unknown as H)
    } else if (e.kind === 'hit') {
      const i = keys.get(text(e.key))
      if (i === undefined) missed.push(e)
      else if (!e.to) kept[i] = null
      else {
        const hit = { ...hits[i], ...e.to, flags: [] }
        if (hit.time === hits[i].time) kept[i] = hit
        else {
          kept[i] = null
          moved.push(hit)
        }
      }
    }
  }
  const log = kept.filter((h) => h !== null)
  for (const hit of moved.sort((a, b) => a.time - b.time))
    log.splice(log.findLastIndex((h) => h.time !== null && h.time <= hit.time) + 1, 0, hit)

  let casts: C[] = field?.casts ?? []
  const byKey = new Map(casts.map((c, i) => [text(castKey(c)), i]))
  const list: (C | null)[] = [...casts]
  const member = (slot: number) => {
    const known = [...(field?.stretches ?? []), ...casts].find((s) => s.slot === slot)
    return { slot, name: field?.party?.[slot - 1] ?? known?.name ?? null, id: known?.id ?? null }
  }
  for (const e of edits) {
    if (e.kind === 'cast') {
      const i = byKey.get(text(e.key))
      if (i === undefined) missed.push(e)
      else if (!e.to) list[i] = null
      else {
        const same = Math.abs(casts[i].pts - start - e.to.time) < 0.005
        list[i] = {
          ...casts[i],
          ...(same ? {} : { pts: start + e.to.time, frame: null }),
          status: 'observed',
          reason: 'manual',
        }
      }
    } else if (e.kind === 'new-cast')
      list.push({
        ...member(e.to.slot),
        action: e.to.action,
        icon: null,
        cooldown: null,
        frame: null,
        pts: start + e.to.time,
        status: 'observed',
        reason: 'manual',
      } as unknown as C)
  }
  casts = list.filter((c) => c !== null).sort((a, b) => a.pts - b.pts)
  return { hits: log, casts, missed }
}

/** Totals add up exact values and the log cuts each hit to an integer. */
export const agrees = (c: { total: number; sum: number; hits: number }) =>
  c.total >= c.sum && c.total - c.sum < Math.max(1, c.hits)

/** The totals on screen compared with the hits after the edits. */
export function recount<T extends Pick<Totals, 'shown' | 'hidden'>>(totals: T, before: ReadHit[], after: ReadHit[]): T {
  const sum = (hits: ReadHit[], keep: (h: ReadHit) => boolean) => {
    const own = hits.filter((h) => h.time !== null && h.damage !== null && keep(h))
    return { damage: own.reduce((n, h) => n + h.damage, 0), count: own.length }
  }
  const change = (keep: (h: ReadHit) => boolean) => {
    const [a, b] = [sum(before, keep), sum(after, keep)]
    return { damage: b.damage - a.damage, count: b.count - a.count, now: b.count }
  }
  return {
    ...totals,
    shown: totals.shown.map((m) => {
      const c = change((h) => h.name === m.name)
      return { ...m, sum: m.sum + c.damage, hits: m.hits + c.count }
    }),
    hidden: totals.hidden.flatMap((x) => {
      const c = change((h) => h.name === x.name && h.time >= x.from - 0.1 && h.time <= x.to + 0.1)
      const left = x.damage - c.damage
      // Each hit in that time may have lost up to one to rounding.
      return left >= 0 && left <= c.now ? [] : [{ ...x, damage: left }]
    }),
  }
}

export type Doubt =
  | { kind: 'hit'; index: number; time: number; reasons: string[]; from?: number } // from: damage before the totals corrected it
  | { kind: 'cast'; index: number; time: number; reasons: string[] }
  | { kind: 'hidden'; index: number; time: number; reasons: string[] }

/** What read:log could not settle by itself, in the order of the recording. */
export function doubts({ hits, start, totals, field }: Log): Doubt[] {
  const list: Doubt[] = []
  let time = 0
  hits.forEach((h, index) => {
    time = h.time ?? (h.first && start !== null ? h.first.pts - start : time)
    const fix = totals?.fixes.find((f) => f.time === h.time && f.name === h.name && f.to === h.damage)
    if (h.flags.length || fix)
      list.push({ kind: 'hit', index, time, reasons: [...h.flags, ...(fix ? ['fixed'] : [])], from: fix?.from })
  })
  field?.casts.forEach((c, index) => {
    if (c.status === 'unsure') list.push({ kind: 'cast', index, time: c.pts - start, reasons: [c.reason] })
  })
  totals?.hidden.forEach((h, index) => list.push({ kind: 'hidden', index, time: h.to, reasons: ['hidden'] }))
  return list.sort((a, b) => a.time - b.time)
}

/** Whether a person has dealt with it. */
export function settled(doubt: Doubt, log: Log, keys: HitKey[], edits: Edit[], left: Hidden[]) {
  if (doubt.kind === 'hit') return !!hitEdit(edits, keys[doubt.index])
  if (doubt.kind === 'cast') return !!castEdit(edits, log.field.casts[doubt.index])
  const hidden = log.totals.hidden[doubt.index]
  return !!skipEdit(edits, hidden) || !left.some((h) => h.name === hidden.name && h.from === hidden.from)
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isName = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 40 && !/[\t\r\n]/.test(v)
const orNull = (check: (v: unknown) => boolean) => (v: unknown) => v === null || check(v)
const isTime = (v: unknown) => isNumber(v) && v >= 0 && v < 1000
const isDamage = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1e9
const isAction = (v: unknown) => v === 'E' || v === 'Q'
const isSlot = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 4
const elements = ['cryo', 'electro', 'hydro', 'pyro', 'dendro', 'anemo', 'geo', 'physical']

const shape = (checks: Record<string, (v: unknown) => boolean>) => (v: any) =>
  !!v &&
  typeof v === 'object' &&
  Object.keys(v).every((k) => Object.hasOwn(checks, k)) &&
  Object.entries(checks).every(([k, check]) => check(v[k]))
const hitValue = shape({
  time: isTime,
  name: isName,
  id: orNull(isName),
  damage: isDamage,
  element: (v) => elements.includes(v as string),
})
const isKind = () => true
const editShapes: Record<Edit['kind'], (v: any) => boolean> = {
  hit: shape({
    kind: isKind,
    key: shape({ time: orNull(isNumber), name: orNull(isName), damage: orNull(isNumber), nth: isDamage }),
    to: orNull(hitValue),
  }),
  'new-hit': shape({ kind: isKind, to: hitValue }),
  cast: shape({
    kind: isKind,
    key: shape({ frame: isDamage, slot: isSlot, action: isAction }),
    to: orNull(shape({ time: isTime })),
  }),
  'new-cast': shape({ kind: isKind, to: shape({ time: isTime, slot: isSlot, action: isAction }) }),
  skip: shape({ kind: isKind, key: shape({ name: isName, from: isNumber }) }),
}

/** A review from a file or a request, or null if it is not one. */
export function parseReview(value: any): Review | null {
  if (value?.version !== 1 || !Number.isInteger(value.run) || value.run < 1 || !Array.isArray(value.edits)) return null
  const edits: Edit[] = value.edits
  if (edits.length > 5000) return null
  if (!edits.every((e) => Object.hasOwn(editShapes, e?.kind) && editShapes[e.kind](e))) return null
  return { version: 1, run: value.run, edits }
}
