import {readFileSync} from 'node:fs'
import catalog from '../public/catalog.json' with {type:'json'}
import {appliedSource} from './hit-effects.ts'

const elements = {pyro:'火',hydro:'水',anemo:'风',electro:'雷',cryo:'冰',geo:'岩',dendro:'草',physical:'物理'}
const close = (a,b) => Math.abs(a-b) <= Math.max(1e-9,Math.abs(b)*1e-12)
const weaponNames = new Map(catalog.weapons.map(w => [w.id,w.name]))

const charAscCache = new Map<string, Record<string, any>>()
function charAscStat(member: any) {
  const id = member?.id
  if (!id || member?.level == null) return null
  let byLevel = charAscCache.get(id)
  if (!byLevel) {
    try {
      const raw = JSON.parse(readFileSync(new URL(`../data/characters/${id}.json`, import.meta.url), 'utf8'))
      byLevel = raw.statsByLevel ?? {}
    } catch {
      byLevel = {}
    }
    charAscCache.set(id, byLevel)
  }
  return byLevel[String(member.level)]?.ascensionStat ?? null
}

let weaponSubCache: Map<string, Record<string, any>> | null = null
function weaponSubStat(member: any) {
  const id = member?.weapon
  if (!id || member?.weaponLevel == null) return null
  if (!weaponSubCache) {
    weaponSubCache = new Map()
    try {
      const list = JSON.parse(readFileSync(new URL('../data/weapons.json', import.meta.url), 'utf8'))
      for (const w of list) weaponSubCache.set(w.id, w.statsByLevel ?? {})
    } catch {
      // leave empty
    }
  }
  return weaponSubCache.get(id)?.[String(member.weaponLevel)]?.substat ?? null
}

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

const resSlots = ['def','pyro','hydro','dendro','electro','cryo','anemo','geo','physical']

function modOrigin(key,hit,team,personal) {
  const info = appliedSource(key,hit.index,team,personal)
  if (!info) return {kind:'unknown',source:null,label:'未识别效果'}
  let label = info.label
  if (info.kind === 'weapon' && team[info.source]?.refine) label += ' · 精'+team[info.source].refine
  return {kind:info.kind,source:info.source,label}
}

function enemyResSources(data,hit,team,damageLog,initialEnemy) {
  if (!(hit.damage > 0) || !damageLog || !Array.isArray(initialEnemy)) return []
  const eleSlot = resSlots.indexOf(hit.element)
  if (eleSlot <= 0 || !Number.isFinite(initialEnemy[eleSlot])) return []
  const rows = [{key:'enemy-base-res',kind:'base',source:null,label:'目标基础抗性',value:initialEnemy[eleSlot]}]
  const mods = damageLog.resist_mods
  if (Array.isArray(mods)) {
    for (let i = 0; i + 1 < mods.length; i += 2) {
      const [key, lines] = [mods[i], mods[i+1]]
      if (typeof key !== 'string' || !Array.isArray(lines) || lines[0] !== 'status: added') continue
      if (!lines.includes('ele: '+hit.element)) continue
      const amount = Number(lines.find(s => typeof s === 'string' && s.startsWith('amount: '))?.slice(8))
      if (!Number.isFinite(amount) || !amount) continue
      rows.push({...modOrigin(key,hit,team,false),key,value:amount})
    }
  }
  const sum = rows.reduce((total,row)=>total+row.value,0)
  return Number.isFinite(data.res) && Math.abs(sum - data.res) <= 1e-5 ? rows : []
}

function enemyDefSources(data,hit,team,damageLog,initialEnemy) {
  if (!(hit.damage > 0) || !damageLog || !Array.isArray(initialEnemy)) return []
  const rows = []
  if (Number.isFinite(initialEnemy[0]) && initialEnemy[0]) {
    rows.push({key:'enemy-base-def',kind:'base',source:null,label:'目标基础防御修正',value:initialEnemy[0]})
  }
  const mods = damageLog.def_mods
  if (Array.isArray(mods)) {
    for (let i = 0; i + 1 < mods.length; i += 2) {
      const [key, lines] = [mods[i], mods[i+1]]
      if (typeof key !== 'string' || !Array.isArray(lines) || lines[0] !== 'status: added') continue
      const amount = Number(lines.find(s => typeof s === 'string' && s.startsWith('amount: '))?.slice(8))
      if (!Number.isFinite(amount) || !amount) continue
      rows.push({...modOrigin(key,hit,team,false),key,value:amount})
    }
  }
  if (!rows.length) return []
  const sum = rows.reduce((total,row)=>total+row.value,0)
  return Number.isFinite(data.def_adj) && Math.abs(sum - data.def_adj) <= 1e-5 ? rows : []
}

