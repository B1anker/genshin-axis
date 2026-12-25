import catalog from '../public/catalog.json' with { type: 'json' }
import { dmgLabelForKey } from '../shared/combat/effect-labels.ts'
import { identify, statText } from './effects.ts'
import { modifierName, talentLabel } from './modifier-names.ts'

const weaponNames = new Map(catalog.weapons.map((w) => [w.id, w.name]))
// AttackMod keys that do not carry the weapon's catalog ID.
const weapons = {
  stringless: 'thestringless',
  'kitain-skill-dmg-buff': 'kitaincrossspear',
  dragonbane: 'dragonsbane',
  prototype: 'prototypestarglitter',
  'twilight-bonus-dmg': 'fadingtwilight',
  scion: 'scionoftheblazingsun',
  'heartstrings-cr': 'silvershowerheartstrings',
  sharpshooter: 'sharpshootersoath',
  'stirring-dawn-breeze': 'thedaybreakchronicles',
  amos: 'amosbow',
  'surfs-up-buff': 'surfsup',
  'solar-na-buff': 'solarpearl',
  'solar-skill-burst-buff': 'solarpearl',
  'dodoco-ca': 'dodocotales',
  'cashflow-buff': 'cashflowsupervision',
  'pathfinders-light': 'angelosheptades',
  'nagamasa-skill-dmg-buff': 'katsuragikirinagamasa',
  'canopy-favor': 'fangofthemountainking',
  blacksword: 'theblacksword',
  'whitelake-frostfeather-stellar': 'whitelakefrostfeather',
  'athame-burst-cd': 'athameartis',
  festering: 'festeringdesire',
  'starsealed-ssc-cd': 'starsealededict',
  'ripping-upheaval': 'harangeppakufutsu',
  'eternalflow-buff': 'tomeoftheeternalflow',
}
const skills = {
  'furina-burst-damage-buff': ['furina', '万众狂欢'],
  'mona-omen': ['mona', '星异'],
  'candace-q-dmg': ['candace', '赤冕祝祷'],
  'yanfei-q': ['yanfei', '灼灼'],
  'skirk-burst-extinction-dmg': ['skirk', '元素爆发 · 普攻加成'],
  'aloy-coil-stacks': ['aloy', '线圈'],
  'aloy-rushing-ice': ['aloy', '冰驰'],
}

function sourceFor(key, recipient, team) {
  const member = team[recipient]
  // AttackMod sets apply to the wearer. A team can have several users of
  // Emblem, so matching the first equipped copy would misattribute many hits.
  const match = /^([a-z-]+)-([24])pc(?:-|$)/.exec(key)
  if (match) {
    const stem = { bolide: 'retracingbolide', ts: 'thundersoother' }[match[1]] ?? match[1]
    const setKey = stem + '-' + match[2] + 'pc'
    const label = modifierName(setKey, member, team)
    if (label !== setKey) return { kind: 'set', label, source: recipient }
    return
  }
  if (Object.hasOwn(skills, key)) {
    const [id, label] = skills[key]
    const source = team.findIndex((c) => c.id === id)
    if (source >= 0) return { kind: 'skill', label, source }
    return
  }
  const weapon = member.weapon
  const charSuffix = member.id ? new RegExp(`-${member.id}$`) : null
  const stripped = charSuffix ? key.replace(charSuffix, '') : key
  const stem = stripped
    .replace(
      /-(?:on-skill-hit|on-stellar-damage|na-dmg|skill-buff|bonus-buff|dmg%|dmgp|base|other|buff|na|ele|skill)$/,
      '',
    )
    .replaceAll('-', '')
  if (
    weapon &&
    (weapons[key] === weapon ||
      weapons[stripped] === weapon ||
      stem === weapon ||
      (key === 'wavebreaker' && ['wavebreakersfin', 'mouunsmoon', 'akuoumaru'].includes(weapon)))
  ) {
    return { kind: 'weapon', label: weaponNames.get(weapon), source: recipient }
  }
  if (key === 'crane-dmg%') {
    const holders = team.flatMap((c, i) => (c.weapon === 'cranesechoingcall' ? [i] : []))
    if (holders.length)
      return {
        kind: 'weapon',
        label: weaponNames.get('cranesechoingcall'),
        source: holders.length === 1 ? holders[0] : null,
      }
    return
  }
  return identify(key, recipient, team)
}

