import { build } from './builds.ts'
export const startFlags = (state) => state.team.map((c) => state.emptyById?.[c.id] ?? state.empty ?? false)
export const techniques = {
  mavuika: { standard: '常规 · 持续转圈', doubleDash: '进阶 · 双玛头（近似）' },
  skirk: { standard: '常规 · 普攻连段', chargeCancel: '进阶 · 2A 闪与重击收裂隙', fiveThree: '进阶 · 5A 闪接 3A 重闪' },
}
export function startSettings(state, flags) {
  if (flags.every(Boolean) || !flags.some(Boolean)) return { empty: flags[0], emptyById: {} }
  return { empty: state.empty, emptyById: Object.fromEntries(state.team.map((c, i) => [c.id, flags[i]])) }
}
const duo = ['raidenshogun', 'nahida', 'zhongli', 'kamisatoayato']
export const presets = {
  雷神国家队: ['raidenshogun', 'xingqiu', 'bennett', 'xiangling'],
  胡桃双水: ['hutao', 'yelan', 'xingqiu', 'zhongli'],
  草行久超绽放: ['nahida', 'xingqiu', 'kukishinobu', 'yelan'],
  火神融化: ['mavuika', 'xilonen', 'bennett', 'citlali'],
  米提亚星超导: ['mitya', 'anastasya', 'danica', 'valeriy'],
  薇斯纳星扩散: ['vesna', 'vodyanitsa', 'odette', 'anastasya'],
  冰神双冰双雷: ['anastasya', 'odette', 'mitya', 'danica'],
  洛恩双魔导: ['lohen', 'fischl', 'sucrose', 'bennett'],
  丝柯克冻结: ['skirk', 'escoffier', 'furina', 'yelan'],
  那维莱特双水: ['neuvillette', 'furina', 'kaedeharakazuha', 'xilonen'],
  万达国际: ['tartaglia', 'kaedeharakazuha', 'bennett', 'xiangling'],
  神鹤万心: ['kamisatoayaka', 'shenhe', 'kaedeharakazuha', 'sangonomiyakokomi'],
  '雷神绫人 · 常规': duo,
  '雷神绫人 · 三精通': duo,
  刻菲激化: ['keqing', 'fischl', 'nahida', 'zhongli'],
  奥黛塔星扩散: ['odette', 'kaedeharakazuha', 'sucrose', 'layla'],
  冰主星超导: ['aethercryo', 'yaemiko', 'fischl', 'wriothesley'],
  菲林斯月感电: ['flins', 'ineffa', 'aino', 'sucrose'],
  兹白月结晶: ['zibai', 'linnea', 'columbina', 'illuga'],
  菈乌玛月绽放: ['lauma', 'columbina', 'nahida', 'nilou'],
  菲谢尔双魔导: ['fischl', 'sucrose', 'xingqiu', 'bennett'],
  杜林双形态: ['durin', 'fischl', 'xingqiu', 'bennett'],
}
export interface TeamState {
  team: any[]
  driver: string
  deep: boolean
  duration: number
  iterations: number
  delay: number
  empty: boolean
  emptyById?: Record<string, any>
  particleDelay?: any
  polestarMs?: number
  enemy: {
    level: number
    count: number
    spacing?: number
    particles: number
    immune: boolean
    res: Record<string, any>
  }
}
export function initial(catalog: any, preset = Object.keys(presets)[0]): TeamState {
  const team = presets[preset].map((id) =>
    build(
      catalog.characters.find((c) => c.id === id),
      catalog,
    ),
  )
  // Odette already supplies the non-stacking team bonus from Heart of the Furnace.
  if (preset === '冰神双冰双雷') {
    team.find((c) => c.id === 'danica').sets = Array(2).fill('disenchantmentindeepshadow')
  }
  if (preset === '雷神绫人 · 三精通') {
    for (const p of team[0].pieces.slice(2)) {
      p.main = 'em'
      p.value = 187
      for (const sub of p.subs) if (sub[0] === 'em') sub[1] = 0
    }
  }
  return {
    team,
    driver: '',
    deep: false,
    duration: 60,
    iterations: 48,
    delay: 12,
    empty: false,
    enemy: {
      level: 100,
      count: 1,
      particles: 0,
      immune: false,
      res: { ...catalog.enemies.find((x) => x.id === 'hilichurl').res },
    },
  }
}
