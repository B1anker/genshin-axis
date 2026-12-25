import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { textOf } from './helpers/render.ts'
import { HitAuditSection } from '../ui/src/components/video/HitAuditSection.tsx'
import { auraText } from '../shared/combat/aura.ts'
import { selectAuditRows } from '../shared/validation/audit-rows.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import published from '../examples/validation/audit.json' with { type: 'json' }

const people = new Map(catalog.characters.map((c) => [c.id, c]))
const marked = {
  id: 'anastasya',
  ability: 'The Evernight Yields to Dawn (Stellar-Conduct)',
  t: 16.5,
  videoFrame: 525,
  damage: 1000,
  crit: true,
  source: 'mark',
  status: 'matched',
  frame: 999,
  offset: 0.15,
  raw: 400,
  compared: 980,
  before: 1200,
  common: true,
  category: '增益',
  detail: '晚于录像命中 <0.2 秒',
  stacks: 3,
  mods: ['<script>', '攻击力 +20%'],
  calc: {
    talent: 1.245,
    total_scaling: 2400,
    em: 35,
    cd: 1.75,
    cr: 0.64,
    bonus_dmg: 0.25,
    react_bonus: 0.08,
    res: -0.05,
    def_mod: 0.48761,
  },
}
const inferred = {
  id: 'danica',
  ability: 'Burst',
  t: 17,
  videoFrame: 530,
  damage: 600,
  crit: false,
  source: 'tier',
  status: 'matched',
  frame: 1019,
  offset: -1 / 60,
  raw: 1330,
  compared: 660,
  before: null,
  common: false,
  category: '时机',
}
const missing = {
  id: 'danica',
  ability: null,
  t: 17.5,
  damage: 200,
  crit: null,
  source: 'unknown',
  status: 'missing',
  frame: null,
  offset: null,
  raw: null,
  compared: null,
  before: null,
  common: false,
}
const extra = {
  id: 'danica',
  ability: 'Burst',
  t: null,
  damage: null,
  source: 'unknown',
  status: 'extra',
  frame: 1077,
  compared: 50,
  common: false,
}
const rows = [marked, inferred, missing, extra]
const audit = {
  id: 'ice',
  duration: 20,
  measuredDps: 90,
  total: 1802,
  observedTotal: 1800,
  expectedHits: 3,
  observedCount: 3,
  matchedCount: 2,
  comparedCount: 1,
  extraCount: 1,
  matchedTotal: 1000,
  beforeTotal: 1200,
  comparedTotal: 980,
  rows,
  stages: [{ label: '按判暴复跑', count: 3, total: 1690, dps: 84.5 }],
  byId: {
    anastasya: { count: 1, expected: 1, matched: 1, actual: 1000, simulated: 980 },
    danica: { count: 2, expected: 2, matched: 1, actual: 802, simulated: 710 },
  },
}

const render = (data) => textOf(HitAuditSection, { data, people, extraStages: null })
// One row on its own, after the summary and the table header.
const row = (hit) =>
  render({ ...audit, rows: [hit] })
    .split('偏差 时差 ')
    .at(-1)

test('the main metric uses common hits, not the whole run or the unmatched additional hit', () => {
  const text = render(audit)
  assert.match(text, /原片逐击核验.*1 跳可比/)
  assert.match(text, /修正后总伤偏差 -2\.00%/)
  assert.match(text, /修正前 1,200 \+20\.00%/)
  assert.match(text, /已匹配 2 仅原片 1 仅模拟 1/)
  assert.match(text, /原片战报 90 DPS/)
  assert.match(text, /1,690.*-6\.11%/)
  assert.match(text, /1,800.*相差 2 点/)
  assert.match(text, /未配对的模拟命中保留自然判暴/)
  assert.match(text, /仅本次原片核验.*片头读数.*两层阿罗夏攻击力加成/)
  assert.doesNotMatch(text, /动态轴|面板复核|逐击绝对误差|undefined|NaN/)
})

test('opposite damage differences can cancel without lowering per-hit absolute error, and HUD checks stay separate', () => {
  const cast = {
    t: 16.5,
    videoFrame: 525,
    damage: 1000,
    compared: 980,
    attack: 3400.5,
    hudAttack: 3500.66,
    stacks: 3,
    hudStacks: 2,
    verified: 1002,
    detail: '核对层数 < 4',
  }
  const bursts = Array.from({ length: 6 }, (_, i) => ({ ...cast, t: cast.t + i * 18 }))
  const text = render({ ...audit, comparedTotal: 1000, wape: 2.32, beforeWape: 4.46, bursts })
  assert.match(text, /修正后逐击绝对误差 2\.32% 修正前 4\.46%/)
  assert.match(text, /修正后总伤偏差 0\.00%/)
  assert.match(text, /冰神六次 Q · 面板复核/)
  assert.equal(text.match(/面板证据帧 525/g).length, 6)
  assert.match(text, /由增伤栏推算.*分帧刷新.*不改动复跑结果/)
  assert.match(text, /16\.50 s 面板证据帧 525 1,000 980 3,400\.5 → 3,500\.66 3 → 2 1,002 核对层数 < 4/)
})

