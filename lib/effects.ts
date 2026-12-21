import { partyShield } from './shields.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { modifierName } from './modifier-names.ts'

const weapons = new Map(catalog.weapons.map((w) => [w.id, w.name]))
const elements = {
  hydro: '水',
  pyro: '火',
  cryo: '冰',
  electro: '雷',
  dendro: '草',
  geo: '岩',
  anemo: '风',
  phys: '物理',
  physical: '物理',
}
const stats = {
  atk: '攻击力',
  'atk%': '攻击力',
  hp: '生命值',
  'hp%': '生命值',
  def: '防御力',
  'def%': '防御力',
  em: '元素精通',
  er: '元素充能效率',
  cr: '暴击率',
  cd: '暴击伤害',
  heal: '治疗加成',
  'atkspd%': '攻击速度',
  'dmg%': '伤害加成',
}
for (const [ele, label] of Object.entries(elements)) stats[ele + '%'] = label + '伤加成'
function signed(value, percent = false) {
  const n = +(value * (percent ? 100 : 1)).toFixed(2)
  return (n > 0 ? '+' : '') + n + (percent ? '%' : '')
}
export function statText(values, dmgLabel = stats['dmg%']) {
  return Object.entries(values)
    .filter(([, v]) => Number.isFinite(v) && v !== 0)
    .map(
      ([k, v]) =>
        (k === 'dmg%' ? dmgLabel : (stats[k] ?? k)) +
        ' ' +
        signed(v, k.endsWith('%') || ['er', 'cr', 'cd', 'heal'].includes(k)),
    )
    .join(' · ')
}

