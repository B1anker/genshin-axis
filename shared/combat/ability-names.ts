import { talents, literal, weapons } from './ability-data.ts'
import { elementNames, reactions } from '../labels.ts'

// The simulator reuses generic log names across kits. Never translate the
// stored ability field: frame matching, grouping and replay use its raw value.
const byOwner = {
  cyno: { 'Raiment: Just Scales': '天衡之仪' },
  mitya: { 'Skill (Press)': '侦测炉心 · 点按', 'Skill (Hold)': '侦测炉心 · 长按', 'Special Charge': '递变聚爆' },
  anastasya: {
    'Skill (Tap)': '极星圣裁 · 慈爱',
    'Skill (Hold)': '极星圣裁 · 荣耀',
    'Skill (DoT)': '苍星圣冕',
    'Burst (DoT)': '致新世界 · 追加伤害',
  },
  vesna: { 'Charge Attack': '巡风剑舞' },
  valeriy: { 'Special Charge': '臼炮直射·抵近轰击', 'Burst (Tick)': '雷霰重弹' },
  zibai: { 'Normal 4 (Lunar-Crystallize)': '月转时隙 · 第 4 段 · 月结晶' },
}
const shared = {
  Unknown: '技能待确认',
  'Freeze Broken': '冻结解除',
  'Will to Purge': '荡除之志',
  Normal: '普通攻击',
  'Normal Attack': '普通攻击',
  Charge: '重击',
  'Charge Attack': '重击',
  'Charged Attack': '重击',
  'Aimed Shot': '瞄准射击',
  'Charged Aimed Shot': '蓄力瞄准射击',
  'Fully-Charged Aimed Shot': '满蓄力瞄准射击',
  'Low Plunge': '低空下落攻击',
  'Low Plunge Attack': '低空下落攻击',
  'High Plunge': '高空下落攻击',
  'High Plunge Attack': '高空下落攻击',
  'Plunge Collision': '下坠期间冲击',
  Plunge: '下落攻击',
  'Stellar Swirl Detonation': '星扩散 · 风旋引爆',
  'Stellar Swirl': '星扩散',
  'Stellar Conduct': '星超导',
  'Lunar-Charged': '月感电',
  'Lunar-Crystallize': '月结晶',
  'Lunar-Bloom': '月绽放',
  bountifulcore: '丰穰之核',
  Swirl: '扩散',
  'Charmed Cloudstrider': '踏云献瑞',
  'Shadowpiercing Shot': '贯影箭',
  'Saichimonji Slash': '左一文字斩',
  'Mortuary Rite': '冥祭',
  'E 命中': '战技命中',
  '长 E 命中': '长按战技命中',
  'Q 命中': '爆发命中',
  'Arataki Kesagiri Combo Slash': '荒泷逆袈裟 · 连斩',
  'Arataki Kesagiri Final Slash': '荒泷逆袈裟 · 终结',
  'Fluttering Hasode (Tamato)': '袖',
  'Fluttering Hasode (Tamato - Construct)': '袖 · 岩造物追加',
  'Charge Ousia': '重击 · 荒性',
  'Charge Pneuma': '重击 · 芒性',
  'Salon Member: Surintendante Chevalmarin': '海薇玛夫人',
  'Salon Member: Gentilhomme Usher': '乌瑟勋爵',
  'Salon Member: Mademoiselle Crabaletta': '谢贝蕾妲小姐',
  'Feathermoon Ring': '翦月环',
  'Shining Shadowhunt Shell': '焕光追影弹',
  'Radiant Soulseeker Shell': '溢光索魂弹',
  'Oz (Skill)': '奥兹 · 战技召唤',
  'Oz (Burst)': '奥兹 · 爆发召唤',
  'Swift Hunt (Normal shot)': '驰猎 · 普通射击',
  'Swift Hunt (Piercing Shot)': '驰猎 · 贯穿射击',
  'Surging Blade': '流涌之刃',
  'Spiritbreath Thorn': '灵息之刺',
  Dash: '冲刺',
}
const zeroBased = {
  Normal: '',
  'Normal Attack': '',
  Charge: '重击',
  'Charge Attack': '重击',
  'Charged Attack': '重击',
  'Normal (Skill)': '七相一闪 · 普攻',
  'Charge (Skill)': '七相一闪 · 重击',
  'Musou Isshin': '梦想一心',
  'Flamestrider Normal': '驰轮车普攻',
  Shunsuiken: '瞬水剑',
  'Pactsworn Pathclearer': '启途誓使',
  'The Wolf Within': '狼魂',
  'Sturm und Drang Normal': '狂飙突进',
  'Blade Roller': '刃轮巡猎',
  'Loop Shot': '环绕射击',
  'Fiery Passion': '炽热激情',
  'Dusk Bolt': '瞑弦矢',
  'Searing Onslaught': '逆焰之刃',
  Musecatcher: '妙思捕手',
  'Guhua Sword: Fatal Rainscreen': '古华剑·画雨笼山',
  'Kindling Arrow': '焰硝矢',
  'Hurricane Arrow': '飓风箭',
  'Swift Hunt (Normal shot)': '驰猎 · 普通射击',
  'Swift Hunt (Piercing Shot)': '驰猎 · 贯穿射击',
}
const oneBased = { 'Pyronado Hit': '旋火轮 · 起手', 'Storm Anchor Normal': '准雷定锚' }
const suffixes = {
  'Stellar Conduct': '星超导',
  'Stellar-Conduct': '星超导',
  'Stellar Swirl': '星扩散',
  'Stellar-Swirl': '星扩散',
  'Lunar-Charged': '月感电',
  'Lunar-Crystallize': '月结晶',
  'Lunar-Bloom': '月绽放',
  Press: '点按',
  Tap: '点按',
  Hold: '长按',
  Skill: '战技',
  Burst: '爆发',
  Tick: '持续',
  DoT: '持续',
  Initial: '起手',
  Final: '终结',
  Coordinated: '协同攻击',
  Enhanced: '强化',
  Windfavored: '优风倾姿',
  'Mizuki C1': '梦见月瑞希一命',
  'Follow-Up Strike': '追击',
  'Hurricane Arrow': '飓烈箭',
  aoe: '范围',
  A1: '突破天赋一',
  A4: '突破天赋二',
  '0 dmg': '启动',
  'self damage': '自身受伤',
  C1: '一命',
  C2: '二命',
  C3: '三命',
  C4: '四命',
  C5: '五命',
  C6: '六命',
  Left: '左侧',
  Right: '右侧',
  Twirl: '旋转',
}
const tags = [
  '未分类伤害',
  '普通攻击',
  '重击',
  '下落攻击',
  '元素战技',
  '长按战技',
  '元素爆发',
  '圣遗物效果',
  '武器效果',
  '泡影破裂',
  '夜魂攻击',
  '迴猎贯鳞炮',
  '狂飙突进',
  '强化普攻',
  '强化重击',
  '聚能光束',
  '附加伤害',
  '超载',
  '超导',
  '感电',
  '碎冰',
  '火扩散',
  '水扩散',
  '冰扩散',
  '雷扩散',
  '燃烧',
  '绽放',
  '丰穰之核',
  '烈绽放',
  '超绽放',
  '月感电',
  '月结晶',
  '月感电',
  '月绽放',
  '月结晶',
  '星扩散',
  '星超导',
  '星扩散',
]
const get = (map, key) => (map && Object.hasOwn(map, key) ? map[key] : undefined)
const segment = (name, n) => (name ? name + ' · ' : '') + '第 ' + n + ' 段'

