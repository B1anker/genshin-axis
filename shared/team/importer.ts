import { build as defaultBuild, mainOptions, subOptions } from './builds.ts'
import { maxRefine } from './gear.ts'
import { switches } from './mechanics.ts'
import { aliases } from './roster.ts'
import { flatStats, packStatsIntoPieces, roundStat, subCap } from './quick-build.ts'

const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]/g, '')

const goodStatMap = {
  hp: 'hp',
  hp_: 'hp%',
  atk: 'atk',
  atk_: 'atk%',
  def: 'def',
  def_: 'def%',
  eleMas: 'em',
  enerRech_: 'er',
  critRate_: 'cr',
  critDMG_: 'cd',
  heal_: 'heal',
  pyro_dmg_: 'pyro%',
  hydro_dmg_: 'hydro%',
  cryo_dmg_: 'cryo%',
  electro_dmg_: 'electro%',
  anemo_dmg_: 'anemo%',
  geo_dmg_: 'geo%',
  dendro_dmg_: 'dendro%',
  physical_dmg_: 'phys%',
}

const enkaStatMap = {
  FIGHT_PROP_HP: 'hp',
  FIGHT_PROP_HP_PERCENT: 'hp%',
  FIGHT_PROP_ATTACK: 'atk',
  FIGHT_PROP_ATTACK_PERCENT: 'atk%',
  FIGHT_PROP_DEFENSE: 'def',
  FIGHT_PROP_DEFENSE_PERCENT: 'def%',
  FIGHT_PROP_ELEMENT_MASTERY: 'em',
  FIGHT_PROP_CHARGE_EFFICIENCY: 'er',
  FIGHT_PROP_CRITICAL: 'cr',
  FIGHT_PROP_CRITICAL_HURT: 'cd',
  FIGHT_PROP_HEAL_ADD: 'heal',
  FIGHT_PROP_FIRE_ADD_HURT: 'pyro%',
  FIGHT_PROP_WATER_ADD_HURT: 'hydro%',
  FIGHT_PROP_ICE_ADD_HURT: 'cryo%',
  FIGHT_PROP_ELEC_ADD_HURT: 'electro%',
  FIGHT_PROP_WIND_ADD_HURT: 'anemo%',
  FIGHT_PROP_ROCK_ADD_HURT: 'geo%',
  FIGHT_PROP_GRASS_ADD_HURT: 'dendro%',
  FIGHT_PROP_PHYSICAL_ADD_HURT: 'phys%',
}

const goodSlotIndex = { flower: 0, plume: 1, sands: 2, goblet: 3, circlet: 4 }
const enkaSlotIndex = {
  EQUIP_BRACER: 0,
  EQUIP_NECKLACE: 1,
  EQUIP_SHOES: 2,
  EQUIP_RING: 3,
  EQUIP_DRESS: 4,
}

const travelerDepotElement = {
  502: 'pyro',
  503: 'hydro',
  504: 'anemo',
  505: 'cryo',
  506: 'geo',
  507: 'electro',
  508: 'dendro',
  702: 'pyro',
  703: 'hydro',
  704: 'anemo',
  705: 'cryo',
  706: 'geo',
  707: 'electro',
  708: 'dendro',
}

// 5-star Lv0 -> Lv20 main stat curves; 4-star scales cleanly from standard Genshin tables.
const mainCurve5 = {
  hp: [717, 4780],
  atk: [47, 311],
  'hp%': [7.0, 46.6],
  'atk%': [7.0, 46.6],
  'def%': [8.7, 58.3],
  em: [28, 187],
  er: [7.8, 51.8],
  cr: [4.7, 31.1],
  cd: [9.3, 62.2],
  heal: [5.4, 35.9],
  'pyro%': [7.0, 46.6],
  'hydro%': [7.0, 46.6],
  'cryo%': [7.0, 46.6],
  'electro%': [7.0, 46.6],
  'anemo%': [7.0, 46.6],
  'geo%': [7.0, 46.6],
  'dendro%': [7.0, 46.6],
  'phys%': [8.7, 58.3],
}