// Only verified game states are eligible. Most status keys in a simulation
// track internal counters, debounce timers, ICDs or pending callbacks.
const skills = {
  'anastasya-skill-tap': ['anastasya', '慈爱 · 苍星圣冕'],
  'anastasya-skill-hold': ['anastasya', '荣耀 · 强化普攻'],
  'anastasya-burst-love': ['anastasya', '致新世界', '队伍星烁反应伤害提高'],
  'anastasya-burst-honor': ['anastasya', '永夜将明'],
  'anastasya-burst-triumph': ['anastasya', '凯旋 · 可解封'],
  'anastasya-sealed': ['anastasya', '封存', '暂时无法切入，回能和冷却继续'],
  'anastasya-doom-ready': ['anastasya', '裁灭可用', '切换至该队友的第一次输入会施放裁灭'],
  'anastasya-c6-honor-ready': ['anastasya', '六命 · 额外裁灭可用'],
  'anastasya-c6-honor': ['anastasya', '六命 · 荣耀'],
  'anastasya-c6-love': ['anastasya', '六命 · 慈爱'],
  'anastasya-a1-sealed': ['anastasya', '解封后 · 荣勋转移', '持续 8 秒'],
  'anastasya-a1-buff': ['anastasya', '荣勋'],
  'mitya-skill': ['mitya', '侦测炉心'],
  'vesna-skill': ['vesna', '巡风列装'],
  'danica-skill': ['danica', '准雷定锚'],
  'danica-maid-defend': ['danica', '女仆 · 御前护卫'],
  'danica-maid-combat': ['danica', '女仆 · 清扫者'],
  'danica-burst': ['danica', '净世卫仪', '辉映与女仆形态决定实际增益'],
  'danica-a4-speed': ['danica', '清扫者 · 攻速'],
  'danica-c2-order': ['danica', '二命 · 可长按转为清扫者'],
  'danica-burst-buff': ['danica', '净世卫仪 · 攻击加成'],
  'valeriy-ca-buff': ['valeriy', '强化重击 · 队伍增益'],
  'valeriy-burst': ['valeriy', '雷霰急袭'],
  'lohen-masterstroke': ['lohen', '奇谋'],
  'vodyanitsa-skill': ['vodyanitsa', '遥久之歌'],
  'vodyanitsa-a1': ['vodyanitsa', '风旋 · 风抗降低'],
  'nahida-e': ['nahida', '蕴种印'],
  'nahida-q': ['nahida', '摩耶之殿'],
  'nahida-a1': ['nahida', '摩耶之殿 · 精通分享', '前台角色元素精通提高'],
  'bennett-field': ['bennett', '鼓舞领域 · 攻击加成', '攻击力提高'],
  bennettburst: ['bennett', '美妙旅程', '领域计时，属性加成另计'],
  'raiden-e': ['raidenshogun', '雷罚恶曜之眼', '元素爆发伤害加成'],
  raidenburst: ['raidenshogun', '梦想一心'],
  xingqiuburst: ['xingqiu', '剑雨连携'],
  'xingqiu-orbital': ['xingqiu', '雨帘剑'],
  xianglingburst: ['xiangling', '旋火轮'],
  xianglingguoba: ['xiangling', '锅巴出击'],
  'kuki-e': ['kukishinobu', '越祓草轮'],
  yelanburst: ['yelan', '玄掷玲珑'],
  'yelan-a4': ['yelan', '妙转随心', '前台角色伤害加成随时间提高'],
  'oz-active': ['fischl', '奥兹在场'],
  'fischl-hexerei-em': ['fischl', '魔导 · 精通加成'],
  'fischl-hexerei-atkp': ['fischl', '魔导 · 攻击加成'],
  'kazuha-q': ['kaedeharakazuha', '流风秋野'],
  sucroseburst: ['sucrose', '禁·风灵作成·柒伍同构贰型'],
  'sucrose-hexerei-skill': ['sucrose', '魔导 · 战技效果'],
  'sucrose-hexerei-burst': ['sucrose', '魔导 · 爆发效果'],
  kokomiskill: ['sangonomiyakokomi', '化海月'],
  kokomiburst: ['sangonomiyakokomi', '仪来羽衣'],
  'ayato-burst': ['kamisatoayato', '清净之园囿', '普通攻击伤害加成'],
  soukaikanka: ['kamisatoayato', '泷廻鉴花'],
  'furina-skill': ['furina', '孤心沙龙'],
  'furina-burst': ['furina', '万众狂欢'],
  'shenhe-quill': ['shenhe', '冰翎'],
  shenheburst: ['shenhe', '神女遣灵真诀'],
  paramita: ['hutao', '彼岸蝶舞'],
  'blood-blossom': ['hutao', '血梅香'],
  tartagliamelee: ['tartaglia', '近战状态'],
  riptide: ['tartaglia', '断流'],
  keqinginfuse: ['keqing', '雷元素附魔'],
  'wriothesley-e': ['wriothesley', '寒烈的惩裁'],
  'columbina-q': ['columbina', '月之领域'],
  'columbina-q-buff': ['columbina', '月反应加成'],
  'columbina-skill': ['columbina', '引力涟漪'],
  'aino-q': ['aino', '精密水冷仪'],
  birgitta: ['ineffa', '薇尔琪塔'],
  tranquilityaura: ['nilou', '净天水环'],
  'lauma-burst': ['lauma', '圣言述咏·众心为月'],
  'nilou-a1': ['nilou', '金杯的丰馈', '绽放转为丰穰之核'],
  'nilou-a1-em': ['nilou', '金杯的丰馈 · 精通', '受到草元素攻击后提高元素精通'],
  'nilou-a4': ['nilou', '翩舞永世之梦', '丰穰之核伤害加成'],
  'lauma-frostgrove-sanctuary': ['lauma', '霜林圣域'],
  'odette-dance-double': ['odette', '独舞倒影'],
  'zibai-skill': ['zibai', '月转时隙'],
  'durin-burst-white': ['durin', '白化法·如光流变'],
  'odette-snow-swans-dream': ['odette', '雪鹄之梦', '星烁反应伤害加成'],
  'faruzan-q-shred': ['faruzan', '元素爆发 · 减抗'],
  'faruzan-q-dmg-bonus': ['faruzan', '元素爆发 · 增伤'],
  'beidou-c6-revelation-em': ['beidou', '六命 · 辉映精通', '辉映期间提升当前场上角色的元素精通'],
  'beidou-c6-revelation-cryo': ['beidou', '六命 · 辉映减冰抗'],
  kleec2: ['klee', '可莉 · 2命'],
  beidouc6: ['beidou', '北斗 · 6命'],
}
const setKeys = {
  'gleaming-moon-devotion-em': 'silkenmoon-4pc',
  'gleaming-moon-intent-cr': 'skysunveiling-4pc',
  'blessing-of-pastoral-winds': 'adaycarvedfromrisingwinds-4pc',
  'resolve-of-pastoral-winds': 'adaycarvedfromrisingwinds-4pc',
}
const weaponKeys = {
  'starsealed-em-buff': 'starsealededict',
  'beyond-the-chrysalis-stellar-buff': 'beyondthechrysalis',
  'torrents-of-spring': 'torrentsofspring',
  'torrents-of-spring-extra-atk': 'torrentsofspring',
  'torrents-of-spring-stellar-conduct': 'torrentsofspring',
  'engulfing-er': 'engulfinglightning',
  'khaj-nisut-buff': 'keyofkhajnisut',
  'khaj-nisut-team-buff': 'keyofkhajnisut',
  'ripping-upheaval': 'harangeppakufutsu',
  'calamity-consummation': 'calamityqueller',
  'eternalflow-buff': 'tomeoftheeternalflow',
  'kaguras-verity-stellar': 'kagurasverity',
  'bloodsoakedruins-lc': 'bloodsoakedruins',
  etherlight: 'etherlightspindlelute',
  'elegy-proc': 'elegyfortheend',
}
const descriptions = {
  'starsealed-em-buff': '晶质调合 · 元素精通提高',
  'silverdawn-atkp': '白冕的遗礼 · 攻击力提高',
  'silverdawn-cd': '星烁反应暴击伤害提高',
  'beyond-the-chrysalis-stellar-buff': '叛弃之风 · 星扩散伤害提高',
  'torrents-of-spring': '侍者的律准',
  'torrents-of-spring-extra-atk': '攻击力进一步提高',
  'torrents-of-spring-stellar-conduct': '前台星超导伤害提高',
  'nob-4pc': '攻击力提高',
  'tom-4pc': '攻击力提高',
  'flower-4pc-buff': '绽放、超绽放、烈绽放伤害加成',
  'skyward-blade': '破空之势',
  'engulfing-er': '元素充能效率提高',
  ironsting: '伤害加成',
  'gd-4pc': '元素反应触发',
  'khaj-nisut-buff': '自身元素精通提高',
  'khaj-nisut-team-buff': '全队元素精通提高',
  xiphos: '元素充能效率提高',
  'ripping-upheaval': '普通攻击伤害加成',
}
const teamKeys = {
  'ascendant-gleam': '月兆 · 满辉 · 月反应加成',
  'polestar-field': '星超导领域',
  'polestar-field-phys-shred': '星超导',
  'polestar-field-cryo': '极星辉域 · 普通增伤',
  'polestar-field-electro': '极星辉域 · 普通增伤',
  'ssw-airborne-buff': '星扩散',
  'superconduct-phys-shred': '超导',
}
const sourceOf = (members) => (members.length === 1 ? members[0] : null)
const identity = (kind, label, source, detail = '') => ({ kind, label, source, detail })

