import catalog from '../public/catalog.json' with { type: 'json' }
import { aggregate, mainOptions, subOptions } from '../shared/team/builds.ts'
import { allowedSwitches, switches, enablesStellarConduct } from '../shared/team/mechanics.ts'
import { startFlags, techniques } from '../shared/team/settings.ts'

const elements = ['pyro', 'hydro', 'electro', 'cryo', 'dendro', 'anemo', 'geo', 'physical']
const flat = new Set(['hp', 'atk', 'def', 'em'])
const cap = (n: number, weapon = false) =>
  [20, 40, 50, 60, 70, 80, 90, 100].find((x) => n < x || (x === 90 && weapon)) ?? 100
const decimal = (n) => String(+n.toFixed(5))
export class Invalid extends Error {}
function check(value, msg) {
  if (!value) throw new Invalid(msg)
}
export function isValidCharacterLevel(v: number) {
  return Number.isInteger(v) && ((v >= 1 && v <= 90) || v === 95 || v === 100)
}
function range(v, min, max, name, integer = true) {
  check(
    Number.isFinite(v) && (!integer || Number.isInteger(v)) && v >= min && v <= max,
    name + '应在 ' + min + ' 到 ' + max + ' 之间',
  )
  return v
}
function member(c) {
  const meta = catalog.characters.find((x) => x.id === c?.id)
  check(meta, '请选择收录的角色')
  const technique = c.technique ?? 'standard'
  check(
    typeof technique === 'string' && (technique === 'standard' || Object.hasOwn(techniques[c.id] ?? {}, technique)),
    '该角色不支持此手法',
  )
  const w = catalog.weapons.find((x) => x.id === c.weapon)
  check(w && w.weaponType === meta.weaponType, meta.name + '的武器类型不符')
  check(
    Array.isArray(c.sets) &&
      c.sets.length === 2 &&
      c.sets.every((id) => id === '' || catalog.sets.some((s) => s.id === id)),
    '套装无效',
  )
  check(Array.isArray(c.talents) && c.talents.length === 3, '请填写三个基础天赋等级')
  c.talents.forEach((v) => range(v, 1, 10, '基础天赋等级'))
  check(isValidCharacterLevel(c.level), '角色等级应为 1 到 90 的整数，或 95、100')
  range(c.cons, 0, meta.id === 'aloy' ? 0 : 6, '命座')
  range(c.weaponLevel, 1, w.rarity <= 2 ? 70 : 90, '武器等级')
  range(c.refine, 1, 5, '精炼')
  range(c.hp ?? 100, 1, 100, '初始生命值')
  const unlocks = c.unlocks === undefined ? {} : c.unlocks
  const allowed = allowedSwitches(meta.id)
  check(
    unlocks &&
      typeof unlocks === 'object' &&
      !Array.isArray(unlocks) &&
      Object.entries(unlocks).every(([key, v]) => Object.hasOwn(allowed, key) && typeof v === 'boolean'),
    meta.name + '的解锁设置无效',
  )
  check(Array.isArray(c.pieces) && c.pieces.length === 5, '请填写五件圣遗物')
  for (const [i, p] of c.pieces.entries()) {
    check(typeof p?.main === 'string' && Object.hasOwn(mainOptions[i], p.main), '圣遗物主词条类型错误')
    range(p.value, 0, mainOptions[i][p.main], '圣遗物主词条', false)
    check(Array.isArray(p.subs) && p.subs.length === 4, '副词条数量错误')
    const used = new Set([p.main])
    for (const pair of p.subs) {
      check(Array.isArray(pair) && pair.length === 2 && subOptions.includes(pair[0]), '圣遗物副词条类型错误')
      const [key, val] = pair
      range(val, 0, key === 'hp' ? 2000 : flat.has(key) ? 150 : 50, '圣遗物副词条', false)
      check(!used.has(key) || val === 0, meta.name + '的第 ' + (i + 1) + ' 件圣遗物有重复词条')
      if (val) used.add(key)
    }
  }
  return {
    ...meta,
    technique,
    level: c.level,
    cons: c.cons,
    talents: c.talents,
    weapon: w.id,
    weaponLevel: c.weaponLevel,
    refine: c.refine,
    sets: c.sets,
    hp: c.hp ?? 100,
    unlocks,
    stats: aggregate(c.pieces) as Record<string, number>,
  }
}
// Only catalog identifiers, controlled loops and validated numeric literals reach gcsim.
// In particular, the engine's "import" directive is never accepted from the client.
export function validateSeed(seed: unknown, label = '首种子') {
  check(
    (typeof seed === 'number' && Number.isSafeInteger(seed) && seed >= 0) ||
      (typeof seed === 'string' && /^(0|[1-9]\d{0,19})$/.test(seed) && BigInt(seed) < 2n ** 64n),
    label + '须为 0 至 18446744073709551615 的十进制整数，大整数请用字符串',
  )
}

