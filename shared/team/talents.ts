// gcsim v2.52.1: NormalCon, SkillCon and BurstCon in internal/characters.
// Most characters improve skill at C3 and burst at C5. These groups reverse
// the order or replace one of the upgrades with a normal attack upgrade.
const burstThenSkill = new Set([
  'aetheranemo',
  'aethercryo',
  'aetherelectro',
  'aethergeo',
  'aino',
  'amber',
  'anastasya',
  'danica',
  'baizhu',
  'barbara',
  'candace',
  'charlotte',
  'chongyun',
  'cyno',
  'dahlia',
  'dehya',
  'diona',
  'dori',
  'durin',
  'eula',
  'flins',
  'furina',
  'ganyu',
  'illuga',
  'jahoda',
  'jean',
  'kamisatoayaka',
  'kaveh',
  'keqing',
  'kujousara',
  'lauma',
  'lisa',
  'lumineanemo',
  'luminecryo',
  'lumineelectro',
  'luminegeo',
  'lynette',
  'mavuika',
  'mika',
  'mona',
  'nilou',
  'ningguang',
  'ororon',
  'prune',
  'qiqi',
  'raidenshogun',
  'razor',
  'sangonomiyakokomi',
  'sayu',
  'skirk',
  'tighnari',
  'venti',
  'wanderer',
  'xiangling',
  'xianyun',
  'xingqiu',
  'yelan',
  'yunjin',
])
const normalThenBurst = new Set(['arlecchino', 'lyney', 'neuvillette', 'sandrone', 'sethos', 'wriothesley'])

function upgrades(id) {
  if (burstThenSkill.has(id)) return [2, 1]
  if (normalThenBurst.has(id)) return [0, 2]
  if (id === 'freminet' || id === 'valeriy') return [0, 1]
  if (id === 'mitya') return [1, 0]
  if (id === 'varesa') return [2, 0]
  return [1, 2]
}

// Bonuses in attack / skill / burst order. cons=0 identifies a party passive.
export function talentBonuses(team, index) {
  const { id, cons } = team[index]
  const bonuses = [[], [], []]
  const [third, fifth] = upgrades(id)
  if (cons >= 3) bonuses[third].push({ amount: 3, cons: 3, source: id })
  if (cons >= 5) bonuses[fifth].push({ amount: 3, cons: 5, source: id })

  if (team.some((c) => c.id === 'tartaglia')) {
    bonuses[0].push({ amount: 1, cons: 0, source: 'tartaglia' })
  }
  if (
    team.some((c) => c.id === 'skirk') &&
    team.some((c) => c.element === 'hydro') &&
    team.every((c) => c.element === 'cryo' || c.element === 'hydro')
  ) {
    bonuses[1].push({ amount: 1, cons: 0, source: 'skirk' })
  }
  return bonuses
}

// Mirror gcsim's TalentLvl* getters for display only. Send the unchanged
// base levels to the simulator, which applies the same bonuses itself.
export function talentLevels(team, index) {
  const bonuses = talentBonuses(team, index)
  return team[index].talents.map((level, slot) => bonuses[slot].reduce((total, bonus) => total + bonus.amount, level))
}

export const combatSkills = (c) => ['normal', 'skill', 'burst'].map((kind) => c.skills.find((s) => s.kind === kind))
export function bonusText(bonuses, team) {
  return bonuses
    .map((b) => (b.cons ? b.cons + ' 命' : team.find((c) => c.id === b.source).name) + ' +' + b.amount)
    .join(' · ')
}
export function effectiveInput(base, bonuses) {
  const extra = bonuses.reduce((n, b) => n + b.amount, 0)
  const valid = Number.isInteger(base) && base >= 1 && base <= 10
  const corrected = Number.isInteger(base) && base > 10 && base - extra <= 10 ? base - extra : null
  return { extra, level: valid ? base + extra : null, corrected }
}
