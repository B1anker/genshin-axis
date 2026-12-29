import { dec } from '../format.ts'
const rarity = (item) => item.rarity ?? Math.max(...item.rarities)
export function orderedGear<T extends { id: string; name: string; effects?: string[] }>(
  items: T[],
  selected: string,
  excluded = '',
  recommended: string[] = [],
) {
  const ranks = new Map(recommended.map((id, index) => [id, index]))
  const rank = (id: string) => ranks.get(id) ?? recommended.length
  return items
    .filter((item) => item.id !== excluded)
    .sort(
      (a, b) =>
        rank(a.id) - rank(b.id) ||
        Number(b.id === selected) - Number(a.id === selected) ||
        rarity(b) - rarity(a) ||
        a.name.localeCompare(b.name, 'zh'),
    )
}
export const maxLevel = (w) => (w.rarity < 3 ? 70 : 90)
export const maxRefine = (w) => w.maxRefine ?? (w.effects?.length || 1)
export function weaponInfo(item) {
  const level = maxLevel(item)
  const stats = item.statsByLevel[level]
  const s = stats.substat
  return {
    level,
    atk: Math.round(stats.atk),
    stat: s?.name ?? '',
    value: !s ? '' : s.isPercent ? dec(s.displayValue) + '%' : Math.round(s.displayValue),
  }
}
const normalize = (s) => s.toLowerCase().replace(/[\s·「」'.-]/g, '')
const traits = {
  暴击: '暴击率 暴击伤害',
  双暴: '暴击率 暴击伤害',
  爆伤: '暴击伤害',
  暴伤: '暴击伤害',
  充能: '元素充能效率',
  精通: '元素精通',
  草套: '深林的记忆',
  风套: '翠绿之影',
  冰套: '冰风迷途的勇士',
  勇者套: '烬城勇者绘卷',
  绘卷套: '烬城勇者绘卷',
  宗室套: '昔日宗室之仪',
  绝缘套: '绝缘之旗印',
  华馆套: '华馆梦醒形骸记',
  猎人套: '逐影猎人',
  剧团套: '黄金剧团',
  黑曜套: '黑曜秘典',
}
/** `keywords` holds the original name and stat when the catalog is shown in another language. */
const names = (item) => [item.name, item.id, ...(item.keywords ?? [])].join(' ')
export function gearSearchText(item) {
  const info = item.rarity
    ? [weaponInfo(item).stat, item.passive, ...item.effects]
    : item.bonuses.map((b) => b.description)
  return normalize([names(item), ...info].join(' '))
}
export function matchingGear(items, query, filter, searchIndex?: Record<string, string>) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter((item) => {
    if (filter && (filter === 'low' ? rarity(item) > 2 : rarity(item) !== Number(filter))) return false
    if (!terms.length) return true
    const text = searchIndex?.[item.id] ? normalize(names(item)) + searchIndex[item.id] : gearSearchText(item)
    return terms.every(
      (t) =>
        text.includes(normalize(t)) ||
        (Object.hasOwn(traits, t) && traits[t].split(' ').some((alias) => text.includes(alias))),
    )
  })
}