function goodMainStatValue(key, rarity = 5, level = 20) {
  const pair = mainCurve5[key]
  if (!pair) return 0
  const maxLv = rarity >= 5 ? 20 : rarity === 4 ? 16 : 12
  const scale = rarity >= 5 ? 1 : rarity === 4 ? 0.746 : 0.498
  const lv = Math.max(0, Math.min(maxLv, Number(level) || 0))
  const lo = pair[0] * scale
  const hi = pair[1] * scale
  const v = lo + ((hi - lo) * lv) / Math.max(1, maxLv)
  return roundStat(key, v)
}

const ascensionCaps = [20, 40, 50, 60, 70, 80]
function isUnascended(level, ascension) {
  if (!Number.isInteger(ascension)) return false
  const idx = ascensionCaps.indexOf(level)
  return idx >= 0 && ascension <= idx
}

function buildLookup(db) {
  const charByKey = new Map()
  const charByYatta = new Map()
  for (const c of db.characters) {
    charByKey.set(norm(c.id), c)
    charByKey.set(norm(c.name), c)
    if (c.route) charByKey.set(norm(c.route), c)
    if (c.yattaId != null) charByYatta.set(String(c.yattaId), c)
    if (aliases[c.id]) {
      for (const a of aliases[c.id].split(/\s+/)) {
        if (a) charByKey.set(norm(a), c)
      }
    }
  }
  // Map GOOD traveler keys like TravelerAnemo -> aetheranemo by default
  for (const el of ['anemo', 'geo', 'electro', 'dendro', 'hydro', 'pyro', 'cryo']) {
    const boy = db.characters.find((c) => c.id === 'aether' + el)
    if (boy) charByKey.set('traveler' + el, boy)
  }

  const weaponByKey = new Map()
  const weaponByYatta = new Map()
  for (const w of db.weapons) {
    weaponByKey.set(norm(w.id), w)
    weaponByKey.set(norm(w.name), w)
    if (w.route) weaponByKey.set(norm(w.route), w)
    if (w.yattaId != null) weaponByYatta.set(String(w.yattaId), w)
  }

  const setByKey = new Map()
  const setByYatta = new Map()
  for (const s of db.sets) {
    setByKey.set(norm(s.id), s)
    setByKey.set(norm(s.name), s)
    if (s.route) setByKey.set(norm(s.route), s)
    if (s.yattaId != null) setByYatta.set(String(s.yattaId), s)
  }
  return { charByKey, charByYatta, weaponByKey, weaponByYatta, setByKey, setByYatta }
}

function setsFromCounts(counts: Record<string, number>) {
  const active = Object.entries(counts)
    .filter(([id, n]) => id && n >= 2)
    .sort((a, b) => b[1] - a[1])
  if (!active.length) return ['', '']
  if (active[0][1] >= 4) return [active[0][0], active[0][0]]
  if (active.length >= 2) return [active[0][0], active[1][0]]
  return [active[0][0], '']
}

function normalizePiece(rawPiece, slotIndex, warnings) {
  const allowed = mainOptions[slotIndex]
  const defaultMain = Object.keys(allowed)[0]
  if (!rawPiece) {
    const padSubs = subOptions
      .filter((k) => k !== defaultMain)
      .slice(0, 4)
      .map((k) => [k, 0])
    return { main: defaultMain, value: 0, subs: padSubs }
  }
  let main = rawPiece.main
  if (!Object.hasOwn(allowed, main)) {
    warnings.push(`第 ${slotIndex + 1} 件圣遗物主词条无效，已重置`)
    main = defaultMain
  }
  const maxMain = allowed[main]
  const value = roundStat(main, Math.max(0, Math.min(maxMain, Number(rawPiece.value) || 0)))
  const used = new Set([main])
  const subs = []
  for (const [k, rawVal] of rawPiece.subs ?? []) {
    if (!subOptions.includes(k)) continue
    const v = roundStat(k, Math.max(0, Math.min(subCap(k), Number(rawVal) || 0)))
    if (v <= 0) continue
    if (used.has(k)) {
      warnings.push(`第 ${slotIndex + 1} 件存在冲突副词条，已忽略重复项`)
      continue
    }
    used.add(k)
    subs.push([k, v])
    if (subs.length === 4) break
  }
  for (const k of subOptions) {
    if (subs.length >= 4) break
    if (!used.has(k)) {
      subs.push([k, 0])
      used.add(k)
    }
  }
  return { main, value, subs }
}

