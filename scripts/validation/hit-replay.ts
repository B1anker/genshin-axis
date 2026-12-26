import { parseSample } from '../../lib/sample.ts'
import { observations } from './observations.ts'
import { recorded } from './recorded.ts'

export const ids = Object.keys(recorded.actual)

export function readRun(trace: any) {
  for (const [i, id] of ids.entries()) {
    if (!trace.logs.some((l: any) => l.frame === 0 && l.char_index === i && l.msg === 'stat calc done for ' + id))
      throw Error('角色槽位不符 ' + id)
  }
  const hits = parseSample(trace).hits.filter(
    (h: any) => h.target === 1 && h.damage > 0 && h.frame < recorded.duration * 60,
  )
  const total = hits.reduce((s: number, h: any) => s + h.damage, 0)
  return { trace, hits, total, dps: total / recorded.duration, ...align(observations, hits) }
}

// Monotone sequence alignment within each actor/ability. Maximize coverage
// within a fixed tolerance first, then minimize absolute timing error.
// Damage and crit never enter the objective, including in ties.
export function align(rows: any[], hits: any[], tolerance = 40, roster = ids) {
  const pairs = Array(rows.length).fill(null)
  const used = new Set()
  // The first and last ordinary components of Danica's Q coincide
  // with the stellar components. Never match them to a middle tick.
  const isStar = (id: string, ability: string) => id === 'danica' && ability === 'Burst (Stellar-Conduct)'
  const stars = new Set(rows.filter((r) => isStar(r.id, r.ability)).map((r) => r.t))
  const frames = new Set(hits.filter((h) => isStar(roster[h.index], h.ability)).map((h) => h.frame))
  const group = (id: string, ability: string, paired: boolean) =>
    id + '/' + ability + (id === 'danica' && ability === 'Burst' && paired ? '#paired' : '')
  const groups = Object.groupBy(
    rows.map((r, i) => ({ ...r, i })),
    (r) => group(r.id, r.ability, stars.has(r.t)),
  )
  for (const [name, a] of Object.entries(groups)) {
    if (!a) continue
    const b = hits.filter((h) => group(roster[h.index], h.ability, frames.has(h.frame)) === name)
    const dp = Array.from({ length: a.length + 1 }, () => new Float64Array(b.length + 1))
    const weight = (Math.min(a.length, b.length) + 1) * tolerance + 1
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++) {
        const cost = Math.abs(a[i - 1].t * 60 - b[j - 1].frame)
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1], cost <= tolerance ? dp[i - 1][j - 1] + weight - cost : 0)
      }
    let i = a.length,
      j = b.length
    while (i && j) {
      if (dp[i][j] === dp[i - 1][j]) i--
      else if (dp[i][j] === dp[i][j - 1]) j--
      else {
        const h = b[--j]
        pairs[a[--i].i] = h
        used.add(h)
      }
    }
  }
  return { pairs, extras: hits.filter((h) => !used.has(h)) }
}
