// Turn per-frame OCR text of the dummy stage's 近期出伤顺序 panel into one hit
// list. Pure functions, no video access. Two facts about the panel drive this:
//
// - Every hit stays on screen while ten newer ones arrive, so it is read many
//   times. A single wrong digit loses the vote.
// - The clock column and the name/damage column repaint separately. In one
//   frame the clocks can still be a row behind the damage, so a row must never
//   be read as a unit. Each column is aligned with the history on its own.

export interface RawFrame {
  i: number
  pts: number
  rows: [text: string, confidence: number][] // newest first
  sums?: [text: string, confidence: number][] // clock and running totals, see totals.ts
}
export interface Row {
  time?: number
  name?: string
  damage?: number
  element?: string
  units?: number
  confidence: number
}
export interface Frame {
  i: number
  pts: number
  rows: Row[]
}
export type Flag = 'few-reads' | 'contested' | 'no-time' | 'no-damage' | 'time-order' | 'unknown-name' | 'after-gap'
export interface Hit {
  time: number | null
  name: string | null
  id: string | null
  damage: number | null
  element: string | null
  units: number // 0: no aura applied according to the log
  reads: number // frames that agree with both the clock and the damage
  share: number // lower of the two vote shares, 0-1
  timeShare: number
  others: number[] // damages that lost the vote, most votes first
  first: Evidence | null
  last: Evidence | null
  flags: Flag[]
}
export interface Evidence {
  frame: number
  pts: number
  row: number // 1 is the newest row
}
export interface Run {
  hits: Hit[]
  gaps: number
  tornFrames: number
  // pts of the dummy's 0.00 s, good to about one sampling interval
  start: number | null
}

export const elementIds: Record<string, string> = {
  冰: 'cryo',
  雷: 'electro',
  水: 'hydro',
  火: 'pyro',
  草: 'dendro',
  风: 'anemo',
  岩: 'geo',
  物理: 'physical',
}
export const reactionName = '剧变反应'

const layout = /^\D{0,2}?(\d{1,3})(?:([.:])|(?=\d\d秒))(\d\d)(?!\d)秒?(.*)$/
// Gauge units can be 1.5. The point is gone by then, see parseRow.
const detail = /^(\D+?)(\d{1,9})(物理|[冰雷水火草风岩])(?:(\d)(\d)?单?位?)?$/
export function parseRow(text: string, confidence = 1): Row {
  const clean = text.normalize('NFKC').replace(/。/g, '.').replace(/\s/g, '')
  const m = layout.exec(clean)
  if (!m) return { confidence }
  const row: Row = { confidence, time: +(m[1] + '.' + m[3]) }
  // Sparks and stars behind the text come out as stray punctuation.
  const d = detail.exec(m[4].replace(/[^\p{L}\p{N}]/gu, ''))
  if (d) Object.assign(row, { name: d[1], damage: +d[2], element: d[3], units: d[4] ? +`${d[4]}.${d[5] ?? 0}` : 0 })
  return row
}

export function distance(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = next
  }
  return prev[b.length]
}

// Snap misread names to the ones that really occur in this clip. Only names seen
// repeatedly can attract others, so a stray read never turns into a fifth member.
export function nameResolver(names: string[], known: Map<string, string>) {
  const counts = new Map<string, number>()
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1)
  const sorted = [...counts].sort((a, b) => b[1] - a[1])
  const enough = Math.max(2, names.length * 0.002)
  const anchors = sorted.filter(([n, c]) => known.has(n) && c >= enough).map(([n]) => n)
  const near = (name: string) => {
    const limit = Math.max(1, Math.floor(name.length / 3))
    const best = anchors.map((n) => [distance(name, n), n] as const).sort((a, b) => a[0] - b[0])
    if (!best.length || best[0][0] > limit || best[0][0] >= best[0][1].length) return null
    return best[1]?.[0] === best[0][0] ? null : best[0][1]
  }
  // Travelers show the player's own nickname. Keep a frequent unknown name as is.
  // But the recognizer never gets some rare characters right: 菈乌玛 comes out as
  // 拉乌玛 or 乌玛. One character away from a single known name means that name.
  for (const [n, c] of sorted) {
    if (known.has(n) || c < Math.max(5, names.length * 0.02) || near(n)) continue
    const alike = [...known.keys()].filter((k) => k.length >= 3 && distance(n, k) === 1)
    anchors.push(alike.length === 1 ? alike[0] : n)
  }
  return (name: string) => (anchors.includes(name) ? name : near(name))
}