function finalizeMember(charMeta, raw, db, warnings) {
  const fallback = defaultBuild(charMeta, db)
  let weapon = raw.weapon
  if (!weapon || weapon.weaponType !== charMeta.weaponType) {
    if (raw.weaponLabel) warnings.push(`未收录或不匹配的武器「${raw.weaponLabel}」，已回退为默认武器`)
    weapon = db.weapons.find((w) => w.id === fallback.weapon)
  }
  const maxWLevel = weapon.rarity <= 2 ? 70 : 90
  const maxRef = maxRefine(weapon)
  const level = Math.max(1, Math.min(100, Math.round(Number(raw.level) || 90)))
  const consLimit = charMeta.id === 'aloy' ? 0 : 6
  const cons = Math.max(0, Math.min(consLimit, Math.round(Number(raw.cons) || 0)))
  const talents = (raw.talents ?? [9, 9, 9])
    .slice(0, 3)
    .map((v) => Math.max(1, Math.min(10, Math.round(Number(v) || 1))))
  while (talents.length < 3) talents.push(1)
  const weaponLevel = Math.max(1, Math.min(maxWLevel, Math.round(Number(raw.weaponLevel) || maxWLevel)))
  const refine = Math.max(1, Math.min(maxRef, Math.round(Number(raw.refine) || 1)))
  const sw = switches(charMeta.id)
  const unlocks = Object.keys(sw).length ? Object.fromEntries(Object.keys(sw).map((k) => [k, true])) : undefined
  if (unlocks) {
    warnings.push(`未包含「${Object.values(sw).join(' / ')}」状态，默认按开启处理`)
  }
  const pieces = [0, 1, 2, 3, 4].map((i) => normalizePiece(raw.pieces?.[i], i, warnings))
  const buildObj = {
    id: charMeta.id,
    level,
    cons,
    talents,
    hp: 100,
    ...(unlocks ? { unlocks } : {}),
    weapon: weapon.id,
    weaponLevel,
    refine,
    sets: raw.sets ?? ['', ''],
    pieces,
  }
  return {
    id: charMeta.id,
    name: charMeta.name,
    weaponName: weapon.name,
    build: buildObj,
    warnings,
  }
}

