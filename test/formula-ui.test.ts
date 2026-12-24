import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { damageFormula } from '../shared/combat/hit-formula.ts'
import { createElement } from 'react'
import { renderExpanded } from './helpers/render.ts'
import { FormulaPanel, sourceMath } from '../ui/src/components/common/FormulaPanel.tsx'
import { axisExecutable } from '../lib/node/axis.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { parseSample } from '../lib/sample.ts'
import { simulate } from '../lib/node/engine.ts'
import { traceVideo } from '../scripts/validate-video.ts'

function meltExample() {
  const input = initial(catalog, '火神融化')
  const [m, x, , c] = input.team
  m.cons = 2
  x.cons = 4
  c.cons = 2
  c.weapon = 'starcallerswatch'
  c.refine = 5
  for (const member of [m, x, c]) member.talents = [10, 10, 10]
  const duration = 42
  const { team, base } = prepare({ ...input, duration })
  const plan = plans(team).find((p) => p.driver === 'mavuika' && p.title === '循环补能')
  const trace = traceVideo({ config: base + plan.script + '\n', seed: 1, duration }, axisExecutable())
  const hit = parseSample(trace, team).hits.filter((h) => h.ability === 'Sunfell Slice')[1]
  return { hit, names: team.map((c) => c.name) }
}
const { hit, names } = meltExample()
const panel = (hit) => renderExpanded(createElement(FormulaPanel, { hit, names }))

test('Mavuika melt displays running damage and links the two different additive sources', () => {
  const f = damageFormula(hit, names)
  assert.equal(f.status, 'match')
  assert.equal(f.value.toFixed(6), '2092131.504165')
  assert.equal(hit.reaction, 'melt')
  assert.deepEqual(
    hit.sources.dmg.map((s) => s.value),
    [0.15, 0.4, 0.56],
  )
  assert.deepEqual(
    hit.sources.flat.map((s) => s.key),
    ['mavuika-burst-fs-q', 'mavuika-c2-q', 'citlali-c1'],
  )
  assert.deepEqual(
    f.stages.map((s) => s.label),
    ['基础伤害', '普通增伤', '防御', '抗性', '暴击', '融化'],
  )
  assert.deepEqual(
    f.stages.map((s) => Math.round(s.after)),
    [88555, 263541, 128392, 176539, 620709, 2092132],
  )
  assert.equal(f.stages.at(-1).after, f.value)
  const sumOf = (list) => list.reduce((t, s) => t + s.value, 0)
  assert.ok(hit.sources.res.length >= 2)
  assert.ok(Math.abs(sumOf(hit.sources.res) - hit.calc.res) < 1e-6)
  assert.ok(hit.sources.cr.length >= 2)
  assert.ok(Math.abs(Math.min(1, Math.max(0, sumOf(hit.sources.cr))) - hit.calc.cr) < 1e-6)
  assert.ok(hit.sources.cd.length >= 2)
  assert.ok(Math.abs(sumOf(hit.sources.cd) - hit.calc.cd) < 1e-6)
  const resStep = f.steps.find((s) => s.label === '实际抗性来源')
  const crStep = f.steps.find((s) => s.label === '暴击率来源')
  const cdStep = f.steps.find((s) => s.label === '暴击伤害来源')
  assert.ok(resStep?.items?.length >= 2)
  assert.ok(crStep?.items?.length >= 2)
  assert.ok(cdStep?.items?.length >= 2)
  const steps = JSON.stringify([
    f.steps,
    f.steps.flatMap((s) => s.items ?? []).map((item) => item.formula && sourceMath(item.formula)),
  ])
  assert.match(steps, /5,734\.694446 攻击力 × 200 战意 × 2\.88%/)
  assert.match(steps, /1,363\.8144 元素精通 × 200%/)
  assert.match(steps, /精5 × 7% \+ 21%/)
  assert.match(steps, /42,641\.102142/)
  assert.match(steps, /111%/)
  for (const [stage, label] of [
    [0, '附加基础伤害'],
    [1, '通用及技能增伤'],
    [1, '火伤加成'],
    [5, '精通加成'],
  ] as [number, string][])
    assert.ok(f.stages[stage].steps.some((s) => s.label === label))
  const html = panel(hit)
  for (const { label } of f.stages) assert.ok(html.includes(label))
  assert.ok(html.includes('附加基础伤害'))
})

