import {appliedSource} from './hit-effects.mjs'

const elements = {pyro:'火',hydro:'水',anemo:'风',electro:'雷',cryo:'冰',geo:'岩',dendro:'草',physical:'物理'}
const close = (a,b) => Math.abs(a-b) <= Math.max(1e-9,Math.abs(b)*1e-12)

// Inputs must reproduce the observed increment before the UI can present a
// formula. Never solve for a missing stat or stack count from the final damage.
function sourceFormula({key,amount,stat,value,rate,stacks,factor,extra=0}) {
  if (!Number.isFinite(rate)) return
  if (['atk','def','em','hp','heal'].includes(stat) && Number.isFinite(value)) {
    if (stacks !== undefined && !Number.isFinite(stacks)) return
    if (close(value*rate*(stacks ?? 1),amount))
      return stacks === undefined ? {stat,value,rate} : {stat,value,rate,stacks}
  } else if ([stacks,factor,extra].every(Number.isFinite) && close((stacks*rate+extra)*factor,amount)) {
    return {stacks,rate,factor,extra,...(key==='starcallerswatch-buff' ? {unit:'精炼'} : {})}
  }
}

// BaseStats contains artifact rolls together with intrinsic stats. Only the
// goblet can contribute an elemental/physical bonus among the artifact rolls.
function baseSources(amount,hit,member,group) {
  const {element,index:source} = hit
  const stat = element === 'physical' ? 'phys%' : element+'%'
  // Match prepare()'s decimal conversion when the player enters a custom roll.
  const goblet = group === 'element' ? Number(((member.stats?.[stat] ?? 0)/100).toFixed(5)) : 0
  const rows = []
  if (!Number.isFinite(goblet) || goblet < 0 || goblet > amount+1e-9) return []
  if (goblet) rows.push({key:'goblet',kind:'set',source,label:elements[element]+'伤杯',value:goblet})
  if (!close(amount,goblet)) rows.push({key:'base-stats',kind:'base',source,
    label:'角色与武器基础属性',value:amount-goblet})
  return rows
}

function origin(item,hit,team) {
  const {key,stage,source} = item
  if (source != null && (!Number.isInteger(source) || !team[source])) return
  if (stage === 'skill' && (key === 'skill-flat' || key === 'skill-snapshot')) {
    return {kind:'skill',source:source ?? hit.index,label:key === 'skill-flat' ? '攻击自带附加值' : '技能快照增伤'}
  }
  const personal = stage === 'attack' || key.endsWith('-2pc') || key === 'ohc-4pc'
  const daysPast = /^waves-of-days-past-([a-z]+)$/.exec(key)
  const info = daysPast ? appliedSource('sodp-4pc',team.findIndex(c=>c.id===daysPast[1]),team,true) :
    appliedSource(key,hit.index,team,personal)
  if (!info) return {kind:'unknown',source:source ?? null,label:'未识别效果'}
  if (source != null && info.source != null && source !== info.source) return
  const owner = source ?? info.source
  let label = info.label
  if (key.startsWith('scroll-4pc-')) label += key.includes('-nightsoul-') ? ' · 夜魂加成' : ' · 触发反应'
  if (info.kind === 'weapon' && team[owner]?.refine) label += ' · 精'+team[owner].refine
  return {kind:info.kind,source:owner,label}
}

// Only the observer's unrounded numeric records are eligible. The formatted
// snapshot strings and timeline intervals are not exact per-hit amounts.
function sourceRows(group,expected,raw,hit,team) {
  if (!Array.isArray(raw) || !Number.isFinite(expected) || !expected) return []
  const rows = []
  for (const item of raw) {
    if (!Number.isFinite(item?.amount) || typeof item.key !== 'string') return []
    const {key,amount:value} = item
    if (!value) continue
    if (key === 'base-stats' && item.stage === 'base') {
      const base = baseSources(value,hit,team[hit.index],group)
      if (!base.length) return []
      rows.push(...base)
      continue
    }
    const info = origin(item,hit,team)
    if (!info) return []
    const formula = sourceFormula(item)
    rows.push({...info,key,value,...(formula ? {formula} : {})})
  }
  const sum = rows.reduce((total,row)=>total+row.value,0)
  return close(sum,expected) ? rows : []
}

export function hitSources(data,hit,team) {
  const sources = {flat:[],dmg:[],element:[]}
  if (!(hit.damage > 0) || hit.shared || !team[hit.index]) return sources
  // FlatDmg already includes transformation and Catalyze damage. They have
  // their own calculation steps, including simultaneous Electro Swirl.
  const extra = data.flat_dmg - (data.reaction_flat ?? 0) - (data.secondary_reaction?.reaction_flat ?? 0)
  sources.flat = sourceRows('flat',extra,data.flat_sources,hit,team)
  if (hit.tag < 16) {
    sources.dmg = sourceRows('dmg',data.bonus_dmg-data.ele_per,data.dmg_sources,hit,team)
    sources.element = sourceRows('element',data.ele_per,data.element_sources,hit,team)
  }
  return sources
}
