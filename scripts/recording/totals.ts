// Check the hit list against the running totals the dummy stage shows above the
// log. Each member's total rises by the exact damage of every hit, seen or not,
// so it corrects wrong digits and tells how much landed while the log was hidden.
import { nameResolver, type Hit, type RawFrame, type Run } from './log.ts'

// One reading of a member's total.
interface Read {
  pts: number
  value: number
  weight: number // 3 if it agrees with the percentages of the whole team
}
export interface Sums {
  clocks: { frame: number; pts: number; clock: number }[]
  members: Map<string, Read[]> // by name
}
export interface Hidden {
  name: string
  from: number // dummy seconds between which it landed
  to: number
  damage: number
}
export interface Fix {
  time: number
  name: string
  from: number
  to: number
}
export interface Totals {
  shown: { name: string; total: number; sum: number; hits: number }[]
  fixes: Fix[]
  hidden: Hidden[]
}

const plain = (text: string) => text.normalize('NFKC').replace(/\s/g, '')
const amount = /(\d{1,9})\D{0,2}\((\d{1,3})[.,:](\d\d)/

export function readSums(frames: RawFrame[], known: Map<string, string>): Sums {
  const clocks: Sums['clocks'] = []
  const rows = frames.flatMap((f) => {
    if (!f.sums) return []
    const [head, ...lines] = f.sums.map(([text]) => plain(text))
    const clock = /(\d{1,3})[.:,](\d\d)秒/.exec(head)
    if (clock) clocks.push({ frame: f.i, pts: f.pts, clock: +`${clock[1]}.${clock[2]}` })
    const parsed = lines.map((line) => {
      const m = amount.exec(line)
      return m && { name: line.slice(0, m.index).replace(/[^\p{L}]/gu, ''), value: +m[1], share: +`${m[2]}.${m[3]}` }
    })
    // A wrong digit no longer fits the printed percentages. They are shares of all
    // damage, and that includes reactions, which no member's total has.
    const top = parsed.reduce((a, p) => (p && p.value > (a?.value ?? 0) ? p : a), null)
    const all = top && (top.value / top.share) * 100
    const team = parsed.reduce((n, p) => n + (p?.value ?? NaN), 0)
    const fits = all > team * 0.9998 && parsed.every((p) => Math.abs((p.value / all) * 100 - p.share) < 0.012)
    return [{ pts: f.pts, parsed, weight: fits ? 3 : 1 }]
  })
  const resolve = nameResolver(
    rows.flatMap((r) => r.parsed.flatMap((p) => p?.name || [])),
    known,
  )
  const members: Sums['members'] = new Map()
  for (let slot = 0; slot < 4; slot++) {
    const votes = new Map<string, number>()
    for (const r of rows) {
      const name = r.parsed[slot]?.name && resolve(r.parsed[slot].name)
      if (name) votes.set(name, (votes.get(name) ?? 0) + 1)
    }
    const name = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0]
    if (!name || members.has(name)) continue
    members.set(
      name,
      rows.flatMap(({ pts, parsed, weight }) => (parsed[slot] ? [{ pts, value: parsed[slot].value, weight }] : [])),
    )
  }
  return { clocks, members }
}

interface Level {
  value: number
  first: number
  last: number
  weight: number
}
function levels(reads: Read[]) {
  const out = new Map<number, Level>()
  for (const { pts, value, weight } of reads) {
    const seen = out.get(value)
    if (seen) Object.assign(seen, { last: pts, weight: seen.weight + weight })
    else out.set(value, { value, first: pts, last: pts, weight })
  }
  return [...out.values()]
}

// Readings one digit away: a wrong one, or a repeated one that got lost.
function nearby(a: number, b: number) {
  const [short, long] = [String(a), String(b)].sort((x, y) => x.length - y.length)
  if (short.length === long.length) return [...short].filter((c, i) => c !== long[i]).length === 1
  if (short.length + 1 !== long.length) return false
  return [...long].some((_, i) => long.slice(0, i) + long.slice(i + 1) === short)
}

interface Move {
  cost: number
  fix?: { hit: number; to: number }
  hidden?: number
}
// What explains the total rising by `rise` while `hits` were logged. Hits are cut
// to integers and so is the total, so it may rise by up to one more per hit.
function explainRise(rise: number, hits: Hit[], first: number): Move {
  const extra = rise - hits.reduce((n, h) => n + h.damage, 0)
  if (extra >= 0 && extra <= hits.length) return { cost: 0 }
  const options = hits.flatMap((h, i) => {
    const exact = (d: number) => extra + h.damage - d >= 0 && extra + h.damage - d <= hits.length
    const read = h.others.filter(exact)
    if (read.length) return [{ hit: first + i, to: read[0], cost: 0.8 }]
    const guess = Array.from({ length: hits.length + 1 }, (_, k) => extra + h.damage - k).filter(
      (d) => d > 0 && nearby(d, h.damage),
    )
    return guess.length === 1 ? [{ hit: first + i, to: guess[0], cost: 1 }] : []
  })
  const best = Math.min(...options.map((o) => o.cost))
  const fixes = options.filter((o) => o.cost === best)
  if (fixes.length === 1) return { cost: best, fix: fixes[0] }
  return extra > 0 ? { cost: 1.2, hidden: extra } : { cost: 2.5 }
}

