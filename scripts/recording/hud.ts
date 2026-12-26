// Turn per-frame HUD measurements into on-field stretches and E/Q casts.
// Pure functions, no video access. What the HUD shows:
//
// - The active member's key box turns gray a few frames after the switch. The
//   other names fade out right at the switch, so the fade gives the time and the
//   gray box confirms who it was.
// - Burst cutscenes hide the whole HUD. A cooldown on the burst icon right after
//   it returns tells a burst from any other cutscene or menu.
// - The skill icon dims, starts a cooldown or changes its symbol when E is used.
//   It also dims while E is merely locked, so a dimmed icon alone proves nothing.
import { distance, reactionName } from './log.ts'

export interface Hud {
  keys: number[] // share of white in each party key box, slots 1 to 4
  names: number[] // share of white in each party name
  contrast: number // skill symbol against its backdrop
  pink: number // red minus green on the skill ring, up while E is being used
  skill: string // text on the skill icon, its cooldown if any
  burst?: string // same for the burst icon, on some frames only
  art: string // 12 x 12 skill symbol, one hex digit per cell
  party?: string[] // OCR of the party names, on some frames only
}
export interface HudFrame {
  i: number
  pts: number
  hud: Hud
}
export type Status = 'observed' | 'unsure'
export interface Stretch {
  slot: number // 1 to 4
  name: string | null
  id: string | null
  frame: number
  pts: number
  end: number // pts
}
export interface Cast {
  action: 'E' | 'Q'
  slot: number
  name: string | null
  id: string | null
  frame: number
  pts: number
  icon: number | null // which of this member's skill symbols was used, numbered from 1 in order of first use
  cooldown: number | null // first cooldown shown after the cast
  status: Status
  reason: Reason
}
export type Reason =
  | 'cooldown' // a new cooldown started
  | 'icon-changed' // no cooldown, but the symbol switched to another one
  | 'cutscene' // HUD hidden, then a burst cooldown
  | 'no-cutscene' // a burst cooldown started while the HUD stayed on screen
  | 'icon-swapped' // the symbol switched to another one with no other sign of a press
  | 'icon-locked' // the icon went dark and came back unchanged
  | 'hud-hidden' // HUD hidden without a burst cooldown afterwards

// Spans below are counted in frames. ocr.py measures at most 30 to 40 per second.
const white = 0.5
const faded = 0.015
const bright = 60
// Shorter flickers come from hit effects drawn behind the translucent icons.
const flicker = 4

export function cooldown(text: string | undefined) {
  const clean = (text ?? '')
    .normalize('NFKC')
    .replace(/。/g, '.')
    .replace(/[^\d.]/g, '')
  const m = /^(\d{1,2})\.(\d)$/.exec(clean) ?? /^(\d\d)(\d)$/.exec(clean)
  return m ? +(m[1] + '.' + m[2]) : null
}

export function likeness(a: string, b: string) {
  const x = Array.from(a, (c) => parseInt(c, 16))
  const y = Array.from(b, (c) => parseInt(c, 16))
  const mean = (v: number[]) => v.reduce((n, k) => n + k, 0) / v.length
  const [mx, my] = [mean(x), mean(y)]
  let [xy, xx, yy] = [0, 0, 0]
  for (let i = 0; i < x.length; i++) {
    xy += (x[i] - mx) * (y[i] - my)
    xx += (x[i] - mx) ** 2
    yy += (y[i] - my) ** 2
  }
  return xx && yy ? xy / Math.sqrt(xx * yy) : 0
}
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]

