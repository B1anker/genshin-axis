import { test } from 'bun:test'
import assert from 'node:assert/strict'
import live from '../public/recording.json' with { type: 'json' }
import checks from '../examples/validation/recording/checks.json' with { type: 'json' }
import { c6Pattern, criticalSummary } from '../scripts/validate-recording.ts'
import { cohortCsv, cohortInfo, filterRows, probeCsv } from '../public/recording.ts'
import { gapReport } from '../public/recording-events.ts'

const data = live.legacy
const original = [
  1, 6, 12, 13, 16, 17, 20, 27, 30, 31, 36, 41, 42, 50, 51, 54, 56, 61, 62, 64, 69, 76, 83, 84, 86, 90, 101, 104, 114,
  120, 133, 134, 137, 142, 144, 150, 152, 158,
]
const grouped = (d) => d.samples.filter((s) => s.c6 === '111')
const hit = (d, t) => d.nearby.find((r) => r.t === t)

test('all three critical follow-ups require the actual owner, ability and three explicit crits', () => {
  const attack = { id: 'anastasya', ability: 'Doom 3 (C6) (Stellar-Conduct)', crit: true }
  assert.equal(c6Pattern([attack, { ...attack, id: 'odette' }, { ...attack, ability: 'Normal 1' }, attack]), '11')
  assert.equal(c6Pattern([attack, { ...attack, crit: false }, attack]), '101')
  assert.equal(c6Pattern([attack, { ...attack, crit: null }, attack]), '1?1')
  assert.equal(
    criticalSummary([
      { c6: '1111', dps: 1 },
      { c6: '11', dps: 1 },
    ]).mean,
    null,
  )
})

test('preserve the original cohort and distinguish the revised and hypothetical replays', () => {
  for (const d of [data, live, live.calibrated, live.revised, checks.timingHypothesis.trial, checks.oneFrame.trial]) {
    assert.deepEqual(criticalSummary(d.samples), d.critical)
    assert.equal(d.samples.length, 160)
    assert.ok(Math.abs(d.mean - d.samples.reduce((s, r) => s + r.dps, 0) / 160) < 0.0001)
  }
  {
    const d = data
    assert.deepEqual(
      grouped(d).map((r) => r.seed),
      original,
    )
    const exported = cohortCsv(d).split('\r\n').slice(1)
    assert.equal(exported.length, 38)
    assert.deepEqual(
      exported.map((line) => Number(line.split(',')[0].replaceAll('"', ''))),
      original,
    )
    assert.ok(
      d.rows
        .filter((r) => d.followUps.ordinals.includes(r.ordinal))
        .every((r) => r.c6Count === 38 && r.c6Mean === r.critMean),
    )
  }
  assert.equal(data.critical.mean, 461329.744)
  assert.equal(live.revised.critical.count, 53)
  assert.deepEqual(
    grouped(data)
      .filter((s) => s.iceBursts === '00')
      .map((s) => s.seed),
    [20, 36, 64, 114, 158],
  )
  assert.match(cohortInfo(data), /461,330[\s\S]*\+3\.55%[\s\S]*439,925/)
  assert.match(cohortInfo(live.revised), /导出这 53 场/)
  assert.deepEqual(
    filterRows(data.rows, { basis: 'c6', difference: 'missing' }).map((r) => r.t),
    checks.strict.missing,
  )
})

test('single-factor probes distinguish re-casting, rotation, expiry and late damage', () => {
  const { strict, clock, laterSkill, finishHorn, fasterDance, revised, longerField, earlierAnchor } = checks
  assert.deepEqual(strict.missing, [23.64, 26.25, 29.16, 73.29, 73.29])
  assert.deepEqual(
    strict.extra.map((r) => r[0]),
    [1478, 2939],
  )
  assert.deepEqual(
    laterSkill.extra.map((r) => r[0]),
    [1478],
  )
  assert.ok(earlierAnchor.extra.length > strict.extra.length)
  assert.equal(hit(finishHorn, 29.16).frame, 1748)
  assert.deepEqual(
    clock.late.map((r) => r[0]),
    [4412, 4412],
  )
  assert.deepEqual(
    fasterDance.nearby.slice(-2).map((r) => r.frame),
    [4392, 4392],
  )
  assert.deepEqual(revised.pulses[1], [3250, 1])
  assert.deepEqual(longerField.pulses[1], [3209, 4])
  assert.equal(Math.round(hit(longerField, 54.24).critical), 4778)
})

test('separate the fixed seed alignment from the 160-run group and one-frame sensitivity', () => {
  const { timingHypothesis: h, oneFrame, revised } = checks
  assert.deepEqual([h.matched, h.extra, h.missing], [253, [], []])
  assert.deepEqual(
    h.hits.map((r) => r.ordinal).sort((a, b) => a - b),
    Array.from({ length: 253 }, (_, i) => i + 1),
  )
  assert.ok(h.hits.every((r) => r.c6Count <= h.trial.critical.count))
  assert.equal(h.trial.critical.count, 43)
  assert.equal(hit(h, 26.25).frame, 1586)
  assert.equal(h.switchIn, 1423)
  assert.ok(hit(h, 23.73).frame > h.switchIn)
  for (const [d, n] of [
    [revised, 33],
    [h, 41],
    [oneFrame, 42],
  ] as [any, number][]) {
    assert.equal(d.honor.length, 42)
    assert.equal(d.honor.filter((r) => r.units === r.applied).length, n)
  }
  assert.deepEqual(oneFrame.pulses[1], [3209, 5])
  assert.equal(hit(oneFrame, 54.24).critical, 4814.66)
  assert.equal(oneFrame.trial.completeCount, 160)
  const csv = probeCsv(data.rows, checks).split('\r\n')
  assert.equal(csv.length, 254)
  assert.match(csv[85], /^85,910,23.64,/)
  assert.match(csv[188], /,1,1$/)
  const html = gapReport(checks, data)
  assert.match(html, /2\.70%.*1\.28%.*1\.26%/)
  assert.match(html, /253 \/ 253/)
  assert.doesNotMatch(html, /NaN|undefined/)
})