export function identify(key, recipient, team) {
  const member = team[recipient] ?? team[0]
  if (Object.hasOwn(teamKeys, key)) return identity('team', teamKeys[key], null)
  if (/^(dendro-res-(20|30)|geo-res|cryo-res|cryo-res-lunarcharge)$/.test(key))
    return identity('team', modifierName(key, member, team), null)
  if (Object.hasOwn(skills, key)) {
    const [id, title, detail] = skills[key]
    const source = team.findIndex((c) => c.id === id)
    if (source >= 0) return identity('skill', title, source, detail)
  }
  const shred =
    /^(zhongli|xilonen-e-shred|shenhe-burst-shred|lauma-skill-shred|eula-icewhirl-shred|vodyanitsa-skill)-[a-z]+$/.exec(
      key,
    )
  if (shred) {
    const source = team.findIndex((c) => c.id === key.split('-')[0])
    if (source >= 0)
      return identity(
        'skill',
        { zhongli: '玉璋护盾', xilonen: '源音采样', shenhe: '神女遣灵真诀' }[team[source].id] ?? '元素战技',
        source,
      )
  }
  const setKey = /^vv(hydro|pyro|cryo|electro)$/.test(key)
    ? 'vv-4pc'
    : (setKeys[key] ?? /^([a-z-]+-[24]pc)(?:-|$)/.exec(key)?.[1])
  if (setKey) {
    const owners = team.flatMap((m, i) => (modifierName(setKey, m, team) === setKey ? [] : [i]))
    if (!owners.length) return
    return identity('set', modifierName(setKey, team[owners[0]], team), sourceOf(owners), descriptions[key])
  }
  const label = modifierName(key, member, team)
  if (label !== key && /-(?:a[14]|c[1-6]|passive)(?:-|$)/.test(key)) {
    const source = team.findIndex((c) => label.startsWith(c.name + ' · '))
    if (source >= 0) return identity('skill', label, source)
  }
  const shared = /^(?:xiphos|aquamarine|wanderingevenstar|a-thousand-floating-dreams-party)-([a-z]+)$/.exec(key)
  if (shared && label !== key) {
    const source = team.findIndex((c) => c.id === shared[1])
    if (source >= 0) return identity('weapon', weapons.get(team[source].weapon), source, '队友加成')
  }
  if (key === 'millennial-atk%') {
    const sources = team.flatMap((c, i) =>
      ['freedomsworn', 'elegyfortheend', 'songofbrokenpines'].includes(c.weapon) ? [i] : [],
    )
    if (sources.length) return identity('weapon', '千年的大乐章', sourceOf(sources), '攻击力提高')
  }
  if (Object.hasOwn(weaponKeys, key) || key === 'freedomsworn') {
    const id = weaponKeys[key] ?? key
    const owners = team.flatMap((c, i) => (c.weapon === id ? [i] : []))
    if (owners.length) return identity('weapon', weapons.get(id), sourceOf(owners), descriptions[key])
  }
  if (recipient !== null && label === weapons.get(member.weapon))
    return identity('weapon', label, recipient, descriptions[key])
}