// Effects behind the names add stray characters, so look for the best known name.
export function partyNames(reads: string[][], known: Map<string, string>) {
  return [0, 1, 2, 3].map((slot) => {
    const votes = new Map<string, number>()
    for (const read of reads) {
      const text = (read[slot] ?? '').replace(/[^\p{L}\p{N}]/gu, '')
      if (!text) continue
      let best: [string, number] | undefined
      for (const name of known.keys()) {
        if (name === reactionName) continue
        // An exact ending is certain. Otherwise allow one wrong character in three.
        const miss = text.endsWith(name) ? 0 : distance(text, name)
        if (miss > Math.floor(name.length / 3)) continue
        const score = name.length - miss * 2
        if (!best || score > best[1]) best = [name, score]
      }
      if (best) votes.set(best[0], (votes.get(best[0]) ?? 0) + best[1])
    }
    return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  })
}

interface Span {
  from: number
  to: number // inclusive
}
function spans<T>(values: T[]) {
  const out: (Span & { value: T })[] = []
  values.forEach((value, i) => {
    if (out.length && out.at(-1).value === value) out.at(-1).to = i
    else out.push({ value, from: i, to: i })
  })
  return out
}

// A bright cutscene background can turn a key area white, so allow one.
const hidden = (h: Hud) => h.keys.filter((k) => k >= white).length < 2 && h.names.every((n) => n < faded)

// Cutscenes as frame ranges. White flashes in between do not end one.
function cutscenes(frames: HudFrame[]) {
  const out: Span[] = []
  for (const s of spans(frames.map((f) => hidden(f.hud)))) {
    if (!s.value) continue
    if (out.length && s.from - out.at(-1).to <= 6) out.at(-1).to = s.to
    else out.push({ from: s.from, to: s.to })
  }
  return out.filter((s) => s.to - s.from >= 9)
}

// Slot of the active member per frame, bridging cutscenes. -1 before the first one.
function activeSlots(frames: HudFrame[]) {
  const seen = frames.map(({ hud }) => {
    const gray = hud.keys.flatMap((k, i) => (k < white ? i : []))
    return gray.length === 1 ? gray[0] : -1
  })
  const active: number[] = Array(frames.length).fill(-1)
  let now = -1
  for (const s of spans(seen)) {
    if (s.value >= 0 && s.value !== now && s.to - s.from >= 2) {
      let start = s.from
      if (now >= 0)
        for (let i = s.from - 1; i >= Math.max(0, s.from - 12); i--) {
          const { names } = frames[i].hud
          if (names[now] < faded && names[s.value] > faded) start = i
          else if (names[now] > faded) break
        }
      now = s.value
      active.fill(now, start)
    }
  }
  const first = active.findIndex((s) => s >= 0)
  return first < 0 ? active : active.fill(active[first], 0, first)
}

type Icon = 'ready' | 'dark' | 'cooling' | 'hidden'
interface IconSpan extends Span {
  value: Icon
}

