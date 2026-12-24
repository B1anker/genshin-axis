import { aggregate, build as defaultBuild, mainOptions, subOptions } from './builds.ts'

// Mean of the two middle 5-star roll tiers (matching builds.mjs / KQMS)
export const rollValues = {
  hp: 253.94,
  'hp%': 4.955,
  atk: 16.535,
  'atk%': 4.955,
  def: 19.675,
  'def%': 6.195,
  em: 19.815,
  er: 5.505,
  cr: 3.305,
  cd: 6.605,
}

export const flatStats = new Set(['hp', 'atk', 'def', 'em'])
export const subCap = (key) => (key === 'hp' ? 2000 : flatStats.has(key) ? 150 : 50)
export const roundStat = (key, val) => +Math.max(0, Number(val) || 0).toFixed(flatStats.has(key) ? 1 : 2)

export const quickMainKeys = ['hp', 'atk', 'hp%', 'atk%', 'def%', 'em', 'er', 'cr', 'cd', 'heal']

export function pieceMetrics(piece) {
  let cv = 0
  let rolls = 0
  const byKey = {}
  for (const [k, raw] of piece?.subs ?? []) {
    const v = Number(raw) || 0
    if (!k || v <= 0) continue
    if (k === 'cr') cv += 2 * v
    else if (k === 'cd') cv += v
    const r = rollValues[k] ? v / rollValues[k] : 0
    rolls += r
    byKey[k] = (byKey[k] ?? 0) + r
  }
  return { cv: +cv.toFixed(1), rolls: +rolls.toFixed(1), byKey }
}

export function buildMetrics(pieces) {
  let subCv = 0
  let totalRolls = 0
  const subTotals = {}
  const rollsByKey = {}
  for (const p of pieces ?? []) {
    const m = pieceMetrics(p)
    subCv += m.cv
    totalRolls += m.rolls
    for (const [k, raw] of p.subs ?? []) {
      const v = Number(raw) || 0
      if (!k || v <= 0) continue
      subTotals[k] = +((subTotals[k] ?? 0) + v).toFixed(4)
      rollsByKey[k] = +((rollsByKey[k] ?? 0) + (rollValues[k] ? v / rollValues[k] : 0)).toFixed(2)
    }
  }
  const agg = aggregate(pieces ?? [])
  const totalCv = +((agg.cr ?? 0) * 2 + (agg.cd ?? 0)).toFixed(1)
  return {
    subCv: +subCv.toFixed(1),
    totalCv,
    totalRolls: +totalRolls.toFixed(1),
    subTotals,
    rollsByKey,
  }
}

export function extractSubstatRolls(pieces) {
  const { subTotals } = buildMetrics(pieces)
  const out: Record<string, number> = {}
  for (const k of subOptions) {
    out[k] = subTotals[k] ? Math.round(subTotals[k] / rollValues[k]) : 0
  }
  return out
}

// Pack desired aggregate substat totals into 5 valid pieces that satisfy lib/config.mjs.
export function packStatsIntoPieces(mains: string[], targetSubTotals: Record<string, number>, mainValues?: number[]) {
  const pieces = mains.map((main, i) => {
    const safeMain = Object.hasOwn(mainOptions[i], main) ? main : Object.keys(mainOptions[i])[0]
    const maxVal = mainOptions[i][safeMain]
    const val = mainValues?.[i] != null ? Math.max(0, Math.min(maxVal, Number(mainValues[i]) || 0)) : maxVal
    return { main: safeMain, value: roundStat(safeMain, val), subs: [] as [string, number][] }
  })

  const warnings: string[] = []
  const entries: [string, number][] = Object.entries(targetSubTotals ?? {})
    .map(([k, v]): [string, number] => [k, Number(v) || 0])
    .filter(([k, v]) => subOptions.includes(k) && v > 1e-6)
    .sort((a, b) => b[1] / subCap(b[0]) - a[1] / subCap(a[0]))

  for (const [key, total] of entries) {
    const cap = subCap(key)
    const eligible = pieces.filter((p) => p.main !== key && p.subs.length < 4)
    if (!eligible.length) {
      warnings.push(`副词条槽位已满，未能分配 ${key}`)
      continue
    }
    const maxCapacity = eligible.length * cap
    const actualTotal = Math.min(total, maxCapacity)
    if (total > maxCapacity + 0.05) {
      warnings.push(`${key} 副词条超出 5 件合法上限，已截断至 ${roundStat(key, maxCapacity)}`)
    }
    // Distribute across the fewest pieces needed when small, or spread cleanly to stay well under per-piece cap
    const needed = Math.max(1, Math.ceil(actualTotal / cap))
    const chosen = eligible
      .slice()
      .sort((a, b) => a.subs.length - b.subs.length)
      .slice(0, Math.min(eligible.length, Math.max(needed, Math.min(eligible.length, 4))))
    let remaining = actualTotal
    chosen.forEach((p, idx) => {
      const left = chosen.length - idx
      const share = idx === chosen.length - 1 ? remaining : Math.min(cap, remaining / left)
      const val = roundStat(key, Math.min(cap, share))
      if (val > 0) {
        p.subs.push([key, val])
        remaining = Math.max(0, remaining - val)
      }
    })
  }

  for (const p of pieces) {
    const used = new Set([p.main, ...p.subs.map(([k]) => k)])
    for (const k of subOptions) {
      if (p.subs.length >= 4) break
      if (!used.has(k)) {
        p.subs.push([k, 0])
        used.add(k)
      }
    }
    while (p.subs.length < 4) p.subs.push([subOptions[0], 0])
  }
  return { pieces, warnings }
}

