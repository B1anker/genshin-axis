import { summarizeTrace, fixtureBuilds } from '../validate-video.ts'
import { hud, fields } from './hud.ts'
import { observations } from './observations.ts'
import { ids } from './hit-replay.ts'
import { recorded as clip } from './recorded.ts'

const sum = (xs, fn) => xs.reduce((total, x) => total + fn(x), 0)
const expected = [142, 93, 135, 123]
const tags = {
  'tom-4pc': '千岩牢固 · 四件套',
  'nob-4pc': '昔日宗室之仪 · 四件套',
  'nob-2pc': '昔日宗室之仪 · 两件套',
  'alyohsa-hunters-precision-atkp': '猎者之准',
  'alyosha-c6-em': '阿罗夏六命',
  'danica-burst-buff': '达妮卡 Q 加攻',
  'anastasya-a1-buff': '冰神天赋',
  'cryo-res': '双冰共鸣',
  'chain-breaker-atk': '碎链',
  'danica-a1-cryo': '达妮卡减冰抗',
  'danica-a1-electro': '达妮卡减雷抗',
}
function details(trace) {
  const logs = trace.logs.filter((a) => a.event === 'damage')
  const field = trace.logs.filter((a) => a.msg === 'Updating polestar field buff stacks')
  return (h) => {
    const log = logs.find((a) => a.frame === h.frame && a.char_index === h.index && a.logs.abil === h.ability)?.logs
    if (!log) throw Error('缺失模拟伤害事件 ' + h.frame + ' ' + h.ability)
    const active = new Set()
    const check = (name, entry) => {
      if (Array.isArray(entry) && entry.includes('status: added')) active.add(tags[name] ?? name)
    }
    for (const [key, value] of Object.entries(log)) {
      if (['pre_damage_mods', 'resist_mods'].includes(key) && Array.isArray(value)) {
        for (let i = 0; i < value.length; i += 2) check(value[i], value[i + 1])
      } else check(key, value)
    }
    const stacks = active.has('polestar-field-cryo') ? field.findLast((a) => a.frame <= h.frame)?.logs.new_stacks : null
    active.delete('polestar-field-cryo')
    active.delete('polestar-field-electro')
    const fields = 'talent total_scaling em cd cr bonus_dmg react_bonus res def_mod em_bonus res_mod ignore_def'.split(
      ' ',
    )
    const calc = Object.fromEntries(fields.map((k) => [k, h.calc[k]]))
    return {
      frame: h.frame,
      stacks,
      mods: [...active].sort(),
      calc,
      simCrit: h.crit,
      reaction: h.reaction || (h.ability.includes('Stellar-Conduct') ? '星超导' : ''),
      aura: log.aura_before ?? [],
      triggers: log.triggers ?? [],
    }
  }
}

