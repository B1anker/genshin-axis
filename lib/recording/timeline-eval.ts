// Pure action-timeline normalization and evaluation metrics for video timeline reconstruction.
// Measures how accurately a reconstructed timeline recovers switches, E/Q casts, on-field
// normal/charged/plunge combos, movement cancels, 60Hz field occupancy, and replay DPS.

import type { CombatReportData } from './combat-report.ts'

export type TimelineActionKind = 'swap' | 'E' | 'Q' | 'attack' | 'charge' | 'plunge' | 'dash' | 'jump'

export interface TimelineAction {
  frame: number
  time: number
  id: string
  kind: TimelineActionKind
  hold?: boolean
}

export interface ActionMatchPair {
  truthIndex: number
  predIndex: number
  dtSec: number
}

export interface ActionKindMetrics {
  truthCount: number
  predCount: number
  matched: number
  missed: number
  extra: number
  precision: number
  recall: number
  f1: number
  maeMs: number
}

export interface TimelineTolerances {
  swapSec: number
  castSec: number
  attackSec: number
  moveSec: number
}

export interface TimelineEvalInput {
  name: string
  duration: number
  truthInitialActive: string
  predInitialActive: string
  truthActions: TimelineAction[]
  predActions: TimelineAction[]
  truthDps?: number
  predDps?: number
  tolerances?: Partial<TimelineTolerances>
}

export interface TimelineEvalResult {
  name: string
  duration: number
  tolerances: TimelineTolerances
  fieldAgreement: number
  eHoldMatched: number
  eHoldTotal: number
  eHoldAccuracy: number | null
  activeTurns: number
  exactComboTurns: number
  stretchComboExactRate: number
  comboCountL1Error: number
  byKind: Record<TimelineActionKind, ActionKindMetrics>
  macroSkeleton: ActionKindMetrics
  microCombos: ActionKindMetrics
  combatCore: ActionKindMetrics
  allActions: ActionKindMetrics
  truthDps: number | null
  predDps: number | null
  dpsRatio: number | null
  dpsError: number | null
}

export const DEFAULT_TIMELINE_TOLERANCES: TimelineTolerances = {
  swapSec: 0.35,
  castSec: 0.45,
  attackSec: 0.35,
  moveSec: 0.35,
}

const ALL_KINDS: TimelineActionKind[] = ['swap', 'E', 'Q', 'attack', 'charge', 'plunge', 'dash', 'jump']
const MACRO_KINDS: TimelineActionKind[] = ['swap', 'E', 'Q']
const MICRO_KINDS: TimelineActionKind[] = ['attack', 'charge', 'plunge']
const CORE_KINDS: TimelineActionKind[] = ['swap', 'E', 'Q', 'attack', 'charge', 'plunge']

export interface ReplayActionLike {
  frame: number
  id: string
  action: string
  variant?: string
}

/** Normalize raw `axis-rust` replay actions into canonical `TimelineAction` events. */
export function actionsFromReplay(actions: ReplayActionLike[], untilSec = Infinity): TimelineAction[] {
  const maxFrame = Number.isFinite(untilSec) ? Math.round(untilSec * 60) : Infinity
  const out: TimelineAction[] = []
  let active = ''
  for (const a of actions) {
    if (a.frame > maxFrame) continue
    if (a.variant?.endsWith('_entry')) continue
    const time = +(a.frame / 60).toFixed(4)
    if (a.action === 'swap') {
      if (a.id === active) continue
      active = a.id
      out.push({ frame: a.frame, time, id: a.id, kind: 'swap' })
    } else if (a.action === 'skill' || /^unseal[1-4]$/.test(a.action)) {
      active ||= a.id
      out.push({ frame: a.frame, time, id: a.id, kind: 'E', hold: false })
    } else if (a.action === 'hold') {
      active ||= a.id
      out.push({ frame: a.frame, time, id: a.id, kind: 'E', hold: true })
    } else if (a.action === 'burst') {
      active ||= a.id
      out.push({ frame: a.frame, time, id: a.id, kind: 'Q' })
    } else if (a.action === 'attack' || a.action === 'aim') {
      active ||= a.id
      out.push({ frame: a.frame, time, id: a.id, kind: 'attack' })
    } else if (a.action === 'charge' || a.action === 'final') {
      active ||= a.id
      out.push({ frame: a.frame, time, id: a.id, kind: 'charge' })
    } else if (a.action === 'high_plunge' || a.action === 'low_plunge') {
      active ||= a.id
      out.push({ frame: a.frame, time, id: a.id, kind: 'plunge' })
    } else if (a.action === 'dash') {
      active ||= a.id
      out.push({ frame: a.frame, time, id: a.id, kind: 'dash' })
    } else if (a.action === 'jump') {
      active ||= a.id
      out.push({ frame: a.frame, time, id: a.id, kind: 'jump' })
    }
  }
  return out
}

