import type { ReactNode } from 'react'
import { hitKind, hitLabel } from '@shared/combat/hit-labels.ts'
import { elementNames } from '@shared/labels.ts'

const percent = (n: number) => Number((100 * n).toFixed(2)) + '%'
const factor = (n: number) => '×' + Number(n.toFixed(4))
const finite = Number.isFinite
const sourceKinds = { team: '队伍', skill: '技能', weapon: '武器', set: '圣遗物' }

function BonusSources({ mods, names, totals }: { mods: any[]; names: string[]; totals: any }) {
  if (!mods?.length) return null
  const base = mods.filter((m) => m.key?.startsWith('base-dmg-'))
  const rest = mods.filter((m) => !m.key?.startsWith('base-dmg-'))
  const isReaction = (m) => Object.hasOwn(totals?.reaction_mods ?? {}, m.key)
  const source = (m, i) => (
    <span key={i}>
      <b>{[sourceKinds[m.kind], names[m.source], m.label].filter(Boolean).join(' · ')}</b> {m.detail}
    </span>
  )
  return (
    <span className="bonus-sources">
      {rest.filter(isReaction).map(source)}
      {base.length > 0 && (
        <span>
          <b>基础伤害加成</b>{' '}
          {base.map((m) => names[m.source] + ' ' + m.detail.replace('基础伤害加成 ', '')).join(' · ')}
        </span>
      )}
      {rest.filter((m) => !isReaction(m)).map(source)}
    </span>
  )
}

function contributorItems(p: any, reaction: string) {
  const items: string[] = []
  if (finite(p.react_bonus)) items.push(reaction + ' ' + percent(p.react_bonus))
  if (p.base_damage_bonus) items.push('基础伤害加成 ' + percent(p.base_damage_bonus))
  if (p.elevation) items.push('提升 ' + percent(p.elevation))
  // Mirrors combat.CalcSpecialReactionDmg in both pinned engines.
  if (finite(p.em)) items.push('精通加成 ' + percent((6 * p.em) / (2000 + p.em)))
  if (finite(p.mult)) items.push('权重 ' + percent(p.mult))
  if (p.crit) items.push('暴击')
  return items.join(' · ')
}

function SharedContributions({ hit, names, reaction }: { hit: any; names: string[]; reaction: string }) {
  if (!hit.contributors?.length) return <>缺少各角色的贡献记录</>
  return (
    <>
      {hit.contributors.map((p, i) => (
        <span key={i} className="bonus-person" data-operand={names[p.index]}>
          <b>{names[p.index]}</b>　{contributorItems(p, reaction)}
        </span>
      ))}
      {hit.contributors.map(
        (p, i) =>
          p.applied?.length > 0 && (
            <div key={i} className="bonus-contribution">
              {names[p.index]}的增益来源
              <BonusSources mods={p.applied} names={names} totals={p} />
            </div>
          ),
      )}
    </>
  )
}

/** The recorded operands of one hit, in the order the damage formula uses them. */
function operands(hit: any, group: string, reaction: string) {
  const c = hit.calc
  const special = group === 'stellar' || group === 'lunar'
  const parts: [string, string | number][] = []
  function add(label: string, n: any, format: (n: number) => string | number = percent) {
    if (finite(n)) parts.push([label, format(n)])
  }
  if (c && !hit.shared && special && c.talent !== 0) {
    add(reaction, c.react_bonus)
    add('精通加成', c.em_bonus)
    add('基础伤害加成', c.react_base_dmg_bonus ?? c.base_dmg_bonus)
    add(hit.reaction === 'stellar-conduct' ? '辉域倍率' : '反应系数', c.reaction_coefficient, factor)
  } else if (c && !hit.shared && group === 'ordinary') {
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
  return parts
}

/** Compact summary of the bonuses that actually applied to one recorded hit. */
export function HitBonusSummary({ hit, names }: { hit: any; names: string[] }) {
  const c = hit.calc
  const group = hitKind(hit)
  const special = group === 'stellar' || group === 'lunar'
  const reaction = group === 'stellar' ? '星反应增伤' : '月反应增伤'
  let extra: ReactNode = null
  if (!c) extra = '缺少本击计算记录'
  else if (hit.shared) extra = <SharedContributions hit={hit} names={names} reaction={reaction} />
  else if (special && c.talent === 0) extra = '本段仅含固定伤害，不计反应与精通加成'
  return (
    <div className={'hit-bonus ' + group}>
      <div className="bonus-head">
        <b>{hitLabel(hit)}</b>
        {group !== 'ordinary' && <span className="bonus-excluded">不计普通元素与通用增伤</span>}
      </div>
      <div className="bonus-values">
        {operands(hit, group, reaction).map(([label, value], i) => (
          <span key={i} data-operand={label}>
            {label} <b>{value}</b>
          </span>
        ))}
      </div>
      {extra}
      <BonusSources mods={hit.applied ?? hit.bonuses} names={names} totals={c} />
    </div>
  )
}