function burstCheck(row) {
  const { t, damage, compared, calc: c, stacks } = row
  const [, videoFrame, hudAttack, icon, bonus, shield] = hud.find((h) => h[0] === t)
  const hudStacks = bonus - 28
  // All three stellar passives cap at +14% at these ATK values.
  const formula = (atk, n) =>
    atk *
    c.talent *
    (1 + 3 * 0.14) *
    (1.4 + 0.05 * n) *
    (1 + c.em_bonus + c.react_bonus) *
    c.def_mod *
    c.res_mod *
    (row.simCrit ? 1 + c.cd : 1)
  if (!stacks || Math.abs(formula(c.total_scaling, stacks) - compared) > 0.01) throw Error('请复查原片冰神 Q 公式 ' + t)
  const verified = formula(hudAttack, hudStacks)
  // F1721 and F1727–28 span a visible transition. Keep both tests.
  const adjacent =
    t === 57.27 ? { videoFrame: 1728, attack: 3687.39, shield: 0, verified: formula(3687.39, hudStacks) } : null
  const notes = []
  if (!adjacent && Math.abs(c.total_scaling - hudAttack) > 1)
    notes.push('模拟攻击力 ' + Math.round(c.total_scaling) + '，画面 ' + hudAttack + '，差额与千岩四件套一致')
  if (stacks !== hudStacks) notes.push('模拟辉域 ' + stacks + ' 层，画面增伤 ' + bonus + '% 对应 ' + hudStacks + ' 层')
  if (icon !== hudStacks) notes.push('层数图标已变为 ' + icon + '，与增伤栏异步')
  if (adjacent)
    notes.push(
      'F1721 面板复算高 5.00%。F1727 攻击降至 3687.39，F1728 护盾强效由 30% 降为 0%。按相邻帧复算为 ' +
        Math.round(adjacent.verified) +
        '，支持千岩已到期，实际结算帧仍待确认',
    )
  const detail =
    (notes.join('。') || '攻击力和辉域层数与画面相符') +
    '。按出伤当帧面板复算 ' +
    Math.round(verified) +
    '，保留原引擎结果。'
  return {
    t,
    videoFrame,
    damage,
    compared,
    attack: c.total_scaling,
    stacks,
    hudAttack,
    hudStacks,
    icon,
    shield,
    adjacent,
    verified,
    detail,
  }
}
const mechanisms = {
  contacts: '护持形态连段时机',
  guard: '达妮卡加攻起点',
  dance: '奥黛塔舞步间隔',
  coord: '达妮卡协同延迟',
  snapshot: '阿罗夏 Q 快照及间隔',
}
function diagnose(r, i, runs) {
  if (r.status === 'missing') {
    if (r.ability === 'Unknown')
      return [
        '额外跳字',
        '99.90 秒与 100.50 秒各有一笔 122,769。两次均计入冰神累计伤害，仅第五轮出现，触发条件待确认。',
      ]
    return ['仅原片', '没有在配对窗口内找到相同角色和招式的独立命中。']
  }
  if (r.status === 'extra') return ['仅模拟', '未找到可一一对应的录像命中，保留在全程总伤中。']
  if (r.simCrit !== r.crit) return ['判暴不一致', '检查必暴、不可暴和联动判定。']
  const error = Math.abs(r.compared - r.damage)
  const precise = error <= Math.max(2, r.damage * 0.001)
  if (r.id === 'alyosha' && ['Burst', 'Tugarin'].includes(r.ability))
    return ['阿罗夏 Q 快照', '施放期间记录攻击力及增伤，同一轮共用。敌人抗性和逐击暴击仍单独结算。']
  if (r.t <= 3.81 && r.id !== 'odette' && r.ability !== 'Skill (Coordinated)')
    return ['片头残留加攻', '开场前台两层猎者之准，依据切换前后攻击力读数复原，约 4 秒后消失。']
  const effects = []
  for (const [key, label] of Object.entries(mechanisms)) {
    const other = runs[key].pairs[i]
    if (!other || other.crit !== r.crit) continue
    const change = r.compared - other.damage
    if (Math.abs(change) > Math.max(2, r.damage * 0.001)) effects.push({ change, label })
  }
  if (effects.length) {
    const { change, label } = effects.sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0]
    return [
      label,
      '仅撤销这项修正，此击伤害变化 ' +
        (change < 0 ? '+' : '') +
        Math.round(-change) +
        '。包含后续时序与反应连锁，不能据此断定全部残差来源。',
    ]
  }
  if (precise) return ['数值接近', '绝对差不超过 2 点或相对差不超过 0.1%。']
  if (r.stacks != null && r.ability.includes('Stellar-Conduct'))
    return [
      '辉域与增益待核',
      '本击使用 ' + r.stacks + ' 层辉域。缺少独立的逐击面板证据，无法分离层数、增益与判暴误差。',
    ]
  return ['待核实', '已对照命中时间和判暴。仍需独立证据区分增益覆盖、反应及倍率。']
}
const stage = (label, r) => ({ label, dps: r.dps, count: r.hits.length, total: r.total })
export function hitReport(runs, production) {
  const { now, prior, raw } = runs
  const describe = details(now.trace)
  const { actions, initial } = summarizeTrace({ ...clip, hits: [] }, now.trace)
  const casts = now.trace.decisions
    .filter((d) => d.cast)
    .map(({ index, frame, value, need, ready }) => ({ id: ids[index], frame, value, need, ready }))
  const rotation = { actions, initial, casts, builds: fixtureBuilds(clip.config), config: clip.config }
  const rows: Record<string, any>[] = observations.map((r, i) => {
    const h = now.pairs[i],
      b = prior.pairs[i]
    const common = !!(h && b && r.crit != null && h.crit === r.crit && b.crit === r.crit)
    return {
      ...r,
      status: h ? 'matched' : 'missing',
      common,
      compared: h?.damage ?? null,
      before: b?.damage ?? null,
      raw: raw.pairs[i]?.damage ?? null,
      ...(h ? { ...describe(h), offset: h.frame / 60 - r.t } : {}),
    }
  })
  for (const h of now.extras)
    rows.push({
      id: ids[h.index],
      t: null,
      damage: null,
      videoFrame: null,
      ability: h.ability,
      crit: null,
      source: 'unknown',
      status: 'extra',
      compared: h.damage,
      common: false,
      before: null,
      raw: null,
      ...describe(h),
    })
  const bursts = []
  for (const [i, r] of rows.entries()) {
    if (r.status === 'matched' && r.ability.startsWith('The Evernight')) {
      const q = burstCheck(r)
      bursts.push(q)
      r.category = q.adjacent
        ? '千岩与界面时差'
        : Math.abs(q.attack - q.hudAttack) > 1
          ? '千岩覆盖'
          : q.stacks !== q.hudStacks
            ? '辉域层数'
            : '面板相符'
      r.detail = q.detail
    } else [r.category, r.detail] = diagnose(r, i, runs)
  }
  const common = rows.filter((r) => r.common)
  const matchedTotal = sum(common, (r) => r.damage)
  const wape = (field) => (100 * sum(common, (r) => Math.abs(r[field] - r.damage))) / matchedTotal
  const byId = Object.fromEntries(
    ids.map((id, i) => {
      const seen = observations.filter((r) => r.id === id)
      const actual = clip.actual[id]
      const delta = actual - sum(seen, (r) => r.damage)
      if (seen.length !== expected[i] || delta < 0 || delta >= seen.length) throw Error('请检查原片记录 ' + id)
      return [
        id,
        {
          count: seen.length,
          expected: expected[i],
          matched: rows.filter((r) => r.id === id && r.status === 'matched').length,
          actual,
          simulated: sum(
            now.hits.filter((h) => h.index === i),
            (h) => h.damage,
          ),
        },
      ]
    }),
  )
  const stages = [
    stage('固定轴 · 自然判暴', raw),
    stage('固定轴 · 判暴对齐 · 修正前', prior),
    stage('固定轴 · 判暴对齐 · 修正后', now),
  ]
  const sensitivity = Object.entries(mechanisms).map(([id, label]) => {
    const alt = runs[id].pairs
    const indices = observations
      .map((_, i) => i)
      .filter((i) => rows[i].common && alt[i] && alt[i].crit === rows[i].crit)
    const base = sum(indices, (i) => rows[i].damage)
    const error = (fn) => (100 * sum(indices, (i) => Math.abs(fn(i) - rows[i].damage))) / base
    return {
      id,
      label,
      count: indices.length,
      without: error((i) => alt[i].damage),
      with: error((i) => rows[i].compared),
    }
  })
  rows.sort((a, b) => (a.t ?? a.frame / 60) - (b.t ?? b.frame / 60))
  return {
    id: clip.id,
    duration: clip.duration,
    total: clip.total,
    measuredDps: clip.reportedDps,
    seed: clip.seed,
    expectedHits: sum(expected, (x) => x),
    observedCount: observations.length,
    matchedCount: now.pairs.filter(Boolean).length,
    observedTotal: sum(observations, (r) => r.damage),
    extraCount: now.extras.length,
    comparedCount: common.length,
    matchedTotal,
    beforeTotal: sum(common, (r) => r.before),
    comparedTotal: sum(common, (r) => r.compared),
    beforeWape: wape('before'),
    wape: wape('compared'),
    stages,
    byId,
    bursts,
    rotation,
    fieldReadings: fields(now.trace),
    sensitivity,
    production,
    rows,
  }
}
