import { hitKind, hitLabel } from './hit-labels.ts'
import { elementNames, reactions } from '../labels.ts'

const finite = Number.isFinite
const digits = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 })
export const number = (n) => digits.format(n)
const pct = (n) => number(100 * n) + '%'
const times = (n) => '×' + number(n)
const attributes = { hp: '生命上限', atk: '攻击力', def: '防御力', em: '元素精通' }
const close = (a, b) => Math.abs(a - b) <= Math.max(1e-7, Math.abs(b) * 1e-12)
class Missing extends Error {}

// Evaluate and print the same operations. raw contains only numbers and
// operators so the unrounded substitution can be pasted into a spreadsheet.
function term(value, label, format = number) {
  if (!finite(value)) throw new Missing(label)
  const text = format(value)
  return {
    value,
    label,
    percentage: format === pct,
    text: value < 0 ? '(' + text + ')' : text,
    raw: value < 0 ? '(' + value + ')' : String(value),
  }
}
function combine(op, calc, ...terms) {
  const value = terms.map((t) => t.value).reduce(calc)
  const join = (key, sym) => terms.map((t) => t[key]).join(' ' + sym + ' ')
  const display = (key) => (op === '+' ? '(' + join(key, op) + ')' : join(key, op))
  return {
    value,
    op,
    parts: terms,
    text: display('text'),
    label: display('label'),
    raw: '(' + join('raw', op === '×' ? '*' : op) + ')',
  }
}
const one = term(1, '1')
const product = (...args) => combine('×', (a, b) => a * b, ...args)
const sum = (...args) => combine('+', (a, b) => a + b, ...args)
const rate = (value, name) => term(value, name, pct)
const boost = (value, name) => sum(one, rate(value, name))

const flat = (x, extra) => (extra.value ? sum(x, extra) : x)

