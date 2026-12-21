import { abilityName } from './ability-names.ts'
import { elementNames, esc, reactions } from './ui.ts'

const percent = (n) => Number((100 * n).toFixed(2)) + '%'
const factor = (n) => '×' + Number(n.toFixed(4))
const finite = Number.isFinite
const types = { team: '队伍', skill: '技能', weapon: '武器', set: '圣遗物' }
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

function sources(mods, names, totals) {
  if (!mods?.length) return ''
  const base = [],
    reaction = [],
    other = []
  for (const m of mods) {
    if (m.key?.startsWith('base-dmg-')) {
      base.push(esc(names[m.source]) + ' ' + esc(m.detail.replace('基础伤害加成 ', '')))
      continue
    }
    const who = [types[m.kind], names[m.source], m.label].filter(Boolean).join(' · ')
    const list = Object.hasOwn(totals?.reaction_mods ?? {}, m.key) ? reaction : other
    list.push('<span><b>' + esc(who) + '</b> ' + esc(m.detail) + '</span>')
  }
  const byActor = base.length ? '<span><b>基础伤害加成</b> ' + base.join(' · ') + '</span>' : ''
  return '<span class="bonus-sources">' + reaction.join('') + byActor + other.join('') + '</span>'
}

export function bonusHtml(hit, names) {
  const c = hit.calc
  const group = hitKind(hit)
  const special = group === 'stellar' || group === 'lunar'
  const reaction = group === 'stellar' ? '星反应增伤' : '月反应增伤'
  const parts = []
  function add(label: string, n: any, format: (n: any) => any = percent) {
    if (finite(n))
      parts.push('<span data-operand="' + esc(label) + '">' + esc(label) + ' <b>' + format(n) + '</b></span>')
  }
  let extra = ''
  if (!c) extra = '缺少本击计算记录'
  else if (hit.shared) {
    const contributions = []
    extra =
      hit.contributors
        ?.map((p) => {
          const items = []
          if (finite(p.react_bonus)) items.push(reaction + ' ' + percent(p.react_bonus))
          if (p.base_damage_bonus) items.push('基础伤害加成 ' + percent(p.base_damage_bonus))
          if (p.elevation) items.push('提升 ' + percent(p.elevation))
          // Mirrors combat.CalcSpecialReactionDmg in both pinned engines.
          if (finite(p.em)) items.push('精通加成 ' + percent((6 * p.em) / (2000 + p.em)))
          if (finite(p.mult)) items.push('权重 ' + percent(p.mult))
          if (p.crit) items.push('暴击')
          const who = esc(names[p.index])
          if (p.applied?.length)
            contributions.push(
              '<div class="bonus-contribution">' + who + '的增益来源' + sources(p.applied, names, p) + '</div>',
            )
          return (
            '<span class="bonus-person" data-operand="' + who + '"><b>' + who + '</b>　' + items.join(' · ') + '</span>'
          )
        })
        .join('') || '缺少各角色的贡献记录'
    extra += contributions.join('')
  } else if (special && c.talent === 0) {
    extra = '本段仅含固定伤害，不计反应与精通加成'
  } else if (special) {
    add(reaction, c.react_bonus)
    add('精通加成', c.em_bonus)
    add('基础伤害加成', c.react_base_dmg_bonus ?? c.base_dmg_bonus)
    add(hit.reaction === 'stellar-conduct' ? '辉域倍率' : '反应系数', c.reaction_coefficient, factor)
  } else if (group === 'ordinary') {
    add((elementNames[hit.element] ?? '其他') + '伤加成', c.ele_per)
    add('通用及技能增伤', c.bonus_dmg - c.ele_per)
    add('增伤合计', c.bonus_dmg)
    if (c.amp_mult_total) {
      add('精通增幅', c.em_bonus)
      add('反应加成', c.react_bonus)
      add('总增幅', c.amp_mult_total, factor)
    }
  }
  if (c?.flat_dmg) add(group === 'transform' ? '反应基础伤害' : '附加伤害', c.flat_dmg, (n) => Number(n.toFixed(2)))
  if (c?.elevation_bonus) add('提升', c.elevation_bonus)
  if (hit.crit) add('暴伤', c?.cd)
  add('实际抗性', c?.res)
  if (c?.ignore_def) add('无视防御', c.ignore_def)
  if (c?.def_adj && !(c.ignore_def >= 1)) add('防御修正', c.def_adj)
  const note = group === 'ordinary' ? '' : '<span class="bonus-excluded">不计普通元素与通用增伤</span>'
  return `<div class="hit-bonus ${group}">
    <div class="bonus-head"><b>${esc(hitLabel(hit))}</b>${note}</div>
    <div class="bonus-values">${parts.join('')}</div>${extra}${sources(hit.applied ?? hit.bonuses, names, c)}
  </div>`
}