// In v2.52.1 the CLI names both ResistMod and DefMod "enemy mod".
// The observer writes ele for ResistMod only. These fixed DefMod values
// (internal/characters/*/{asc,cons}.go) also work without the observer.
const defense = {
  'lisa-a4': -0.15,
  'razor-c4': -0.15,
  'nahida-c2': -0.3,
  'durin-c6': -0.3,
  'ayaka-c4': -0.3,
  'mavuika-c2': -0.2,
  kleec2: -0.233,
}
const resistElements = {
  'dm-4pc': '草',
  'geo-res': '岩',
  'linnea-a1': '岩',
  'polestar-field-phys-shred': '物理',
  'superconduct-phys-shred': '物理',
  'ganyu-c1': '冰',
  'lyney-c4': '火',
  'rosaria-c6': '物理',
  beidouc6: '雷',
  'flins-c2': '雷',
  'xingqiu-c2': '水',
  'xinyan-c4': '物理',
  'vodyanitsa-a1': '风',
  'kinich-c2': '草',
  'sigewinne-c2': '水',
  'chongyun-a4': '冰',
  'xiangling-c1': '火',
  'jean-c4': '风',
  'navia-c4-shred': '岩',
  'travelerelectro-c2': '雷',
  'emilie-c2': '草',
  'faruzan-q-shred': '风',
}
function enemyDetail(key, logs) {
  if (Object.hasOwn(defense, key)) return '防御力 ' + signed(logs.value ?? defense[key], true)
  const ele = elements[logs.ele] ?? elements[key.split('-').at(-1)] ?? elements[key.slice(2)] ?? resistElements[key]
  const name = (ele ?? '') + '抗性'
  const amount =
    logs.value ??
    (key === 'dm-4pc'
      ? -0.3
      : key.startsWith('vv') || key.endsWith('-phys-shred')
        ? -0.4
        : key.startsWith('zhongli-') || key === 'geo-res'
          ? -0.2
          : null)
  return name + (Number.isFinite(amount) ? ' ' + signed(amount, true) : '降低')
}

// Deepwood and Viridescent log the triggering character immediately after
// AddResistMod. Only pair those two entries, never arbitrary same-frame hits.
function setProc(row, next, team) {
  const key = row.logs.key
  const deepwood = key === 'dm-4pc'
  if (!deepwood && !/^vv(hydro|pyro|cryo|electro)$/.test(key)) return
  if (
    next?.event !== 'artifact' ||
    next.frame !== row.frame ||
    next.msg !== (deepwood ? 'dm 4pc proc' : 'vv 4pc proc: ' + key) ||
    next.char_index !== next.logs?.char ||
    (row.logs.target && next.logs.target && row.logs.target !== next.logs.target)
  )
    return
  const id = deepwood ? 'deepwoodmemories' : 'viridescentvenerer'
  if (team[next.char_index]?.sets?.filter((s) => s === id).length === 2) return next
}

function activeIntervals(sample, team, duration) {
  if (sample.active?.length)
    return sample.active.map(({ frame, data }, i) => ({
      index: data,
      start: frame,
      end: sample.active[i + 1]?.frame ?? duration,
    }))
  const spans = []
  let start = 0,
    index = team.findIndex((m) => m.id === sample.initial_character)
  for (const row of sample.logs ?? []) {
    if (row.event !== 'action' || row.logs?.action !== 'swap') continue
    spans.push({ index, start, end: row.frame })
    start = row.frame
    index = row.char_index
  }
  spans.push({ index, start, end: duration })
  return spans
}