// Each result is checked against its own trace. The recorded hit damage is
// never used as a factor, or to solve for a missing term.
export function damageFormula(hit, names = []) {
  const c = hit.calc
  const kind = hitKind(hit)
  const direct = !hit.shared && (kind === 'stellar' || kind === 'lunar')
  const steps = [],
    differences = [],
    limits = []
  const title = hitLabel(hit)
  const stages = []
  const out: Record<string, any> = { title, steps, stages, recorded: hit.damage, differences, limits }
  const name = (i) => names[i] ?? '角色 ' + (i + 1)
  const check = (label, value, logged) => {
    if (finite(logged) && !close(value, logged)) differences.push({ label, value, logged })
  }
  const step = (label, math, value, format = number, lines = [], ref = label) => {
    steps.push({ label, math, result: format(value), lines, ref })
    return value
  }
  // Capture the equation at each boundary as we evaluate it. Never infer a
  // multiplier by dividing successive damage values (both can be zero).
  let cursor = 0
  function advance(label, operand, previous = null, op = '×') {
    const result = !previous ? operand : op === '+' ? sum(previous, operand) : product(previous, operand)
    stages.push({ label, op: previous ? op : '', operand, after: result.value, steps: steps.slice(cursor) })
    cursor = steps.length
    return result
  }
  function modifiers(x) {
    if (c.damage_grp_mult !== 1) x = advance('伤害组', term(c.damage_grp_mult, '伤害组系数'), x)
    if (c.elevation_bonus) {
      step(
        '提升系数（擢升）',
        '1 + ' + pct(c.elevation_bonus),
        1 + c.elevation_bonus,
        times,
        ['「提升（擢升）」是星反应 / 月反应独有的独立乘区（通常来自高命座效果），与基础伤害加成、反应增伤互相乘算。'],
        '提升加成',
      )
      if (hit.sources?.elevation?.length) {
        statBreakdown('提升加成来源', '提升加成', c.elevation_bonus, hit.sources.elevation)
      } else {
        statBreakdown('提升加成来源', '提升加成', c.elevation_bonus, [
          { label: '未拆分的部分', value: c.elevation_bonus },
        ])
      }
      x = advance('提升', boost(c.elevation_bonus, '提升加成'), x)
    }
    return x
  }
  function sourceTerm(type, value, label) {
    const format = type === 'flat' ? number : pct
    const operand = term(value, label, format)
    const sources = (hit.sources?.[type] ?? []).filter((s) => finite(s.value) && s.value !== 0)
    if (!value && !sources.length) return operand
    const difference = value - sources.reduce((total, s) => total + s.value, 0)
    if (!close(difference, 0)) sources.push({ label: '未拆分的部分', value: difference })
    const items = sources.map((s) => ({
      ...s,
      who: [Number.isInteger(s.source) ? name(s.source) : '', s.label].filter(Boolean).join(' · '),
    }))
    steps.push({
      label,
      ref: label,
      math: items.map((s) => format(s.value)).join(' + '),
      result: format(value),
      lines: [],
      items,
      percentage: format === pct,
    })
    return operand
  }
  const limit = (text) => {
    if (!limits.includes(text)) limits.push(text)
  }

  function scaling() {
    const stat = c.use_hp ? 'hp' : c.use_def ? 'def' : c.use_em ? 'em' : 'atk'
    const label = attributes[stat]
    const [base, percent, fixed] = ['base_' + stat, stat + '_per', 'flat_' + stat].map((k) => c[k])
    if ([base, percent, fixed].every(finite)) {
      const value = base * (1 + percent) + fixed
      check(label, value, c.total_scaling)
      step(label, `${number(base)} × (1 + ${pct(percent)}) + ${number(fixed)}`, value)
      return term(value, label)
    }
    return term(stat === 'em' ? c.em : c.total_scaling, label)
  }

  function baseBonus(record) {
    const logged = record.react_base_dmg_bonus ?? record.base_dmg_bonus ?? record.base_damage_bonus
    const parts = record.base_damage_mods
    const inputs = record.base_damage_inputs
    if (!Array.isArray(parts) || parts.length !== 4 || !parts.every(finite)) {
      if (logged) limit('基础伤害加成只记录了合计。')
      return term(logged, '基础伤害加成').value
    }
    const lines = [],
      amounts = []
    for (const [i, part] of parts.entries()) {
      const input = inputs?.[i]
      if (!part && !input) continue
      if (input && [input.value, input.per, input.rate, input.cap].every(finite) && input.per > 0) {
        const { value, per, rate, cap, stat } = input
        const actual = Math.min((value / per) * rate, cap)
        check(name(i) + '的基础伤害加成', actual, part)
        const divide = per === 1 ? '' : ' ÷ ' + number(per)
        lines.push(
          `${name(i)} · ${attributes[stat] ?? '属性'}　${number(value)}${divide} × ${pct(rate)}，上限 ${pct(cap)}，计入 ${pct(actual)}`,
        )
        amounts.push(actual)
      } else {
        limit('部分角色的天赋只记录了加成值，缺少原始属性。')
        lines.push(name(i) + '　' + pct(part))
        amounts.push(part)
      }
    }
    const value = amounts.reduce((a, b) => a + b, 0)
    check('基础伤害加成', value, logged)
    if (amounts.length) step('基础伤害加成', amounts.map(pct).join(' + '), value, pct, lines)
    return value
  }

  function reactionBonus(record, logged, label, mods: Record<string, any> = record.reaction_mods) {
    const entries = Object.entries(mods ?? {}).filter(([, v]) => finite(v) && v)
    if (!entries.length) return rate(logged, label)
    const value = entries.reduce((a, [, v]) => a + v, 0)
    check(label, value, logged)
    const lines = entries.map(([key, v]) => {
      const source = (record.applied ?? hit.applied)?.find((e) => e.key === key)
      const who = source ? [names[source.source], source.label].filter(Boolean).join(' · ') : '其他反应加成'
      return who + '　' + pct(v)
    })
    step(label, entries.map(([, v]) => pct(v)).join(' + '), value, pct, lines)
    return rate(value, label)
  }
  function mastery(em, scale, constant, logged) {
    term(em, '元素精通')
    const value = (scale * em) / (constant + em)
    check('精通加成', value, logged)
    step('精通加成', `${scale} × ${number(em)} ÷ (${constant} + ${number(em)})`, value, pct)
    return rate(value, '精通加成')
  }
  function statBreakdown(label, ref, value, rawSources, extraLines = []) {
    const list = (rawSources ?? []).filter(
      (s) => finite(s.value) && (s.value !== 0 || (s.key === 'enemy-base-res' && rawSources.length > 1)),
    )
    if (!list.length) return
    const items = list.map((s) => ({
      ...s,
      who: [Number.isInteger(s.source) ? name(s.source) : '', s.label].filter(Boolean).join(' · '),
    }))
    steps.push({
      label,
      ref,
      math: items.map((s) => pct(s.value)).join(' + '),
      result: pct(value),
      lines: extraLines,
      items,
      percentage: true,
    })
  }
  function crit(record, triggered) {
    if (typeof triggered !== 'boolean') throw new Missing('本击暴击判定')
    const cd = term(record.cd, '暴击伤害').value
    const chance = finite(record.cr) ? '暴击率 ' + pct(record.cr) + '，' : ''
    const value = triggered ? 1 + cd : 1
    const math = triggered ? '1 + ' + pct(cd) : '未暴击，暴伤 ' + pct(cd) + ' 不参与'
    step(
      '暴击判定',
      math,
      value,
      times,
      [chance + '本击' + (triggered ? '暴击' : '未暴击') + '。暴击率只用于判定。'],
      '暴击系数',
    )
    if (record === c) {
      if (hit.sources?.cr?.length && finite(record.cr)) {
        const rawCr = hit.sources.cr.reduce((total, s) => total + s.value, 0)
        const capped = (record.cr === 1 && rawCr > 1 + 1e-6) || (record.cr === 0 && rawCr < -1e-6)
        statBreakdown(
          '暴击率来源',
          '暴击系数',
          record.cr,
          hit.sources.cr,
          capped ? [`面板合计 ${pct(rawCr)}，暴击率判定范围 0%–100%。`] : [],
        )
      }
      if (hit.sources?.cd?.length && finite(record.cd)) {
        statBreakdown('暴击伤害来源', '暴击系数', record.cd, hit.sources.cd)
      }
    }
    return term(value, '暴击系数')
  }
  function defense() {
    if (c.ignore_def === 1) {
      check('防御系数', 1, c.def_mod)
      step('防御系数', '无视防御 100%', 1, times, [
        kind === 'ordinary' ? '本击无视目标 100% 防御。' : '反应伤害默认无视目标 100% 防御。',
      ])
      return term(1, '防御系数')
    }
    if (![c.char_lvl, c.target_lvl, c.def_adj, c.ignore_def].every(finite)) {
      limit('防御区使用引擎记录的系数。')
      return term(c.def_mod, '防御系数')
    }
    const a = c.char_lvl + 100,
      b = c.target_lvl + 100
    const value = a / (a + b * (1 + c.def_adj) * (1 - c.ignore_def))
    check('防御系数', value, c.def_mod)
    step('防御系数', `${a} ÷ [${a} + ${b} × (1 + ${pct(c.def_adj)}) × (1 − ${pct(c.ignore_def)})]`, value, times, [
      `角色等级 ${c.char_lvl} + 100，目标等级 ${c.target_lvl} + 100。防御修正 ${pct(c.def_adj)}，无视防御 ${pct(c.ignore_def)}。`,
    ])
    if (hit.sources?.def?.length) {
      statBreakdown('防御修正来源', '防御系数', c.def_adj, hit.sources.def)
    } else if (c.def_adj) {
      statBreakdown('防御修正来源', '防御系数', c.def_adj, [{ label: '未拆分的部分', value: c.def_adj }])
    }
    if (c.ignore_def > 0) {
      step('无视防御', pct(c.ignore_def), c.ignore_def, pct, ['来自技能或命座的无视防御效果。'], '防御系数')
    }
    return term(value, '防御系数')
  }
  function resistance() {
    const r = term(c.res, '实际抗性').value
    const value = r < 0 ? 1 - r / 2 : r < 0.75 ? 1 - r : 1 / (4 * r + 1)
    const formula = r < 0 ? `1 − (${pct(r)}) ÷ 2` : r < 0.75 ? `1 − ${pct(r)}` : `1 ÷ (4 × ${pct(r)} + 1)`
    check('抗性系数', value, c.res_mod)
    step('抗性系数', formula, value, times, [
      (elementNames[hit.element] ?? '目标') +
        '抗 ' +
        pct(r) +
        (r < 0 ? '，负抗性部分折半。' : r >= 0.75 ? '，抗性达到 75%。' : '。'),
    ])
    if (hit.sources?.res?.length) {
      statBreakdown('实际抗性来源', '抗性系数', r, hit.sources.res)
    }
    return term(value, '抗性系数')
  }
  function skill() {
    term(c.talent, '技能倍率')
    return c.talent ? product(scaling(), rate(c.talent, '技能倍率')) : term(0, '倍率项')
  }
  function directHit() {
    let x = advance('技能伤害', skill())
    if (c.talent) {
      const b = baseBonus(c)
      x = advance('基础加成', boost(b, '基础伤害加成'), x)
      const field = hit.reaction === 'stellar-conduct'
      const label = field ? '辉域倍率' : '反应系数'
      const factor = term(c.reaction_coefficient, label)
      if (field && finite(c.polestar_stacks)) {
        if (c.polestar_stacks === 0) {
          step(label, '极星辉域 0 层（×1）', factor.value, times, [
            '当前极星辉域为 0 层（未触发或尚未完成首次 4 秒周期结算），基础倍率为 ×1。1–12 层公式：1.4 + 层数 × 0.05（最高 12 层 ×2）。',
          ])
        } else {
          step(label, '1.4 + ' + c.polestar_stacks + ' × 0.05', factor.value, times, [
            '极星辉域 ' +
              c.polestar_stacks +
              ' 层：1 层起为 ×1.45，每多 1 层 +0.05（上限 12 层 ×2）。每 4 秒按上一周期领域内冰/雷元素附着次数结算层数。',
          ])
        }
      } else if (hit.reaction === 'lunarcharged') {
        step(label, '×3', factor.value, times, ['月感电直伤固定反应系数为 ×3。'])
      } else if (hit.reaction === 'lunarcrystallize') {
        step(label, '×1.6', factor.value, times, ['月结晶直伤固定反应系数为 ×1.6。'])
      } else if (hit.reaction === 'stellar-swirl') {
        step(label, factor.value === 1 ? '×1' : '1 + ' + pct(factor.value - 1), factor.value, times, [
          '星扩散直伤系数为 1 + 额外星扩散系数。',
        ])
      } else {
        step(label, title, factor.value, times)
      }
      x = advance(label, factor, x)
      check('反应基础伤害', x.value, c.base_dmg)
      const em = mastery(c.em, 6, 2000, c.em_bonus)
      const bonus = reactionBonus(c, c.react_bonus, kind === 'stellar' ? '星反应增伤' : '月反应增伤')
      const mult = sum(one, em, bonus)
      step('反应增伤系数', mult.text, mult.value, times, ['精通加成与反应增伤相加。普通元素增伤和通用增伤不参与。'])
      x = advance('反应增伤', mult, x)
    }
    const extra = sourceTerm('flat', c.flat_dmg, '附加伤害')
    if (extra.value) x = advance('附加伤害', extra, x, '+')
    x = advance('防御', defense(), x)
    x = advance('抗性', resistance(), x)
    x = modifiers(x)
    check('暴击前伤害', x.value, c.pre_crit_dmg)
    return advance('暴击', crit(c, hit.crit), x)
  }

  // A transformative hit may also trigger catalyze. Both amounts are already
  // included in FlatDmg. Replace each recorded component exactly once.
  function reactionFlat(r) {
    const catalyze = r.reaction_kind === 'catalyze'
    const label = catalyze ? '激化附加伤害' : '剧变基础伤害'
    const start = steps.length
    const em = mastery(r.reaction_em, catalyze ? 5 : 16, catalyze ? 1200 : 2000, r.reaction_em_bonus)
    const bonus = reactionBonus(r, r.reaction_bonus, catalyze ? '激化加成' : '剧变加成', r.reaction_flat_mods)
    const base = term(r.reaction_base, '等级基数')
    const coefficient = term(r.reaction_coefficient, '反应倍率')
    const x = product(coefficient, base, sum(one, em, bonus))
    check(label, x.value, r.reaction_flat)
    for (const s of steps.slice(start)) s.ref = label
    step(label, x.text, x.value, number, [
      `等级 ${r.reaction_level} 对应基数 ${base.text}，反应倍率 ×${coefficient.text}。`,
    ])
    return term(x.value, label)
  }
  function extraDamage() {
    const amount = term(c.flat_dmg, '附加基础伤害')
    if (!c.reaction_kind) {
      if ((kind === 'transform' || c.catalyzed) && amount.value) limit('缺少反应分项，使用记录的附加伤害。')
      return sourceTerm('flat', amount.value, amount.label)
    }
    const entries = [c, c.secondary_reaction].filter(Boolean)
    const parts = entries.map(reactionFlat)
    const logged = entries.reduce((s, r) => s + r.reaction_flat, 0)
    if (!finite(logged)) throw new Missing('反应伤害分项')
    if (!close(amount.value, logged)) {
      const other = amount.value - logged
      parts.push(sourceTerm('flat', other, '其他附加基础伤害'))
    }
    return parts.length === 1 ? parts[0] : sum(...parts)
  }

  function ordinaryHit() {
    let x = skill()
    if (c.react_base_dmg_bonus) x = product(x, boost(c.react_base_dmg_bonus, '基础伤害加成'))
    const extra = extraDamage()
    x = c.talent ? flat(x, extra) : extra
    check('基础伤害', x.value, c.base_dmg)
    x = advance('基础伤害', x)
    if (kind !== 'transform') {
      const elem = sourceTerm('element', c.ele_per, (elementNames[hit.element] ?? '元素') + '伤加成')
      const other = sourceTerm('dmg', c.bonus_dmg - c.ele_per, '通用及技能增伤')
      const bonus = sum(one, elem, other)
      x = advance('普通增伤', bonus, x)
    }
    x = advance('防御', defense(), x)
    x = advance('抗性', resistance(), x)
    check('暴击前伤害', x.value, c.pre_crit_dmg)
    x = advance('暴击', crit(c, hit.crit), x)
    check('增幅前伤害', x.value, c.pre_amp_dmg)
    if (c.melt_vape || c.amp_mult_total) {
      const em = mastery(c.em, 2.78, 1400, c.em_bonus)
      const bonus = reactionBonus(c, c.react_bonus, '额外增幅加成')
      const factor = product(term(c.react_mult, '基础反应倍率'), sum(one, em, bonus))
      check('总增幅倍率', factor.value, c.amp_mult_total)
      step((reactions[hit.reaction] ?? '增幅') + '倍率', factor.text, factor.value, times)
      x = advance(reactions[hit.reaction] ?? '增幅', factor, x)
    }
    return modifiers(x)
  }

  function contribution(p) {
    const who = name(p.index)
    if (!finite(p.reaction_base)) {
      limit(who + '缺少反应基数，仅能复算加权部分。')
      return term(p.damage, who)
    }
    const start = steps.length
    const b = baseBonus(p)
    const em = mastery(p.em, 6, 2000, p.em_bonus)
    const bonus = reactionBonus(p, p.react_bonus, kind === 'lunar' ? '月反应增伤' : '星反应增伤')
    const level = term(p.reaction_base, '等级基数')
    const k = term(p.reaction_coefficient, '反应系数')
    let x = product(k, sum(one, em, bonus), level, boost(b, '基础伤害加成'))
    x = flat(x, term(p.flat_dmg, '附加伤害'))
    if (p.elevation) {
      step(
        '提升系数（擢升）',
        '1 + ' + pct(p.elevation),
        1 + p.elevation,
        times,
        ['「提升（擢升）」是星反应 / 月反应独有的独立乘区（通常来自高命座效果），与基础伤害加成、反应增伤互相乘算。'],
        '提升加成',
      )
      if (p.elevation_sources?.length) {
        statBreakdown('提升加成来源', '提升加成', p.elevation, p.elevation_sources)
      }
      x = product(x, boost(p.elevation, '提升加成'))
    }
    if (p.special_multiplier !== 1) x = product(x, term(p.special_multiplier, '独立倍率'))
    x = product(x, crit(p, p.crit))
    check(who + '的个人伤害', x.value, p.damage)
    const details = steps.splice(start)
    const lines = [`等级 ${p.char_lvl ?? p.level} 对应基数 ${level.text}，反应系数 ×${k.text}。`]
    if (p.special_multiplier !== 1)
      lines.push('独立倍率 ×' + number(p.special_multiplier) + ' 在附加伤害与提升加成之后相乘。')
    steps.push({
      ref: who,
      label: who + ' · ' + (p.crit ? '暴击' : '未暴击'),
      math: x.text,
      result: number(x.value),
      lines,
      details,
    })
    return term(x.value, who)
  }
  function sharedHit() {
    let weighted
    if (!hit.contributors?.length) {
      limit('缺少个人贡献记录，从引擎的加权伤害开始复算。')
      weighted = term(c.flat_dmg, '加权伤害')
    } else {
      const parts = hit.contributors.map((p) => product(contribution(p), rate(p.mult, name(p.index) + '权重')))
      weighted = sum(...parts)
      check('共算加权合计', weighted.value, c.flat_dmg)
      step('加权伤害', weighted.text, weighted.value, number, [
        '每位角色单独判定暴击，按伤害排序加权，目标抗性只计一次。',
      ])
    }
    check('共算基础伤害', weighted.value, c.base_dmg)
    let x = advance('加权伤害', weighted)
    x = advance('防御', defense(), x)
    x = advance('抗性', resistance(), x)
    check('增幅前伤害', x.value, c.pre_amp_dmg)
    if (c.melt_vape || c.amp_mult_total) {
      const em = mastery(c.em, 2.78, 1400, c.em_bonus)
      const bonus = reactionBonus(c, c.react_bonus, '额外增幅加成')
      const factor = product(term(c.react_mult, '基础反应倍率'), sum(one, em, bonus))
      check('总增幅倍率', factor.value, c.amp_mult_total)
      step((reactions[hit.reaction] ?? '增幅') + '倍率', factor.text, factor.value, times)
      x = advance(reactions[hit.reaction] ?? '增幅', factor, x)
    }
    return modifiers(x)
  }

  try {
    if (!c) throw new Missing('本击计算记录')
    const result = hit.shared ? sharedHit() : direct ? directHit() : ordinaryHit()
    if (!finite(result.value) || !finite(hit.damage)) throw new Missing('有效伤害')
    check('最终伤害', result.value, hit.damage)
    out.value = result.value
    out.delta = result.value - hit.damage
    out.expression = result.text
    out.raw = '=' + result.raw
    out.symbolic = result.label
    out.status = differences.length ? 'mismatch' : limits.length ? 'partial' : 'match'
  } catch (err) {
    if (!(err instanceof Missing)) throw err
    out.status = 'missing'
    limit('缺少' + err.message + '，无法完整复算。')
  }
  return out
}