// Walk through the totals of one member and find how many hits each includes.
// The clock decides roughly, and the damage has to add up. A total that fits
// nothing is a misread and may be skipped.
function follow(steps: Level[], hits: Hit[], start: number) {
  interface State {
    cost: number
    level: number
    count: number
    from?: State
    move?: Move
  }
  const states: State[][] = []
  const origin: State = { cost: 0, level: -1, count: 0 }
  const skips = steps.map((l) => Math.min(l.weight, 6) * 0.25)
  steps.forEach((step, j) => {
    const now = step.first - start
    const least = hits.filter((h) => h.time <= now - 0.7).length
    const most = hits.filter((h) => h.time <= now + 0.1).length
    const landed = hits.filter((h) => h.time <= now).length
    states.push([])
    for (let count = least; count <= Math.max(least, most); count++) {
      // Of two equal hits, the one in the log is the one that was seen first.
      const late = Math.max(0, landed - count) * 0.02
      let best: State | undefined
      let skipped = 0
      for (let i = j - 1; i >= Math.max(-1, j - 7); skipped += skips[Math.max(i, 0)], i--) {
        for (const from of i < 0 ? [origin] : states[i]) {
          const rise = step.value - (i < 0 ? 0 : steps[i].value)
          if (from.count > count || rise < 0 || from.cost + skipped >= (best?.cost ?? Infinity)) continue
          const move = explainRise(rise, hits.slice(from.count, count), from.count)
          const cost = from.cost + skipped + move.cost + late
          if (!best || cost < best.cost) best = { cost, level: j, count, from, move }
        }
      }
      if (best) states[j].push(best)
    }
  })
  let end: State | undefined
  let skipped = 0
  for (let j = steps.length - 1; j >= Math.max(0, steps.length - 7); skipped += skips[j], j--)
    for (const s of states[j]) if (!end || s.cost + skipped < end.cost) end = { ...s, cost: s.cost + skipped }
  const path: State[] = []
  for (let s = end; s?.from; s = s.from) path.unshift(s)
  return path
}

// Corrects damages in place and clears the doubts the totals settle.
export function reconcile(run: Run, sums: Sums, until = Infinity): Totals {
  const result: Totals = { shown: [], fixes: [], hidden: [] }
  if (run.start === null) return result
  const inRun = (r: { pts: number }) => r.pts >= run.start - 1 && r.pts < until

  // A recording that stops on the last hit may never show its clock in the log.
  const end = sums.clocks.filter(inRun).at(-1)
  const last = run.hits.at(-1)
  const before = run.hits.findLast((h) => h.time !== null)?.time
  if (last && last.time === null && end?.clock > before && end.clock < before + 2) {
    last.time = end.clock
    last.timeShare = 1
    last.first ??= { frame: end.frame, pts: end.pts, row: 1 }
    last.flags = last.flags.filter((f) => f !== 'no-time' && (f !== 'contested' || last.others.length > 0))
  }

  const settled = new Set<Hit>()
  let complete = sums.members.size > 0
  for (const [name, reads] of sums.members) {
    const hits = run.hits.filter((h) => h.name === name && h.damage !== null && h.time !== null)
    const steps = levels(reads.filter(inRun))
    const path = follow(steps, hits, run.start)
    if (!path.length) {
      complete = false
      continue
    }
    let at = 0
    let seen = run.start
    for (const { move, count, level } of path) {
      const span = hits.slice(at, count)
      if (move.fix) {
        const hit = hits[move.fix.hit]
        result.fixes.push({ time: hit.time, name, from: hit.damage, to: move.fix.to })
        hit.damage = move.fix.to
      }
      if (move.hidden)
        result.hidden.push({ name, from: seen - run.start, to: steps[level].first - run.start, damage: move.hidden })
      else if (move.cost < 2) for (const h of span) settled.add(h)
      at = count
      seen = steps[level].last
    }
    const { level, count } = path.at(-1)
    const counted = hits.slice(0, count)
    result.shown.push({
      name,
      total: steps[level].value,
      sum: counted.reduce((n, h) => n + h.damage, 0),
      hits: counted.length,
    })
  }
  result.fixes.sort((a, b) => a.time - b.time)
  result.hidden.sort((a, b) => a.from - b.from)

  for (const h of settled)
    h.flags = h.flags.filter((f) => {
      if (f === 'contested') return h.timeShare < 0.6
      if (f === 'few-reads') return h.timeShare < 0.6 || !h.reads
      if (f === 'after-gap') return !complete || result.hidden.some((x) => x.from <= h.time && x.to >= h.time - 2.5)
      return true
    })
  return result
}