type Votes = Map<string, number>
interface Slot {
  time: Votes
  body: Votes
  units: Votes
  seen: number // rows voted into this slot
  timeTop?: string
  bodyTop?: string
  reads: { frame: number; pts: number; row: number; time: string; body: string }[]
}
const add = (votes: Votes, key: string, weight: number) => votes.set(key, (votes.get(key) ?? 0) + weight)
function top(votes: Votes): [key: string, share: number] | undefined {
  let sum = 0
  let best: [string, number] | undefined
  for (const [k, v] of votes) {
    sum += v
    if (!best || v > best[1]) best = [k, v]
  }
  return best && [best[0], best[1] / sum]
}
const timeKey = (r: Row) => (r.time === undefined ? undefined : r.time.toFixed(2))
const bodyKey = (r: Row) => (r.damage === undefined || !r.name ? undefined : [r.name, r.damage, r.element].join('|'))
const oneOff = (a: string, b: string) => {
  if (a.length !== b.length) return false
  let n = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++n > 1) return false
  return true
}
const usable = (f: Frame) => f.rows.some((r) => r.time !== undefined || bodyKey(r))

class Segment {
  slots = new Map<number, Slot>()
  newest = 0
  oldest = 0
  torn = 0
  // How far the damage column's index runs ahead of the clock column's. Constant
  // unless the very first frame was torn, in which case finish() undoes it.
  skews = new Map<number, number>()

