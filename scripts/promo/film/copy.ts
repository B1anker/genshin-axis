import type { FilmData } from '../data.ts'
import type { Clip } from '../tour.ts'
import { shape } from './draw.ts'

export const lang = new URLSearchParams(location.search).get('lang') === 'zh' ? 'zh' : 'en'
const json = async (path: string) => (await fetch(path)).json()
export const data: FilmData = await json('/work/data.json')
/** Folder of the recorded clips. */
export const clips = `/work/${lang}${shape === 'wide' ? '-wide' : ''}`
/** Written by capture.ts: every clip, and the rotations tried at each frame of the search. */
export const footage: Record<string, Clip> & { tried: number[] } = await json(`${clips}/footage.json`)

export const number = (n: number) => Math.round(n).toLocaleString('en-US')
const { audit, base, hardest } = data
const percent = (x: number, digits = 0) => (100 * x).toFixed(digits) + '%'

const en = {
  names: ['Odette', 'Kazuha', 'Sucrose', 'Layla'],
  team: 'Same team.',
  gear: 'Same gear.',
  first: 'Play it one way.',
  second: 'Play it another way.',
  doubled: '2× the damage.',
  dps: 'team DPS',
  before: `before: ${number(base.dps)}`,
  conditions: 'Simulated. One target, 60 s, all Lv. 90 C0.',
  finds: 'finds it for you.',
  tested: 'rotations tested, in seconds',
  everyHit: 'See every hit land.',
  hitKinds: 'Skills, reactions, crits',
  checked: ['Checked against', 'real gameplay.'],
  recorded: 'Recorded',
  simulated: 'Simulated',
  matched: `of ${audit.hits} hits matched`,
  totals: `${number(audit.recordedDps)} DPS recorded. ${number(audit.simulatedDps)} simulated.`,
  hardest: ['One hit.', 'Where from?'],
  hardestName: 'The hardest hit of the fight',
  factors: [
    ['Skill', `${percent(hardest.talent, 1)} of ${number(hardest.attack)} ATK`],
    ['Base bonus', 'Odette’s passive'],
    ['Reaction bonus', 'Mastery, artifacts and talents'],
    ['Enemy resistance', `Lowered to ${percent(hardest.resistance)}`],
    ['CRIT', 'CRIT DMG'],
  ],
  openHits: 'Open any hit to see its math.',
  energy: ['Every burst.', 'Every cooldown.'],
  energyNote: 'And why one wasn’t ready',
  swap: 'Swap in a 5★?',
  swapNames: ['Layla', 'Citlali'],
  swapNote: 'Both C0 with example builds',
  worse: 'Not on this team.',
  worseNote: 'With a new rotation searched for her',
  upgrades: ['What should you', 'pull next?'],
  upgradesNote: 'Odette’s options, same rotation',
  weapon: ['Per 5★, her', 'weapon wins.'],
  weaponNote: 'Odette on this team, simulated',
  yours: 'Now try yours.',
  steps: [
    `Pick from ${footage.picker?.characters} characters`,
    'Set constellations and talents',
    'Change weapons and artifacts',
    'Or import your real builds',
  ],
  source: 'One 2-minute training-dummy run, replayed with the same crits.',
  closing: ['Find your team’s', 'best rotation.'],
  local: 'Runs on your own computer.',
  unofficial: 'Unofficial fan-made tool. Not affiliated with HoYoverse.',
}

const zh: typeof en = {
  names: ['奥黛塔', '万叶', '砂糖', '莱依拉'],
  team: '同样的队伍',
  gear: '同样的配装',
  first: '这样打',
  second: '换个打法',
  doubled: '伤害翻倍',
  dps: '队伍 DPS',
  before: `刚才：${number(base.dps)}`,
  conditions: '模拟结果：单目标，60 秒，全员 90 级 0 命',
  finds: '自动帮你排轴',
  tested: '套手法，几秒测完',
  everyHit: '每一击都看得见',
  hitKinds: '技能、反应、暴击',
  checked: ['和实机录像', '逐击核对'],
  recorded: '实机',
  simulated: '模拟',
  matched: `/ ${audit.hits} 击对上`,
  totals: `实机 ${number(audit.recordedDps)} DPS，模拟 ${number(audit.simulatedDps)} DPS`,
  hardest: ['这一击', '怎么来的？'],
  hardestName: '整场最高的一击',
  factors: [
    ['技能伤害', `攻击力 ${number(hardest.attack)} × ${percent(hardest.talent, 1)}`],
    ['基础加成', '奥黛塔的天赋'],
    ['反应加成', '精通、圣遗物和天赋'],
    ['敌人抗性', `降到 ${percent(hardest.resistance)}`],
    ['暴击', '暴击伤害'],
  ],
  openHits: '点开任意一击，都能看到算式',
  energy: ['大招和冷却', '一眼看清'],
  energyNote: '没开出来，也告诉你为什么',
  swap: '换个五星？',
  swapNames: ['莱依拉', '茜特菈莉'],
  swapNote: '都是 0 命，示例配装',
  worse: '这队反而更低',
  worseNote: '已为新队伍重新排轴',
  upgrades: ['下一金', '抽什么？'],
  upgradesNote: '奥黛塔的几个选择，手法相同',
  weapon: ['每金收益最高', '是她的专武'],
  weaponNote: '奥黛塔在这支队伍里的模拟结果',
  yours: '换成你的队伍',
  steps: [`${footage.picker?.characters} 名角色任选`, '命座和天赋自己调', '武器和圣遗物自己换', '也可以导入真实配装'],
  source: '一段 2 分钟打桩录像，按录像的暴击结果复跑',
  closing: ['给你的队伍', '排出更强的轴'],
  local: '在自己电脑上运行',
  unofficial: '非官方玩家自制工具，与米哈游无关',
}

export const copy = lang === 'zh' ? zh : en
/** Chinese headlines fill the em box, so they need their own sizes. */
export const pick = <T>(forZh: T, forEn: T) => (lang === 'zh' ? forZh : forEn)
