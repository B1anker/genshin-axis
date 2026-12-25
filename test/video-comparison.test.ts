import { test } from 'bun:test'
import assert from 'node:assert/strict'
import results from '../examples/validation/results.json' with { type: 'json' }
import energy from '../examples/validation/energy.json' with { type: 'json' }
import policy from '../examples/validation/policy.json' with { type: 'json' }
import { textOf } from './helpers/render.ts'
import { IceComparisonSection } from '../ui/src/components/video/IceComparisonSection.tsx'
import { VideoEnergySection } from '../ui/src/components/video/VideoEnergySection.tsx'
import { withAdaptiveRun } from '../shared/validation/paired-trials.ts'
import catalog from '../public/catalog.json' with { type: 'json' }

const ice = results.cases.find((c) => c.id === 'ice')
const render = (policy: any, source: any = energy) =>
  textOf(IceComparisonSection, { team: ice, batch: results, energy: source, policy })
test('the comparison opens the same natural seed for actual moves, cooldowns and receipts', () => {
  const people = new Map(catalog.characters.map((c) => [c.id, c]))
  const data = withAdaptiveRun(energy, policy)
  const trial = policy.trials.find((t) => t.seed === ice.video.trace.seed)
  assert.equal(policy.example.seed, trial.seed)
  assert.ok(Math.abs(policy.example.dps - trial.newDps) < 1e-5)
  assert.equal(withAdaptiveRun(energy, { ...policy, configSha256: 'stale' }), energy)
  const view = (run) =>
    textOf(VideoEnergySection, { data, people, initialView: { run, cycle: 6, person: 'anastasya' } })
  const dynamic = view('adaptive')
  assert.match(dynamic, /F6789/)
  assert.match(dynamic, /F6252.*阿罗夏.*西风可触发，补 A/)
  assert.match(dynamic, /F6540.*达妮卡.*开 Q 前等球/)
  assert.match(dynamic, /F6303/)
  assert.match(view('fixed'), /差 0\.52/)
  assert.doesNotMatch(view('fixed'), /第 6 轮的动态调整/)
})
function example(delta) {
  const { meanDps, p10, p90, characters } = ice.video
  const counts = Object.fromEntries(characters.anastasya.bursts.map((g) => [g.n, g.count]))
  return {
    id: ice.id,
    seed: results.seed,
    count: results.count,
    configSha256: ice.configSha256,
    measuredDps: ice.measuredDps,
    baseline: { meanDps, p10, p90, counts },
    adaptive: {
      title: '按能量调整',
      note: 'A < 2',
      meanDps: meanDps + delta,
      p10: p10 + delta,
      p90: p90 + delta,
      counts: { ...counts, 5: counts[5] - 11, 6: counts[6] + 11 },
    },
    paired: { gainedDps: delta, ci95: 500, recovered: 24, lost: 13 },
    holdout: { count: 128, baseline: { meanDps: 130000 }, adaptive: { meanDps: 130000 - delta } },
  }
}

test('fixed trial average includes misses and remains separate from the single clip-aligned replay', () => {
  const html = render(null)
  assert.match(html, /固定轴均值.*131,265.*-8\.42%/)
  assert.match(html, /不足 6 次 Q · 89 场.*124,727.*-12\.98%/)
  assert.match(html, /开出 6 次 Q · 71 场.*139,460.*-2\.70%/)
  assert.match(html, /按录像判暴 · 1 场.*140,439.*-2\.02%/)
  assert.match(html, /31 次命中.*未计入自然模拟均值/)
  assert.match(html, /均值比 6 Q 组低 8,195 DPS/)
  assert.doesNotMatch(html, /动态轴均值|下载动态轴|undefined|NaN/)
})

test('the published comparison separates strategy gain from the recording and accounts for every missed burst', () => {
  const html = render(policy)
  assert.match(html, /动态轴均值.*138,861.*较固定轴 \+5\.79%/)
  assert.match(html, /-3\.12%.*156 \/ 160/)
  assert.match(html, /\+7,596 DPS.*89 场中有 85 场补到 6 次.*71 场全部保住/)
  assert.match(html, /其余 4 场 5 次/)
  assert.match(html, /730052.*F6866.*44\.50 \/ 50.*本轮未满/s)
  assert.match(html, /单场录像的差值不等于模型误差/)
  assert.match(html, /384 组.*168 场变为 377 场/)
  assert.match(html, /下载动态轴/)
})

test('reports the paired gain, lost and recovered sixth bursts, and independent trials', () => {
  const html = render(example(1234))
  assert.match(html, /动态轴均值.*132,499/)
  assert.match(html, /82 \/ 160/)
  assert.match(html, /\+1,234 DPS.*89 场中有 24 场补到 6 次.*71 场中有 13 场没再开满/)
  assert.match(html, /95% 置信区间为 \+734 至 \+1,734/)
  assert.match(html, /128 组.*130,000 DPS.*128,766 DPS.*-1,234/)
  assert.match(html, /A < 2/)
  assert.match(html, /下载动态轴/)
  assert.doesNotMatch(html, /区间含 0|undefined|NaN/)
})

test('a higher six-burst rate can still reduce sample DPS', () => {
  const html = render(example(-200))
  assert.match(html, /动态轴均值.*131,065/)
  assert.match(html, /-200 DPS/)
  assert.match(html, /区间含 0/)
})

test('other teams and data from a different build or seed batch do not inherit ice comparisons', () => {
  const p = example(3000)
  for (const team of results.cases.filter((c) => c.id !== 'ice'))
    assert.equal(textOf(IceComparisonSection, { team, batch: results, energy, policy: p }), '')
  for (const bad of [
    { configSha256: 'other' },
    { count: 1 },
    { seed: 9 },
    { id: 'danica' },
    { adaptive: null },
    { paired: { ...p.paired, recovered: 20 } },
    { baseline: { ...p.baseline, meanDps: p.baseline.meanDps - 2 } },
  ]) {
    const html = render({ ...p, ...bad }, { runs: [{ id: 'film', configSha256: 'other', condition: [], dps: 1234 }] })
    assert.match(html, /131,265/)
    assert.doesNotMatch(html, /动态轴均值|下载动态轴|按录像判暴 · 1 场|undefined|NaN/)
  }
})
