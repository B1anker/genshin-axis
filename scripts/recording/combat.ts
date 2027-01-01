// Pure logic for bridging no-panel floating damage tracks + HUD events into fit.ts
// and generating per-character Rust engine verification reports.

import { type Cast, type HudFrame, partyNames, type Stretch, type Tap } from './hud.ts'
import {
  damageGap,
  type Explained,
  gearCheck,
  inputSteps,
  type LogHit,
  type ObservedCast,
  type ObservedInput,
  observedSteps,
  type Pair,
  script,
  type SimHit,
  type Simulate,
  type Source,
} from './fit.ts'

export interface FloatingHit {
  tid: number
  first_frame: number
  last_frame: number
  peak_frame: number
  first_pts: number
  peak_pts: number
  first_bbox?: number[]
  last_bbox?: number[]
  peak_bbox?: number[]
  temporal_start?: boolean
  parallel_tids?: number[]
  damage: number
  text: string
  element_est: string
  style_est?: 'normal' | 'lunar' | 'stellar'
  track_len: number
  match_votes: number
  vote_share: number
  det_conf: number
  ocr_conf: number
  confidence: number
}

export type { ObservedCast, ObservedInput } from './fit.ts'

// Sword/polearm kits whose engine `allow_charge_without_normal` / `next_queue_item_is_valid`
// always permits a direct Charge without swinging N1 first.
const DIRECT_CHARGE_SWORD_POLEARM = new Set(['arlecchino', 'furina', 'skirk'])

/** Identify sword/polearm characters that require a preceding Normal Attack before Charge in the engine. */
export function needsNormalChargeIds(characters: { id: string; weaponType: string }[]): Set<string> {
  const out = new Set<string>()
  for (const c of characters) {
    const wt = c.weaponType.toLowerCase()
    if ((wt === 'sword' || wt === 'polearm') && !DIRECT_CHARGE_SWORD_POLEARM.has(c.id)) {
      out.add(c.id)
    }
  }
  return out
}

/** Resolve 60fps OBS slot-indexed `InputAction`s into character-attributed `ObservedInput`s within `[start, end]`. */
export function resolveObservedInputs(
  actions: InputAction[] | undefined,
  stretches: Stretch[],
  party: (string | null)[],
  known: Map<string, string>,
  start: number,
  end: number,
): ObservedInput[] {
  if (!actions?.length || !stretches.length) return []
  const slotToId = (slot: number): string | null => {
    const name = party[slot - 1] ?? null
    return (name ? known.get(name) : null) ?? stretches.find((s) => s.slot === slot)?.id ?? null
  }
  const out: ObservedInput[] = []
  for (const a of actions) {
    if (a.pts < start - 0.05 || a.pts > end + 0.05) continue
    const stretch = stretches.find((s) => a.pts >= s.pts - 0.02 && a.pts <= s.end + 0.02)
    const id = stretch?.id ?? slotToId(a.slot)
    if (!id) continue
    out.push({ kind: a.kind, id, pts: a.pts, duration: a.duration, frame: a.frame })
  }
  return out
}

export interface InputAction {
  kind: 'attack' | 'charge' | 'dash' | 'jump'
  key: string
  slot: number
  frame: number
  pts: number
  duration: number
}

export interface NeuralHudCast {
  action: 'E' | 'Q'
  slot: number
  frame: number
  pts: number
  hold?: boolean
  hold_dur?: number
  icon: number | null
  cooldown: number | null
  status: Cast['status']
  reason: Cast['reason'] | 'icon-glow' | 'hold-key' | 'charge-spent'
  confidence?: number
}

export interface NeuralHudPayload {
  meta: Record<string, unknown>
  party_reads: string[][]
  stretches: { slot: number; frame: number; pts: number; end: number }[]
  casts: NeuralHudCast[]
  taps: { slot: number; frame: number; pts: number; confidence?: number }[]
  input_actions?: InputAction[]
}

export interface VisionPayload {
  meta: Record<string, unknown>
  hud: HudFrame[]
  hud_nn?: NeuralHudPayload | null
  floating_hits: FloatingHit[]
}

const normalizeNeuralReason = (reason: NeuralHudCast['reason']): Cast['reason'] =>
  reason === 'icon-glow' || reason === 'hold-key' || reason === 'charge-spent' ? 'icon-flame' : reason

/** Convert a `hud_nn` payload (from HUD v3 or OBS 9-key fusion) into hud.ts structures. */
export function readNeuralHud(
  nn: NeuralHudPayload,
  known: Map<string, string>,
  from = -Infinity,
  to = Infinity,
): { party: (string | null)[]; stretches: Stretch[]; casts: ObservedCast[]; taps: Tap[] } {
  const party = partyNames(nn.party_reads ?? [], known)
  const who = (slot: number) => {
    const name = party[slot - 1] ?? null
    return { slot, name, id: name ? (known.get(name) ?? null) : null }
  }
  const stretches: Stretch[] = nn.stretches
    .filter((s) => s.end >= from && s.pts <= to)
    .map((s) => ({
      ...who(s.slot),
      frame: s.frame,
      pts: Math.max(s.pts, from),
      end: Math.min(s.end, to),
    }))
  const casts: ObservedCast[] = nn.casts
    .filter((c) => c.pts >= from && c.pts <= to)
    .map((c) => ({
      action: c.action,
      ...who(c.slot),
      frame: c.frame,
      pts: c.pts,
      hold: Boolean(c.hold),
      icon: c.icon,
      cooldown: c.cooldown,
      status: c.status,
      reason: normalizeNeuralReason(c.reason),
    }))
  const taps: Tap[] = (nn.taps ?? [])
    .filter((t) => t.pts >= from && t.pts <= to)
    .map((t) => ({ slot: t.slot, id: who(t.slot).id, frame: t.frame, pts: t.pts }))
  return { party, stretches, casts, taps }
}