function parseGood(data, db, lookup) {
  const weaponsByLoc = new Map()
  for (const w of data.weapons ?? []) {
    if (w?.location) weaponsByLoc.set(norm(w.location), w)
  }
  const artsByLoc = new Map()
  for (const a of data.artifacts ?? []) {
    if (!a?.location) continue
    const k = norm(a.location)
    if (!artsByLoc.has(k)) artsByLoc.set(k, [])
    artsByLoc.get(k).push(a)
  }

  const charEntries = Array.isArray(data.characters) ? data.characters : []
  const locKeys = new Set(charEntries.map((c) => norm(c.key)))
  // Support partial GOOD exports containing only equipped weapons/artifacts
  for (const k of [...weaponsByLoc.keys(), ...artsByLoc.keys()]) {
    if (!locKeys.has(k))
      charEntries.push({ key: k, level: 90, constellation: 0, talent: { auto: 9, skill: 9, burst: 9 } })
  }

  const characters = []
  const skipped = []
  for (const entry of charEntries) {
    const k = norm(entry.key)
    const charMeta = lookup.charByKey.get(k)
    if (!charMeta) {
      skipped.push(entry.key || '未知角色')
      continue
    }
    const warnings = []
    if (isUnascended(entry.level, entry.ascension)) {
      warnings.push(`角色为 ${entry.level}/${entry.level} 未突破，模拟按已突破处理`)
    }
    const wRaw = weaponsByLoc.get(k)
    const weapon = wRaw ? lookup.weaponByKey.get(norm(wRaw.key)) : null
    if (wRaw && isUnascended(wRaw.level, wRaw.ascension)) {
      warnings.push(`武器为 ${wRaw.level}/${wRaw.level} 未突破，模拟按已突破处理`)
    }
    const equippedArts = artsByLoc.get(k) ?? []
    const pieces = Array(5).fill(null)
    const setCounts = {}
    for (const a of equippedArts) {
      const slot = goodSlotIndex[a.slotKey]
      if (slot == null) continue
      const setMeta = lookup.setByKey.get(norm(a.setKey))
      if (setMeta) setCounts[setMeta.id] = (setCounts[setMeta.id] ?? 0) + 1
      else if (a.setKey) warnings.push(`未收录圣遗物套装「${a.setKey}」`)
      const mainKey = goodStatMap[a.mainStatKey]
      pieces[slot] = {
        main: mainKey,
        value: goodMainStatValue(mainKey, a.rarity ?? 5, a.level ?? 20),
        subs: (a.substats ?? []).map((s) => [goodStatMap[s.key], s.value]),
      }
    }
    const missingCount = pieces.filter((p) => !p).length
    if (missingCount > 0 && missingCount < 5) warnings.push(`仅装备了 ${5 - missingCount} 件圣遗物，空缺部位按 0 填充`)
    if (missingCount === 5) warnings.push('未发现已装备圣遗物，词条按 0 填充')

    const t = entry.talent ?? {}
    characters.push(
      finalizeMember(
        charMeta,
        {
          level: entry.level ?? 90,
          cons: entry.constellation ?? 0,
          talents: [t.auto ?? 9, t.skill ?? 9, t.burst ?? 9],
          weapon,
          weaponLabel: wRaw?.key,
          weaponLevel: wRaw?.level ?? 90,
          refine: wRaw?.refinement ?? 1,
          sets: setsFromCounts(setCounts),
          pieces,
        },
        db,
        warnings,
      ),
    )
  }

  return {
    format: 'GOOD',
    label: 'GOOD JSON',
    characters,
    skipped,
    globalWarnings: ['仅导入已装备到角色身上的武器与圣遗物，不保存未装备背包，避免占用过多本地存储。'],
  }
}