const baseStats = { base_atk: '基础攻击力', base_def: '基础防御力', base_hp: '基础生命值' }
function values(lines: any[], element?: string, accept?: (stat: string) => boolean, key?: string) {
  const result = {}
  for (const line of lines.slice(2)) {
    if (typeof line !== 'string') continue
    const [stat, raw] = line.split(': ')
    const value = Number(raw)
    if (!Number.isFinite(value) || !value) continue
    if (accept && Object.hasOwn(baseStats, stat)) {
      if (accept(stat.slice(5))) result[baseStats[stat]] = value
      continue
    }
    if (/^(hydro|pyro|cryo|anemo|geo|electro|dendro|phys)%$/.test(stat)) {
      if (stat !== (element === 'physical' ? 'phys' : element) + '%') continue
    } else if (!/^(cr|cd|em|er|atk%?|hp%?|def%?|dmg%)$/.test(stat)) continue
    if (!accept || accept(stat)) result[stat] = value
  }
  return statText(result, dmgLabelForKey(key ?? ''))
}

// ReactBonusMod names in the observer are the engine keys, including keys
// for party-wide equipment buffs that do not belong to the hit's actor.
const reactionAliases = new Map([
  ['anastasya-burst-love-buff', 'anastasya-burst-love'],
  ['danica-burst-purge', 'danica-burst'],
  ['gleaming-moon-devotion-reaction', 'silkenmoon-4pc'],
  ['gleaming-moon-intent-reaction', 'skysunveiling-4pc'],
  ['diona-revelation-c6-ssc', 'diona-c6'],
  ['diona-revelation-c6-ssw', 'diona-c6'],
])
const hitWeapons = new Map([
  ['maelstrom-atkp-bonus', 'hymnofthemaelstrom'],
  ['starcallerswatch-buff', 'starcallerswatch'],
  ['widsith', 'thewidsith'],
  ['gest-of-the-mighty-wolf-stacks', 'gestofthemightywolf'],
  ['symphonist-chanson-de-baies', 'symphonistofscents'],
  ['primordial', 'primordialjadewingedspear'],
  ['nightweavers', 'nightweaverslookingglass'],
  ['thus-lied-the-viper', 'breezebornerefrain'],
  ['breezeborne-stellar', 'breezebornerefrain'],
  ['cashflow-stellar', 'cashflowsupervision'],
  ['newbough-verdant-stellar', 'newbough'],
  ['wintersheavyheart-react', 'wintersheavyheart'],
  ['golden-frostbound-oath-team-lcr', 'goldenfrostboundoath'],
  ['golden-frostbound-oath-lcr', 'goldenfrostboundoath'],
  ['fracturedhalo-lc-dmg', 'fracturedhalo'],
  ['a-teaspoon-of-transcendence-stellar', 'ateaspoonoftranscendence'],
  ['echoes-of-the-heart-stellar', 'echoesoftheheart'],
  ['emberwell-stellar', 'emberwell'],
  ['golden-melody-stellar', 'forgedbythegoldenmelody'],
  ['golden-melody-contrapuntal-stellar', 'forgedbythegoldenmelody'],
])
const hitSkills = new Map([
  ['diluc-q', ['diluc', '4阶突破天赋 · 熔毁之翼']],
  ['prune-tolling-rally', ['prune', '振铃鼓舞']],
  ['hexerei-on-swirl-buff', ['venti', '魔导 · 扩散增伤']],
  ['xianyun-starwicker-hook', ['xianyun', '竹星 · 下落攻击增益']],
  ['yunjin-burst', ['yunjin', '飞云旗阵']],
  ['valeriy-charge', ['valeriy', '强化重击 · 队伍增益']],
  ['shenhe-quill-hook', ['shenhe', '冰翎']],
  ['illuga-burst-song', ['illuga', '夜莺之歌']],
  ['lauma-pale-hymn-buff', ['lauma', '苍色祷歌']],
  ['mavuika-burst-fs-q', ['mavuika', '坠日斩 · 战意']],
  ['mavuika-burst-fs-na', ['mavuika', '驰轮车普攻 · 战意']],
  ['mavuika-burst-fs-ca', ['mavuika', '驰轮车重击 · 战意']],
  ['mavuika-c2-q', ['mavuika', '2命 · 灰烬的代价']],
  ['mavuika-c2-na', ['mavuika', '2命 · 灰烬的代价']],
  ['mavuika-c2-ca', ['mavuika', '2命 · 灰烬的代价']],
  ['mavuika-a4-buff', ['mavuika', '4阶突破天赋 · 基扬戈兹']],
  ['citlali-c1', ['citlali', '1命 · 四百星的芒刃']],
  ['citlali-a4', ['citlali', '4阶突破天赋 · 白燧蝶的星衣']],
  ['citlali-c4', ['citlali', '4命 · 拒亡者的灵髑']],
  ['xilonen-c4', ['xilonen', '4命 · 献予午后的花之梦']],
  ['xilonen-c6', ['xilonen', '6命 · 献予永夜的狂欢舞']],
  ['alyosha-ssc', ['alyosha', '元素战技']],
  ['alyohsa-hunters-precision-atkp', ['alyosha', '元素战技']],
  ['qiqi-revelation-ssc', ['qiqi', '寒病鬼差']],
  ['qiqi-revelation-ssw', ['qiqi', '寒病鬼差']],
  ['mizuki-swirl-buff', ['yumemizukimizuki', '元素战技']],
  ['kaveh-q-dmg-bonus', ['kaveh', '元素爆发']],
  ['lohen-hexerei', ['lohen', '魔导']],
  ['mona-hexerei-astral-glow-vaporize', ['mona', '魔导']],
  ['columbina-elevation-direct', ['columbina', '命座 · 月反应擢升']],
  ['columbina-elevation-reaction', ['columbina', '命座 · 月反应擢升']],
  ['lauma-lunarbloom-bonus-c6', ['lauma', talentLabel('lauma', 'c6')]],
])
export function appliedSource(key, recipient, team, personal = false) {
  if (typeof key !== 'string' || !team?.[recipient]) return null
  const member = team[recipient]
  if (/^(pyro-res|hydro-res-hpp|dendro-res-50|cryo-res-lunarcharge)$/.test(key))
    return { kind: 'team', label: modifierName(key, member, team), source: null }
  if (key === 'traveler-story-quest-buffs' && /^(aether|lumine)/.test(member.id))
    return { kind: 'skill', label: modifierName(key, member, team), source: recipient }
  if (hitSkills.has(key)) {
    const [id, label] = hitSkills.get(key)
    const source = team.findIndex((c) => c.id === id)
    return source >= 0 ? { kind: 'skill', label, source } : null
  }
  if (key === 'cinnabar-' + member.id && member.weapon === 'cinnabarspindle')
    return { kind: 'weapon', label: weaponNames.get(member.weapon), source: recipient }
  const hitWeaponId =
    hitWeapons.get(key) ?? (member.id ? hitWeapons.get(key.replace(new RegExp(`-${member.id}$`), '')) : undefined)
  const weapon = hitWeaponId
  if (weapon) {
    const owners = team.flatMap((m, i) => (m.weapon === weapon ? [i] : []))
    if (!owners.length || !weaponNames.has(weapon)) return null
    return { kind: 'weapon', label: weaponNames.get(weapon), source: owners.length === 1 ? owners[0] : null }
  }
  const effect = personal
    ? sourceFor(key, recipient, team)
    : (identify(key, recipient, team) ?? sourceFor(key, recipient, team))
  if (!effect?.label) return null
  const { label, kind, source } = effect
  const prefix = team[source]?.name + ' · '
  return { label: label.startsWith(prefix) ? label.slice(prefix.length) : label, kind, source }
}