/**
 * Parse hand-annotated `actions.tsv` (such as `examples/validation/recording/actions.tsv`)
 * into canonical `TimelineAction` events on the combat clock.
 */
export function actionsFromAnnotatedTsv(
  tsv: string,
  knownNames: ReadonlyMap<string, string>,
  untilSec = Infinity,
): { initialActive: string; actions: TimelineAction[] } {
  const lines = tsv.trim().split(/\r?\n/).filter(Boolean)
  const actions: TimelineAction[] = []
  let initialActive = ''
  for (const line of lines) {
    const cols = line.split('\t')
    if (cols.length < 6) continue
    const sec = Number(cols[3])
    if (!Number.isFinite(sec)) continue
    if (sec > untilSec) continue
    const charName = cols[4].trim()
    const id = knownNames.get(charName) ?? charName
    const label = cols[5].trim()
    const frame = Math.round(sec * 60)
    const time = +sec.toFixed(4)

    if (!initialActive && !label.startsWith('切入')) {
      initialActive = id
    }
    if (label.startsWith('切入')) {
      if (!initialActive) initialActive = id
      actions.push({ frame, time, id, kind: 'swap' })
    } else if (label.includes('爆发')) {
      actions.push({ frame, time, id, kind: 'Q' })
    } else if (label.includes('战技') || label.startsWith('解封')) {
      actions.push({ frame, time, id, kind: 'E', hold: label.includes('长按') })
    } else if (label.includes('下落')) {
      actions.push({ frame, time, id, kind: 'plunge' })
    } else if (label.includes('重击')) {
      actions.push({ frame, time, id, kind: 'charge' })
    } else if (label.startsWith('普攻')) {
      actions.push({ frame, time, id, kind: 'attack' })
    } else if (label.includes('冲刺') || label.includes('闪避')) {
      actions.push({ frame, time, id, kind: 'dash' })
    } else if (label.includes('跳跃')) {
      actions.push({ frame, time, id, kind: 'jump' })
    }
  }
  return { initialActive, actions: actions.sort((a, b) => a.time - b.time) }
}

/** Extract canonical `TimelineAction` events directly from a `CombatReportData` payload (`combat.json`). */
export function actionsFromCombatReport(report: CombatReportData): {
  initialActive: string
  actions: TimelineAction[]
} {
  const initialActive = report.stretches[0]?.id ?? report.party[0]?.id ?? ''
  const actions: TimelineAction[] = []
  for (const s of report.stretches.slice(1)) {
    actions.push({ frame: Math.round(s.start * 60), time: s.start, id: s.id, kind: 'swap' })
  }
  for (const c of report.casts) {
    if (c.action === 'Switch-in') continue
    if (c.status !== 'observed' && c.status !== 'inferred') continue
    actions.push({
      frame: Math.round(c.time * 60),
      time: c.time,
      id: c.id,
      kind: c.action,
      hold: c.action === 'E' ? Boolean(c.hold) : undefined,
    })
  }
  for (const a of report.attacks) {
    const low = a.name.toLowerCase()
    const kind: TimelineActionKind = low.includes('plunge')
      ? 'plunge'
      : low.includes('charge') || low.includes('equitable') || low.includes('flamestrider')
        ? 'charge'
        : 'attack'
    actions.push({ frame: Math.round(a.time * 60), time: a.time, id: a.id, kind })
  }
  const slotToId = new Map(report.party.map((p) => [p.slot, p.id]))
  for (const k of report.obsKeys) {
    if (k.action !== 'dash' && k.action !== 'jump') continue
    const stretch = report.stretches.find((s) => k.time >= s.start - 0.05 && k.time <= s.end + 0.05)
    const id = stretch?.id ?? slotToId.get(k.slot) ?? ''
    if (!id) continue
    actions.push({ frame: Math.round(k.time * 60), time: k.time, id, kind: k.action })
  }
  const order: Record<TimelineActionKind, number> = {
    swap: 0,
    E: 1,
    Q: 1,
    dash: 2,
    jump: 2,
    attack: 3,
    charge: 3,
    plunge: 3,
  }
  actions.sort((a, b) => a.time - b.time || order[a.kind] - order[b.kind])
  return { initialActive, actions }
}