test('filters preserve repeated timestamps, late and unmatched hits and independent evidence classes', () => {
  const samples = [...rows, marked]
  assert.deepEqual(selectAuditRows(samples, { state: 'common' }), [marked, marked])
  assert.deepEqual(selectAuditRows(rows, { state: 'timing' }), [marked])
  assert.deepEqual(selectAuditRows(rows, { state: 'outliers' }), [inferred, missing, extra])
  assert.deepEqual(selectAuditRows(rows, { id: 'danica', ability: 'danica/Burst' }), [inferred, extra])
  assert.deepEqual(selectAuditRows(rows, { category: '时机', source: 'tier' }), [inferred])
  assert.deepEqual(selectAuditRows(rows, { source: 'unknown' }), [missing])
  assert.deepEqual(selectAuditRows(rows, { source: 'tier', state: 'extra' }), [])
})

test('expanded rows keep video frames, simulated timing, crit evidence and hit modifiers distinct', () => {
  const item = row(marked)
  assert.match(item, /永夜将明 · 星超导/)
  assert.match(item, /原片证据帧 525.*模拟第 999 帧.*\+0\.150 s.*自然判暴伤害 400/)
  assert.match(item, /原片跳字与已有标注/)
  assert.match(item, /攻击力 2,400.*技能倍率 124\.5%.*反应加成 8%.*抗性 -5%.*防御区系数 ×0\.4876.*极星辉域层数 3/)
  assert.match(item, /模拟增益 <script>、攻击力 \+20%/)
  assert.doesNotMatch(item, /未计入顶部/)
  const tier = row(inferred)
  assert.match(tier, /未暴击 档位推断/)
  assert.match(tier, /-0\.017 s/)
  assert.match(tier, /本击未计入顶部可比总伤/)
  assert.match(tier, /伤害档位推断/)
})

test('null evidence and unmatched sides never turn into invented zero damage or a crit verdict', () => {
  const videoOnly = row(missing)
  const simOnly = row(extra)
  assert.match(videoOnly, /^17\.50 s 仅原片 .* 200 — — — —/)
  assert.match(simOnly, /^17\.95 s 仅模拟 .* — — 50 — —/)
  assert.doesNotMatch(videoOnly + simOnly, /未暴击|NaN|undefined|null|0\.00%/)
  const unknown = { ...missing, id: 'anastasya', ability: 'Unknown', t: 99.9 }
  assert.match(row(unknown), /裁灭同档额外一击（来源待确认）/)
  assert.doesNotMatch(row({ ...unknown, t: 98 }), /裁灭同档/)
  assert.match(render(null), /原片逐击数据暂不可用/)
})

test('the published clip renders every observation and keeps the new clocks separate from the archived timing', () => {
  const { rows, expectedHits, extraCount, comparedCount, bursts } = published
  assert.equal(rows.length, expectedHits + extraCount)
  assert.equal(selectAuditRows(rows, { state: 'common' }).length, comparedCount)
  const counts = ['mark', 'tier', 'unknown'].map((source) => selectAuditRows(rows, { source }).length)
  assert.equal(
    counts.reduce((a, b) => a + b),
    expectedHits,
  )
  const text = render(published)
  assert.match(text, /冰神六次 Q · 面板复核/)
  assert.match(text, /已匹配 491 仅原片 2 仅模拟 3/)
  assert.match(text, /每次只撤销一项修正/)
  assert.equal(text.match(/面板证据帧/g).length, bursts.length)
  assert.doesNotMatch(text, /undefined|NaN|\[object Object\]/)
  const at = (hit) => textOf(HitAuditSection, { data: { ...published, rows: [hit] }, people, extraStages: null })
  assert.match(at(rows.find((r) => r.id === 'danica' && r.t === 119.76)), /仅原片 达 达妮卡 .* — — — —/)
  const details = rows.map((r) => auraText(r.aura)).join()
  assert.match(details, /雷 [\d.]+U/)
  const reacted = rows.find((r) => r.aura?.length && r.triggers?.includes('stellar-conduct'))
  assert.match(at(reacted), /命中前元素底 [冰雷] [\d.]+U.*本击触发 星超导/)
  const disenchanted = rows.find((r) => r.mods?.includes('disenchantment-4pc-cr'))
  assert.match(at(disenchanted), /影中沉凝的幻灭 · 四件套暴击率/)
  for (const [damage, time] of [
    [122257, 20.22],
    [588838, 57.27],
  ]) {
    const hit = rows.find((r) => r.damage === damage)
    assert.equal(hit.t, time)
    assert.ok(at(hit).includes(time + ' s'))
  }
})