export function prepare(input: any) {
  check(Array.isArray(input?.team) && input.team.length === 4, '队伍需要四位角色')
  const team: ReturnType<typeof member>[] = input.team.map(member)
  const ids = team.map((c) => (/^(aether|lumine)/.test(c.id) ? 'traveler' : c.id))
  check(new Set(ids).size === 4, '队伍中角色不能重复，旅行者只能选择一位')
  const { duration, iterations, delay, enemy, empty, emptyById = {}, driver } = input
  check(
    (empty === undefined || typeof empty === 'boolean') &&
      emptyById &&
      typeof emptyById === 'object' &&
      !Array.isArray(emptyById) &&
      Object.entries(emptyById).every(([id, v]) => team.some((c) => c.id === id) && typeof v === 'boolean'),
    '起始能量设置无效',
  )
  const starts = startFlags(input)
  check(!driver || team.some((c) => c.id === driver), '请选择队内角色站场')
  range(duration, 20, 120, '战斗秒数')
  range(iterations, 8, 160, '模拟次数')
  const seed = input.firstSeed
  if (seed !== undefined) validateSeed(seed, '首种子')
  if (input.baselineRotation !== undefined && input.baselineRotation !== null) {
    const br = input.baselineRotation
    check(typeof br === 'object' && !Array.isArray(br), '对照组手法设置无效')
    const teamIds = team.map((c) => c.id)
    validateActionScript(br.script, teamIds)
    if (br.evalSeed !== undefined && br.evalSeed !== null) validateSeed(br.evalSeed, '复测种子')
    if (br.retestIterations !== undefined && br.retestIterations !== null) {
      range(br.retestIterations, 8, 160, '复测次数')
    }
    if (br.driver !== undefined && br.driver !== null) {
      check(
        typeof br.driver === 'string' && (!br.driver || teamIds.includes(br.driver)),
        '对照组站场角色不在当前队伍中',
      )
    }
    if (br.title !== undefined && br.title !== null) {
      check(typeof br.title === 'string' && br.title.length <= 200, '对照组手法标题无效')
    }
    if (br.order !== undefined && br.order !== null) {
      check(
        Array.isArray(br.order) && br.order.every((id) => typeof id === 'string' && teamIds.includes(id)),
        '对照组出手顺序无效',
      )
    }
  }
  range(delay, 1, 60, '切人帧数')
  const travel = range(input.particleDelay ?? 100, 1, 180, '微粒飞行帧数')
  range(enemy?.level, 1, 200, '敌人等级')
  range(enemy?.count, 1, 3, '目标数量')
  const spacing = range(enemy.spacing ?? 1.5, 1.5, 12, '目标间距', false)
  range(enemy?.particles, 0, 5000000, '掉球伤害间隔')
  const res = elements.map((k) => k + '=' + decimal(range(enemy.res?.[k], -100, 300, '抗性', false) / 100)).join(' ')
  // In v2.52.1 damageTaken advances only for targets with HP. A high-HP
  // training target plus the same hard time limit enables threshold drops
  // in the official CLI, with no simulated kills or scripted energy grants.
  const limit = enemy.particles ? ' damage_mode_duration=' + duration : ''
  const period = range(input.polestarMs ?? 4000, 3800, 4000, '极星辉域结算周期')
  const timing = period !== 4000 && enablesStellarConduct(team) ? ' polestar_ms=' + period : ''
  const lines = [
    'options iteration=' +
      iterations +
      ' duration=' +
      duration +
      limit +
      timing +
      ' workers=2 swap_delay=' +
      delay +
      ';',
  ]
  // A target at the player's exact center is in the bike spin's blind spot.
  const y = team.some((c) => c.id === 'mavuika') ? 1.5 : 0
  // The original 1.5 m preset keeps the primary target at the origin.
  // Spread pairs straddle the player so both targets can be hit by AoE.
  const positions =
    enemy.count === 2 && spacing > 1.5 ? [-spacing / 2, spacing / 2] : [0, spacing, -spacing].slice(0, enemy.count)
  for (const x of positions) {
    const drop = enemy.particles
      ? ' hp=1000000000000 particle_threshold=' + enemy.particles + ' particle_drop_count=1'
      : ''
    lines.push(
      'target lvl=' +
        enemy.level +
        ' ' +
        res +
        ' freeze_resist=' +
        (enemy.immune ? 1 : 0) +
        ' pos=' +
        decimal(x) +
        ',' +
        y +
        ' radius=0.75' +
        drop +
        ';',
    )
  }
  for (const [i, c] of team.entries()) {
    const flags = Object.keys(switches(c.id))
      .filter((k) => c.unlocks[k] === false)
      .map((k) => ',' + k + '=0')
      .join('')
    const params = ' +params=[start_hp%=' + c.hp + (starts[i] ? ',start_energy=0' : '') + flags + ']'
    lines.push(
      '',
      c.id +
        ' char lvl=' +
        c.level +
        '/' +
        (c.level === 90 ? 90 : cap(c.level)) +
        ' cons=' +
        c.cons +
        ' talent=' +
        c.talents.join(',') +
        params +
        ';',
    )
    const w = catalog.weapons.find((w) => w.id === c.weapon)
    const wl = Math.min(cap(c.weaponLevel, true), w.rarity <= 2 ? 70 : 90)
    lines.push(c.id + ' add weapon="' + c.weapon + '" refine=' + c.refine + ' lvl=' + c.weaponLevel + '/' + wl + ';')
    for (const key of new Set(c.sets.filter(Boolean))) {
      lines.push(c.id + ' add set="' + key + '" count=' + (c.sets[0] === c.sets[1] ? 4 : 2) + ';')
    }
    lines.push(
      c.id +
        ' add stats ' +
        Object.entries(c.stats)
          .map(([k, v]) => k + '=' + decimal(flat.has(k) ? v : v / 100))
          .join(' ') +
        ';',
    )
  }
  if (travel !== 100) for (const { id } of team) lines.push('set_particle_delay("' + id + '",' + travel + ');')
  return { team, base: lines.join('\n') + '\n\n' }
}

