import { abilityName } from './ability-names.ts'
import { elementNames, reactions } from '../labels.ts'

const groups = {
  stellar: ['stellar-conduct', 'stellar-swirl', 'stellar-swirl-shared'],
  lunar: ['lunarcharged', 'lunarcharged-shared', 'lunarbloom', 'lunarcrystallize', 'lunarcrystallize-shared'],
}

// Use the damage tag, never the aura it triggered or the actor's element.
export function hitKind(hit) {
  if (hit.reaction?.startsWith('stellar-')) return 'stellar'
  if (hit.reaction?.startsWith('lunar')) return 'lunar'
  return hit.tag >= 17 && hit.tag <= 29 ? 'transform' : 'ordinary'
}

export function hitLabel(hit) {
  const name = reactions[hit.reaction] ?? (hit.reaction ? '其他反应' : '')
  const elem = elementNames[hit.element] ?? '其他'
  if (hitKind(hit) === 'ordinary') return ['普通' + elem + '伤', name].filter(Boolean).join(' · ')
  const transform = reactions[hit.transformReaction]
  if (transform && name && name !== transform) return transform + ' · ' + name
  return (transform || name || elem + '伤') + (hit.shared ? ' · 共算' : '')
}

function hitTagLabel(tag) {
  if (tag === 4 || tag === 5) return '战技 E'
  if (tag === 6) return '爆发 Q'
  if (tag === 1 || tag === 38) return '普攻'
  if (tag === 2 || tag === 39) return '重击'
  if (tag === 3) return '下落'
  if (tag === 7) return '圣遗物'
  if (tag === 8) return '武器'
  return ''
}

export function hitSourceName(hit, char) {
  const name = abilityName(char?.id ?? char, hit.ability, hit.tag)
  const prefix = hitTagLabel(hit.tag)
  if (!prefix) return name
  if (prefix === '战技 E') {
    if (name === '元素战技') return '战技 E'
    if (name === '长按战技') return '长按战技 E'
  } else if (prefix === '爆发 Q' && name === '元素爆发') {
    return '爆发 Q'
  } else if (
    (prefix === '普攻' && /^(普攻|普通攻击)/.test(name)) ||
    (prefix === '重击' && name.startsWith('重击')) ||
    (prefix === '下落' && /(下落|下坠)/.test(name)) ||
    ((prefix === '圣遗物' || prefix === '武器') && name.startsWith(prefix))
  ) {
    return name
  }
  return prefix + ' · ' + name
}

// Name the actual source for direct hits; reaction hits keep their reaction label.
export function hitSourceLabel(hit, char) {
  const label = hitLabel(hit)
  if (hit.shared || hitKind(hit) !== 'ordinary') return label
  return hitSourceName(hit, char) + ' · ' + label.replace(/^普通/, '')
}

// Keep the row layout stable across frames. A generic swirl modifier may also
// affect Stellar Swirl, even in a party that cannot deal that type of damage.
export function reactionRows({ hits }) {
  const used = new Set(hits.map((h) => h.reaction + (h.shared ? '-shared' : '')))
  const rows = []
  for (const [group, keys] of Object.entries(groups)) {
    const label = group === 'stellar' ? '星反应增伤' : '月反应增伤'
    const active = keys.filter((k) => used.has(k))
    if (!active.length) rows.push([label, null, true, group])
    for (const k of active) {
      const type = k.replace(/-shared$/, '')
      const shared = k !== type
      const mode = shared ? '共算' : active.includes(type + '-shared') ? '直伤' : ''
      rows.push([reactions[type] + mode, k, true, group])
    }
  }
  return rows
}
