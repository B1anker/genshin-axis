import { localizeElement, localizeReaction } from '@/lib/i18n'
import { fmt } from '@shared/format.ts'
import '@/lib/locales/audit'

export const finite = Number.isFinite
export const number = (n) => (finite(n) ? fmt(n) : '—')
export const seconds = (n, t, digits = 2) => (finite(n) ? t('audit.rec.seconds', { n: n.toFixed(digits) }) : '—')
export const percent = (n) =>
  !finite(n) ? '—' : (n > 0 ? '+' : '') + n.toFixed(n && Math.abs(n) < 0.005 ? 4 : 2) + '%'
export const relative = (value, base) => (finite(value) && base > 0 ? ((value - base) * 100) / base : null)
export const subtract = (a, b) => (finite(a) && finite(b) ? +(a - b).toFixed(4) : null)

export const signed = (n) =>
  finite(n) ? (n > 0 ? '+' : '') + (n || 0).toLocaleString('en-US', { maximumFractionDigits: 4 }) : '—'

export const critText = (r, t) =>
  r.observed == null
    ? t('audit.rec.crit.noVideo')
    : r.crit == null
      ? t('audit.rec.crit.unknown')
      : t(r.crit ? 'audit.rec.crit.inferredCrit' : 'audit.rec.crit.inferredNonCrit')

export const simCrit = (r, t) => (r?.simCrit == null ? '' : t(r.simCrit ? 'audit.common.crit' : 'audit.common.nonCrit'))
export const warnCls = (n) => (finite(n) && Math.abs(n) >= 5 ? 'text-[#b4441f] font-semibold' : '')
export const elementName = (r) => (r.element ? localizeElement(r.element) : '')
export const reactionName = (r) => (r.reaction ? localizeReaction(r.reaction) : '')
export const byTime = (a, b) => (a.t ?? a.simT ?? a.before?.simT) - (b.t ?? b.simT ?? b.before?.simT)
export const hitValue = (r, basis) => (basis === 'c6' ? r?.c6Mean : basis === 'avg' ? r?.avg : r?.compared)
export const hitGap = (r, basis) => subtract(hitValue(r, basis), r.observed)
export const hitRate = (r, basis) => relative(hitValue(r, basis), r.observed)

export function hitResult(r, basis) {
  if (r.observed == null) return r.status
  return finite(hitValue(r, basis)) ? 'matched' : 'missing'
}

export function downloadCsv(csv, filename) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.href = url
  a.download = filename + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