const forbiddenScriptPattern =
  /['#]|\/\/|\/\*|\bimport\b|(?:^|[;{}])\s*(?:options|target|hurt|energy|reset|set_particle_delay|set_target_pos|set_player_pos|kill_target)\b|\bchar\s+lvl=|\badd\s+(?:weapon|set|stats)\b/i
const quotedStringPattern = /"([^"\r\n]*)"/g
const safePrintLiteral = /^[a-z0-9_ .-]{1,80}$/i
const actionActorPattern =
  /(?:^|[;{}])\s*([a-z0-9_]+)\s+(?:attack|charge|skill|burst|dash|jump|swap|aim|high_plunge|low_plunge)\b/g

export function validateActionScript(script: unknown, teamIds: string[]) {
  check(typeof script === 'string', '缺少手法脚本')
  const trimmed = (script as string).trim()
  check(trimmed.length > 0 && trimmed.length <= 24000, '手法脚本长度无效')
  check(!forbiddenScriptPattern.test(trimmed), '手法脚本包含不允许的配置指令')
  // Allow only simple diagnostic literals emitted by adaptive recovery print(...) statements.
  const stripped = trimmed.replace(quotedStringPattern, (_, inner) => {
    check(safePrintLiteral.test(inner), '手法脚本包含不允许的字符串')
    return '_'
  })
  check(!stripped.includes('"'), '手法脚本包含未闭合的字符串')
  const firstActive = /^active\s+([a-z0-9_]+)\s*;/i.exec(stripped)
  check(firstActive && teamIds.includes(firstActive[1]), '固定手法的初始站场角色不在当前队伍中')
  for (const match of stripped.matchAll(actionActorPattern)) {
    check(teamIds.includes(match[1]), '手法脚本包含当前队伍之外的角色动作')
  }
  return trimmed
}