function parseEnka(data, db, lookup) {
  const list = Array.isArray(data.avatarInfoList) ? data.avatarInfoList : data.avatarId ? [data] : []
  if (!list.length) {
    throw new Error('Enka 数据中未找到公开的角色展柜（avatarInfoList）。请确认游戏内已开启「显示角色详情」。')
  }

  const characters = []
  const skipped = []
  for (const av of list) {
    const avatarId = String(av.avatarId ?? '')
    let charMeta = lookup.charByYatta.get(avatarId)
    if (!charMeta && (avatarId === '10000005' || avatarId === '10000007')) {
      const el = travelerDepotElement[av.skillDepotId] ?? 'anemo'
      charMeta = lookup.charByYatta.get(`${avatarId}-${el}`)
    }
    if (!charMeta) {
      skipped.push(`角色 ID ${avatarId || '未知'}`)
      continue
    }
    const warnings = []
    const level = Number(av.propMap?.['4001']?.val) || 90
    const ascension = av.propMap?.['1002']?.val != null ? Number(av.propMap['1002'].val) : null
    if (isUnascended(level, ascension)) {
      warnings.push(`角色为 ${level}/${level} 未突破，模拟按已突破处理`)
    }
    const cons = (av.talentIdList ?? []).length
    const skillMap = av.skillLevelMap ?? {}
    const talents = ['normal', 'skill', 'burst'].map((kind) => {
      const sk = charMeta.skills?.find((s) => s.kind === kind)
      const val = sk?.skillId != null ? skillMap[String(sk.skillId)] : null
      return val != null ? Number(val) : 9
    })

    const wEquip = (av.equipList ?? []).find((e) => e.flat?.itemType === 'ITEM_WEAPON' || e.weapon)
    const weapon = wEquip ? lookup.weaponByYatta.get(String(wEquip.itemId)) : null
    const wLevel = Number(wEquip?.weapon?.level) || 90
    const wAsc = wEquip?.weapon?.promoteLevel != null ? Number(wEquip.weapon.promoteLevel) : null
    if (wEquip && isUnascended(wLevel, wAsc)) {
      warnings.push(`武器为 ${wLevel}/${wLevel} 未突破，模拟按已突破处理`)
    }
    const affixVal = wEquip?.weapon?.affixMap ? Object.values(wEquip.weapon.affixMap)[0] : 0
    const refine = (Number(affixVal) || 0) + 1

    const pieces = Array(5).fill(null)
    const setCounts = {}
    for (const eq of av.equipList ?? []) {
      if (eq.flat?.itemType !== 'ITEM_RELIQUARY' && !eq.reliquary) continue
      const slot = enkaSlotIndex[eq.flat?.equipType]
      if (slot == null) continue
      const setIdMatch = String(eq.flat?.icon ?? '').match(/UI_RelicIcon_(\d+)_/)
      const setMeta = setIdMatch ? lookup.setByYatta.get(setIdMatch[1]) : null
      if (setMeta) setCounts[setMeta.id] = (setCounts[setMeta.id] ?? 0) + 1
      else if (setIdMatch) warnings.push(`未收录圣遗物套装 ID ${setIdMatch[1]}`)
      const mainKey = enkaStatMap[eq.flat?.reliquaryMainstat?.mainPropId]
      const mainVal = Number(eq.flat?.reliquaryMainstat?.statValue) || 0
      const subs = (eq.flat?.reliquarySubstats ?? []).map((s) => [
        enkaStatMap[s.appendPropId],
        Number(s.statValue) || 0,
      ])
      pieces[slot] = { main: mainKey, value: mainVal, subs }
    }
    const missingCount = pieces.filter((p) => !p).length
    if (missingCount > 0 && missingCount < 5) warnings.push(`仅装备了 ${5 - missingCount} 件圣遗物，空缺部位按 0 填充`)

    characters.push(
      finalizeMember(
        charMeta,
        {
          level,
          cons,
          talents,
          weapon,
          weaponLabel: wEquip ? `武器 ID ${wEquip.itemId}` : '',
          weaponLevel: wLevel,
          refine,
          sets: setsFromCounts(setCounts),
          pieces,
        },
        db,
        warnings,
      ),
    )
  }

  return {
    format: 'ENKA',
    label: 'Enka.Network 展柜',
    characters,
    skipped,
    globalWarnings: ['Enka 返回的圣遗物副词条已按游戏面板四舍五入，累加后可能与游戏内面板存在约 ±0.3% 微小差异。'],
  }
}

const panelStatMap = {
  生命值: 'hp',
  攻击力: 'atk',
  防御力: 'def',
  元素精通: 'em',
  元素充能效率: 'er',
  暴击率: 'cr',
  暴击伤害: 'cd',
  治疗加成: 'heal',
  火元素伤害加成: 'pyro%',
  水元素伤害加成: 'hydro%',
  冰元素伤害加成: 'cryo%',
  雷元素伤害加成: 'electro%',
  风元素伤害加成: 'anemo%',
  岩元素伤害加成: 'geo%',
  草元素伤害加成: 'dendro%',
  物理伤害加成: 'phys%',
}
// Flat and percent HP, ATK and DEF share a name, only the unit tells them apart.
const panelStat = (name, unit) => {
  const key = panelStatMap[name]
  return ['hp', 'atk', 'def'].includes(key) ? key + unit : key
}
const panelSlotIndex = { '🌷': 0, '🪶': 1, '⏳': 2, '🍷': 3, '👑': 4 }
const panelChar = /^(.+?) \[Lv\. (\d+), ☆\d, C(\d)\] \[Lv\. (.+)\]$/
const panelWeapon = /^(.+?) \[Lv\. (\d+), ☆\d, ❖(\d)\]$/
const panelPiece = /^(\S+) (\S+?): ([\d.]+)(%?) \[☆\d \+\d+ (.+?)\]/
const isPanelText = (text) => /^\/\/ .+ \[Lv\. \d+, ☆\d, C\d\]/m.test(text)