export function readHud(all: HudFrame[], known: Map<string, string>, from = -Infinity, to = Infinity) {
  const frames = all.filter((f) => f.pts >= from && f.pts <= to)
  const party = partyNames(
    frames.flatMap((f) => (f.hud.party ? [f.hud.party] : [])),
    known,
  )
  const active = activeSlots(frames)
  const stretches: Stretch[] = []
  const casts: Cast[] = []
  if (!frames.length || active[0] < 0) return { party, stretches, casts }
  const who = (slot: number) => ({
    slot: slot + 1,
    name: party[slot],
    id: known.get(party[slot]) ?? null,
  })
  const pts = (i: number) => frames[i].pts
  const hud = (i: number) => frames[i].hud

  // Last cooldown shown per member, to tell a new one from one still running.
  const last = new Map<number, { value: number; pts: number }>()
  const running = (slot: number, i: number) => {
    const l = last.get(slot)
    return l ? l.value - (pts(i) - l.pts) : 0
  }
  const symbols = new Map<number, string[]>()
  const symbol = (slot: number, art: string) => {
    const list = symbols.get(slot) ?? []
    symbols.set(slot, list)
    const at = list.findIndex((a) => likeness(a, art) > 0.8)
    return at >= 0 ? at + 1 : list.push(art)
  }

  for (const { value: slot, from: a, to: b } of spans(active)) {
    stretches.push({
      ...who(slot),
      frame: frames[a].i,
      pts: pts(a),
      end: b + 1 < frames.length ? pts(b + 1) : Math.min(to, pts(b)),
    })
    const add = (cast: Omit<Cast, 'slot' | 'name' | 'id' | 'frame' | 'pts'>, i: number) =>
      casts.push({ ...cast, ...who(slot), frame: frames[i].i, pts: pts(i) })

    // Bursts
    const gone = cutscenes(frames.slice(a, b + 1)).map((s) => ({
      from: s.from + a,
      to: s.to + a,
    }))
    const burstReads: { i: number; value: number | null }[] = []
    for (let i = a; i <= b; i++)
      if (hud(i).burst !== undefined && !hidden(hud(i))) burstReads.push({ i, value: cooldown(hud(i).burst) })
    for (const g of gone) {
      const after = burstReads.filter((r) => r.i > g.to && pts(r.i) < pts(g.to) + 1).map((r) => r.value)
      const values = after.filter((v) => v !== null)
      const value = values.length ? median(values) : null
      add(
        value === null
          ? {
              action: 'Q',
              icon: null,
              cooldown: null,
              status: 'unsure',
              reason: 'hud-hidden',
            }
          : {
              action: 'Q',
              icon: null,
              cooldown: value,
              status: 'observed',
              reason: 'cutscene',
            },
        g.from,
      )
    }
    for (let k = 3; k + 1 < burstReads.length; k++) {
      const { i, value } = burstReads[k]
      const steady = Math.abs((burstReads[k + 1].value ?? 0) - (value ?? 0)) < 1
      if (value === null || !steady || burstReads.slice(k - 3, k).some((r) => r.value !== null)) continue
      if (value < 3 || gone.some((g) => i > g.from && pts(i) < pts(g.to) + 1.5)) continue
      if (burstReads.slice(0, k).some((r) => r.value !== null && r.value - (pts(i) - pts(r.i)) > 0.5)) continue
      add(
        {
          action: 'Q',
          icon: null,
          cooldown: value,
          status: 'unsure',
          reason: 'no-cutscene',
        },
        i,
      )
    }

    // Skill icon states without flickers.
    const icons: IconSpan[] = []
    const fresh = new Map<number, number>() // frame index of each new cooldown and its value
    const visible: Icon[] = []
    const index: number[] = []
    for (let i = a; i <= b; i++) {
      if (gone.some((g) => i >= g.from && i <= g.to)) {
        index.push(i)
        visible.push('hidden')
        continue
      }
      if (hidden(hud(i))) continue
      const left = running(slot, i)
      const value = cooldown(hud(i).skill)
      // Three reads in a row that count down, since a misread digit looks like a new cooldown.
      // The point can get lost, but three bare digits alone may be part of the symbol.
      const sure =
        value !== null &&
        [0, 1, 2].some((d) => i + d <= b && /\d[.．。]\d/.test(hud(i + d).skill)) &&
        [1, 2].every((d) => {
          const next = i + d <= b ? cooldown(hud(i + d).skill) : null
          return next !== null && Math.abs(value - (pts(i + d) - pts(i)) - next) < 0.15
        })
      if (sure && Math.abs(value - left) > 0.7) {
        fresh.set(i, value)
        last.set(slot, { value, pts: pts(i) })
      }
      index.push(i)
      visible.push(running(slot, i) > 0.15 ? 'cooling' : hud(i).contrast >= bright ? 'ready' : 'dark')
    }
    // A lit icon looks the same from frame to frame. A flash behind it does not.
    const still = (list: number[]) =>
      list.length > 1 && list.slice(1).every((i, k) => likeness(hud(list[k]).art, hud(i).art) > 0.95)
    // Flashes first: once they are gone, a dark icon with flashes on it is one span.
    const drop = (kind: Icon, spare: (s: Span) => boolean) => {
      const list = spans(visible)
      list.forEach((s, k) => {
        if (s.value !== kind || s.to - s.from >= flicker || !k || list[k - 1].value === 'hidden' || spare(s)) return
        visible.fill(visible[s.from - 1], s.from, s.to + 1)
      })
    }
    drop('ready', (s) => still(index.slice(s.from, s.to + 1)))
    drop('dark', () => false)
    for (const s of spans(visible)) icons.push({ value: s.value, from: index[s.from], to: index[s.to] })

    const steadyArt = (s: Span) => {
      // The frame closest to all others stands for the span.
      const pick = [0.2, 0.4, 0.5, 0.6, 0.8].map((p) => hud(Math.round(s.from + (s.to - s.from) * p)).art)
      return pick.sort((x, y) => sum(pick, y) - sum(pick, x))[0]
    }
    const sum = (list: string[], art: string) => list.reduce((n, x) => n + likeness(x, art), 0)

    // A symbol can also change without going dark first. Cut such spans in two.
    const parts = icons.flatMap((s): IconSpan[] => {
      if (s.value !== 'ready') return [s]
      const cuts: IconSpan[] = []
      let from = s.from
      for (let i = s.from + 1; i + 5 <= s.to; i++) {
        if (i - from < 3) continue
        const old = [2, 5, 8].map((d) => hud(Math.max(from, i - d)).art)
        const next = [0, 1, 3, 5].map((d) => hud(i + d).art)
        if (old.some((x) => next.some((y) => likeness(x, y) > 0.5))) continue
        cuts.push({ value: 'ready', from, to: i - 1 })
        from = i
      }
      return [...cuts, { value: 'ready', from, to: s.to }]
    })

    // New cooldown in part k, or right after it when part k is dark.
    const freshAfter = (k: number) => {
      const dark = parts[k]?.value === 'dark'
      if (dark && pts(parts[k].to) - pts(parts[k].from) > 3) return undefined
      const cool = parts[dark ? k + 1 : k]
      if (cool?.value !== 'cooling') return undefined
      return [...fresh].find(([i]) => i >= cool.from - 1 && i <= cool.from + 6)?.[1]
    }
    // E pressed while coming in: never lit, dark at once. A cooldown that was
    // already running shows its digits right away instead.
    const entry = parts[0]?.value === 'dark' ? freshAfter(0) : undefined
    if (entry !== undefined)
      add({ action: 'E', icon: null, cooldown: entry, status: 'observed', reason: 'cooldown' }, a)

    for (let k = 0; k < parts.length; k++) {
      const s = parts[k]
      if (s.value !== 'ready') continue
      const next = parts[k + 1]
      if (!next || next.value === 'hidden') continue
      // Going dark is the press itself. The ring only matters while the icon stays lit.
      const ring = next.value === 'dark' ? null : usingRing(frames, s)
      const press = ring ?? next.from
      const before = steadyArt({
        from: Math.max(s.from, s.to - 8),
        to: Math.max(s.from, press - 1),
      })
      const value = freshAfter(k + 1)
      if (value !== undefined) {
        add(
          {
            action: 'E',
            icon: symbol(slot, before),
            cooldown: value,
            status: 'observed',
            reason: 'cooldown',
          },
          press,
        )
        continue
      }
      // New symbols unfold with an animation for a moment after a cast.
      const recent = (t: number) => t < pts(next.from) && pts(next.from) - t < 1
      const unfolding = gone.some((g) => recent(pts(g.to))) || casts.some((c) => c.slot === slot + 1 && recent(c.pts))
      if (next.value === 'ready' && ring === null && unfolding) continue
      const icon = symbol(slot, before)
      if (next.value === 'ready') {
        add(
          ring === null
            ? { action: 'E', icon, cooldown: null, status: 'unsure', reason: 'icon-swapped' }
            : { action: 'E', icon, cooldown: null, status: 'observed', reason: 'icon-changed' },
          press,
        )
        continue
      }
      const dark = []
      for (let i = next.from; i <= Math.min(next.to, next.from + 40); i++) dark.push(likeness(before, hud(i).art))
      const back = parts[k + 2]?.value === 'ready' ? likeness(before, steadyArt(parts[k + 2])) : 0
      const same = median(dark) > 0.6 || back > 0.8
      if (same && gone.some((g) => recent(pts(g.to)))) continue
      add(
        same
          ? {
              action: 'E',
              icon,
              cooldown: null,
              status: 'unsure',
              reason: 'icon-locked',
            }
          : {
              action: 'E',
              icon,
              cooldown: null,
              status: 'observed',
              reason: 'icon-changed',
            },
        press,
      )
    }
  }
  casts.sort((x, y) => x.pts - y.pts)
  return { party, stretches, casts }
}

