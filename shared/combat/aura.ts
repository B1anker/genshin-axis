import { elementNames } from '../labels.ts'

const bottoms = new Map(
  Object.entries({ ...elementNames, 'dendro-fuel': '燃料', quicken: '原激化', frozen: '冻结', burning: '燃烧' }),
)
const units = (value) => (value > 0 && value < 0.025 ? '<0.001U' : +(value / 25).toFixed(3) + 'U')

// ActiveAuraString uses nil for an empty aura. Missing telemetry is distinct.
export function auraText(array) {
  if (array === null || (Array.isArray(array) && !array.length)) return '无'
  if (!Array.isArray(array)) return '未记录'
  return array
    .map((text) => {
      const match = /^([a-z-]+):\s*([0-9]+(?:\.[0-9]+)?)$/.exec(text)
      return match ? (bottoms.get(match[1]) ?? match[1]) + ' ' + units(+match[2]) : String(text)
    })
    .join(' + ')
}

// A change in remaining units alone is not a switch of aura. Do not lose
// coexisting elements or count two differently ordered lists as a change.
export function auraChanged(hit) {
  const keys = (list) =>
    list
      .map((v) => v.split(':')[0])
      .sort()
      .join('/')
  return !!hit.aura && keys(hit.aura.before) !== keys(hit.aura.after)
}
