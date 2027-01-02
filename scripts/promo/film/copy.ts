import type { FilmData } from '../data.ts'

export const lang = new URLSearchParams(location.search).get('lang') === 'zh' ? 'zh' : 'en'
const json = async (path: string) => (await fetch(path)).json()
export const data: FilmData = await json('/work/data.json')
/** Written by capture.ts: rotations tried at each search frame, and the timeline frame of the biggest hit. */
export const footage: { tried: number[]; search: number; timeline: number; hit: number } = await json(
  `/work/${lang}/footage.json`,
)

export const number = (n: number) => Math.round(n).toLocaleString('en-US')
const { audit, base } = data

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
  source: '一段 2 分钟打桩录像，按录像的暴击结果复跑',
  closing: ['给你的队伍', '排出更强的轴'],
  local: '在自己电脑上运行',
  unofficial: '非官方玩家自制工具，与米哈游无关',
}

export const copy = lang === 'zh' ? zh : en
/** Chinese headlines fill the em box, so they need their own sizes. */
export const pick = <T>(forZh: T, forEn: T) => (lang === 'zh' ? forZh : forEn)