function baseCritSources(amount: number, hit: any, member: any, statType: 'cr' | 'cd') {
  const base = statType === 'cr' ? 0.05 : 0.5
  const art = Number(((member.stats?.[statType] ?? 0)/100).toFixed(5))
  const propKey = statType === 'cr' ? 'FIGHT_PROP_CRITICAL' : 'FIGHT_PROP_CRITICAL_HURT'
  const ascStat = charAscStat(member)
  const weapStat = weaponSubStat(member)
  const asc = ascStat?.key === propKey && Number.isFinite(ascStat.value) ? ascStat.value : 0
  const weap = weapStat?.key === propKey && Number.isFinite(weapStat.value) ? weapStat.value : 0
  const intrinsic = amount - art
  const rows: any[] = [{key:'char-base-'+statType,kind:'base',source:hit.index,label:'角色基础',value:base}]
  if (Math.abs(base + asc + weap - intrinsic) <= 1e-4) {
    if (asc > 0) rows.push({key:'char-asc-'+statType,kind:'base',source:hit.index,label:'角色突破',value:asc})
    if (weap > 0) {
      const wName = weaponNames.get(member.weapon)
      rows.push({key:'weapon-sub-'+statType,kind:'weapon',source:hit.index,
        label:wName ? wName+' · 副属性' : '武器副属性',value:weap})
    }
  } else if (!close(intrinsic,base)) {
    rows.push({key:'char-weapon-'+statType,kind:'base',source:hit.index,label:'角色突破与武器副属性',value:intrinsic-base})
  }
  if (art) rows.push({key:'artifact-'+statType,kind:'set',source:hit.index,label:'圣遗物主副词条',value:art})
  return rows
}

function tracedCritRows(statType: 'cr' | 'cd', expected: number, raw: any, hit: any, team: any[]) {
  if (!Array.isArray(raw) || !Number.isFinite(expected)) return []
  const member = team[hit.index]
  const rows: any[] = []
  for (const item of raw) {
    if (!Number.isFinite(item?.amount) || typeof item.key !== 'string') return []
    const {key, amount: value} = item
    if (!value) continue
    if (key === 'base-stats' && item.stage === 'base') {
      rows.push(...baseCritSources(value, hit, member, statType))
      continue
    }
    const info = origin(item, hit, team)
    if (!info) return []
    rows.push({...info, key, value})
  }
  const sum = rows.reduce((total, row) => total + row.value, 0)
  const reconciled = statType === 'cr' ? Math.min(1, Math.max(0, sum)) : sum
  return rows.length && Math.abs(reconciled - expected) <= 1e-5 ? rows : []
}

function critSources(data,hit,team,damageLog,initialStats) {
  if (!(hit.damage > 0) || hit.shared || !team[hit.index] || (hit.tag >= 17 && hit.tag <= 29)) return {cr:[],cd:[]}
  const member = team[hit.index]
  let crRows = tracedCritRows('cr', data.cr, data.cr_sources, hit, team)
  let cdRows = tracedCritRows('cd', data.cd, data.cd_sources, hit, team)
  if ((crRows.length && cdRows.length) || !damageLog || !Array.isArray(initialStats)) {
    return {cr:crRows, cd:cdRows}
  }
  const fallbackCr: any[] = []
  const fallbackCd: any[] = []
  if (!crRows.length && Number.isFinite(initialStats[9])) {
    fallbackCr.push(...baseCritSources(initialStats[9], hit, member, 'cr'))
  }
  if (!cdRows.length && Number.isFinite(initialStats[10])) {
    fallbackCd.push(...baseCritSources(initialStats[10], hit, member, 'cd'))
  }
  const scan = (key,lines,personal) => {
    if (typeof key !== 'string' || !Array.isArray(lines) || lines[0] !== 'status: added') return
    for (const s of lines.slice(2)) {
      if (typeof s !== 'string') continue
      if (!crRows.length && s.startsWith('cr: ')) {
        const value = Number(s.slice(4))
        if (Number.isFinite(value) && value) fallbackCr.push({...modOrigin(key,hit,team,personal),key,value})
      } else if (!cdRows.length && s.startsWith('cd: ')) {
        const value = Number(s.slice(4))
        if (Number.isFinite(value) && value) fallbackCd.push({...modOrigin(key,hit,team,personal),key,value})
      }
    }
  }
  for (const key of Object.keys(damageLog).sort()) {
    scan(key,damageLog[key],key.endsWith('-2pc') || key === 'furnace-4pc-atk')
  }
  if (Array.isArray(damageLog.pre_damage_mods)) {
    for (let i = 0; i + 1 < damageLog.pre_damage_mods.length; i += 2) {
      scan(damageLog.pre_damage_mods[i],damageLog.pre_damage_mods[i+1],true)
    }
  }
  if (!crRows.length) {
    const crSum = fallbackCr.reduce((total,row)=>total+row.value,0)
    crRows = fallbackCr.length && Number.isFinite(data.cr) && Math.abs(Math.min(1,Math.max(0,crSum)) - data.cr) <= 1e-5 ? fallbackCr : []
  }
  if (!cdRows.length) {
    const cdSum = fallbackCd.reduce((total,row)=>total+row.value,0)
    cdRows = fallbackCd.length && Number.isFinite(data.cd) && Math.abs(cdSum - data.cd) <= 1e-5 ? fallbackCd : []
  }
  return {cr:crRows, cd:cdRows}
}

export function elevationSources(expected, raw, hit, team) {
  if (!Array.isArray(raw) || !Number.isFinite(expected) || !expected) return []
  return sourceRows('elevation', expected, raw, hit, team)
}

export function hitSources(data,hit,team,context: {damageLog?: any, initialStats?: number[], initialEnemy?: number[]} = {}) {
  const {damageLog,initialStats,initialEnemy} = context
  const {cr,cd} = critSources(data,hit,team,damageLog,initialStats)
  const sources = {
    flat:[],dmg:[],element:[],
    res: enemyResSources(data,hit,team,damageLog,initialEnemy),
    def: enemyDefSources(data,hit,team,damageLog,initialEnemy),
    cr,cd,
    elevation: elevationSources(data.elevation_bonus, data.elevation_sources, hit, team)
  }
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