export function reactionSource(key, recipient, team) {
  const personal = /^(aubade|scarletproof|disenchantment|vv|flower|crimson|tf)-4pc\b/.test(key)
  return appliedSource(reactionAliases.get(key) ?? key, recipient, team, personal)
}

function percent(amount) {
  return (amount > 0 ? '+' : '') + Number((100 * amount).toFixed(2)) + '%'
}

// The observer records party slots, not the sorted ranks of contributors.
// Keep the engine total alone for older traces or incomplete attribution.
function baseDamageEffects(stats, tag, team) {
  const values = stats.base_damage_mods
  const total = stats.react_base_dmg_bonus ?? stats.base_dmg_bonus ?? stats.base_damage_bonus
  if (
    !Number.isInteger(tag) ||
    tag < 30 ||
    tag > 37 ||
    !Number.isFinite(total) ||
    !Array.isArray(values) ||
    values.length !== 4
  )
    return []
  let sum = 0
  const rows = []
  for (const [source, value] of values.entries()) {
    if (!Number.isFinite(value) || value < 0 || (value && !team[source])) return []
    if (!value) continue
    sum += value
    rows.push({
      key: 'base-dmg-' + source,
      kind: 'skill',
      source,
      label: tag >= 35 ? '星反应天赋' : '月反应天赋',
      detail: '基础伤害加成 ' + percent(value),
    })
  }
  return Math.abs(total - sum) < 1e-6 ? rows : []
}

export function reactionEffects(stats, tag, index, team) {
  const rows = baseDamageEffects(stats, tag, team)
  if (!stats.react_bonus) return rows
  const label = tag >= 35 ? '星反应' : tag >= 30 ? '月反应' : '反应'
  for (const key of Object.keys(stats.reaction_mods ?? {}).sort()) {
    const value = stats.reaction_mods[key]
    if (!Number.isFinite(value) || !value) continue
    const effect = reactionSource(key, index, team)
    if (effect) rows.push({ ...effect, key, detail: label + '增伤 ' + percent(value) })
  }
  return rows
}

