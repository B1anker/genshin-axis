import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { exitStatus } from '../scripts/validate-field.ts'
import {
  align,
  bounds,
  decisions,
  parseContacts,
  recordings,
  score,
  sweep,
  type Contact,
} from '../scripts/validation/danica-triggers.ts'
import { clockCheck, polling, stressClock } from '../scripts/validation/danica-clock.ts'
import { regressionErrors } from '../scripts/validation/field.ts'

const cases = recordings()
const observed = (hit: number, response: number | null): Contact => ({
  hit,
  response,
  actor: 'lisa',
  attack: 'N1',
  unit: null,
})
const actual = (frame: number) => ({ frame, trigger: frame - 7, previousExpiry: null })

test('centisecond contact alignment includes the boundary and penalizes duplicates and extra releases', () => {
  const r = align([observed(88, 100), observed(288, 300), observed(488, 500)], [54, 174, 181, 307].map(actual))
  assert.deepEqual(
    r.matches.map((m) => m.errorFrames),
    [-6, 1, null],
  )
  assert.deepEqual(
    r.extras.map((e) => e.frame),
    [174, 307],
  )
  assert.deepEqual(
    r.incidents.map((i) => i.kind),
    ['extra', 'miss', 'extra'],
  )
})

test('reject malformed, unordered and ambiguous observations before scoring', () => {
  const parse = (s: string) => parseContacts('clip,hit_s,actor,attack,hud_unit,coord_s\n' + s)
  for (const body of [
    'x,0.91,i,N,1,1.00\nx,0.92,i,N,0,',
    'x,,i,N,1,1.00',
    'x,1.00,i,N,1,1.84',
    'x,0.90,i,N,1,1.00\nx,0.80,i,N,1,',
    'x,0.90,i,N,1,',
  ])
    assert.throws(() => parse(body))
  assert.equal(parse('x,0.90,i,N,,1.00').get('x')[0].unit, null)
})

test('new matches never cancel displaced hits, changed input, lost controls or shifted extras', () => {
  const base = { x: { input: 'a', metrics: { a: 2, b: 7 }, extras: [500] } }
  const compare = (x) => regressionErrors(base, { x })
  assert.deepEqual(compare({ ...base.x, metrics: { a: 1, b: 6 }, extras: [] }), [])
  assert.equal(compare({ ...base.x, metrics: { a: 7, b: 2 } }).length, 1)
  assert.equal(compare({ ...base.x, metrics: { a: 2, b: NaN } }).length, 1)
  assert.equal(compare({ ...base.x, metrics: { a: 2 } }).length, 1)
  assert.equal(compare({ ...base.x, input: 'b' }).length, 1)
  assert.equal(compare({ ...base.x, extras: [507] }).length, 1)
  assert.equal(regressionErrors(base, {}).length, 1)
  assert.equal(exitStatus({ regressions: [], unresolved: true }, false), 0)
  assert.equal(exitStatus({ regressions: [], unresolved: true }, true), 2)
  assert.equal(exitStatus({ regressions: ['a'], unresolved: false }, false), 1)
})

test('candidate replay at A isolates local conflicts from the missed C6 response', () => {
  const rows = cases.find((c) => c.id === 'A').rows
  const ds = decisions(rows)
  assert.equal(ds.find((d) => d.status !== 'ok').hit, 1161)
  assert.deepEqual(
    ds.filter((d) => d.hit >= 1161 && d.hit <= 1455 && d.status !== 'ok').map((d) => [d.hit, d.status]),
    [
      [1161, 'local'],
      [1290, 'history'],
      [1344, 'history'],
      [1455, 'local'],
    ],
  )
  const alternative = rows.map((r) => (r.hit === 1161 ? { ...r, response: 1178 } : r))
  const changed = decisions(alternative)
  assert.deepEqual(
    changed.map((d) => d.predicted),
    ds.map((d) => d.predicted),
  )
  assert.equal(changed.find((d) => d.hit === 1161).conditioned, ds.find((d) => d.hit === 1161).conditioned)
  const c = cases.find((c) => c.id === 'C').rows
  assert.deepEqual(
    [rows, c].map((group) => group.slice(5, 11).map((r) => r.unit)),
    [
      [1, 0, 1, 0, 0, 0],
      [1, 0, 1, 0, 0, 0],
    ],
  )
  assert.equal(c.find((r) => r.hit === 927).response, 942)
})

test('fixed thresholds use only analysis clips and the seven clips contain 99 independent responses', () => {
  const rows = cases.flatMap((c) => c.rows)
  assert.equal(rows.length, 401)
  assert.equal(rows.filter((r) => r.response !== null).length, 99)
  assert.equal(rows.filter((r) => r.actor === 'lisa' && r.response !== null && r.unit === 0).length, 8)
  assert.deepEqual(score(cases, 105), { anchor: 'hit', frames: 105, missed: 30, extra: 27, errors: 57, local: 21 })
  const { lowerExclusiveMs, upperInclusiveMs } = bounds(cases, 'hit')
  assert.deepEqual([lowerExclusiveMs, upperInclusiveMs], [1830, 1560])
  assert.ok(bounds(cases, 'response').lowerExclusiveMs > bounds(cases, 'response').upperInclusiveMs)
  const hidden = cases.map((c) => (c.split === 'fit' ? c : { ...c, rows: [] }))
  assert.deepEqual(
    sweep(cases).map((x) => x.best),
    sweep(hidden).map((x) => x.best),
  )
})

test('polling scores a decision before reading its label and stops on impossible history', () => {
  const hits = [observed(100, 110), observed(260, null), observed(500, 510)]
  const other = hits.map((r, i) => (i === 1 ? { ...r, response: 270 } : r))
  assert.equal(polling(hits, 4000).predictions[1].p, polling(other, 4000).predictions[1].p)
  const bad = polling([hits[0], observed(180, 190), hits[2]], 4000)
  assert.equal(bad.firstImpossible, 180)
  assert.equal(bad.predictions[2].p, null)
  assert.equal(bad.phases, 0)
})

test('a post hoc feasible phase fails on unseen decisions and independent segments', () => {
  const r = clockCheck(cases)
  assert.equal(r.period, 3988)
  assert.ok(r.evaluations.every((c) => c.phases > 0))
  assert.equal(
    r.evaluations.filter((c) => c.split === 'check').reduce((n, c) => n + c.errors, 0),
    8,
  )
  const other = stressClock(r.period)
  assert.deepEqual(other.sandrone, { rounds: 7, variants: 8, feasible: 2, withTapAndThirdRound: 0 })
  assert.ok(other.p1.every((w) => w.common === 0 && w.relative === 0))
  assert.ok(other.p1[1].groups.every((g) => g.phases > 0))
})