function lookup(id, key, kit) {
  const title = get(get(byOwner, id), key) ?? get(literal, key) ?? get(shared, key)
  if (title) return title
  if (key === 'Skill' || key === 'Elemental Skill') return kit?.[1] || '元素战技'
  if (key === 'Burst' || key === 'Elemental Burst') return kit?.[2] || '元素爆发'
  const reaction = get(reactions, key.toLowerCase().replaceAll(' ', '-'))
  if (reaction) return reaction
  let match
  if ((match = /^(.+?) (\d+)$/.exec(key))) {
    const [, prefix, n] = match
    // Native Wriothesley normals start at 1.
    if (prefix === 'Normal' && id === 'wriothesley' && n !== '0') return segment('', n)
    if (get(zeroBased, prefix) != null) return segment(zeroBased[prefix], Number(n) + 1)
    if (get(oneBased, prefix)) return segment(oneBased[prefix], n)
    if (prefix === 'Doom') return '苍星圣敕 · 裁灭 ' + n
    if (prefix === 'Chisel-Light Mirror: Projection Attack') return '光幕攻击 · ' + n + ' 枚琢光镜'
    if (prefix === 'Sword Dance' || prefix === 'Whirling Steps')
      return segment(prefix === 'Sword Dance' ? '剑舞步' : '旋舞步', Number(n) + 1)
  }
  if ((match = /^Normal (\d+) \(Masterstroke\)$/.exec(key))) return segment('奇谋', Number(match[1]) + 1)
  if ((match = /^Musou Isshin \(Charge Attack (\d+)\)$/.exec(key)))
    return segment('梦想一心 · 重击', Number(match[1]) + 1)
  if ((match = /^Doom (\d+) \(C6\)$/.exec(key))) return '六命 · 额外裁灭 ' + match[1]
  if ((match = /^Windborne Blade Lv\. (\d+)( Spirit Blade)?( Final)?$/.exec(key)))
    return match[1] + ' 阶翔风剑' + (match[2] ? ' · 灵剑' : '') + (match[3] ? '终结' : '')
  if ((match = /^(Tidecaller|Passion Overload|Lumidouce Case) \(Level (\d+)\)$/.exec(key)))
    return (
      { Tidecaller: '捉浪', 'Passion Overload': '热情过载', 'Lumidouce Case': '柔灯之匣' }[match[1]] +
      ' · ' +
      match[2] +
      ' 阶'
    )
  if ((match = /^Pressurized Floe: Shattering Pressure \((Cryo|Physical) Lvl (\d+)\)$/.exec(key)))
    return '高压粉碎 · ' + match[2] + ' 阶' + (match[1] === 'Cryo' ? '冰伤' : '物伤')
  if ((match = /^Driftcloud Wave \((\d+) Leaps\)$/.exec(key))) return '闲云冲击波 · ' + match[1] + ' 次步天梯'
  if ((match = /^Sharky's Bite \((\d+) momentum\)$/.exec(key))) return '鲨鲨撕咬 · ' + match[1] + ' 层浪势'
  if ((match = /^Kindling \(C6\) - N(\d+)$/.exec(key))) return segment('六命 · 炽焰箭', Number(match[1]) + 1)
  if (key.startsWith('Spiritbreath Thorn (')) return '灵息之刺'
  if (key.startsWith('Surging Blade (')) return '流涌之刃'
  if (key === 'Charge Gem') return '星璇'
  const weapon = get(
    weapons,
    key
      .replace(/ Proc$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, ''),
  )
  if (weapon) return weapon
}

// Only display translated labels. An unmapped log still retains its raw
// ability key on the hit for identity and its actual attack tag for fallback.
export function abilityName(id: any, ability: any, tag?: number) {
  const owner = typeof id === 'object' ? id?.id : id
  const key = String(owner ?? '').replace(/^(aether|lumine)/, 'traveler')
  const kit = get(talents, key)
  let raw = String(ability ?? '').trim()
  const suffix = []
  while (raw) {
    const name = lookup(key, raw, kit)
    if (name) return [name, ...suffix].join(' · ')
    const match = /^(.*) \(([^()]+)\)$/.exec(raw)
    if (!match) break
    const lower = match[2].toLowerCase()
    const label = get(suffixes, match[2]) ?? get(elementNames, lower) ?? get(reactions, lower.replaceAll(' ', '-'))
    if (!label) break
    suffix.unshift(label)
    raw = match[1]
  }
  if (/\p{Script=Han}/u.test(raw) && !/[a-z]/i.test(raw)) return [raw, ...suffix].join(' · ')
  const fallback = tag === 4 || tag === 5 ? kit?.[1] : tag === 6 ? kit?.[2] : tag === 1 ? kit?.[0] : null
  const name = fallback || (Number.isInteger(tag) && tags[tag]) || '未分类伤害'
  return [name, ...suffix].join(' · ')
}

// The engine's own name, for English tables. It counts most combos from 0,
// players count from 1. Quotes would confuse spreadsheets.
export function englishAbilityName(id: string, ability: string) {
  const name = ability.replaceAll('"', '').trim()
  const match = /^(.+?) (\d+)(?= \(|$)/.exec(name)
  if (!match || get(zeroBased, match[1]) === undefined) return name
  if (id === 'wriothesley' && match[1] === 'Normal' && match[2] !== '0') return name
  return `${match[1]} ${+match[2] + 1}${name.slice(match[0].length)}`
}
