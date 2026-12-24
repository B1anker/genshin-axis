import assert from 'node:assert/strict'
import { test } from 'bun:test'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { atFrame, hitLevels } from '../shared/combat/timeline.ts'
import { hitKind, reactionRows } from '../shared/combat/hit-labels.ts'
import { prepare } from '../lib/config.ts'
import { plans } from '../lib/planner.ts'
import { simulate } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { HitBonusSummary } from '../ui/src/components/common/HitBonusSummary.tsx'

const bonusHtml = (hit, names) => renderToStaticMarkup(createElement(HitBonusSummary, { hit, names }))

async function play(preset, driver, title) {
  const { team, base } = prepare({ ...initial(catalog, preset), duration: 20, iterations: 8 })
  const plan = plans(team).find((p) => p.driver === driver && p.title === title)
  const raw = await simulate(base + plan.script + '\n', true, undefined, true)
  const trace = raw.replay
  assert.ok(!trace.warning, trace.warning)
  const { hits } = parseSample(trace, team)
  assert.deepEqual(
    hits.map((h) => h.damage),
    parseSample(raw).hits.map((h) => h.damage),
  )
  return { trace, hits, names: team.map((c) => c.name) }
}

test('close hits in a narrow time ruler occupy separate rows and reuse free space', () => {
  const xs = [0, 1, 1.3, 2, 6, 11.3, 12, 13, 40]
  const { levels, depth } = hitLevels(xs, 5)
  assert.equal(depth, 4)
  for (let i = 0; i < xs.length; i++)
    for (let j = 0; j < i; j++) {
      if (xs[i] - xs[j] < 5) assert.notEqual(levels[i], levels[j])
    }
})

test('the ice preset keeps one team buff without changing Danica in the Mitya preset', () => {
  const sets = (preset) =>
    initial(catalog, preset)
      .team.filter((c) => c.sets[0] === 'heartofthefurnace')
      .map((c) => c.id)
  assert.deepEqual(sets('冰神双冰双雷'), ['odette'])
  assert.ok(sets('米提亚星超导').includes('danica'))
})

test('Odette same-frame Cryo and Stellar Conduct hits use distinct bonus channels and an independent field multiplier', async () => {
  const { trace, hits, names } = await play('冰神双冰双雷', 'anastasya', '奥黛塔二段战技')
  const star = hits.find(
    (h) =>
      h.index === 1 &&
      h.tag === 36 &&
      h.calc.reaction_coefficient > 1 &&
      hits.some((o) => o.index === 1 && o.frame === h.frame && o.calc.ele_per > 0),
  )
  assert.ok(star)
  const cryo = hits.find((h) => h.index === 1 && h.frame === star.frame && h.tag === 4)
  const iceHtml = bonusHtml(cryo, names)
  assert.match(iceHtml, /冰伤加成/)
  assert.doesNotMatch(iceHtml, /星反应增伤|辉域倍率/)
  const starHtml = bonusHtml(star, names)
  assert.match(starHtml, /星反应增伤/)
  assert.ok(starHtml.includes('×' + star.calc.reaction_coefficient))
  assert.doesNotMatch(starHtml, /冰伤加成|增伤合计/)
  assert.ok(
    Math.abs(Object.values<number>(star.calc.reaction_mods).reduce((a, b) => a + b, 0) - star.calc.react_bonus) < 1e-8,
  )
  assert.ok(star.calc.base_damage_mods[1] > 0)
  assert.ok(Math.abs(star.calc.base_damage_mods.reduce((a, b) => a + b, 0) - star.calc.react_base_dmg_bonus) < 1e-8)
  assert.match(starHtml, /基础伤害加成<\/b> .*奥黛塔 \+/)
  const panel = atFrame(trace.players[1], star.frame).reactions
  assert.ok(panel.stacks > 0)
  assert.ok(panel['stellar-conduct-coefficient'] > 1)
  assert.ok(panel['stellar-conduct'] > 0)
  assert.deepEqual(
    reactionRows({ hits }).map((row) => row[1]),
    ['stellar-conduct', null],
  )
})

test('Lunar-Charged separates direct bonuses from the individual contributors of a shared hit', async () => {
  const { trace, hits, names } = await play('菲林斯月感电', 'flins', '短轴快切')
  assert.deepEqual(
    reactionRows({ hits }).map((row) => row[1]),
    [null, 'lunarcharged', 'lunarcharged-shared'],
  )
  const direct = hits.find((h) => h.tag === 32)
  assert.equal(direct.calc.reaction_coefficient, 3)
  assert.match(bonusHtml(direct, names), /月反应增伤.*精通加成.*反应系数.*×3/)
  const shared = hits.find((h) => h.tag === 30 && h.contributors?.length >= 2)
  const html = bonusHtml(shared, names)
  assert.doesNotMatch(html, /通用及技能增伤|增伤合计/)
  for (const p of shared.contributors) {
    assert.ok(html.includes(names[p.index]))
    assert.ok(html.includes('月反应增伤 ' + Number((100 * p.react_bonus).toFixed(2)) + '%'))
    assert.ok(Number.isFinite(atFrame(trace.players[p.index], shared.frame).reactions['lunarcharged-shared']))
    assert.ok(Math.abs(p.base_damage_mods.reduce((a, b) => a + b, 0) - p.base_damage_bonus) < 1e-8)
  }
})

test('melt, triggered aura, missing data and untrusted labels stay distinct', () => {
  const h = {
    tag: 4,
    element: 'pyro',
    reaction: 'melt',
    calc: { ele_per: 0.466, bonus_dmg: 0.666, amp_mult_total: 2.5 },
    aura: { triggers: ['stellar-conduct'] },
    applied: [{ label: '<script>', detail: '<b>test</b>' }],
  }
  assert.equal(hitKind(h), 'ordinary')
  const html = bonusHtml(h, [])
  assert.match(html, /火伤加成.*46.6%.*20%.*66.6%.*×2.5/)
  assert.ok(html.includes('&lt;script&gt;'))
  assert.doesNotMatch(html, /星超导|星反应增伤|NaN|<script>/)
  assert.doesNotMatch(bonusHtml({ tag: 36, reaction: 'stellar-conduct' }, []), /NaN|0%|undefined/)
  const flat = {
    tag: 36,
    reaction: 'stellar-conduct',
    calc: { talent: 0, flat_dmg: 123, react_bonus: 0.5, def_adj: 0.3, ignore_def: 1 },
  }
  assert.doesNotMatch(bonusHtml(flat, []), /50%|防御修正/)
})
