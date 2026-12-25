// These counterfactuals use one fixed replay and must not change when
// switching the baseline or filtering rows in the main table.
// Freeze the reference population and crit calls used in the original
// comparison. A probe cannot improve its error by dropping matched hits.
export function probeError(rows, probe) {
  const hits = new Map<any, any>(probe.hits.map((h) => [h.ordinal, h]))
  const common = rows.filter((r) => r.status === 'matched' && r.before?.status === 'matched')
  let total = 0,
    error = 0
  for (const r of common) {
    const h = hits.get(r.ordinal)
    if (!h) return null
    const value = r.crit == null ? h.raw : ((r.crit ? h.critical : h.normal) ?? h.raw)
    error += Math.abs(value - r.observed)
    total += r.observed
  }
  return total ? (100 * error) / total : null
}

// Keep the 160-run accounting separate from the seed-1 event diagnostics.
// The remainder also covers missing/extra hits and the rounded HUD total.
export function damageBudget({ rows, mean, reported, duration, iterations, followUps }) {
  const groups = new Map([
    ['三次六命追击', (r) => followUps.ordinals.includes(r.ordinal)],
    ['两次元素爆发', (r) => r.skill.startsWith('永夜将明')],
    ['普攻 · 星超导', (r) => /^第 . 段 · 星超导$/.test(r.skill)],
    ['解封后裁灭 · 星超导', (r) => r.skill.startsWith('苍星圣敕') && r.skill.endsWith('星超导')],
  ])
  let remainder = mean - reported
  const budget = []
  for (const [label, select] of groups) {
    const hits = rows.filter(
      (r) => r.id === 'anastasya' && r.status === 'matched' && r.avgCount === iterations && select(r),
    )
    const delta = hits.reduce((s, r) => s + r.avg - r.observed, 0) / duration
    budget.push({ label, count: hits.length, delta })
    remainder -= delta
  }
  return [...budget, { label: '其余伤害与取整', delta: remainder }]
}