const elements = {
  pyro: '火',
  hydro: '水',
  anemo: '风',
  electro: '雷',
  cryo: '冰',
  geo: '岩',
  dendro: '草',
  physical: '物理',
}
function enemyModifier(lines: any[], element?: string) {
  if (element && (!elements[element] || !lines.includes('ele: ' + element))) return
  const amount = Number(lines.find((s) => typeof s === 'string' && s.startsWith('amount: '))?.slice(8))
  if (!Number.isFinite(amount) || !amount) return
  const label = element ? elements[element] + '抗性' : '防御力'
  return '目标' + label + ' ' + percent(amount)
}

// Mirror enemy.calc / calcDirectReaction. A stat in the snapshot can be
// unused, e.g. +ATK and +EM in the same Gilded Dreams modifier.
const directTags = new Set([32, 33, 34, 36, 37])
function usedStats({ calc, tag, crit }, logs) {
  const ordinary = tag < 16 // AttackTagNoneStat
  const scaling = calc.use_hp ? 'hp' : calc.use_def ? 'def' : calc.use_em ? 'em' : 'atk'
  const scaled = Number.isFinite(calc.talent) && calc.talent !== 0
  const direct = directTags.has(tag)
  return (stat) => {
    if (stat === 'cr') return calc.cr > 0
    if (stat === 'cd') return crit === true
    if (stat === 'em') return (scaled && (scaling === 'em' || direct)) || !!logs.amp || !!logs.cata
    if (stat === 'dmg%') return ordinary && Number.isFinite(calc.bonus_dmg) && calc.bonus_dmg !== calc.ele_per
    if (stat === 'er') return false
    if (/^(atk|hp|def)%?$/.test(stat)) return scaled && stat.startsWith(scaling)
    return ordinary && Number.isFinite(calc.ele_per) && calc.ele_per !== 0
  }
}

// Pair this damage's own snapshot and target modifiers with its calc. Using
// active intervals instead would include late buffs and lose expired snapshots.
export function appliedEffects(logs, hit, team) {
  const { calc, index, element } = hit
  const rows = []
  if (!team[index] || !(hit.damage > 0) || !calc) return rows
  const accept = usedStats(hit, logs)
  function add(key: any, lines: any, group?: string) {
    if (typeof key !== 'string' || !Array.isArray(lines) || lines[0] !== 'status: added') return
    const detail =
      group === 'resist_mods'
        ? element && enemyModifier(lines, element)
        : group === 'def_mods'
          ? enemyModifier(lines)
          : values(lines, element, accept, key)
    if (!detail) return
    // AttackMods are personal for sets like Emblem. Other sets (e.g. Noblesse,
    // Deepwood) can belong to a different character, so resolve across the team.
    const personal = group === 'pre_damage_mods' || key.endsWith('-2pc') || key === 'furnace-4pc-atk'
    const info = appliedSource(key, index, team, personal)
    if (info) rows.push({ ...info, detail, key })
  }
  function pairs(group) {
    const list = logs[group]
    if (!Array.isArray(list)) return
    for (let i = 0; i + 1 < list.length; i += 2) add(list[i], list[i + 1], group)
  }
  // Shared hits have a synthetic snapshot. Their CR/CD/EM belong to the
  // individual contributors; only the enemy modifiers apply to the aggregate.
  if (!hit.shared) {
    // Snapshot entries come from an unordered Go map. Preserve the separate
    // ordered modifier pairs and the chronological hit list.
    for (const key of Object.keys(logs).sort()) add(key, logs[key])
    pairs('pre_damage_mods')
    // A direct reaction's flat damage is added after the reaction multiplier.
    if (hit.reaction && (!directTags.has(hit.tag) || calc.talent))
      rows.push(...reactionEffects(calc, hit.tag, index, team))
  }
  pairs('resist_mods')
  if (calc.ignore_def < 1 && calc.def_adj) pairs('def_mods')
  return rows
}

// pkg/enemy/attack.go writes the ordinary snapshot modifiers at the top
// level. Only pre_damage_mods contains the alternating key / data pairs
// returned by ApplyAttackMods for this particular target and hit.
export function hitEffects(sample, team) {
  const rows = []
  for (const { event, frame, char_index: recipient, logs } of sample.logs ?? []) {
    if (
      event !== 'damage' ||
      !team[recipient] ||
      !(logs?.damage > 0) ||
      !(logs.target > 0) ||
      'damage_pre_shield' in logs ||
      !Array.isArray(logs.pre_damage_mods)
    )
      continue
    const pairs = logs.pre_damage_mods
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      const key = pairs[i],
        lines = pairs[i + 1]
      if (typeof key !== 'string' || !Array.isArray(lines) || lines[0] !== 'status: added') continue
      const detail = values(lines, logs.ele, undefined, key)
      if (!detail) continue
      const effect = sourceFor(key, recipient, team)
      if (!effect?.label) continue
      rows.push({ start: frame, end: frame + 1, ...effect, recipient, target: logs.target, key, detail })
    }
  }
  return rows
}