  constructor(seed: Frame) {
    this.newest = seed.rows.length - 1
    this.vote(seed, this.newest, this.newest)
  }
  private slot(i: number) {
    let s = this.slots.get(i)
    if (!s) this.slots.set(i, (s = { time: new Map(), body: new Map(), units: new Map(), seen: 0, reads: [] }))
    return s
  }
  private skew() {
    let best = 0
    for (const [k, n] of this.skews) if (n > (this.skews.get(best) ?? 0)) best = k
    return best
  }
  private vote(frame: Frame, timeTop: number, bodyTop: number) {
    const skew = bodyTop - timeTop
    const steady = skew === this.skew()
    this.skews.set(skew, (this.skews.get(skew) ?? 0) + 1)
    if (!steady) this.torn++
    frame.rows.forEach((row, r) => {
      const time = timeKey(row)
      const body = bodyKey(row)
      const weight = row.confidence ** 2
      if (time || body) this.slot(timeTop - r).seen++
      if (time) {
        const s = this.slot(timeTop - r)
        add(s.time, time, weight)
        s.timeTop = top(s.time)[0]
        if (body && steady) s.reads.push({ frame: frame.i, pts: frame.pts, row: r + 1, time, body })
      }
      if (body) {
        const s = this.slot(bodyTop - r)
        add(s.body, body, weight)
        s.bodyTop = top(s.body)[0]
        if (steady) add(s.units, String(row.units), weight)
      }
    })
    this.newest = Math.max(this.newest, timeTop, bodyTop)
  }
  add(frame: Frame): boolean {
    const span = frame.rows.length
    const from = Math.max(this.oldest, this.newest - span)
    const fit = (key: (r: Row) => string | undefined, field: 'timeTop' | 'bodyTop') => {
      const keys = frame.rows.map(key)
      return Array.from({ length: this.newest + span - from + 1 }, (_, k) => {
        const at = from + k
        let same = 0
        let score = 0
        keys.forEach((now, r) => {
          if (!now) return
          // The panel never scrolls back, so nothing older than the first frame can appear.
          if (at - r < this.oldest) score--
          const slot = this.slots.get(at - r)
          const seen = slot?.[field]
          if (!seen) return
          if (seen === now) same++
          // A slot read only once may itself be the misread. Do not let it argue as
          // loudly as one confirmed by many frames.
          score += seen === now ? 1 : Math.min(1, slot.seen * 0.35) * (oneOff(seen, now) ? -0.3 : -1)
        })
        return { at, same, score }
      })
    }
    // Settling on an older position means the slots above it never existed. That is
    // how a wrong shift gets undone, and it costs more the better they are attested.
    const retreat = new Map<number, number>()
    for (let i = this.newest, cost = 0; i >= from; i--) {
      retreat.set(i, cost)
      cost += 0.7 * Math.min(8, this.slots.get(i)?.seen ?? 0)
    }
    const times = fit(timeKey, 'timeTop')
    const bodies = fit(bodyKey, 'bodyTop')
    const skew = this.skew()
    let best: { t: number; b: number; same: number; score: number } | undefined
    const byTime = new Map<number, number>()
    // Runs of equal ticks fit several offsets. The clocks settle those, because a
    // frame whose columns disagree has to earn it with 1.5 more matches per row.
    for (const t of times)
      for (const b of bodies) {
        const apart = Math.abs(b.at - t.at - skew)
        if (apart > 3) continue
        const score = t.score + b.score - 1.5 * apart - (retreat.get(Math.max(t.at, b.at)) ?? 0)
        byTime.set(t.at, Math.max(byTime.get(t.at) ?? -Infinity, score))
        if (!best || score > best.score) best = { t: t.at, b: b.at, same: t.same + b.same, score }
      }
    let known = 0
    for (let r = 0; r < span; r++) {
      const s = this.slots.get(this.newest - r)
      known += (s?.timeTop ? 1 : 0) + (s?.bodyTop ? 1 : 0)
    }
    if (best.same < Math.min(3, known) || best.score <= 0) return false
    // Too few legible rows to tell two clock positions apart. The hits stay on
    // screen, so drop the frame rather than guess.
    for (const [t, score] of byTime) if (t !== best.t && best.score - score < 1) return true
    for (const head = Math.max(best.t, best.b); this.newest > head; this.newest--) this.slots.delete(this.newest)
    this.vote(frame, best.t, best.b)
    return true
  }
  finish() {
    const skew = this.skew()
    const indexes = [...this.slots.keys()].sort((a, b) => a - b)
    if (!indexes.length) return []
    const out: Slot[] = []
    for (let i = indexes[0]; i <= indexes.at(-1) + Math.abs(skew); i++) {
      const body = this.slots.get(i)
      const time = this.slots.get(i - skew)
      if (!body?.body.size && !time?.time.size) continue
      out.push({
        time: time?.time ?? new Map(),
        body: body?.body ?? new Map(),
        units: body?.units ?? new Map(),
        seen: 1,
        reads: time?.reads ?? [],
      })
    }
    return out
  }
}

function toHit(slot: Slot, known: Map<string, string>): Hit {
  const time = top(slot.time)
  const body = top(slot.body)
  const [name, damage, element] = body?.[0].split('|') ?? []
  const agreeing = slot.reads.filter((r) => r.time === time?.[0] && r.body === body?.[0])
  const evidence = (r?: Slot['reads'][number]) => (r ? { frame: r.frame, pts: r.pts, row: r.row } : null)
  const hit: Hit = {
    time: time ? +time[0] : null,
    name: name ?? null,
    id: known.get(name) ?? null,
    damage: body ? +damage : null,
    element: elementIds[element] ?? null,
    units: +(top(slot.units)?.[0] ?? 0),
    reads: agreeing.length,
    share: Math.min(time?.[1] ?? 0, body?.[1] ?? 0),
    timeShare: time?.[1] ?? 0,
    others: [...slot.body]
      .sort((a, b) => b[1] - a[1])
      .map(([key]) => key.split('|'))
      .filter(([n, d]) => n === name && d !== damage)
      .map(([, d]) => +d),
    first: evidence(agreeing[0]),
    last: evidence(agreeing.at(-1)),
    flags: [],
  }
  if (!time) hit.flags.push('no-time')
  if (!body) hit.flags.push('no-damage')
  if (hit.reads < 3) hit.flags.push('few-reads')
  if (hit.share < 0.6) hit.flags.push('contested')
  if (body && !hit.id) hit.flags.push('unknown-name')
  return hit
}