/** Format 60fps OBS mouse/keyboard actions within [start, end] as a TSV table. */
export function formatObsKeysTsv(actions: InputAction[], party: (string | null)[], start: number, end: number): string {
  const rows = ['time\tframe\tslot\tchar\taction\tkey\tduration_ms']
  for (const a of actions) {
    if (a.pts < start || a.pts > end) continue
    const cname = party[a.slot - 1] ?? `slot${a.slot}`
    rows.push(
      `${(a.pts - start).toFixed(3)}\t${a.frame}\t${a.slot}\t${cname}\t${a.kind}\t${a.key}\t${Math.round(a.duration * 1000)}`,
    )
  }
  return rows.join('\n') + '\n'
}

// Color-adjacent element pairs where HSV heuristics can blur under bright burst glare.
export const CLOSE_ELEMENTS = new Set([
  'cryo/hydro',
  'hydro/cryo',
  'anemo/cryo',
  'cryo/anemo',
  'anemo/dendro',
  'dendro/anemo',
  'geo/pyro',
  'pyro/geo',
])

export function isElementCompatible(est: string, simEl: string): boolean {
  if (!est || est === 'unknown' || est === simEl) return true
  return CLOSE_ELEMENTS.has(`${est}/${simEl}`)
}

export function stylePenalty(styleEst: FloatingHit['style_est'], simAbility: string): number {
  if (!styleEst || styleEst === 'normal') return 0
  const ab = simAbility.toLowerCase()
  const isLunar = ab.includes('lunar') || ab.includes('月')
  const isStellar = ab.includes('stellar') || ab.includes('星')
  if (styleEst === 'lunar') return isLunar ? -0.04 : 0.14
  if (styleEst === 'stellar') return isStellar ? -0.04 : 0.14
  return 0
}

export function elementPenalty(est: string, simEl: string): number {
  if (!est || est === 'unknown' || est === simEl) return 0
  if (CLOSE_ELEMENTS.has(`${est}/${simEl}`)) return 0.06
  return 0.18
}

export function hitLogRatio(
  observed: number,
  sim: SimHit,
): { gap: number; crit: boolean | null; ratio: number } | null {
  const dg = damageGap(observed, sim)
  if (dg) return dg
  if (sim.damage <= 0) return null
  const gap = Math.abs(Math.log(observed / sim.damage))
  return { gap, crit: null, ratio: observed / sim.damage }
}

interface ReachableTier {
  value: number
  element: string
  time: number | null
  sourceFloatIndex?: number
}

