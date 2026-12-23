// HUD timestamps are integer centiseconds. Simulated time is in frames.
// Compare by cross multiplication so a boundary at exactly 6 frames stays inclusive.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { traceVideo } from '../validate-video.ts'

const root = join(import.meta.dir, '../..')
const fixtures = 'rust/fixtures/regressions/'
export const seed = 730003
export const tolerance = 6
const clips = [
  ['lisaA', 'fit', fixtures + 'lisa-anchor.txt', 0, 30],
  ['A', 'fit', fixtures + 'honor-standing.txt', 0, 30],
  ['old', 'fit', 'examples/validation/recording/team.txt', 0, 74],
  ['lisaB', 'check', fixtures + 'lisa-anchor-b.txt', 0, 30],
  ['B', 'check', fixtures + 'honor-danica.txt', 60, 30],
  ['C', 'check', fixtures + 'honor-odette.txt', 0, 30],
  ['new', 'check', 'examples/validation/field/history.txt', 0, 71],
] as const

export type Contact = { hit: number; actor: string; attack: string; unit: number | null; response: number | null }
const header = 'clip,hit_s,actor,attack,hud_unit,coord_s'
function cs(s: string) {
  assert.ok(/^\d+\.\d{2}$/.test(s), '无效战报时间 ' + s)
  return Number(s.replace('.', ''))
}
export function parseContacts(text: string) {
  const [first, ...lines] = text.trim().split(/\r?\n/)
  assert.equal(first, header)
  const byClip = new Map<string, Contact[]>()
  for (const line of lines) {
    const parts = line.split(',')
    const [id, time, actor, attack, unit, co] = parts
    assert.ok(parts.length === 6 && id && actor && attack && ['', '0', '1'].includes(unit), line)
    const rows = byClip.get(id) ?? []
    const hit = cs(time)
    assert.ok(!rows.length || hit > rows.at(-1).hit, '非递增命中 ' + line)
    rows.push({ hit, actor, attack, unit: unit === '' ? null : Number(unit), response: co ? cs(co) : null })
    byClip.set(id, rows)
  }
  for (const [id, rows] of byClip) {
    let prev = -Infinity
    for (const row of rows) {
      const t = row.response
      if (t === null) continue
      const candidates = rows.filter((r) => (t - r.hit) * 60 >= 400 && (t - r.hit) * 60 <= 1600)
      assert.ok(candidates.length === 1 && candidates[0] === row, id + ' 协同没有唯一候选 ' + t)
      assert.ok((t - prev) * 60 > 2 * tolerance * 100, id + ' 协同窗口重叠 ' + t)
      prev = t
    }
    assert.ok(Number.isFinite(prev), id + ' 无协同记录')
  }
  return byClip
}

export function recordings() {
  const byClip = new Map<string, Contact[]>()
  for (const file of ['danica-contacts.csv', 'field/history.csv']) {
    for (const [id, rows] of parseContacts(readFileSync(join(root, 'examples/validation', file), 'utf8'))) {
      assert.ok(!byClip.has(id), '重复录像 ' + id)
      byClip.set(id, rows)
    }
  }
  assert.deepEqual([...byClip.keys()].sort(), clips.map((c) => c[0]).sort())
  return clips.map(([id, split, path, offset, duration]) => {
    const rows = byClip.get(id)
    assert.ok(
      rows.every((r) => (r.response ?? r.hit) <= duration * 100),
      id + ' 标注超出录像范围',
    )
    return { id, split, path, offset, duration, rows, config: readFileSync(join(root, path), 'utf8') }
  })
}
export type Recording = ReturnType<typeof recordings>[number]
export type Release = { frame: number; trigger: number; previousExpiry: number | null }
export function nativeReleases(c: Recording, binary: string): Release[] {
  return nativeTrace(c, binary).releases
}

export function nativeTrace(c: Recording, binary: string) {
  const { logs } = traceVideo(
    { id: c.id, config: c.config, duration: c.duration, warmupFrames: c.offset, seed },
    binary,
  )
  const gates = logs.filter((e) => e.msg === 'status mod added' && e.logs?.key === 'danica-skill-icd')
  const hits = logs.filter((e) => e.event === 'calc' && e.msg === 'Skill (Coordinated)')
  const releases: Release[] = hits
    .filter((e) => e.frame >= c.offset && e.frame < c.offset + c.duration * 60)
    .map((e) => {
      const trigger = e.logs.src_frame
      assert.ok(Number.isInteger(trigger) && trigger <= e.frame, c.id + ' 缺少协同来源帧')
      const previous = gates.findLast((g) => g.frame < trigger)
      return {
        frame: e.frame - c.offset,
        trigger: trigger - c.offset,
        previousExpiry: previous ? previous.logs.expiry - c.offset : null,
      }
    })
  // Localize a possible driver without using the damage value or assuming
  // it was eligible. Leave ties unresolved. This lookup never scores a hit.
  const roster = [...c.config.matchAll(/^(\w+) char lvl=/gm)].map((m) => m[1])
  const damage = logs.filter((e) => e.event === 'calc' && e.logs.damage > 0)
  function nearby(r: Contact) {
    const distance = (e) => Math.abs((e.frame - c.offset) * 100 - r.hit * 60)
    const candidates = damage
      .filter((e) => roster[e.char_index] === r.actor && distance(e) <= tolerance * 100)
      .sort((a, b) => distance(a) - distance(b))
    const event = candidates[0]
    if (!event || (candidates[1] && distance(candidates[1]) === distance(event))) return null
    const frame = event.frame - c.offset
    const prior = gates.findLast((g) => g.frame < event.frame)
    const expiry = prior ? prior.logs.expiry - c.offset : null
    const triggered = releases.find((a) => a.trigger === frame)
    return { frame, ability: event.msg, previousExpiry: expiry, release: triggered?.frame ?? null }
  }
  return { releases, nearby }
}

