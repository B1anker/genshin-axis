import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { damageFormula } from '../shared/combat/hit-formula.ts'
import { createElement } from 'react'
import { renderExpanded, textOf } from './helpers/render.ts'
import { FormulaPanel, FormulaPreviewLine } from '../ui/src/components/common/FormulaPanel.tsx'
import { prepare } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { parseSample } from '../lib/sample.ts'
import { axisExecutable } from '../lib/node/axis.ts'
import { traceVideo } from '../scripts/validate-video.ts'

function replay(preset: string, { ids, title, count = 1 }: { ids?: string[]; title?: string; count?: number } = {}) {
  const input = { ...initial(catalog, preset), duration: 30, iterations: 8 }
  if (ids)
    input.team = ids.map((id) =>
      build(
        catalog.characters.find((c) => c.id === id),
        catalog,
      ),
    )
  input.enemy.count = count
  const { team, base } = prepare(input)
  const plan = plans(team).find((p) => p.driver === team[0].id && (!title || p.title === title))
  const trace = traceVideo({ config: base + plan.script + '\n', seed: 20261219, duration: 30 }, axisExecutable())
  const names = team.map((c) => c.name)
  const { hits } = parseSample(trace, team)
  assert.ok(hits.length)
  for (const h of hits) {
    const f = damageFormula(h, names)
    assert.equal(f.status, 'match', JSON.stringify([h.frame, h.ability, f.limits, f.differences]))
    assert.ok(Math.abs(f.delta) < 1e-7)
    assert.match(f.raw, /^=[\d.()eE +*/-]+$/)
    assert.doesNotMatch(textOf(FormulaPanel, { hit: h, names }), /NaN|undefined|Infinity/)
  }
  return { names, hits }
}

test('Odette uses the actual capped talents, field, EM and hit crit, separately from the simultaneous ice hit', () => {
  const { names, hits } = replay('冰神双冰双雷', { title: '奥黛塔二段战技' })
  const star = hits.find((h) => h.index === 1 && h.tag === 36 && h.ability.startsWith('"Plume"'))
  const ice = hits.find((h) => h.index === 1 && h.frame === star.frame && h.tag === 4)
  const f = damageFormula(star, names)
  const base = f.steps.find((s) => s.label === '基础伤害加成')
  assert.equal(base.result, '55.805024%')
  assert.equal(base.lines.length, 4)
  assert.match(base.lines[1], /奥黛塔.*1,972\.146222 ÷ 100 × 0.7%.*13.805024%/)
  assert.match(base.lines[2], /米提亚.*元素精通.*14%/)
  assert.ok(f.expression.includes('(1 + 49.793673% + ' + Number((star.calc.react_bonus * 100).toFixed(6)) + '%)'))
  assert.match(f.symbolic, /辉域倍率.*精通加成.*星反应增伤.*抗性系数.*暴击系数/)
  assert.ok(
    f.steps.some(
      (s) =>
        s.label === '辉域倍率' &&
        (star.calc.polestar_stacks === 0
          ? s.math === '极星辉域 0 层（×1）'
          : s.math === '1.4 + ' + star.calc.polestar_stacks + ' × 0.05'),
    ),
  )
  assert.match(f.raw, /0.558050235/)
  assert.match(textOf(FormulaPreviewLine, { hit: star, names, onDetail() {} }), /查看公式/)
  assert.doesNotMatch(damageFormula(ice, names).symbolic, /辉域倍率|星反应/)
  const otherCrit = damageFormula({ ...star, crit: !star.crit }, names)
  assert.equal(otherCrit.status, 'mismatch')
  assert.ok(Math.abs(otherCrit.value / star.damage - (star.crit ? 1 / 2.738 : 2.738)) < 1e-8)
  const tampered = structuredClone(star)
  tampered.calc.base_damage_inputs[1].value = 500
  const mismatch = damageFormula(tampered, names)
  assert.equal(mismatch.status, 'mismatch')
  assert.ok(mismatch.differences.some((d) => d.label.includes('奥黛塔')))
  assert.ok(mismatch.value < star.damage)
  const missing = structuredClone(star)
  delete missing.calc.reaction_coefficient
  const unavailable = damageFormula(missing, names)
  assert.equal(unavailable.status, 'missing')
  assert.equal(unavailable.raw, undefined)
  assert.doesNotMatch(textOf(FormulaPanel, { hit: missing, names }), /NaN|undefined|复制算式/)
})

test('the shared reaction recomputes each critical hit before weighting and applies enemy resistance just once', () => {
  for (const [preset, tag] of [
    ['菲林斯月感电', 30],
    ['兹白月结晶', 31],
    ['薇斯纳星扩散', 35],
  ] as [string, number][]) {
    const { names, hits } = replay(preset)
    const hit = hits.find((h) => h.tag === tag && h.contributors?.length >= 2)
    assert.ok(hit, preset)
    const f = damageFormula(hit, names)
    assert.equal(f.steps.filter((s) => s.details).length, hit.contributors.length)
    assert.equal(f.steps.filter((s) => s.label === '抗性系数').length, 1)
    assert.doesNotMatch(f.symbolic, /暴击系数/)
    const missing = { ...hit, contributors: undefined }
    assert.equal(damageFormula(missing, names).status, 'partial')
    assert.match(textOf(FormulaPanel, { hit: missing, names }), /从引擎的加权伤害开始复算/)
  }
})

test('vaporize uses a separate multiplier and electro swirl can include two independent reaction terms', () => {
  const { hits, names } = replay('雷神国家队')
  const vape = hits.find((h) => h.reaction === 'vaporize')
  assert.match(damageFormula(vape, names).symbolic, /基础反应倍率.*精通加成.*额外增幅加成/)
  const mixed = replay('刻菲激化', { ids: ['sucrose', 'keqing', 'fischl', 'nahida'], count: 3 })
  const swirl = mixed.hits.find((h) => h.calc?.secondary_reaction)
  const f = damageFormula(swirl, mixed.names)
  assert.match(f.symbolic, /剧变基础伤害.*激化附加伤害/)
  assert.equal(f.steps.filter((s) => s.label === '精通加成').length, 2)
})

test('piecewise resistance, zero damage, missing records, escaping and a changed engine result', () => {
  const calc = {
    talent: 1,
    total_scaling: 1000,
    flat_dmg: 0,
    ele_per: 0,
    bonus_dmg: 0,
    ignore_def: 1,
    cd: 1.5,
    cr: 1,
    damage_grp_mult: 1,
  }
  for (const [res, mult] of [
    [-0.2, 1.1],
    [0.2, 0.8],
    [0.75, 0.25],
    [1.25, 1 / 6],
  ]) {
    const hit = { tag: 4, element: 'cryo', crit: true, damage: 2500 * mult, calc: { ...calc, res } }
    const f = damageFormula(hit)
    assert.equal(f.status, 'match')
    const changed = damageFormula({ ...hit, damage: hit.damage + 3 })
    assert.equal(changed.status, 'mismatch')
    assert.equal(f.value, changed.value)
    assert.equal(damageFormula({ ...hit, damage: 0, calc: { ...hit.calc, damage_grp_mult: 0 } }).value, 0)
  }
  const missing = { tag: 4, element: '<script>', damage: 10 }
  assert.equal(damageFormula(missing).status, 'missing')
  assert.doesNotMatch(
    renderExpanded(createElement(FormulaPanel, { hit: missing, names: [] })),
    /<script>|NaN|undefined/,
  )
})