test('old traces retain their damage and show unresolved sources without guessing a character', () => {
  const old = { ...hit, sources: null }
  const f = damageFormula(old, names)
  assert.equal(f.value, damageFormula(hit, names).value)
  assert.match(JSON.stringify(f.steps), /未拆分的部分/)
  assert.doesNotMatch(panel(old), /undefined|NaN/)
  const unsafe = structuredClone(hit)
  unsafe.sources.dmg[0].label = '<script>'
  assert.doesNotMatch(panel(unsafe), /<script>/)
})

test('C6 Anastasya stellar conduct explains polestar mult, real talent names, resistance, elevation and split crit sources', async () => {
  const input = initial(catalog, '冰神双冰双雷')
  for (const c of input.team) c.cons = 6
  const { team, base } = prepare({ ...input, duration: 30 })
  const plan = plans(team)[0]
  const rawSample = await simulate(base + plan.script + '\n', true, undefined, true, 1)
  const parsed = parseSample(
    {
      seed: rawSample.seed,
      logs: rawSample.logs,
      enemies: rawSample.replay?.enemies,
      target_details: rawSample.target_details,
      character_details: rawSample.character_details,
    },
    team,
  )
  const scHit = parsed.hits.find(
    (h) =>
      h.index === 0 && h.reaction === 'stellar-conduct' && h.calc?.polestar_stacks > 0 && h.calc?.elevation_bonus > 0,
  )
  assert.ok(scHit)
  const f = damageFormula(
    scHit,
    team.map((c) => c.name),
  )
  assert.equal(f.status, 'match')
  const fieldStep = f.steps.find((s) => s.label === '辉域倍率')
  assert.ok(fieldStep)
  assert.match(fieldStep.math, new RegExp(`^1\\.4 \\+ ${scHit.calc.polestar_stacks} × 0\\.05$`))
  assert.match(fieldStep.lines[0], /每 4 秒/)
  const reactStep = f.steps.find((s) => s.label === '星反应增伤')
  assert.ok(reactStep?.lines?.some((l) => l.includes('获选者的春祭')))
  const sumOf = (list) => list.reduce((t, s) => t + s.value, 0)
  assert.ok(scHit.sources.res.length >= 2)
  assert.ok(Math.abs(sumOf(scHit.sources.res) - scHit.calc.res) < 1e-6)
  assert.ok(scHit.sources.res.some((s) => s.label.includes('古海浪的咏歌')))
  assert.ok(scHit.sources.elevation.length >= 2)
  assert.ok(Math.abs(sumOf(scHit.sources.elevation) - scHit.calc.elevation_bonus) < 1e-6)
  const elevStep = f.steps.find((s) => s.label === '提升系数（擢升）')
  const elevSrc = f.steps.find((s) => s.label === '提升加成来源')
  assert.ok(elevStep)
  assert.ok(elevSrc?.items?.length >= 2)
  assert.ok(scHit.sources.cr.some((s) => s.label === '角色基础'))
  assert.ok(scHit.sources.cr.some((s) => s.label === '圣遗物主副词条'))
  assert.ok(scHit.sources.cd.some((s) => s.label === '角色基础'))
  assert.ok(scHit.sources.cd.some((s) => s.label === '角色突破'))
  assert.ok(scHit.sources.cd.some((s) => s.label === '银昼 · 副属性'))
  assert.ok(scHit.sources.cd.some((s) => s.label === '圣遗物主副词条'))
})