// Chinese panel dump: one comment block per character between "=====" lines,
// with the weapon, the final stats and the five artifacts.
function parsePanelText(text, db, lookup) {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/^\s*\/\/ ?/, '').trim())
  const blocks: string[][] = [[]]
  for (const line of lines) {
    if (/^={5,}$/.test(line)) blocks.push([])
    else if (line && !/^-{5,}$/.test(line)) blocks.at(-1).push(line)
  }
  // Every block ends in a separator, so text after the last one was cut off.
  const cut = blocks.pop().length > 0

  const characters = []
  const skipped = []
  for (const block of blocks) {
    const head = block.length && panelChar.exec(block[0])
    if (!head) continue
    const charMeta = lookup.charByKey.get(norm(head[1]))
    if (!charMeta) {
      skipped.push(head[1])
      continue
    }
    const warnings = []
    // "Lv. 11 (8 +3)" is 8 plus a constellation bonus the engine adds itself.
    const talents = head[4].split(/, Lv\. /).map((t) => Number(/\((\d+) /.exec(t)?.[1] ?? t))
    const level = Number(head[2])
    if (ascensionCaps.includes(level)) warnings.push(`文件没写 ${level} 级是否已突破，按已突破处理`)
    const w = block.map((l) => panelWeapon.exec(l)).find(Boolean)
    const pieces = Array(5).fill(null)
    const setCounts = {}
    block.forEach((line, i) => {
      const piece = panelPiece.exec(line)
      const slot = piece && panelSlotIndex[piece[1]]
      if (slot == null) return
      const setMeta = lookup.setByKey.get(norm(piece[5]))
      if (setMeta) setCounts[setMeta.id] = (setCounts[setMeta.id] ?? 0) + 1
      else warnings.push(`未收录圣遗物套装「${piece[5]}」`)
      pieces[slot] = {
        main: panelStat(piece[2], piece[4]),
        value: Number(piece[3]),
        subs: [...(block[i + 1] ?? '').matchAll(/\[([^[\]:]+): ([\d.]+)(%?)[^\]]*\]/g)].map((m) => [
          panelStat(m[1], m[3]),
          Number(m[2]),
        ]),
      }
    })
    const missingCount = pieces.filter((p) => !p).length
    if (missingCount > 0 && missingCount < 5) warnings.push(`仅装备了 ${5 - missingCount} 件圣遗物，空缺部位按 0 填充`)
    if (missingCount === 5) warnings.push('未发现已装备圣遗物，词条按 0 填充')
    characters.push(
      finalizeMember(
        charMeta,
        {
          level,
          cons: Number(head[3]),
          talents,
          weapon: w && lookup.weaponByKey.get(norm(w[1])),
          weaponLabel: w?.[1],
          weaponLevel: w?.[2],
          refine: w?.[3],
          sets: setsFromCounts(setCounts),
          pieces,
        },
        db,
        warnings,
      ),
    )
  }
  return {
    format: 'PANEL',
    label: '角色面板文本',
    characters,
    skipped,
    globalWarnings: cut ? ['文本末尾不完整，最后一名角色没有导入。请选择完整的文件。'] : [],
  }
}

