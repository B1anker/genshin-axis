import supported from '../engine/cmd/axis/capabilities.json' with { type: 'json' }

// Keep persistent keys independent of which controls this build exposes.
const savedHexerei = new Set(['fischl','sucrose','razor','mona','durin','varka','nicole','prune','lohen','venti','klee','albedo'])
const savedRevelation = new Set(['cyno','diona','qiqi','wriothesley','yaemiko','yumemizukimizuki'])
const cap = {hexerei:new Set(supported.hexerei), revelation:new Set(supported.revelation)}

const moonsign = new Set(['flins', 'ineffa', 'aino', 'lauma', 'columbina', 'jahoda', 'illuga', 'zibai', 'linnea'])
const stellar = ['odette', 'sandrone', 'aethercryo', 'luminecryo', 'anastasya']
const conduct = [...stellar, 'mitya', 'danica']
const swirl = [...stellar, 'vesna']
export const enablesStellarConduct = (team: any[]) => team.some(c => conduct.includes(c.id))
export const enablesStellarSwirl = (team: any[]) => team.some(c => swirl.includes(c.id))

const conversions: [string, string[], string, string][] = [
  ['lunarcharged', ['flins', 'ineffa', 'columbina'], 'hydro', 'electro'],
  ['lunarbloom', ['lauma', 'columbina'], 'hydro', 'dendro'],
  ['lunarcrystallize', ['zibai', 'linnea', 'columbina'], 'hydro', 'geo'],
  ['stellar-conduct', conduct, 'cryo', 'electro'],
  ['stellar-swirl', swirl, 'cryo', 'anemo'],
]

const resonance: Record<string, string> = {
  pyro: '双火 · 攻击力 +25%',
  hydro: '双水 · 生命值 +25%',
  cryo: '双冰 · 冰附着或冻结时暴击率 +15%',
  electro: '双雷 · 反应产球',
  dendro: '双草 · 精通 +50，反应后追加',
  anemo: '双风 · 体力消耗和冷却降低',
  geo: '双岩 · 条件增伤与减岩抗',
}

export function switches(id: string): Record<string, string> {
  if (cap.hexerei.has(id)) return { hexerei: '已完成魔导课业' }
  if (cap.revelation.has(id)) return { revelation: '启用角色的星反应强化' }
  if (/^(aether|lumine)/.test(id)) {
    return {
      base_atk_buff: '须弥主线加成',
      skirk_story_buff: '丝柯克传说任务加成',
      true_moon_story_buff: '真月剧情加成',
    }
  }
  return {}
}

export function allowedSwitches(id: string): Record<string, string> {
  const keys = switches(id)
  if (savedHexerei.has(id)) keys.hexerei = '已完成魔导课业'
  if (savedRevelation.has(id)) keys.revelation = '启用角色的星反应强化'
  return keys
}

// Enabling reaction conversion is separate from Moonsign, and neither
// guarantees a reaction. Observations come from the winning plan's means.
export function coverage(team: any[], best?: any) {
  const ids = new Set(team.map(c => c.id))
  const counts = Object.create(null)
  for (const { element } of team) counts[element] = (counts[element] ?? 0) + 1
  const labels = Object.keys(resonance)
    .filter(k => counts[k] >= 2)
    .map(k => resonance[k])
  const warnings: string[] = []
  const moons = team.filter(c => moonsign.has(c.id)).length
  if (moons) labels.push(moons >= 2 ? '月兆 · 满辉' : '月兆 · 初辉')
  const unlocked = conversions.filter(([, owners]) => owners.some(id => ids.has(id)))
  if (moons && !unlocked.some(([key]) => key.startsWith('lunar'))) labels.push('未开启月反应转换')
  const reactions = []
  for (const [key, , a, b] of unlocked) {
    const mean = best?.characters.reduce((sum: number, c: any) => sum + (c.reactions[key] ?? 0), 0)
    if ((counts[a] && counts[b]) || mean > 0) reactions.push({ key, mean })
  }
  if (unlocked.some(([key]) => key.startsWith('stellar')) && !reactions.some(r => r.key.startsWith('stellar')))
    labels.push(counts.cryo ? '星反应缺少雷或风' : '星反应缺少冰')
  const magic = team.filter(c => cap.hexerei.has(c.id))
  const learned = magic.filter(c => c.unlocks?.hexerei !== false).length
  if (magic.length) labels.push('魔导 ' + learned + ' 人 · ' + (learned >= 2 ? '满足双魔导' : '未达双魔导'))
  if (team.some(c => c.id === 'beidou' && c.cons === 6) && conduct.some(id => ids.has(id))) {
    warnings.push('当前引擎未计入北斗六命在星超导状态下的冰抗降低与精通加成。')
  }
  return { labels, reactions, warnings }
}