// Skills with a cast time keep the icon lit and turn its ring pink from the
// press on. The ring pulses, so most frames, not all, have to be pink.
function usingRing(frames: HudFrame[], s: Span) {
  const values: number[] = []
  for (let i = s.from; i <= s.to; i++) values.push(frames[i].hud.pink)
  const end = frames[s.to].pts
  const first = values.findIndex((_, i) => frames[s.from + i].pts >= end - 1.5)
  const head = values.slice(Math.max(0, first - 5), first + 6)
  const base = Math.min(median(head), median(values.slice(0, 6)))
  const pink = values.map((v) => v >= base + 10)
  if (!pink.slice(-4).some(Boolean) || Math.max(...values.slice(Math.max(0, first))) < base + 20) return null
  for (let i = Math.max(1, first); i < pink.length; i++) {
    const rest = pink.slice(i)
    if (pink[i] && rest.length >= 3 && rest.filter(Boolean).length >= rest.length * 0.7) return s.from + i
  }
  return null
}

const at = (pts: number, start: number) => (pts - start).toFixed(2)
type Landed = { time: number; damage: number }
const landed = (hits: Landed[]) => [
  hits.map((h) => h.time.toFixed(2)).join(','),
  hits.length ? hits.reduce((n, h) => n + h.damage, 0) : '',
]
// hits lists what the member on the field landed during the stretch.
export function fieldTsv(stretches: Stretch[], start: number, log: (Landed & { id: string })[] = []) {
  const lines = stretches.map((s) =>
    [
      at(Math.max(s.pts, start), start),
      at(s.end, start),
      (s.end - Math.max(s.pts, start)).toFixed(2),
      s.id ?? s.name ?? '',
      s.slot,
      ...landed(
        log.filter(
          (h) => h.id === s.id && h.time >= s.pts - start && (h.time < s.end - start || s === stretches.at(-1)),
        ),
      ),
      s.frame,
      s.pts,
    ].join('\t'),
  )
  return ['seconds\tend\tduration\tid\tslot\thits\tdamage\tframe\tpts', ...lines].join('\n') + '\n'
}
// hits needs the replay and stays empty without it. So do the skills that fire on
// switching in, which no key press shows.
export function castsTsv(
  casts: Cast[],
  start: number,
  hits: Landed[][] = [],
  entries: { seconds: number; id: string; hits: Landed[] }[] = [],
) {
  const rows = [
    ...casts.map((c, i) => ({
      seconds: c.pts - start,
      cells: [
        c.id ?? c.name ?? '',
        c.action,
        ...landed(hits[i] ?? []),
        c.icon ?? '',
        c.cooldown ?? '',
        c.status,
        c.reason,
        c.frame,
        c.pts,
      ],
    })),
    ...entries.map((e) => ({
      seconds: e.seconds,
      cells: [e.id, 'Switch-in', ...landed(e.hits), '', '', 'inferred', 'entry', '', ''],
    })),
  ].sort((a, b) => a.seconds - b.seconds)
  const lines = rows.map((r) => [at(r.seconds, 0), ...r.cells].join('\t'))
  return ['seconds\tid\taction\thits\tdamage\ticon\tcooldown\tstatus\treason\tframe\tpts', ...lines].join('\n') + '\n'
}