// The Jade Shield adds eight separate resistance modifiers per enemy. Do
// not summarize a partial set, different expiry frames or unequal amounts.
function groupShield(rows) {
  const groups = new Map()
  for (const r of rows) {
    if (!/^zhongli-(pyro|hydro|cryo|electro|geo|anemo|dendro|physical)$/.test(r.key)) continue
    const detail = r.detail.replace(/(?:[火水冰雷岩风草]|物理)抗性/, '全元素与物理抗性')
    const id = [r.target, r.start, r.end, r.source, detail].join('/')
    if (!groups.has(id)) groups.set(id, { detail, parts: [] })
    groups.get(id).parts.push(r)
  }
  const hidden = new Set()
  for (const { detail, parts } of groups.values()) {
    if (new Set(parts.map((r) => r.key)).size !== 8) continue
    parts[0].key = 'zhongli'
    parts[0].detail = detail
    for (const row of parts.slice(1)) hidden.add(row)
  }
  return rows.filter((r) => !hidden.has(r))
}

// Read the actual shared gauge, not elapsed time. Three seal rows for an
// Honor burst represent one gauge. Keep only the final value in each frame.
export function sealMeter(events, archon) {
  const points = new Map()
  let total = 0
  for (const { event, frame, msg, logs, char_index: index } of events) {
    if (event === 'status' && msg === 'status mod added' && logs?.key === 'anastasya-sealed') {
      total = index === archon ? 100 : 120
      points.set(frame, { total, progress: 0 })
    }
    if (event !== 'character' || !total) continue
    const remaining = /^unseal points \(([\d.]+)\)$/.exec(msg)
    if (remaining) points.set(frame, { total, progress: total - Number(remaining[1]) })
  }
  return Array.from(points, ([frame, data]) => ({ frame, data }))
}

function favoniusParticleDetail(events, indexAfterProc, frame, charId) {
  const sources = new Set([`favonius-${charId}`, `favonius-${charId.replace(/^(aether|lumine)/, 'traveler')}`])
  let count = 3
  let elem = '无色'
  for (let j = indexAfterProc; j < events.length && events[j].frame === frame; j++) {
    const next = events[j]
    if (next.event !== 'energy' || next.msg !== 'particle queued') continue
    if (!sources.has(next.logs?.source)) continue
    if (Number.isFinite(next.logs?.count) && next.logs.count > 0) {
      count = next.logs.count
    }
    elem = elements[next.logs?.ele] ?? '无色'
    break
  }
  const countText = Number(count.toFixed(2))
  return `瞬时触发 · 产生 ${countText} 颗${elem}微粒`
}

function shieldDetail(logs) {
  if (Number.isFinite(logs?.hp) && logs.hp > 0) {
    return `护盾量 ${Math.round(logs.hp).toLocaleString('en-US')} · 保护当前场上角色`
  }
  return '保护当前场上角色'
}

