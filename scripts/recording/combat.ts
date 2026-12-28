// Pure logic for bridging no-panel floating damage tracks + HUD events into fit.ts
// and generating per-character Rust engine verification reports.

import { type Cast, type HudFrame, partyNames, type Stretch, type Tap } from './hud.ts'
import {
  damageGap,
  type Explained,
  gearCheck,
  type LogHit,
  type Pair,
  script,
  type SimHit,
  type Simulate,
  type Source,
  type Step,
} from './fit.ts'

export interface FloatingHit {
  tid: number
  first_frame: number
  last_frame: number
  peak_frame: number
  first_pts: number
  peak_pts: number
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

export type ObservedCast = Cast & { hold?: boolean }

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

const at60 = (sec: number) => Math.round(sec * 60)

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

/**
 * Clean up floating-number tracks:
 * 0. Drop static UI/timer false positives (continuous lifetime > 130 frames / ~2.17s)
 *    and low-confidence glued 8-digit OCR outliers (>= 10M with conf < 0.75).
 * 1. Stitch broken continuations of the exact same damage text (e.g. camera pan/flash splits one
 *    floating number into two adjacent tracks within a few frames of the previous track's end).
 * 2. Drop truncated OCR fragments (e.g. "709" near "7098") within the same floating-number window.
 */
export function deduplicateFragments(
  floats: FloatingHit[],
  maxFrameGap = 15,
): { kept: FloatingHit[]; dropped: number } {
  // Pass 0: drop static UI counters (e.g. countdown timer "01:39" -> "139" lasting >2s) and glued 8-digit outliers.
  let filteredOut = 0
  const clean: FloatingHit[] = []
  for (const h of floats) {
    const span = h.last_frame - h.first_frame
    if (span > 130 || (h.damage >= 10_000_000 && h.confidence < 0.75)) {
      filteredOut++
      continue
    }
    clean.push(h)
  }

  // Pass 1: stitch broken continuation tracks with identical text within a single floating-number lifetime.
  // Allow a wider gap (up to 36 frames within 60-frame total span) when element_est also matches,
  // which catches floating numbers briefly hidden behind top UI banners (e.g. Xilonen 2929 geo).
  const byTime = [...clean].sort((a, b) => a.first_frame - b.first_frame || b.track_len - a.track_len)
  const stitched: FloatingHit[] = []
  let mergedCount = 0
  for (const cur of byTime) {
    const prev = stitched.find((p) => {
      if (p.text !== cur.text || cur.first_frame <= p.first_frame) return false
      const span = cur.last_frame - p.first_frame
      const gap = cur.first_frame - p.last_frame
      if (gap >= -4 && gap <= 6 && span <= 75) return true
      if (
        p.element_est &&
        p.element_est !== 'unknown' &&
        p.element_est === cur.element_est &&
        gap > 6 &&
        gap <= 36 &&
        span <= 60
      ) {
        return true
      }
      return false
    })
    if (prev) {
      mergedCount++
      prev.last_frame = Math.max(prev.last_frame, cur.last_frame)
      prev.track_len += cur.track_len
      if (cur.confidence > prev.confidence) {
        prev.confidence = cur.confidence
        if (cur.element_est && cur.element_est !== 'unknown') prev.element_est = cur.element_est
      }
      continue
    }
    stitched.push({ ...cur })
  }

  // Pass 2: drop truncated substring fragments within the same window.
  const sorted = [...stitched].sort((a, b) => a.first_frame - b.first_frame || b.text.length - a.text.length)
  const droppedIdx = new Set<number>()
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]
    for (let j = 0; j < sorted.length; j++) {
      if (i === j || droppedIdx.has(j)) continue
      const b = sorted[j]
      if (Math.abs(a.first_frame - b.first_frame) > maxFrameGap) continue
      if (b.text.length > a.text.length && b.text.includes(a.text) && a.confidence <= b.confidence + 0.25) {
        droppedIdx.add(i)
        break
      }
    }
  }
  return {
    kept: sorted.filter((_, i) => !droppedIdx.has(i)).sort((a, b) => a.first_pts - b.first_pts),
    dropped: filteredOut + mergedCount + droppedIdx.size,
  }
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
  options?: { inputActions?: InputAction[]; catalystIds?: Set<string> },
): Promise<{ log: LogHit[]; matchedBase: number; activeFallback: number }> {
  const first = stretches[0].id
  const baseSteps: Step[] = [
    ...stretches.slice(1).map((s): Step => ({ kind: 'swap', frame: at60(s.pts - start), id: s.id })),
    ...casts
      .map((c, idx) => ({ ...c, idx }))
      .filter((c) => c.status === 'observed')
      .map(
        (c): Step =>
          c.action === 'Q'
            ? { kind: 'Q', frame: at60(c.pts - start), id: c.id, cast: c.idx }
            : { kind: 'E', frame: at60(c.pts - start), id: c.id, icon: c.icon, hold: Boolean(c.hold), cast: c.idx },
      ),
  ]

  const baseReplay = await simulate(script(baseSteps, first), Math.ceil(duration) + 2)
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
      const cost = dt * 0.6 + lr.gap + elementPenalty(f.element_est, s.element) + stylePenalty(f.style_est, s.ability)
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
 * Second-pass global verification after fit(): rescue any unmatched floating hit that
 * matches an unpaired replay hit (e.g., off-field or reaction procs triggered by NAs).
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
  for (const p of pairs) {
    if (p.log !== null && p.sim !== null) usedSim.add(p.sim)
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

export function formatCombatReport(params: {
  clipStem: string
  start: number
  end: number
  duration: number
  hudMode?: string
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
    '| 录像帧 | 相对时间 | 角色 | 技能 | 实测飘字 | 暴击档 | 实测/Rust |',
    '| ---: | ---: | :--- | :--- | ---: | :---: | ---: |',
  ]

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