// Observations are farther apart than twice the tolerance (checked at ingestion).
// Select at most one prediction in each disjoint window. Duplicates count as extras.
export function align(rows: Contact[], actual: Release[]) {
  const remaining = new Set(actual)
  const matches = rows
    .filter((r) => r.response !== null)
    .map((r) => {
      const diff = (a: Release) => a.frame * 100 - r.response * 60
      const closest = Array.from(remaining)
        .filter((a) => Math.abs(diff(a)) <= tolerance * 100)
        .sort((a, b) => Math.abs(diff(a)) - Math.abs(diff(b)))[0]
      if (closest) remaining.delete(closest)
      return {
        hit: r.hit,
        observed: r.response,
        actual: closest ?? null,
        errorFrames: closest ? diff(closest) / 100 : null,
      }
    })
  const extras = [...remaining]
  const incidents = [
    ...extras.map((a) => ({ kind: 'extra', seconds: a.frame / 60, ...a })),
    ...matches.filter((m) => !m.actual).map((m) => ({ kind: 'miss', seconds: m.observed / 100, hit: m.hit })),
  ].sort((a, b) => a.seconds - b.seconds)
  return { matches, extras, incidents, matched: matches.filter((m) => m.actual).length }
}

// Only the diagnostic uses observed history. Native replay never receives HUD rows.
// Asking the same question twice separates history sensitivity from local errors.
export function decisions(rows: Contact[], frames = 105, anchor: 'hit' | 'response' = 'hit') {
  let lastPredicted: number | null = null,
    lastObserved: number | null = null
  return rows.map((r) => {
    const ready = (prev: number | null) => prev === null || r.hit * 60 - prev >= frames * 100
    const predicted = ready(lastPredicted),
      conditioned = ready(lastObserved),
      observed = r.response !== null
    const status =
      predicted === observed
        ? conditioned === observed
          ? 'ok'
          : 'exposed'
        : conditioned === observed
          ? 'history'
          : 'local'
    const entry = {
      ...r,
      predicted,
      conditioned,
      status,
      previousObserved: lastObserved === null ? null : lastObserved / 60,
      previousPredicted: lastPredicted === null ? null : lastPredicted / 60,
    }
    if (predicted) lastPredicted = r.hit * 60 + (anchor === 'hit' ? 0 : delay(r) * 100)
    if (observed) lastObserved = (anchor === 'hit' ? r.hit : r.response) * 60
    return entry
  })
}
export function delay(r: Contact) {
  return r.actor === 'lisa' || r.attack === 'E1' || r.attack === 'hold' ? 7 : 10
}

export function score(cases: Recording[], frames: number, anchor: 'hit' | 'response' = 'hit') {
  const ds = cases.flatMap((c) => decisions(c.rows, frames, anchor))
  const missed = ds.filter((r) => !r.predicted && r.response !== null).length
  const extra = ds.filter((r) => r.predicted && r.response === null).length
  const local = ds.filter((r) => r.conditioned !== (r.response !== null)).length
  return { anchor, frames, missed, extra, errors: missed + extra, local }
}

// If every candidate at or after a constant threshold fired, each negative
// would give a strict lower bound and each positive an inclusive upper bound.
export function bounds(cases: Recording[], anchor: 'hit' | 'response') {
  const intervals = cases.flatMap((c) =>
    decisions(c.rows, 105, anchor).flatMap((d) =>
      d.previousObserved === null
        ? []
        : [
            {
              id: c.id,
              from: d.previousObserved,
              to: d.hit,
              gap: d.hit - d.previousObserved,
              positive: d.response !== null,
            },
          ],
    ),
  )
  const longestSkip = intervals.filter((r) => !r.positive).sort((a, b) => b.gap - a.gap)[0]
  const shortestSuccess = intervals.filter((r) => r.positive).sort((a, b) => a.gap - b.gap)[0]
  // Allow each endpoint to move 15 ms in the direction most favorable to the hypothesis.
  return {
    longestSkip,
    shortestSuccess,
    lowerExclusiveMs: longestSkip.gap * 10 - 30,
    upperInclusiveMs: shortestSuccess.gap * 10 + 30,
  }
}

export function sweep(cases: Recording[]) {
  const fit = cases.filter((c) => c.split === 'fit'),
    check = cases.filter((c) => c.split === 'check')
  return (['hit', 'response'] as const).map((anchor) => {
    // No inspection of check scores to choose the threshold. Earliest wins ties.
    const train = Array.from({ length: 31 }, (_, i) => score(fit, 90 + i, anchor))
    const best = train.reduce((a, b) => (a.errors <= b.errors ? a : b))
    return { train, best, check: score(check, best.frames, anchor), reference: score(check, 105, 'hit') }
  })
}
