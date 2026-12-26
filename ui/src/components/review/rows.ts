import type { ReviewLog } from '@/hooks/useReview'
import {
  castEdit,
  doubts,
  hitEdit,
  hitKeys,
  settled,
  skipEdit,
  type Edit,
  type Hidden,
  type HitValue,
  type Log,
} from '@lib/recording/review.ts'

export type Pick =
  | { kind: 'hit'; index: number }
  | { kind: 'cast'; index: number }
  | { kind: 'hidden'; index: number }
  | { kind: 'added'; edit: Extract<Edit, { kind: 'new-hit' | 'new-cast' }> }
  | { kind: 'draft'; action: 'hit' | 'cast'; time: number }
export type Mark = 'kept' | 'changed' | 'removed' | 'added' | 'skipped'
export interface Row {
  id: string
  pick: Pick
  time: number
  name: string | null
  value: string
  reasons: string[]
  mark: Mark | null
  done: boolean
}
export type Tab = 'doubts' | 'hits' | 'casts'

export const elements = ['cryo', 'electro', 'hydro', 'pyro', 'dendro', 'anemo', 'geo', 'physical']
export const reactionName = '剧变反应'

/** Who can deal damage here, with the element they mostly use. */
export function members({ hits, field }: Log) {
  const names = [...(field?.party ?? []), ...hits.map((h) => h.name)].filter((n) => n)
  return [...new Set(names)].map((name) => {
    const own = hits.filter((h) => h.name === name)
    const slot = (field?.party ?? []).indexOf(name) + 1
    const count = new Map<string, number>()
    for (const h of own) if (h.element) count.set(h.element, (count.get(h.element) ?? 0) + 1)
    return {
      name,
      id: own.find((h) => h.id)?.id ?? field?.stretches.find((s) => s.slot === slot)?.id ?? null,
      element: [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '',
    }
  })
}

const number = (n: number | null) => n?.toLocaleString('en-US') ?? '?'

/** The lines of each tab. */
export function buildRows(log: Log, edits: Edit[], left: Hidden[]): Record<Tab, Row[]> {
  const keys = hitKeys(log.hits)
  const list = doubts(log)
  const { start } = log
  let seen = 0
  const hits = log.hits.map((h, index): Row => {
    const doubt = list.find((d) => d.kind === 'hit' && d.index === index)
    const edit = hitEdit(edits, keys[index])
    const to = edit?.to ?? h
    seen = h.time ?? doubt?.time ?? seen
    const same = edit?.to && (['time', 'name', 'damage', 'element'] as const).every((k) => edit.to[k] === h[k])
    return {
      id: 'hit' + index,
      pick: { kind: 'hit', index },
      time: to.time ?? seen,
      name: to.name,
      value: number(to.damage),
      reasons: doubt?.reasons ?? [],
      mark: edit ? (!edit.to ? 'removed' : same ? 'kept' : 'changed') : null,
      done: !!edit,
    }
  })
  const casts = (log.field?.casts ?? []).map((c, index): Row => {
    const doubt = list.find((d) => d.kind === 'cast' && d.index === index)
    const edit = castEdit(edits, c)
    const time = c.pts - start
    return {
      id: 'cast' + index,
      pick: { kind: 'cast', index },
      time: edit?.to?.time ?? time,
      name: c.name,
      value: c.action,
      reasons: doubt?.reasons ?? [],
      mark: edit ? (!edit.to ? 'removed' : Math.abs(edit.to.time - time) < 0.005 ? 'kept' : 'changed') : null,
      done: !!edit,
    }
  })
  const added = edits.flatMap((edit, i): Row[] => {
    if (edit.kind !== 'new-hit' && edit.kind !== 'new-cast') return []
    const hit = edit.kind === 'new-hit'
    return [
      {
        id: 'added' + i,
        pick: { kind: 'added', edit },
        time: edit.to.time,
        name: edit.kind === 'new-hit' ? edit.to.name : log.field?.party[edit.to.slot - 1],
        value: hit ? number((edit.to as HitValue).damage) : (edit.to as { action: string }).action,
        reasons: [],
        mark: 'added',
        done: true,
      },
    ]
  })
  const byTime = (rows: Row[]) => rows.sort((a, b) => a.time - b.time)
  return {
    doubts: list.map((d) => {
      if (d.kind === 'hit') return hits[d.index]
      if (d.kind === 'cast') return casts[d.index]
      const hidden = log.totals.hidden[d.index]
      const now = left.find((h) => h.name === hidden.name && h.from === hidden.from)
      return {
        id: 'hidden' + d.index,
        pick: { kind: 'hidden', index: d.index },
        time: d.time,
        name: hidden.name,
        value: now ? '≈ ' + number(now.damage) : '',
        reasons: d.reasons,
        mark: skipEdit(edits, hidden) ? 'skipped' : now ? null : 'changed',
        done: settled(d, log, keys, edits, left),
      }
    }),
    hits: byTime([...hits, ...added.filter((r) => (r.pick as any).edit.kind === 'new-hit')]),
    casts: byTime([...casts, ...added.filter((r) => (r.pick as any).edit.kind === 'new-cast')]),
  }
}

/** Where in the video to look, and which row of the log it is on there. */
export function moments(pick: Pick, log: ReviewLog): { key: 'first' | 'last' | 'around'; pts: number; row?: number }[] {
  const { start } = log
  if (start === null) return []
  if (pick.kind === 'hit') {
    const { first, last, time } = log.hits[pick.index]
    const seen = [
      ...(first ? [{ key: 'first' as const, pts: first.pts, row: first.row }] : []),
      ...(last && last.pts !== first?.pts ? [{ key: 'last' as const, pts: last.pts, row: last.row }] : []),
    ]
    if (seen.length) return seen
    // Never read in full. Its columns repaint at different moments, but once a later
    // hit was read, this one has settled that many rows further down.
    const near = time ?? log.hits.slice(0, pick.index).findLast((h) => h.time !== null)?.time ?? 0
    const later = log.hits.findIndex((h, i) => i > pick.index && h.first && h.first.pts > start + near)
    const row = log.hits[later]?.first.row + later - pick.index
    if (row <= (log.meta?.rows ?? 10) && log.hits[later].first.pts < start + near + 2)
      return [{ key: 'around', pts: log.hits[later].first.pts, row }]
    return [{ key: 'around', pts: start + near + 0.15 }]
  }
  if (pick.kind === 'cast') return [{ key: 'around', pts: log.field.casts[pick.index].pts }]
  if (pick.kind === 'hidden') return [{ key: 'around', pts: start + log.totals.hidden[pick.index].to }]
  return [{ key: 'around', pts: start + (pick.kind === 'added' ? pick.edit.to.time : pick.time) }]
}