/**
 * Order-preserving alignment maximizing matched count first and minimizing total |dt| second,
 * subject to |pred.time - truth.time| <= tolSec.
 */
export function matchOrderedTimestamps(truthTimes: number[], predTimes: number[], tolSec: number): ActionMatchPair[] {
  const n = truthTimes.length
  const m = predTimes.length
  if (!n || !m) return []

  const w = m + 1
  const count = new Int32Array((n + 1) * w)
  const err = new Float64Array((n + 1) * w)
  const move = new Uint8Array((n + 1) * w) // 1: skip truth, 2: skip pred, 3: pair

  const better = (c1: number, e1: number, c2: number, e2: number) => c1 > c2 || (c1 === c2 && e1 < e2 - 1e-12)

  for (let i = 1; i <= n; i++) move[i * w] = 1
  for (let j = 1; j <= m; j++) move[j] = 2

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const idx = i * w + j
      // Start with skip truth
      let bestC = count[(i - 1) * w + j]
      let bestE = err[(i - 1) * w + j]
      let bestM = 1

      // Skip pred
      const cSkipP = count[i * w + (j - 1)]
      const eSkipP = err[i * w + (j - 1)]
      if (better(cSkipP, eSkipP, bestC, bestE)) {
        bestC = cSkipP
        bestE = eSkipP
        bestM = 2
      }

      // Pair (i-1, j-1) if within tolerance
      const dt = Math.abs(predTimes[j - 1] - truthTimes[i - 1])
      if (dt <= tolSec + 1e-9) {
        const cPair = count[(i - 1) * w + (j - 1)] + 1
        const ePair = err[(i - 1) * w + (j - 1)] + dt
        if (better(cPair, ePair, bestC, bestE)) {
          bestC = cPair
          bestE = ePair
          bestM = 3
        }
      }

      count[idx] = bestC
      err[idx] = bestE
      move[idx] = bestM
    }
  }

  const pairs: ActionMatchPair[] = []
  let i = n
  let j = m
  while (i > 0 && j > 0) {
    const mCode = move[i * w + j]
    if (mCode === 3) {
      pairs.push({
        truthIndex: i - 1,
        predIndex: j - 1,
        dtSec: predTimes[j - 1] - truthTimes[i - 1],
      })
      i--
      j--
    } else if (mCode === 1) {
      i--
    } else {
      j--
    }
  }
  return pairs.reverse()
}

function finalizeMetrics(truthCount: number, predCount: number, absErrorsSec: number[]): ActionKindMetrics {
  const matched = absErrorsSec.length
  const missed = Math.max(0, truthCount - matched)
  const extra = Math.max(0, predCount - matched)
  const precision = predCount > 0 ? matched / predCount : truthCount === 0 ? 1 : 0
  const recall = truthCount > 0 ? matched / truthCount : 1
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0
  const maeMs = matched > 0 ? (absErrorsSec.reduce((a, b) => a + b, 0) / matched) * 1000 : 0
  return { truthCount, predCount, matched, missed, extra, precision, recall, f1, maeMs }
}

function buildFieldTimeline60Hz(initialActive: string, actions: TimelineAction[], totalFrames: number): string[] {
  const swaps = actions.filter((a) => a.kind === 'swap').sort((a, b) => a.frame - b.frame)
  const timeline = Array.from<string>({ length: totalFrames + 1 })
  let cur = initialActive
  let si = 0
  for (let f = 0; f <= totalFrames; f++) {
    while (si < swaps.length && swaps[si].frame <= f) {
      cur = swaps[si].id
      si++
    }
    timeline[f] = cur
  }
  return timeline
}