export function packSubstatRolls(mains: string[], rollCounts: Record<string, number>, mainValues?: number[]) {
  const totals = {}
  for (const [k, count] of Object.entries(rollCounts ?? {})) {
    const n = Number(count) || 0
    if (n > 0 && rollValues[k]) totals[k] = n * rollValues[k]
  }
  return packStatsIntoPieces(mains, totals, mainValues)
}

export const quickSubKeys = ['cr', 'cd', 'atk%', 'hp%', 'def%', 'em', 'er']

export const artifactRollTiers = [
  { id: 'kqms20', label: 'KQMS · 20 有效词条', rolls: 20, desc: '社区标准 20 词条分配（含常规双暴与充能）' },
  { id: 'grad24', label: '小毕业 · 24 有效词条', rolls: 24, desc: '常见刷本小毕业水准' },
  { id: 'top30', label: '大毕业 · 30 有效词条', rolls: 30, desc: '高配双暴与有效属性' },
]

// Generate a sensible roll distribution for a character given a target effective roll budget.
export function suggestedRollsForChar(charMeta, mains, targetRolls = 24, db) {
  const sample = defaultBuild(charMeta, db)
  const baseRolls = extractSubstatRolls(sample.pieces)
  const effective = ['cr', 'cd', 'er', 'em', 'atk%', 'hp%', 'def%']
  const weighted = effective.map((k): [string, number] => [k, baseRolls[k] || 0]).filter(([, n]) => n > 0)
  const sum = weighted.reduce((acc, [, n]) => acc + n, 0) || 1
  const out = Object.fromEntries(subOptions.map((k) => [k, 0]))
  let assigned = 0
  for (const [k, n] of weighted) {
    const scaled = Math.max(0, Math.round((n / sum) * targetRolls))
    out[k] = scaled
    assigned += scaled
  }
  // Adjust rounding difference on the highest-priority stat
  if (weighted.length && assigned !== targetRolls) {
    const topKey = weighted.slice().sort((a, b) => b[1] - a[1])[0][0]
    out[topKey] = Math.max(0, out[topKey] + (targetRolls - assigned))
  }
  // Respect non-conflicting capacity per stat
  for (const k of subOptions) {
    const eligibleCount = mains.filter((m) => m !== k).length
    const maxRolls = Math.floor((eligibleCount * subCap(k)) / rollValues[k])
    if (out[k] > maxRolls) out[k] = maxRolls
  }
  return out
}

export const teamTierPresets = [
  { id: 'kqms20', label: '全队 0命 · KQMS 20词条', cons: 0, talents: [9, 9, 9], rolls: 20 },
  { id: 'grad24', label: '全队 0命 · 小毕业 24词条', cons: 0, talents: [9, 9, 9], rolls: 24 },
  { id: 'c2_30', label: '全队 2命 · 大毕业 30词条', cons: 2, talents: [9, 9, 9], rolls: 30 },
  { id: 'c6_30', label: '全队 6命 · 满天赋 30词条', cons: 6, talents: [10, 10, 10], rolls: 30 },
]

export function applyTeamTier(team, tierId, db) {
  const tier = teamTierPresets.find((t) => t.id === tierId)
  if (!tier) return team
  return team.map((member) => {
    const charMeta = db.characters.find((c) => c.id === member.id)
    if (!charMeta) return member
    const mains = member.pieces.map((p) => p.main)
    const rolls = suggestedRollsForChar(charMeta, mains, tier.rolls, db)
    const { pieces } = packSubstatRolls(mains, rolls)
    return {
      ...member,
      level: 90,
      cons: charMeta.id === 'aloy' ? 0 : tier.cons,
      talents: [...tier.talents],
      pieces,
    }
  })
}
