const rate = (v, base) => (Number.isFinite(v) && base > 0 ? (v / base - 1) * 100 : null)
const difference = (r) => (r.status === 'matched' ? rate(r.compared, r.damage) : null)
const skillKey = (r) => r.id + '/' + (r.ability ?? '')
const evidence = (r) => (r.crit == null || !['mark', 'tier'].includes(r.source) ? 'unknown' : r.source)
const uncertain = (r) => r.status !== 'matched' || Math.abs(difference(r)) >= 5
const isCommon = (r) => r.common ?? (r.status === 'matched' && Number.isFinite(r.before) && Number.isFinite(r.compared))

const states = {
  common: ['前后可比', isCommon],
  outliers: ['偏差 ≥ 5% 或未匹配', uncertain],
  timing: ['时差 ≥ 0.1 秒', (r) => Math.abs(r.offset) >= 0.1],
  missing: ['仅原片', (r) => r.status === 'missing'],
  extra: ['仅模拟', (r) => r.status === 'extra'],
}
export function selectAuditRows(rows: any[], { id, ability, source, category, state }: Record<string, any> = {}) {
  return rows.filter(
    (r) =>
      (!id || r.id === id) &&
      (!ability || skillKey(r) === ability) &&
      (!source || (r.status !== 'extra' && source === evidence(r))) &&
      (!category || r.category === category) &&
      (!state || states[state][1](r)),
  )
}