function collectReachableTiers(simHits: SimHit[], floats: FloatingHit[], start = 0): ReachableTier[] {
  const tiers: ReachableTier[] = []
  for (const s of simHits) {
    if (!(s.damage > 0)) continue
    const t = s.frame / 60
    tiers.push({ value: s.damage, element: s.element, time: t })
    const { cd, cr } = s.calc ?? {}
    if (!s.shared && s.id !== 'reaction' && typeof s.crit === 'boolean' && Number.isFinite(cd)) {
      const normal = s.damage / (s.crit ? 1 + cd! : 1)
      if ((cr ?? 0.5) < 1) tiers.push({ value: normal, element: s.element, time: t })
      if ((cr ?? 0.5) > 0) tiers.push({ value: normal * (1 + cd!), element: s.element, time: t })
    }
  }

  // Repeated or multi-vote tracks below 4M act as build-consistent anchor tiers
  // for on-field Normal/Charged hits not yet present in the base E/Q replay.
  const counts = new Map<string, number>()
  for (const f of floats) {
    if (f.damage >= 100 && f.damage < 4_000_000) {
      const key = `${f.element_est}:${f.damage}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  for (let i = 0; i < floats.length; i++) {
    const f = floats[i]
    if (f.damage < 100 || f.damage >= 4_000_000) continue
    const count = counts.get(`${f.element_est}:${f.damage}`) ?? 0
    const strongTrack = f.match_votes >= 7 && f.vote_share >= 0.75 && f.confidence >= 0.8
    if (count >= 2 || strongTrack) {
      tiers.push({
        value: f.damage,
        element: f.element_est,
        time: f.first_pts - start,
        sourceFloatIndex: i,
      })
    }
  }
  return tiers
}

/**
 * Use reachable Rust engine damage tiers (plus high-confidence clip anchors) to split or rescue
 * overlapping OCR numbers glued into a single bounding box (e.g. `570458` + `40190` -> `5701998`,
 * `31361` + `2743` -> `313612743` / `31361743`, `2320` -> `232020`, `1020442` -> `11020442`).
 * Any reading already within ~43% (`gap <= 0.36`) of a compatible tier is left untouched.
 */
export function splitGluedFloatingHits(
  floats: FloatingHit[],
  simHits: SimHit[],
  start = 0,
): { floats: FloatingHit[]; splitCount: number; rescuedCount: number } {
  if (!floats.length || (!simHits.length && floats.length < 2)) {
    return { floats, splitCount: 0, rescuedCount: 0 }
  }
  const allTiers = collectReachableTiers(simHits, floats, start)
  if (!allTiers.length) return { floats, splitCount: 0, rescuedCount: 0 }

  let nextTid = floats.reduce((m, f) => Math.max(m, f.tid), 0) + 1
  let splitCount = 0
  let rescuedCount = 0
  const out: FloatingHit[] = []

  for (let fi = 0; fi < floats.length; fi++) {
    const f = floats[fi]
    const text = f.text
    if (text.length < 5) {
      out.push(f)
      continue
    }
    const compat = allTiers.filter(
      (t) => t.sourceFloatIndex !== fi && isElementCompatible(f.element_est, t.element) && t.value > 0,
    )
    if (!compat.length) {
      out.push(f)
      continue
    }

    const relTime = f.first_pts - start
    const minGap = (val: number): number => {
      let best = Infinity
      for (const t of compat) {
        const g = Math.abs(Math.log(val / t.value))
        const timeBias = t.time !== null && Math.abs(relTime - t.time) > 3.0 ? 0.015 : 0
        if (g + timeBias < best) best = g + timeBias
      }
      return best
    }

    const rawGap = minGap(f.damage)
    if (rawGap <= 0.36) {
      out.push(f)
      continue
    }
    const maxTier = compat.reduce((m, t) => Math.max(m, t.value), 0)
    if (f.damage <= maxTier * 1.35 && f.match_votes >= 8 && f.vote_share >= 0.85) {
      out.push(f)
      continue
    }

    // 1. Try 2-way split into two valid damage readings (exact split or 1-digit shared seam)
    let bestPair: { a: string; b: string; valA: number; valB: number; score: number } | null = null
    for (let k = 3; k <= text.length - 2; k++) {
      for (const seam of [0, 1]) {
        const bStart = k - seam
        if (bStart < 1 || text.length - bStart < 3) continue
        const strA = text.slice(0, k)
        const strB = text.slice(bStart)
        if (strA.startsWith('0') || strB.startsWith('0')) continue
        const valA = Number(strA)
        const valB = Number(strB)
        if (valA < 100 || valB < 100) continue
        const gA = minGap(valA)
        const gB = minGap(valB)
        if (gA <= 0.08 && gB <= 0.08) {
          const score = gA + gB + seam * 0.02
          if (!bestPair || score < bestPair.score) {
            bestPair = { a: strA, b: strB, valA, valB, score }
          }
        }
      }
    }

    if (bestPair) {
      const sameEcho = bestPair.valA === bestPair.valB
      const nearbySimCount = simHits.filter(
        (s) => isElementCompatible(f.element_est, s.element) && Math.abs(relTime - s.frame / 60) <= 0.45,
      ).length
      if (sameEcho && nearbySimCount < 2) {
        out.push({ ...f, damage: bestPair.valA, text: bestPair.a })
        rescuedCount++
      } else {
        out.push(
          { ...f, damage: bestPair.valA, text: bestPair.a },
          { ...f, tid: nextTid++, damage: bestPair.valB, text: bestPair.b },
        )
        splitCount++
      }
      continue
    }

    // 2. Try prefix or suffix rescue (trimming glued leading/trailing digits from an adjacent overlap)
    const maxTrim = f.damage > maxTier * 3 ? text.length - 3 : Math.min(3, text.length - 3)
    let bestSingle: { str: string; val: number; gap: number; len: number } | null = null
    for (let trim = 1; trim <= maxTrim; trim++) {
      const coreLen = text.length - trim
      if (coreLen < 3) break
      for (const candStr of [text.slice(0, coreLen), text.slice(trim)]) {
        if (candStr.startsWith('0')) continue
        const val = Number(candStr)
        if (val < 100) continue
        const g = minGap(val)
        if (g > 0.055) continue
        if (
          !bestSingle ||
          (coreLen > bestSingle.len && g <= bestSingle.gap + 0.02) ||
          (coreLen === bestSingle.len && g < bestSingle.gap) ||
          g + 0.02 < bestSingle.gap
        ) {
          bestSingle = { str: candStr, val, gap: g, len: coreLen }
        }
      }
    }

    if (bestSingle) {
      out.push({ ...f, damage: bestSingle.val, text: bestSingle.str })
      rescuedCount++
      continue
    }

    out.push(f)
  }

  return { floats: out, splitCount, rescuedCount }
}

const boxHeight = (box?: number[]) => (box ? box[3] - box[1] : 0)

function boxDistance(a: number[], b: number[]): number {
  const dx = (a[0] + a[2] - b[0] - b[2]) / 2
  const dy = (a[1] + a[3] - b[1] - b[3]) / 2
  return Math.hypot(dx, dy) / Math.max(1, boxHeight(a), boxHeight(b))
}

function isUnreliableTrack(h: FloatingHit): boolean {
  if (h.last_frame - h.first_frame > 130 || (h.damage >= 10_000_000 && h.confidence < 0.75)) return true

  // A timer can change digits before the lifetime cutoff. Its white box
  // stays fixed and includes room for a clock icon, colon and leading zero.
  const { first_bbox: first, peak_bbox: peak, last_bbox: last } = h
  if (first && peak && last && h.element_est === 'physical' && h.text.length <= 4 && h.track_len >= 4) {
    const height = boxHeight(peak)
    const wide = peak[2] - peak[0] > height * h.text.length
    if (wide && [first, last].every((box) => box.every((x, i) => Math.abs(x - peak[i]) < height * 0.15))) {
      return true
    }
  }
  // At the crop boundary a single frame can lose a leading digit or a healing '+'.
  if (peak && h.match_votes === 1 && (peak[0] <= 1 || peak[1] <= 1) && h.confidence < 0.8) return true
  if (h.track_len > 1 && h.match_votes === 1 && h.confidence < 0.5) return true
  // Long OCR strings made up of inconsistent readings of overlapping hits.
  // Require both weak agreement and few votes, even for a very large value.
  const fewVotes = h.text.length >= 6 ? h.match_votes <= 3 : h.match_votes === 1
  return h.text.length >= 5 && fewVotes && h.vote_share < 0.3 && h.confidence < 0.65
}

function areParallel(a: FloatingHit, b: FloatingHit): boolean {
  return Boolean(a.parallel_tids?.includes(b.tid) || b.parallel_tids?.includes(a.tid))
}

/** A tracker hand-off should stay near the shrinking end of the old track. */
function isShrunkenTail(prev: FloatingHit, cur: FloatingHit): boolean {
  const head = boxHeight(cur.first_bbox)
  const gap = cur.first_frame - prev.last_frame
  if (!prev.last_bbox || !cur.first_bbox || head <= 0 || head * 1.6 >= boxHeight(prev.first_bbox)) return false
  if (cur.first_frame <= prev.first_frame || gap > 6 || cur.last_frame - prev.first_frame > 75) return false
  // Two trackers can share one number for a moment as it shrinks. Enemies hit together show equal
  // numbers side by side for longer, or a small one before the first has had time to shrink.
  if (gap < 0) {
    const handover = gap >= -10 && cur.first_frame - prev.first_frame >= 8
    return handover && boxDistance(prev.last_bbox, cur.first_bbox) <= 2.5
  }
  // Allow more displacement when a camera turn spans several samples.
  const maxDistance = Math.min(10, Math.max(1, gap) * 2.5)
  return head <= boxHeight(prev.last_bbox) * 1.2 && boxDistance(prev.last_bbox, cur.first_bbox) <= maxDistance
}

/** Same length with a single digit read differently. */
const isMisread = (a: string, b: string) =>
  a.length === b.length && a.length >= 3 && [...a].filter((c, i) => c !== b[i]).length === 1

/**
 * Several equal hits can overlap, so a tail may belong to an older one than the latest.
 * Its small, fading digits are also the easiest to misread.
 */
function findTailOwner(earlier: FloatingHit[], cur: FloatingHit): FloatingHit | undefined {
  if (cur.temporal_start) return
  return earlier.findLast((prev) => {
    const gap = cur.first_frame - prev.last_frame
    if (gap < 0 || gap > 36 || cur.last_frame - prev.first_frame > 75 || areParallel(prev, cur)) return false
    if (prev.text === cur.text) return isShrunkenTail(prev, cur)
    if (!isMisread(prev.text, cur.text) || cur.match_votes > prev.match_votes) return false
    if (!prev.last_bbox || !cur.first_bbox) return false
    const head = boxHeight(cur.first_bbox)
    const shrunken = head <= boxHeight(prev.last_bbox) * 1.2 && head * 1.6 < boxHeight(prev.first_bbox)
    return shrunken && boxDistance(prev.last_bbox, cur.first_bbox) <= 4
  })
}

function isContinuation(prev: FloatingHit, cur: FloatingHit): boolean {
  if (cur.temporal_start || areParallel(prev, cur)) return false
  if (isShrunkenTail(prev, cur)) return true
  const span = cur.last_frame - prev.first_frame
  const gap = cur.first_frame - prev.last_frame
  if (cur.first_frame <= prev.first_frame || gap < -4 || gap > 36) return false

  // Damage numbers shrink over time. A second full-size pop is a separate hit.
  const tail = boxHeight(prev.last_bbox)
  const head = boxHeight(cur.first_bbox)
  if (tail > 0 && head > tail * 1.6) return false
  if (gap <= 6) {
    // A plunge pans vertically by several text heights in a couple of frames.
    // The old number stays small as it crosses the screen, even after a gap.
    if (
      gap >= 0 &&
      span <= 60 &&
      prev.last_bbox &&
      cur.first_bbox &&
      head > 0 &&
      head <= tail * 1.2 &&
      head * 1.6 < boxHeight(prev.first_bbox) &&
      Math.abs(prev.last_bbox[0] + prev.last_bbox[2] - cur.first_bbox[0] - cur.first_bbox[2]) <= 3 * tail
    )
      return true
    // Short flashes and camera cuts can displace a singleton by a large amount.
    if (
      prev.last_bbox &&
      cur.first_bbox &&
      Math.min(prev.match_votes, cur.match_votes) >= 3 &&
      boxDistance(prev.last_bbox, cur.first_bbox) > (gap < 0 ? 1.5 : 3)
    )
      return false
    return span <= 75
  }
  // The shrinking tail of a hit hidden behind a banner can lose its hue.
  if (span <= 75 && head > 0 && head <= tail && head * 1.6 < boxHeight(prev.first_bbox)) return true
  if (span > 60) return false
  return Boolean(prev.element_est) && prev.element_est !== 'unknown' && prev.element_est === cur.element_est
}

/** Resolve a partial reading against a longer alternative in the same part of the screen. */
function fragmentToDrop(short: FloatingHit, long: FloatingHit, maxGap: number): FloatingHit | undefined {
  if (!long.text.includes(short.text)) return
  const delay = Math.abs(short.first_frame - long.first_frame)
  const overlap = Math.min(short.last_frame, long.last_frame) - Math.max(short.first_frame, long.first_frame)
  const near = short.peak_bbox && long.peak_bbox && boxDistance(short.peak_bbox, long.peak_bbox) <= 2.5
  if (delay > maxGap && !near) return
  if (near === false && short.match_votes >= 3 && long.match_votes >= 3) return

  // A spurious prefix or suffix from an adjacent number must not displace
  // the consistent shorter reading (e.g. two burning ticks in a single box).
  const wide =
    long.peak_bbox && long.peak_bbox[2] - long.peak_bbox[0] > 0.85 * long.text.length * boxHeight(long.peak_bbox)
  if (short.match_votes >= 3 && short.match_votes > long.match_votes) {
    if (
      (overlap >= 0 || delay <= maxGap) &&
      long.confidence < 0.65 &&
      short.confidence > long.confidence &&
      (long.match_votes <= 2 || long.vote_share < 0.35)
    )
      return long
    if (near && overlap >= 0 && wide && long.confidence < 0.7 && long.match_votes <= 3) return long
    // A brief wider box inside a sustained run of small ticks, with no
    // enlargement of its own, can read digits from two neighbouring ticks.
    if (
      near &&
      overlap >= 0 &&
      long.text.length >= short.text.length + 2 &&
      short.element_est === long.element_est &&
      short.confidence > long.confidence &&
      long.last_frame - long.first_frame <= maxGap &&
      long.confidence < 0.75 &&
      long.first_bbox &&
      boxHeight(long.first_bbox) <= 1.3 * boxHeight(long.peak_bbox)
    )
      return long
  }
  if (
    delay > maxGap &&
    (overlap < -maxGap || short.match_votes >= 3 || boxHeight(short.first_bbox) > 1.6 * boxHeight(long.last_bbox))
  )
    return
  if (short.confidence <= long.confidence + 0.25) return short
}

function scaleFrames(h: FloatingHit, by: number): FloatingHit {
  const at = (frame: number) => Math.round(frame * by)
  return { ...h, first_frame: at(h.first_frame), last_frame: at(h.last_frame), peak_frame: at(h.peak_frame) }
}

/**
 * Remove UI noise, stitch occluded tracks, then resolve competing OCR fragments.
 * Every frame limit here counts 1/60 s, so other frame rates are converted first.
 */
export function deduplicateFragments(
  floats: FloatingHit[],
  { maxFrameGap = 15, fps = 60 }: { maxFrameGap?: number; fps?: number } = {},
): { kept: FloatingHit[]; dropped: number } {
  const scale = 60 / fps
  if (Math.abs(scale - 1) > 0.01) {
    const { kept, dropped } = deduplicateFragments(
      floats.map((h) => scaleFrames(h, scale)),
      { maxFrameGap },
    )
    return { kept: kept.map((h) => scaleFrames(h, 1 / scale)), dropped }
  }
  // Never stitch through an intervening new hit of the same value.
  const byTime = floats
    .filter((h) => !isUnreliableTrack(h))
    .sort((a, b) => a.first_frame - b.first_frame || b.track_len - a.track_len)
  const stitched: FloatingHit[] = []
  const tails: FloatingHit[] = []
  const latest = new Map<string, FloatingHit>()
  for (const cur of byTime) {
    const same = latest.get(cur.text)
    const prev = same && isContinuation(same, cur) ? same : findTailOwner(stitched, cur)
    if (prev) {
      tails.push(cur)
      if (cur.parallel_tids) prev.parallel_tids = [...new Set([...(prev.parallel_tids ?? []), ...cur.parallel_tids])]
      if (cur.last_frame >= prev.last_frame) prev.last_bbox = cur.last_bbox
      prev.last_frame = Math.max(prev.last_frame, cur.last_frame)
      prev.track_len += cur.track_len
      prev.match_votes += cur.match_votes
      if (cur.confidence > prev.confidence) {
        prev.confidence = cur.confidence
        if (cur.element_est && cur.element_est !== 'unknown') prev.element_est = cur.element_est
      }
      continue
    }
    const next = { ...cur }
    stitched.push(next)
    latest.set(next.text, next)
  }

  // Compare each pair once. The first frames are ordered, even after stitching.
  const dropped = new Set<FloatingHit>()
  for (let i = 0; i < stitched.length; i++) {
    const a = stitched[i]
    if (dropped.has(a)) continue
    for (let j = i + 1; j < stitched.length; j++) {
      const b = stitched[j]
      if (b.first_frame - a.first_frame > Math.max(maxFrameGap, 60)) break
      if (dropped.has(b) || a.text.length === b.text.length) continue
      const fragment =
        a.text.length < b.text.length ? fragmentToDrop(a, b, maxFrameGap) : fragmentToDrop(b, a, maxFrameGap)
      if (fragment) dropped.add(fragment)
      if (fragment === a) break
    }
  }
  // A tail has moved away from its peak, but can still be cut short by the border or another number.
  for (const h of stitched) {
    if (!dropped.has(h) && tails.some((t) => t.text.length > h.text.length && fragmentToDrop(h, t, maxFrameGap) === h))
      dropped.add(h)
  }
  const kept = stitched
    .filter((h) => !dropped.has(h))
    .sort((a, b) => a.first_pts - b.first_pts || b.text.length - a.text.length)
  return { kept, dropped: floats.length - kept.length }
}

/** Infer Kazuha's mid-air attack per cast, including both presses after a cooldown reset. */
export function inferSkillPlunges(
  casts: ObservedCast[],
  stretches: Stretch[],
  floats: FloatingHit[],
  inputs?: InputAction[],
): ObservedCast[] {
  return casts.map((cast) => {
    if (cast.status !== 'observed' || cast.action !== 'E' || cast.id !== 'kaedeharakazuha') return cast
    const field = stretches.find((s) => s.slot === cast.slot && s.pts <= cast.pts && cast.pts < s.end)
    if (!field) return cast
    const next = casts.find((c) => c.status === 'observed' && c.pts > cast.pts)
    const stop = Math.min(field.end, next?.pts ?? Infinity)
    // Skill -> high plunge in the kit takes 24+36 frames on tap and 58+41 on hold.
    // Allow for HUD sampling and the time until the number becomes legible.
    const landing = cast.pts + (cast.hold ? 99 : 60) / 60
    const pressed = inputs?.some(
      (a) =>
        a.slot === cast.slot &&
        (a.kind === 'attack' || a.kind === 'charge') &&
        a.pts >= cast.pts &&
        a.pts <= Math.min(stop, landing - 0.25),
    )
    if (pressed === false) return cast
    const impact = floats.some((h) => {
      if (h.first_pts >= stop || h.first_pts < landing - 0.15 || h.first_pts > landing + 0.4) return false
      // Anemo can read as Hydro in bright effects. Without a key overlay require
      // a distinct Anemo number rather than a continuation of the ascending hit.
      if (pressed) return ['anemo', 'cryo', 'dendro', 'hydro'].includes(h.element_est)
      return (
        h.element_est === 'anemo' &&
        !floats.some((f) => f.first_pts >= cast.pts && f.first_pts < landing - 0.15 && f.damage === h.damage)
      )
    })
    return impact ? { ...cast, plunge: true } : cast
  })
}

/** Infer combat [start, end] window solely from HUD casts and floating hits (no dummy clock needed). */
export function detectCombatWindow(
  floats: FloatingHit[],
  casts: Cast[],
): { start: number; end: number; duration: number } {
  const firstHitPts = floats[0].first_pts
  const lastHitPts = floats.at(-1).first_pts
  const preCasts = casts.filter(
    (c) => c.status === 'observed' && c.pts >= firstHitPts - 5.0 && c.pts <= firstHitPts + 0.5,
  )
  const start = Math.max(0, preCasts.length ? preCasts[0].pts - 0.15 : firstHitPts - 0.5)
  const end = lastHitPts + 0.35
  return { start, end, duration: +(end - start).toFixed(3) }
}

/**
 * Attribute character ID & element to nameless floating hits:
 * 1. Run a base Rust replay with only observed swaps + E + Q.
 * 2. Greedily match floating hits to base replay hits by (time, damage tier, element).
 * 3. Remaining hits fall back to a unique off-field teammate if the color unambiguously
 *    belongs to that teammate's element, or to the currently on-field character so fit()
 *    can infer Normal/Charged attacks.
 */
export async function attributeFloatingHits(
  floats: FloatingHit[],
  stretches: Stretch[],
  casts: ObservedCast[],
  start: number,
  duration: number,
  simulate: Simulate,
  charElement: Map<string, string>,
  options?: {
    inputActions?: InputAction[]
    observedInputs?: ObservedInput[]
    needsNormal?: ReadonlySet<string>
    catalystIds?: Set<string>
  },
): Promise<{ log: LogHit[]; matchedBase: number; activeFallback: number }> {
  const first = stretches[0].id
  const baseSteps = [
    ...observedSteps(stretches, casts, start),
    ...(options?.observedInputs?.length
      ? inputSteps(stretches, casts, options.observedInputs, start, duration, options.needsNormal)
      : []),
  ]

  let baseReplay: Awaited<ReturnType<Simulate>>
  try {
    baseReplay = await simulate(script(baseSteps, first), Math.ceil(duration) + 2)
  } catch {
    baseReplay = await simulate(script(observedSteps(stretches, casts, start), first), Math.ceil(duration) + 2)
  }
  const simHits = baseReplay.hits.filter((h) => h.damage > 0)

  const cands: { cost: number; fi: number; si: number }[] = []
  for (let fi = 0; fi < floats.length; fi++) {
    const f = floats[fi]
    const t = f.first_pts - start
    for (let si = 0; si < simHits.length; si++) {
      const s = simHits[si]
      const dt = Math.abs(t - s.frame / 60)
      if (dt > 0.55) continue
      if (!isElementCompatible(f.element_est, s.element)) continue
      const lr = hitLogRatio(f.damage, s)
      if (!lr || lr.gap > 0.28) continue
      // Before on-field attacks are fitted, dynamic buffs/stacks can shift off-field damage
      // by ~15-20%; timing proximity must outweigh minor buff differences so a periodic
      // summon tick at t=14.61s does not steal a same-element normal attack at t=14.97s.
      const gapCost = Math.max(0, lr.gap - 0.14) + lr.gap * 0.25
      const cost = dt * 1.15 + gapCost + elementPenalty(f.element_est, s.element) + stylePenalty(f.style_est, s.ability)
      cands.push({ cost, fi, si })
    }
  }
  cands.sort((a, b) => a.cost - b.cost)

  const usedF = new Set<number>()
  const usedS = new Set<number>()
  const assigned = new Map<number, { id: string; element: string }>()
  for (const c of cands) {
    if (usedF.has(c.fi) || usedS.has(c.si)) continue
    usedF.add(c.fi)
    usedS.add(c.si)
    const s = simHits[c.si]
    assigned.set(c.fi, { id: s.id, element: s.element })
  }

  const activeAt = (pts: number): Stretch =>
    stretches.find((s) => pts >= s.pts - 0.1 && pts <= s.end + 0.1) ??
    stretches.reduce((best, s) => (Math.abs(s.pts - pts) < Math.abs(best.pts - pts) ? s : best), stretches[0])

  const inputActions = options?.inputActions ?? []
  const catalystIds = options?.catalystIds
  const hasRecentAttackInput = (f: FloatingHit, active: Stretch) =>
    inputActions.some(
      (a) =>
        (a.kind === 'attack' || a.kind === 'charge') &&
        a.slot === active.slot &&
        a.pts >= f.first_pts - 0.85 &&
        a.pts <= f.first_pts + 0.05,
    )

  const isBriefSupportFragment = (f: FloatingHit, active: Stretch) =>
    f.damage < 1500 &&
    active.end - active.pts < 2.2 &&
    !hasRecentAttackInput(f, active) &&
    casts.some((c) => c.id === active.id && c.pts >= active.pts && c.pts <= active.end)

  const partyIds = [...new Set(stretches.map((s) => s.id).filter(Boolean))]
  const partyByElement = new Map<string, string[]>()
  for (const pid of partyIds) {
    const el = charElement.get(pid)
    if (el) partyByElement.set(el, [...(partyByElement.get(el) ?? []), pid])
  }

  const snapElementToParty = (est: string): string | null => {
    if (est === 'physical') return 'physical'
    if (partyByElement.has(est)) return est
    const fallbackMap: Record<string, string[]> = {
      cryo: ['hydro', 'anemo'],
      hydro: ['cryo'],
      anemo: ['dendro', 'cryo', 'hydro'],
      geo: ['pyro'],
      pyro: ['geo'],
    }
    for (const alt of fallbackMap[est] ?? []) {
      if (partyByElement.has(alt)) return alt
    }
    return null
  }

  let matchedBase = 0
  let activeFallback = 0
  const log: LogHit[] = floats.map((f, fi) => {
    const t = Math.max(0, +(f.first_pts - start).toFixed(3))
    const hit = assigned.get(fi)
    if (hit) {
      matchedBase++
      return { time: t, id: hit.id, element: hit.element, damage: f.damage }
    }
    activeFallback++
    const active = activeAt(f.first_pts)
    const activeEl = charElement.get(active.id) ?? 'physical'
    const snapped = snapElementToParty(f.element_est)
    if (snapped && snapped !== 'physical' && snapped !== activeEl && !CLOSE_ELEMENTS.has(`${snapped}/${activeEl}`)) {
      const owners = partyByElement.get(snapped) ?? []
      if (owners.length === 1) {
        return { time: t, id: owners[0], element: snapped, damage: f.damage }
      }
      if (owners.length > 1) {
        return { time: t, id: 'reaction', element: snapped, damage: f.damage }
      }
    }
    if (isBriefSupportFragment(f, active)) {
      return { time: t, id: 'reaction', element: snapped ?? activeEl, damage: f.damage }
    }
    const canPhysical = !catalystIds?.has(active.id)
    const el = snapped === 'physical' && canPhysical ? 'physical' : activeEl
    return { time: t, id: active.id, element: el, damage: f.damage }
  })

  return { log, matchedBase, activeFallback }
}

/**
 * Second-pass global verification after fit(). Recheck ambiguous Swirls against the
 * final aura changes, then match remaining observations to unused replay hits.
 */
export function rescueCrossActorMatches(
  floats: FloatingHit[],
  log: LogHit[],
  explainedHits: Explained[],
  replayHits: SimHit[],
  pairs: Pair[],
  sources: (Source | null)[] = [],
): number {
  const usedSim = new Set<number>()
  const openSwirls: SimHit[] = []
  const release = (li: number) => {
    explainedHits[li] = { skill: null, source: null, crit: null, ratio: null, status: 'unmatched' }
  }
  for (const p of pairs) {
    if (p.sim === null) continue
    const sim = replayHits[p.sim]
    // fit() treats the owner in a battle log as authoritative and aligns reactions
    // by time alone. Here "reaction" is also a fallback for ambiguous same-color hits.
    if (sim.id === 'reaction' && sim.ability.startsWith('swirl-')) {
      const match = p.log === null ? null : hitLogRatio(log[p.log].damage, sim)
      if (!match || match.gap > 0.2) {
        openSwirls.push(sim)
        if (p.log !== null) release(p.log)
        continue
      }
      explainedHits[p.log].ratio = match.ratio
    }
    if (p.log !== null) usedSim.add(p.sim)
  }
  // A nearby DoT may have taken the Swirl's number in the preliminary replay.
  // Reopen only a mismatched skill when the number fits an available Swirl closely.
  for (const p of pairs) {
    if (p.log === null || p.sim === null || explainedHits[p.log].status !== 'damage') continue
    const kind = explainedHits[p.log].source?.kind
    if (kind !== 'E' && kind !== 'Q') continue
    const hit = log[p.log]
    if (
      openSwirls.some(
        (s) =>
          s.element === hit.element &&
          isElementCompatible(floats[p.log].element_est, s.element) &&
          Math.abs(hit.time - s.frame / 60) <= 0.4 &&
          hitLogRatio(hit.damage, s)?.gap <= 0.02,
      )
    ) {
      release(p.log)
      usedSim.delete(p.sim)
    }
  }

  const cands: { cost: number; li: number; si: number; ratio: number; gap: number; crit: boolean | null }[] = []
  for (let li = 0; li < explainedHits.length; li++) {
    if (explainedHits[li].status !== 'unmatched') continue
    const lh = log[li]
    const fh = floats[li]
    for (let si = 0; si < replayHits.length; si++) {
      if (usedSim.has(si)) continue
      const s = replayHits[si]
      if (s.damage <= 0) continue
      const dt = Math.abs(lh.time - s.frame / 60)
      if (dt > 1.1) continue
      if (!isElementCompatible(fh.element_est, s.element)) continue
      const lr = hitLogRatio(lh.damage, s)
      if (!lr) continue
      if (dt > 0.5 && lr.gap > 0.08) continue
      if (lr.gap > 0.25) continue
      cands.push({
        cost: dt * 0.5 + lr.gap + elementPenalty(fh.element_est, s.element) + stylePenalty(fh.style_est, s.ability),
        li,
        si,
        ratio: lr.ratio,
        gap: lr.gap,
        crit: lr.crit,
      })
    }
  }
  cands.sort((a, b) => a.cost - b.cost)

  const usedL = new Set<number>()
  let rescued = 0
  for (const c of cands) {
    if (usedL.has(c.li) || usedSim.has(c.si)) continue
    usedL.add(c.li)
    usedSim.add(c.si)
    const sim = replayHits[c.si]
    log[c.li].id = sim.id
    log[c.li].element = sim.element
    explainedHits[c.li] = {
      skill: sim.ability,
      source: sources[c.si] ?? null,
      crit: c.crit,
      ratio: c.ratio,
      status: c.gap <= 0.2 ? 'matched' : 'damage',
    }
    rescued++
  }
  return rescued
}

const RESISTANCE_TIERS = [
  { res: 50, ratio: 0.5 / 0.9, label: '50% 高抗（常见于 Boss 护盾/元素抗性阶段）' },
  { res: 70, ratio: 0.3 / 0.9, label: '70% 高抗（常见于元素护盾/高抗机制）' },
  { res: 80, ratio: 0.2 / 0.9, label: '80% 极高抗性' },
  { res: -20, ratio: 1.1 / 0.9, label: '-20% 瘫痪低抗阶段' },
  { res: -40, ratio: 1.2 / 0.9, label: '-40% 瘫痪低抗阶段' },
]

export function detectResistanceShiftHint(hits: Explained[]): string | null {
  const ratios = hits
    .filter((h) => h.status === 'damage' && h.ratio !== null && Number.isFinite(h.ratio))
    .map((h) => h.ratio as number)
  if (ratios.length < 6) return null
  const found: { count: number; tier: (typeof RESISTANCE_TIERS)[number] }[] = []
  for (const tier of RESISTANCE_TIERS) {
    const count = ratios.filter((r) => Math.abs(r - tier.ratio) / tier.ratio <= 0.04).length
    if (count >= 6 || (count >= 5 && count / ratios.length >= 0.2)) found.push({ count, tier })
  }
  if (!found.length) return null
  found.sort((a, b) => b.count - a.count)
  const summary = found
    .slice(0, 2)
    .map(
      ({ count, tier }) =>
        `${count} 笔 ≈ ${(tier.ratio * 100).toFixed(1)}%（约 ${tier.label}，可试 \`--enemy-res ${tier.res}\`）`,
    )
    .join('；')
  return `> 提示：检测到偏离命中集中在抗性档位：${summary}，多为 Boss 阶段抗性变化而非模型错读。`
}

export function formatCombatReport(params: {
  clipStem: string
  start: number
  end: number
  duration: number
  hudMode?: string
  hudLayout?: string
  party: { id: string; name: string }[]
  stretches: Stretch[]
  casts: Cast[]
  attacksCount: number
  floats: FloatingHit[]
  log: LogHit[]
  hits: Explained[]
  rescued: number
  charName: Map<string, string>
}): string {
  const {
    clipStem,
    start,
    end,
    duration,
    hudMode,
    hudLayout,
    party,
    stretches,
    casts,
    attacksCount,
    floats,
    log,
    hits,
    rescued,
    charName,
  } = params
  const nMatched = hits.filter((h) => h.status === 'matched').length
  const nDamage = hits.filter((h) => h.status === 'damage').length
  const nUnmatched = hits.filter((h) => h.status === 'unmatched').length
  const gear = gearCheck(log, hits)

  const lines: string[] = [
    `# 无战报实战 → Rust 引擎核验报告（${clipStem}）`,
    '',
    ...(hudLayout === 'non-pc'
      ? [
          '> 警告：未检测到 PC 键鼠 HUD 按键框（可能为手机触屏或手柄界面），当前 HUD 模型仅支持 PC 键鼠布局，站场与技能事件可能严重缺失。',
          '',
        ]
      : []),
    `- **战斗窗口**：\`${start.toFixed(2)}s ~ ${end.toFixed(2)}s\`（时长 \`${duration.toFixed(2)}s\`）`,
    `- **识别队伍**：${party.map((p) => p.name).join(' / ')}`,
    `- **HUD 动作**${hudMode ? `（模式 \`${hudMode}\`）` : ''}：站场 \`${stretches.length}\` 段，观测 E/Q \`${casts.filter((c) => c.status === 'observed').length}\` 次，Rust 反推普攻/重击 \`${attacksCount}\` 次`,
    `- **飘字逐击核验（共 ${log.length} 击，二次跨角色补齐 ${rescued} 击）**：`,
    `  - \`matched\`（时间 & 伤害误差 ≤ 20%）：**${nMatched}**（${((nMatched / Math.max(1, log.length)) * 100).toFixed(1)}%）`,
    `  - \`damage\`（时间对上但伤害偏离 > 20%）：**${nDamage}**`,
    `  - \`unmatched\`（引擎未找到对应命中，含自伤或潜在机制差异）：**${nUnmatched}**`,
    '',
    '## 各角色实测 / Rust 引擎伤害中位比值（理想 = 100.0%）',
    '',
    '| 角色 | 配对击数 | 实测 / Rust 中位比 | 偏差 |',
    '| :--- | ---: | ---: | ---: |',
    ...gear.map((g) => {
      const pct = (g.ratio * 100).toFixed(2)
      const diff = ((g.ratio - 1) * 100).toFixed(2)
      return `| ${charName.get(g.id) ?? g.id} | ${g.count} | ${pct}% | ${g.ratio >= 1 ? '+' : ''}${diff}% |`
    }),
    '',
    '## 偏差 ≥ 5% 的已配对命中（优先排查增益/倍率/时序）',
    '',
  ]

  const resHint = detectResistanceShiftHint(hits)
  if (resHint) {
    lines.push(resHint, '')
  }
  lines.push(
    '| 录像帧 | 相对时间 | 角色 | 技能 | 实测飘字 | 暴击档 | 实测/Rust |',
    '| ---: | ---: | :--- | :--- | ---: | :---: | ---: |',
  )

  const deviant = hits
    .map((h, i) => ({ h, f: floats[i], l: log[i] }))
    .filter(({ h }) => h.ratio !== null && Math.abs(h.ratio - 1) >= 0.05)
    .sort((a, b) => Math.abs(b.h.ratio - 1) - Math.abs(a.h.ratio - 1))
    .slice(0, 25)

  for (const { h, f, l } of deviant) {
    const tier = h.crit === true ? 'crit' : h.crit === false ? 'normal' : '-'
    lines.push(
      `| ${f.first_frame} | ${l.time.toFixed(2)}s | ${charName.get(l.id) ?? l.id} | ${h.skill ?? '?'} | ${l.damage} | ${tier} | ${(h.ratio * 100).toFixed(1)}% |`,
    )
  }

  lines.push(
    '',
    '## 高置信度未匹配飘字 Top 15（可能是漏机制、未识别切人/普攻，或绽放自伤）',
    '',
    '| 录像帧 | 相对时间 | 飘字数值 | 推断元素 | 置信度 | 追踪帧数 |',
    '| ---: | ---: | ---: | :---: | ---: | ---: |',
  )
  const topUnmatched = hits
    .map((h, i) => ({ h, f: floats[i], l: log[i] }))
    .filter(({ h }) => h.status === 'unmatched')
    .sort((a, b) => b.f.confidence - a.f.confidence)
    .slice(0, 15)

  for (const { f, l } of topUnmatched) {
    lines.push(
      `| ${f.first_frame} | ${l.time.toFixed(2)}s | ${l.damage} | ${f.element_est} | ${f.confidence.toFixed(3)} | ${f.track_len} |`,
    )
  }

  return lines.join('\n') + '\n'
}