function splitAggregateToPieces(stats, charElement, warnings) {
  // Choose plausible main stats that fit inside the aggregate stat pool so total stays exact.
  const remain = { ...stats }
  const mains = ['hp', 'atk', 'atk%', charElement + '%', 'cr']
  const mainVals = [0, 0, 0, 0, 0]

  // Flower & Plume
  mainVals[0] = Math.min(mainOptions[0].hp, remain.hp ?? 0)
  remain.hp = Math.max(0, (remain.hp ?? 0) - mainVals[0])
  mainVals[1] = Math.min(mainOptions[1].atk, remain.atk ?? 0)
  remain.atk = Math.max(0, (remain.atk ?? 0) - mainVals[1])

  // Goblet: check elemental/physical bonus first, otherwise pick largest fitting main
  const elemKeys = ['pyro%', 'hydro%', 'cryo%', 'electro%', 'anemo%', 'geo%', 'dendro%', 'phys%']
  const activeElem = elemKeys.find((k) => (remain[k] ?? 0) > 1)
  if (activeElem) {
    mains[3] = activeElem
    mainVals[3] = Math.min(mainOptions[3][activeElem], remain[activeElem])
    remain[activeElem] = Math.max(0, remain[activeElem] - mainVals[3])
  } else {
    const gobletPick = ['atk%', 'hp%', 'def%', 'em'].sort(
      (a, b) => (remain[b] ?? 0) / mainOptions[3][b] - (remain[a] ?? 0) / mainOptions[3][a],
    )[0]
    mains[3] = gobletPick
    mainVals[3] = Math.min(mainOptions[3][gobletPick], remain[gobletPick] ?? 0)
    remain[gobletPick] = Math.max(0, (remain[gobletPick] ?? 0) - mainVals[3])
  }

  // Circlet: heal / cr / cd / largest %
  const circletPick =
    (remain.heal ?? 0) > 1
      ? 'heal'
      : ['cr', 'cd', 'em', 'atk%', 'hp%', 'def%'].sort(
          (a, b) => (remain[b] ?? 0) / mainOptions[4][b] - (remain[a] ?? 0) / mainOptions[4][a],
        )[0]
  mains[4] = circletPick
  mainVals[4] = Math.min(mainOptions[4][circletPick], remain[circletPick] ?? 0)
  remain[circletPick] = Math.max(0, (remain[circletPick] ?? 0) - mainVals[4])

  // Sands
  const sandsPick = ['er', 'em', 'atk%', 'hp%', 'def%'].sort(
    (a, b) => (remain[b] ?? 0) / mainOptions[2][b] - (remain[a] ?? 0) / mainOptions[2][a],
  )[0]
  mains[2] = sandsPick
  mainVals[2] = Math.min(mainOptions[2][sandsPick], remain[sandsPick] ?? 0)
  remain[sandsPick] = Math.max(0, (remain[sandsPick] ?? 0) - mainVals[2])

  // Any remaining non-substat keys (e.g. leftover elem%/heal) can't go in substats; warn cleanly
  for (const k of [...elemKeys, 'heal']) {
    if ((remain[k] ?? 0) > 0.2) warnings.push(`多余的 ${k}（${remain[k].toFixed(1)}%）无法放入副词条`)
    delete remain[k]
  }
  const packed = packStatsIntoPieces(mains, remain, mainVals)
  warnings.push(...packed.warnings)
  return packed.pieces
}