export function readLog(raw: RawFrame[], known: Map<string, string>): Run[] {
  const parsed = raw.map((f) => ({ i: f.i, pts: f.pts, rows: f.rows.map(([text, c]) => parseRow(text, c)) }))
  const resolve = nameResolver(
    parsed.flatMap((f) => f.rows.flatMap((r) => r.name ?? [])),
    known,
  )
  for (const f of parsed) for (const r of f.rows) if (r.name) r.name = resolve(r.name) ?? undefined
  const frames: Frame[] = parsed.filter(usable)

  const segments: Segment[] = []
  let current: Segment | undefined
  // Frames that share nothing with the history: garbage under a flash, a new
  // attempt, or hits that scrolled past unseen. Three in a row that agree with
  // each other are real.
  let stray: Frame[] = []
  for (const frame of frames) {
    if (current?.add(frame)) {
      stray = []
      continue
    }
    stray.push(frame)
    if (stray.length < 3) continue
    const next = new Segment(stray[0])
    if (stray.slice(1).every((f) => next.add(f))) {
      segments.push((current = next))
      stray = []
    } else stray.shift()
  }

  const runs: Run[] = []
  let open: Run | undefined
  const start = () => runs.push((open = { hits: [], gaps: 0, tornFrames: 0, start: null }))
  const lastTime = () => open.hits.findLast((h) => h.time !== null)?.time ?? 0
  // One side may have been legible only in part before the panel vanished.
  const same = (a: Hit, b: Hit) =>
    a.time === b.time && (a.damage === null || b.damage === null || (a.damage === b.damage && a.name === b.name))
  for (const segment of segments) {
    let hits = segment.finish().map((slot) => toHit(slot, known))
    const from = hits.find((h) => h.time !== null)?.time
    if (!open || from < lastTime() - 10) start()
    else {
      // Rows still on screen from before the break are already in the list.
      const seen = hits.findLastIndex((h) => open.hits.slice(-10).some((o) => same(o, h)))
      const partial = open.hits.at(-1)
      if (partial?.damage === null && seen >= 0 && same(partial, hits[seen]))
        open.hits[open.hits.length - 1] = hits[seen]
      if (seen >= 0) hits = hits.slice(seen + 1)
      else {
        hits[0].flags.push('after-gap')
        open.gaps++
      }
    }
    open.tornFrames += segment.torn
    for (const hit of hits) {
      if (hit.time !== null && open.hits.length && hit.time < lastTime()) {
        // The clock only runs backwards when the player restarts the dummy.
        if (hit.reads >= 3 && hit.time < lastTime() - 1) start()
        else hit.flags.push('time-order')
      }
      open.hits.push(hit)
    }
  }
  for (const run of runs) {
    // A hit is drawn at or after its own clock, so the start is the lower edge.
    const lags = run.hits
      .flatMap((h) => (h.first && h.first.row <= 3 ? h.first.pts - h.time : []))
      .sort((a, b) => a - b)
    run.start = lags.length ? lags[Math.floor(lags.length * 0.05)] : null
  }
  return runs
}

// The dummy adds up exact values and the log shows them cut to integers, so the
// true total is above the sum by less than one per hit.
export function checkTotal(hits: Hit[], total: number) {
  const sum = hits.reduce((n, h) => n + (h.damage ?? 0), 0)
  const diff = total - sum
  return { sum, diff, ok: diff >= 0 && diff < Math.max(1, hits.length) }
}

// Same columns as examples/validation/recording/hits.tsv.
export function hitsTsv(run: Run) {
  const head = 'seconds	id	element	damage	frame	pts	row	referenceFrame	referenceRow'
  const lines = run.hits
    .filter((h) => h.time !== null && h.damage !== null)
    .map((h) =>
      [
        h.time.toFixed(2),
        h.id ?? h.name,
        h.element,
        h.damage,
        h.first?.frame ?? '',
        h.first?.pts ?? '',
        h.first?.row ?? '',
        h.last?.frame ?? '',
        h.last?.row ?? '',
      ].join('\t'),
    )
  return [head, ...lines].join('\n') + '\n'
}