function toleranceForKind(kind: TimelineActionKind, tol: TimelineTolerances): number {
  if (kind === 'swap') return tol.swapSec
  if (kind === 'E' || kind === 'Q') return tol.castSec
  if (kind === 'dash' || kind === 'jump') return tol.moveSec
  return tol.attackSec
}

/** Evaluate a reconstructed combat action timeline against a ground-truth action timeline. */
export function evaluateTimeline(input: TimelineEvalInput): TimelineEvalResult {
  const tolerances: TimelineTolerances = { ...DEFAULT_TIMELINE_TOLERANCES, ...input.tolerances }
  const duration = Math.max(0.1, input.duration)
  const totalFrames = Math.max(1, Math.round(duration * 60))

  const truthField = buildFieldTimeline60Hz(input.truthInitialActive, input.truthActions, totalFrames)
  const predField = buildFieldTimeline60Hz(input.predInitialActive, input.predActions, totalFrames)
  let agreeFrames = 0
  for (let f = 0; f <= totalFrames; f++) {
    if (truthField[f] && truthField[f] === predField[f]) agreeFrames++
  }
  const fieldAgreement = agreeFrames / (totalFrames + 1)

  const errorsByKind = new Map<TimelineActionKind, number[]>()
  for (const k of ALL_KINDS) errorsByKind.set(k, [])

  let eHoldMatched = 0
  let eHoldTotal = 0

  const ids = new Set<string>([...input.truthActions.map((a) => a.id), ...input.predActions.map((a) => a.id)])

  for (const kind of ALL_KINDS) {
    const tol = toleranceForKind(kind, tolerances)
    const errs = errorsByKind.get(kind)!
    for (const id of ids) {
      const tList = input.truthActions.filter((a) => a.kind === kind && a.id === id)
      const pList = input.predActions.filter((a) => a.kind === kind && a.id === id)
      if (!tList.length && !pList.length) continue
      const pairs = matchOrderedTimestamps(
        tList.map((a) => a.time),
        pList.map((a) => a.time),
        tol,
      )
      for (const p of pairs) {
        errs.push(Math.abs(p.dtSec))
        if (kind === 'E' && tList[p.truthIndex].hold !== undefined) {
          eHoldTotal++
          if (Boolean(pList[p.predIndex].hold) === Boolean(tList[p.truthIndex].hold)) {
            eHoldMatched++
          }
        }
      }
    }
  }

  const byKind = {} as Record<TimelineActionKind, ActionKindMetrics>
  for (const kind of ALL_KINDS) {
    const tCount = input.truthActions.filter((a) => a.kind === kind).length
    const pCount = input.predActions.filter((a) => a.kind === kind).length
    byKind[kind] = finalizeMetrics(tCount, pCount, errorsByKind.get(kind)!)
  }

  const aggregateKinds = (kinds: TimelineActionKind[]): ActionKindMetrics => {
    let tCount = 0
    let pCount = 0
    const errs: number[] = []
    for (const k of kinds) {
      tCount += byKind[k].truthCount
      pCount += byKind[k].predCount
      errs.push(...errorsByKind.get(k)!)
    }
    return finalizeMetrics(tCount, pCount, errs)
  }

  // Per-stretch combo completeness on truth on-field turns
  const truthSwaps = input.truthActions.filter((a) => a.kind === 'swap').sort((a, b) => a.time - b.time)
  const turns: { id: string; start: number; end: number }[] = []
  let curId = input.truthInitialActive
  let curStart = 0
  for (const sw of truthSwaps) {
    if (sw.time > curStart + 0.02) turns.push({ id: curId, start: curStart, end: sw.time })
    curId = sw.id
    curStart = sw.time
  }
  if (duration > curStart + 0.02) turns.push({ id: curId, start: curStart, end: duration })

  const isSwing = (k: TimelineActionKind) => k === 'attack' || k === 'charge' || k === 'plunge'
  let activeTurns = 0
  let exactComboTurns = 0
  let totalTruthSwings = 0
  let totalSwingDiff = 0
  for (const t of turns) {
    const tSwings = input.truthActions.filter(
      (a) => a.id === t.id && isSwing(a.kind) && a.time >= t.start - 0.05 && a.time < t.end + 0.05,
    ).length
    if (tSwings === 0) continue
    const pSwings = input.predActions.filter(
      (a) => a.id === t.id && isSwing(a.kind) && a.time >= t.start - 0.15 && a.time < t.end + 0.15,
    ).length
    activeTurns++
    if (pSwings === tSwings) exactComboTurns++
    totalTruthSwings += tSwings
    totalSwingDiff += Math.abs(pSwings - tSwings)
  }

  const stretchComboExactRate = activeTurns > 0 ? exactComboTurns / activeTurns : 1
  const comboCountL1Error = totalTruthSwings > 0 ? totalSwingDiff / totalTruthSwings : 0

  const hasTruthMovement = byKind.dash.truthCount + byKind.jump.truthCount > 0
  const allKinds = hasTruthMovement ? ALL_KINDS : CORE_KINDS

  const truthDps = input.truthDps !== undefined && Number.isFinite(input.truthDps) ? input.truthDps : null
  const predDps = input.predDps !== undefined && Number.isFinite(input.predDps) ? input.predDps : null
  const dpsRatio = truthDps && truthDps > 0 && predDps !== null ? predDps / truthDps : null
  const dpsError = dpsRatio !== null ? Math.abs(dpsRatio - 1) : null

  return {
    name: input.name,
    duration,
    tolerances,
    fieldAgreement,
    eHoldMatched,
    eHoldTotal,
    eHoldAccuracy: eHoldTotal > 0 ? eHoldMatched / eHoldTotal : null,
    activeTurns,
    exactComboTurns,
    stretchComboExactRate,
    comboCountL1Error,
    byKind,
    macroSkeleton: aggregateKinds(MACRO_KINDS),
    microCombos: aggregateKinds(MICRO_KINDS),
    combatCore: aggregateKinds(CORE_KINDS),
    allActions: aggregateKinds(allKinds),
    truthDps,
    predDps,
    dpsRatio,
    dpsError,
  }
}