function parseGcsim(text, db, lookup) {
  const byChar = new Map()
  const ensure = (id) => {
    if (!byChar.has(id)) {
      byChar.set(id, {
        id,
        level: 90,
        cons: 0,
        talents: [9, 9, 9],
        weapon: '',
        weaponLevel: 90,
        refine: 1,
        setCounts: {},
        stats: {},
      })
    }
    return byChar.get(id)
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\/\/.*$/, '').trim()
    if (!line) continue
    const charM = line.match(/^([a-z0-9]+)\s+char\b(.*)$/i)
    if (charM) {
      const rec = ensure(charM[1].toLowerCase())
      const body = charM[2]
      const lvl = body.match(/\blvl=(\d+)(?:\/(\d+))?/)
      if (lvl) {
        rec.level = Number(lvl[1])
        rec.cap = lvl[2] ? Number(lvl[2]) : null
      }
      const cons = body.match(/\bcons=(\d+)/)
      if (cons) rec.cons = Number(cons[1])
      const tal = body.match(/\btalent=(\d+),(\d+),(\d+)/)
      if (tal) rec.talents = [Number(tal[1]), Number(tal[2]), Number(tal[3])]
      continue
    }
    const wM = line.match(/^([a-z0-9]+)\s+add\s+weapon="([^"]+)"(.*)$/i)
    if (wM) {
      const rec = ensure(wM[1].toLowerCase())
      rec.weapon = wM[2].toLowerCase()
      const ref = wM[3].match(/\brefine=(\d+)/)
      if (ref) rec.refine = Number(ref[1])
      const lvl = wM[3].match(/\blvl=(\d+)/)
      if (lvl) rec.weaponLevel = Number(lvl[1])
      continue
    }
    const sM = line.match(/^([a-z0-9]+)\s+add\s+set="([^"]+)"\s+count=(\d+)/i)
    if (sM) {
      const rec = ensure(sM[1].toLowerCase())
      rec.setCounts[sM[2].toLowerCase()] = (rec.setCounts[sM[2].toLowerCase()] ?? 0) + Number(sM[3])
      continue
    }
    const stM = line.match(/^([a-z0-9]+)\s+add\s+stats\s+([^;]+)/i)
    if (stM) {
      const rec = ensure(stM[1].toLowerCase())
      for (const [, kRaw, vRaw] of stM[2].matchAll(/([a-z]+%?)\s*=\s*(-?[\d.]+)/gi)) {
        const k = kRaw.toLowerCase()
        const v = Number(vRaw)
        if (!Number.isFinite(v) || v <= 0) continue
        rec.stats[k] = (rec.stats[k] ?? 0) + (flatStats.has(k) ? v : v * 100)
      }
    }
  }

  if (!byChar.size) {
    throw new Error('未能识别配置格式。请粘贴 GOOD JSON、Enka.Network JSON、角色面板文本或 gcsim 配置文本。')
  }

  const characters = []
  const skipped = []
  for (const [id, rec] of byChar) {
    const charMeta = lookup.charByKey.get(norm(id))
    if (!charMeta) {
      skipped.push(id)
      continue
    }
    const warnings = []
    if (rec.cap && rec.level === rec.cap && ascensionCaps.includes(rec.level)) {
      warnings.push(`角色为 ${rec.level}/${rec.cap} 未突破，模拟按已突破处理`)
    }
    const weapon = rec.weapon ? lookup.weaponByKey.get(norm(rec.weapon)) : null
    const validSets = {}
    for (const [sid, count] of Object.entries(rec.setCounts)) {
      const setMeta = lookup.setByKey.get(norm(sid))
      if (setMeta) validSets[setMeta.id] = count
      else warnings.push(`未收录圣遗物套装「${sid}」`)
    }
    const pieces = splitAggregateToPieces(rec.stats, charMeta.element, warnings)
    characters.push(
      finalizeMember(
        charMeta,
        {
          level: rec.level,
          cons: rec.cons,
          talents: rec.talents,
          weapon,
          weaponLabel: rec.weapon,
          weaponLevel: rec.weaponLevel,
          refine: rec.refine,
          sets: setsFromCounts(validSets),
          pieces,
        },
        db,
        warnings,
      ),
    )
  }

  // Extract optional combat settings if present (duration, target lvl, start_energy)
  const opts: Record<string, any> = {}
  const durM = text.match(/\bduration=(\d+)/)
  if (durM) opts.duration = Math.max(20, Math.min(120, Number(durM[1])))
  const lvlM = text.match(/\btarget\b[^\n]*\blvl=(\d+)/)
  if (lvlM) opts.enemyLevel = Math.max(1, Math.min(200, Number(lvlM[1])))
  if (text.includes('start_energy=0')) opts.empty = true

  return {
    format: 'GCSIM',
    label: 'gcsim 配置文本',
    characters,
    skipped,
    options: opts,
    globalWarnings: ['gcsim 仅记录总词条，系统已自动按原聚合总和拆分为合法的五件圣遗物。'],
  }
}

export function parseImport(input: any, db: any): any {
  const lookup = buildLookup(db)
  if (input && typeof input === 'object') {
    if (input.format === 'GOOD' || Array.isArray(input.artifacts) || Array.isArray(input.characters)) {
      return parseGood(input, db, lookup)
    }
    if (input.avatarInfoList || input.avatarId) {
      return parseEnka(input, db, lookup)
    }
    throw new Error('未识别的 JSON 结构，仅支持 GOOD 或 Enka.Network 展柜数据。')
  }
  const text = String(input ?? '').trim()
  if (!text) throw new Error('请输入或拖入配置文件内容。')
  if (text.startsWith('{') || text.startsWith('[')) {
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new Error('JSON 解析失败，请检查文件是否完整。')
    }
    return parseImport(parsed, db)
  }
  if (isPanelText(text)) return parsePanelText(text, db, lookup)
  return parseGcsim(text, db, lookup)
}
