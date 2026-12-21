import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { auditOverview, auditRow, auditDetail, mountHitAudit, selectAuditRows } from '../public/video-audit.ts'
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

test('the main metric uses common hits, not the whole run or the unmatched additional hit', () => {
  const html = auditOverview(audit, people)
  assert.match(html, /原片逐击核验.*1 跳可比/)
  assert.match(html, /修正后总伤偏差.*-2\.00%/)
  assert.match(html, /修正前[\s\S]*1,200.*\+20\.00%/)
  assert.match(html, /已匹配 <b>2<\/b>.*仅原片 <b>1<\/b>.*仅模拟 <b>1<\/b>/s)
  assert.match(html, /原片战报 90 DPS/)
  assert.match(html, /1,690.*-6\.11%/s)
  assert.match(html, /1,800.*相差 2 点/)
  assert.match(html, /未配对的模拟命中保留自然判暴/)
  assert.match(html, /仅本次原片核验.*片头读数.*两层阿罗夏攻击力加成/)
  assert.doesNotMatch(html, /动态轴|面板复核|逐击绝对误差|undefined|NaN/)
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
  const html = auditOverview({ ...audit, comparedTotal: 1000, wape: 2.32, beforeWape: 4.46, bursts }, people)
  assert.match(html, /修正后逐击绝对误差.*2\.32%.*修正前 4\.46%/)
  assert.match(html, /修正后总伤偏差.*>0\.00%/)
  assert.match(html, /<details class="audit-stages audit-bursts">\s*<summary>冰神六次 Q · 面板复核/)
  assert.equal(html.match(/class="audit-burst"/g).length, 6)
  assert.match(html, /由增伤栏推算.*分帧刷新.*不改动复跑结果/)
  assert.match(
    html,
    /16\.50 s.*证据帧 525.*实机伤害">1,000.*引擎伤害">980.*3,400\.5 → 3,500\.66.*3 → 2.*复核伤害">1,002/s,
  )
  assert.match(html, /核对层数 &lt; 4/)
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
  const item = auditRow(marked, people, 0) + auditDetail(marked)
  assert.match(item, /永夜将明 · 星超导/)
  assert.match(item, /原片证据帧 525.*模拟第 999 帧.*\+0\.150 s.*自然判暴伤害 400/)
  assert.match(item, /原片跳字与已有标注/)
  assert.match(
    item,
    /攻击力 .*2,400.*技能倍率 .*124\.5%.*反应加成 .*8%.*抗性 .*-5%.*防御区系数 .*×0\.4876.*极星辉域层数 .*3/,
  )
  assert.match(item, /&lt;script&gt;/)
  assert.doesNotMatch(item, /<script>|未计入顶部/)
  const tier = auditRow(inferred, people, 1) + auditDetail(inferred)
  assert.match(tier, /未暴击.*档位推断/)
  assert.match(tier, /-0\.017 s/)
  assert.match(tier, /本击未计入顶部可比总伤/)
  assert.match(tier, /伤害档位推断/)
})

test('null evidence and unmatched sides never turn into invented zero damage or a crit verdict', () => {
  const videoOnly = auditRow(missing, people, 2) + auditDetail(missing)
  const simOnly = auditRow(extra, people, 3) + auditDetail(extra)
  assert.match(videoOnly, /仅原片.*修正后">—.*偏差".*—/s)
  assert.match(simOnly, /17\.95 s.*仅模拟.*原片">—.*修正后">50/s)
  assert.doesNotMatch(videoOnly + simOnly, /未暴击|NaN|undefined|null|0\.00%/)
  const unknown = { ...missing, id: 'anastasya', ability: 'Unknown', t: 99.9 }
  assert.match(auditRow(unknown, people, 4), /裁灭同档额外一击（来源待确认）/)
  assert.doesNotMatch(auditRow({ ...unknown, t: 98 }, people, 4), /裁灭同档/)
  const root: any = {}
  mountHitAudit(root, null, people)
  assert.match(root.innerHTML, /原片逐击数据暂不可用/)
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
  const overview = auditOverview(published, people)
  assert.match(overview, /冰神六次 Q · 面板复核/)
  assert.match(overview, /已匹配 <b>491<\/b>.*仅原片 <b>2<\/b>.*仅模拟 <b>3<\/b>/s)
  const missing = rows.find((r) => r.id === 'danica' && r.t === 119.76)
  assert.match(auditRow(missing, people, 0), /仅原片.*修正后">—/s)
  assert.match(overview, /每次只撤销一项修正/)
  assert.equal(overview.match(/面板证据帧/g).length, bursts.length)
  const html = rows.map((r, i) => auditRow(r, people, i) + auditDetail(r)).join('')
  assert.doesNotMatch(overview + html, /undefined|NaN|\[object Object\]/)
  assert.match(html, /命中前元素底 <b>雷 [\d.]+U.*本击触发 <b>星超导/)
  assert.match(html, /影中沉凝的幻灭 · 四件套暴击率/)
  for (const [damage, time] of [
    [122257, 20.22],
    [588838, 57.27],
  ]) {
    const hit = rows.find((r) => r.damage === damage)
    assert.equal(hit.t, time)
    assert.ok(auditRow(hit, people, 0).includes(time + ' s'))
  }
})