const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(1)}%`)

/** Render one or more `TimelineEvalResult`s into a Markdown benchmark table. */
export function formatTimelineEvalMarkdown(
  results: TimelineEvalResult[],
  title = '实战动作时间轴还原基准报告',
): string {
  const lines: string[] = [
    `# ${title}`,
    '',
    '| 用例 / 模式 | 站场一致率 | 大轴骨架 F1 (切人/E/Q) | 站场连段 F1 (A/Z/下落) | 核心总动作 F1 | 时间 MAE | 连段段数误差 | 回放 DPS 偏差 |',
    '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  for (const r of results) {
    const dpsDiff = r.dpsRatio === null ? '—' : `${r.dpsRatio >= 1 ? '+' : ''}${((r.dpsRatio - 1) * 100).toFixed(2)}%`
    lines.push(
      `| ${r.name} | ${pct(r.fieldAgreement)} | ${pct(r.macroSkeleton.f1)} (${r.macroSkeleton.matched}/${r.macroSkeleton.truthCount}) | ${pct(r.microCombos.f1)} (${r.microCombos.matched}/${r.microCombos.truthCount}) | **${pct(r.combatCore.f1)}** | ${r.combatCore.maeMs.toFixed(0)}ms | ${pct(r.comboCountL1Error)} | ${dpsDiff} |`,
    )
  }

  if (results.length === 1) {
    const r = results[0]
    lines.push(
      '',
      '## 分动作明细',
      '',
      '| 动作类型 | 真值数 | 预测数 | 匹配 | 漏检 | 多报 | 召回率 | 精确率 | F1 | 时间 MAE |',
      '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    )
    for (const k of ALL_KINDS) {
      const m = r.byKind[k]
      if (!m.truthCount && !m.predCount) continue
      lines.push(
        `| \`${k}\` | ${m.truthCount} | ${m.predCount} | ${m.matched} | ${m.missed} | ${m.extra} | ${pct(m.recall)} | ${pct(m.precision)} | ${pct(m.f1)} | ${m.maeMs.toFixed(0)}ms |`,
      )
    }
  }
  return lines.join('\n') + '\n'
}