// gcsim mutates the original "added" event's ended frame on refresh,
// hitlag extension and early removal. The refreshed event is instantaneous.
export function effectWindows(sample, team, durationFrames) {
  const windows = []
  const measured = Array.isArray(sample.statMods)
  const active = activeIntervals(sample, team, durationFrames)
  const enemyWindows = new Map()
  const shieldWindows = new Map()
  const shields = new Map<string, { id: string; label: string; source: number }>()
  team.forEach((c, source) => {
    const shield = partyShield(c)
    for (const name of shield?.names ?? []) shields.set(name, { id: c.id, label: shield.label, source })
  })
  const vortices = new Map()
  function add(start, end, key, info, recipient, target = null, detail = info?.detail) {
    start = Math.max(0, start)
    end = Math.min(durationFrames, end)
    if (!info || !(end > start)) return
    const row = { start, end, key, ...info, recipient, target, detail }
    windows.push(row)
    return row
  }
  for (const { index, key, start, end, stats } of sample.statMods ?? []) {
    if (!team[index] || (start <= 0 && end >= durationFrames)) continue
    const detail = statText(stats)
    if (detail) add(start, end, key, identify(key, index, team), index, null, detail)
  }
  const events = sample.logs ?? []
  for (const [i, row] of events.entries()) {
    const { event, msg, logs, frame, ended, char_index: index } = row
    const recipient = team[index] ? index : null
    if (event === 'shield') {
      const shield = shields.get(logs?.name)
      if (!shield) continue
      const { id, label, source } = shield
      // Thoma's E and Q replace the same shield. A refresh may shorten
      // its lifetime. Only merge adjacent windows after all ends are known.
      const cast = msg === 'shield added' || msg === 'shield overridden'
      if (!cast && msg !== 'shield broken' && msg !== 'shield expired') continue
      const prev = shieldWindows.get(id)
      if (prev) prev.end = Math.min(prev.end, frame)
      if (cast && Number.isInteger(logs.expiry)) {
        const info = { ...identity('skill', label, source, shieldDetail(logs)), shield: true }
        shieldWindows.set(id, add(frame, logs.expiry, id + '-shield', info, null))
      } else shieldWindows.delete(id)
      continue
    }
    if (event === 'character' && msg === 'stellar vortex' && logs) {
      const { vortex, origin, phase, wandering, level, upgraded, stacks } = logs
      const previous = vortices.get(vortex)
      if (previous) previous.end = Math.min(frame, previous.end)
      const exploded = phase === 'detonate'
      const label = (wandering ? '流荡风旋' : '风旋') + ' · 目标 ' + origin
      const detail = (exploded ? '引爆 · ' : '') + level + ' 级 · 计数 ' + stacks + (upgraded ? ' · 冰神四突升级' : '')
      const span = add(
        frame,
        exploded ? frame + 1 : durationFrames,
        'vortex-' + vortex,
        identity('team', label, null, detail),
        null,
        origin,
      )
      if (span && exploded) span.detonation = true
      if (exploded) vortices.delete(vortex)
      else vortices.set(vortex, span)
      continue
    }
    if (event === 'weapon' && recipient !== null && (msg === "sacrificial proc'd" || msg === "favonius proc'd")) {
      const id = team[index].weapon
      if (!id.startsWith(msg.split(' ')[0])) continue
      const detail = id.startsWith('favonius')
        ? favoniusParticleDetail(events, i + 1, frame, team[index].id ?? '')
        : '瞬时触发 · 重置战技冷却'
      add(frame, frame + 1, id, identity('weapon', weapons.get(id), index, detail), index)
      continue
    }
    if (event !== 'status') continue
    const refresh = msg === 'enemy mod refreshed'
    if (!refresh && (!msg?.endsWith(' added') || !(ended > frame) || ended < 0)) continue
    if ((msg === 'stat mod added' && measured) || msg === 'shield bonus added') continue
    const key = logs?.key
    if (typeof key !== 'string') continue
    if (msg === 'status mod added' || msg === 'status added') {
      if (!Object.hasOwn(skills, key) && !Object.hasOwn(teamKeys, key)) continue
    }
    const info = identify(key, recipient, team)
    if (!info) continue
    if (refresh || msg === 'enemy mod added' || (msg === 'status mod added' && recipient === null)) {
      const proc = info.kind === 'set' && setProc(row, events[i + 1], team)
      const target = logs.target ?? proc?.logs?.target ?? (sample.target_details?.length === 1 ? 1 : null)
      const detail = msg === 'status mod added' ? '敌方标记' : enemyDetail(key, logs)
      if (target === null) {
        if (!refresh) add(frame, ended, key, info, null, null, '目标未区分 · ' + detail)
        continue
      }
      if (proc) info.source = proc.char_index
      const id = key + ':' + target
      let until = ended
      if (refresh) {
        const prev = enemyWindows.get(id)
        if (!prev || prev.end <= frame || (prev.source === info.source && prev.detail === detail)) continue
        until = prev.end
        prev.end = frame
      }
      enemyWindows.set(id, add(frame, until, key, info, null, target, detail))
    } else if (key === 'nahida-a1' || key === 'yelan-a4') {
      // The original CLI registers a callback on all four characters,
      // but the callback only grants the buff to the active character.
      for (const span of active)
        if (span.index === recipient) add(Math.max(frame, span.start), Math.min(ended, span.end), key, info, recipient)
    } else {
      if (key === 'nahida-q' && msg === 'attack mod added') info.detail = '灭净三业伤害加成'
      add(frame, ended, key, info, recipient)
    }
  }
  // Duplicate targets in an older CLI cannot be identified individually.
  // Merge only continuous intervals with identical recipient, target and effect.
  const result = [],
    last = new Map()
  for (const row of windows.sort((a, b) => a.start - b.start)) {
    if (row.end <= row.start) continue
    const id = JSON.stringify([row.key, row.kind, row.label, row.source, row.recipient, row.target, row.detail])
    const prev = last.get(id)
    if (prev && prev.end >= row.start) prev.end = Math.max(prev.end, row.end)
    else {
      last.set(id, row)
      result.push(row)
    }
  }
  return groupShield(result)
}
