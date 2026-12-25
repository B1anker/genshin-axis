import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { axisExecutable } from '../lib/node/axis.ts'
import { traceVideo } from '../scripts/validate-video.ts'
import { critExpectation, windows, clipWindows, units, freezeLabels, reactions } from '../scripts/validate-cross.ts'
import cross from '../public/recording-cross.json' with { type: 'json' }
import data from '../public/recording.json' with { type: 'json' }
import { textOf } from './helpers/render.ts'
import { CrossReport } from '../ui/src/components/recording/RecordingReports.tsx'
import { damageBudget } from '../shared/validation/recording-metrics.ts'
import { cohortCsv } from '../shared/validation/recording.ts'

test('Axis resets elemental application exactly at the 150th frame on independent characters', () => {
  const binary = axisExecutable()
  // Lisa has fully returned to idle. Both shots now use N1's 26f hitmark.
  for (const [id, offset] of Object.entries({ lisa: 1, charlotte: -11, barbara: -4, yanfei: -3 })) {
    for (const interval of [148, 149, 150]) {
      const config = `options iteration=1 duration=8 workers=1;
target lvl=100 resist=0.1;
${id} char lvl=90/90 cons=0 talent=1,9,10;
${id} add weapon="thrillingtalesofdragonslayers" refine=5 lvl=90/90;
active ${id}; ${id} attack;wait(${interval + offset} - f()); ${id} attack;wait(200);`
      const { logs } = traceVideo({ config, seed: 42, duration: 1 }, binary)
      const frames = logs.filter((l) => l.event === 'damage').map((l) => l.frame)
      assert.equal(frames[1] - frames[0], interval, id)
      const app = logs.filter((l) => l.msg === 'application').map((l) => l.frame)
      assert.deepEqual(app, interval < 150 ? frames.slice(0, 1) : frames, id + ' ' + interval + ' ' + binary)
    }
  }
})

test('raw HUD labels separate the refresh clock, duration and duplicated reaction lines', () => {
  assert.equal(units.length, 493)
  assert.equal(units.filter((r) => r.applied).length, 230)
  const honor = readFileSync(new URL('../scripts/validation/ice-honor.tsv', import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
  assert.equal(honor.length, 37)
  for (const line of honor) {
    const [ordinal, t, applied] = line.split('\t').map(Number)
    assert.deepEqual([units[ordinal - 1].t, units[ordinal - 1].applied], [t, applied])
  }
  assert.equal(reactions.length, 91)
  assert.equal(cross.longestGap, 2.43)
  assert.equal(cross.personal.longestGap, 6.81)
  assert.deepEqual(cross.personal.freeze, freezeLabels())
  assert.equal(freezeLabels().filter((r) => r.ice.length && r.lines === 2).length, 12)
  assert.equal(freezeLabels().filter((r) => !r.ice.length && r.lines === 1).length, 5)
  const mismatches = (xs) => xs.filter((h) => h.observed !== h.predicted)
  assert.equal(windows(3983).length, 28)
  assert.equal(mismatches(windows(3983)).length, 0)
  assert.deepEqual(
    mismatches(clipWindows(3910)).map((r) => [r.frame, r.observed, r.predicted]),
    [[1920, 4, 5]],
  )
  assert.deepEqual(
    cross.clocks.map((r) => [r.ms, r.matched, r.personal]),
    [
      [3910, 13, 12],
      [3983, 28, 6],
      [4000, 17, 6],
    ],
  )
})

test('P1 handoff bracket, application timing and other-team controls are independent', () => {
  const { stages: s, current, old } = cross
  assert.deepEqual(
    [s.previous, s.contact, s.icd, s.current].map((r) => r.applications),
    [434, 434, 436, 491],
  )
  assert.ok(s.current.hits.every((h) => h.frame == null || h.observed === h.applied))
  assert.equal(s.current.paired, 491)
  for (const d of [s.handoff7, s.handoff26]) assert.equal(d.applications, 491)
  for (const d of [s.handoff6, s.handoff27]) assert.ok(d.applications < d.paired)
  assert.deepEqual([old.normalMatches, current.normalMatches], [33, 41])
  assert.deepEqual(
    current.checked.filter((h) => h.sim !== null && h.sim !== h.applied).map((h) => h.t),
    [53.4],
  )
  assert.deepEqual(old.clips, current.clips)
  assert.deepEqual(
    current.clips.map((r) => r.paired),
    [28, 26],
  )
  assert.ok(s.current.n4Error < s.previous.n4Error && current.n4Error < old.n4Error)
  assert.equal(s.current.dps, s.sevenSeconds.dps)
  assert.deepEqual(current.pulses, s.sevenSeconds.others.pulses)
  assert.equal(cross.shorterThan105, 5)
  assert.ok(s.shortGate.extraAnchors > s.current.extraAnchors)
  assert.ok(s.shortGate.others.extraAnchors > current.extraAnchors)
})

test('crit expectation preserves hits, removes each actual roll and clamps the rate', () => {
  const hit = {
    id: 'anastasya',
    ability: 'Normal 1 (Stellar-Conduct)',
    damage: 100,
    calc: { cr: 0.5, cd: 2 },
    crit: false,
  }
  assert.equal(critExpectation([hit, { ...hit, crit: true, damage: 300 }]).normal, 400)
  assert.equal(critExpectation([{ ...hit, calc: { cr: 1.2, cd: 2 } }]).normal, 300)
  assert.throws(() => critExpectation([{ ...hit, calc: {} }]))
  for (const [version, published] of [
    [cross.old, data.legacy],
    [cross.current, data],
  ] as [any, any][]) {
    const { mean, min, max, byGroup, seeds } = version.expectation
    assert.equal(seeds.length, 160)
    assert.ok(seeds.every((v: number, i: number) => Math.abs(v - published.samples[i].dps) < 0.0001))
    assert.equal(min, max)
    assert.ok(Math.abs(Object.values<number>(byGroup).reduce((s, v) => s + v, 0) - mean) < 0.0001)
  }
  assert.equal(Math.round(cross.current.expectation.mean - cross.old.expectation.mean), 2527)
})

test('current fixed inputs and the archived 38 runs stay distinct and reconcile to the same HUD', () => {
  assert.equal(data.completeCount, 160)
  assert.equal(data.legacy.critical.count, 38)
  assert.equal(data.critical.count, 52)
  assert.equal(cohortCsv(data).split('\r\n').length, 53)
  assert.deepEqual(
    data.actions.map((a) => a.wait),
    data.legacy.actions.map((a) => a.wait),
  )
  assert.deepEqual(
    data.rows.filter((r) => r.status === 'missing').map((r) => r.t),
    [29.16, 73.29, 73.29],
  )
  assert.deepEqual(
    data.rows.filter((r) => r.status === 'extra').map((r) => r.frame),
    [1483, 2939],
  )
  const budget = damageBudget(data)
  assert.deepEqual(
    budget.map((r) => Math.round(r.delta)),
    [-36947, 41521, -11497, -10317, 1529],
  )
  assert.ok(Math.abs(budget.reduce((s, r) => s + r.delta, 0) - (data.mean - data.reported)) < 1e-6)
  const html = textOf(CrossReport, { data, cross })
  assert.match(html, /491 \/ 491/)
  assert.match(html, /249 \/ 250/)
  assert.doesNotMatch(html, /NaN|undefined/)
})
