import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import data from '../examples/validation/energy.json' with { type: 'json' }
import video from '../examples/validation/results.json' with { type: 'json' }
import { cases, originalConfig } from '../scripts/validation/ice.ts'
import { cycles, skills } from '../scripts/validation/ice-evidence.ts'
import { observedFavonius } from '../scripts/validation/observed-favonius.ts'
import { critMarks } from '../scripts/validation/observed-crits.ts'
import { historicalObserver } from './historical-observer.ts'
import { traceVideo } from '../scripts/validate-video.ts'
import { energyLedger } from '../scripts/validation/energy-ledger.ts'
import { energyMarkdown } from '../scripts/validation/energy-report.ts'

const runs = Object.fromEntries(data.runs.map((r) => [r.id, r]))
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' / ' + b)
// Architecture-specific float noise differs in the last digits, so numbers are
// compared with a tight relative tolerance while structure and other types stay exact.
function nearEqual(actual, expected, path = '') {
  if (typeof actual === 'number' && typeof expected === 'number') {
    assert.ok(
      Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(actual), Math.abs(expected)),
      path + ': ' + actual + ' / ' + expected,
    )
  } else if (Array.isArray(actual) || Array.isArray(expected)) {
    assert.ok(Array.isArray(actual) && Array.isArray(expected), path + ' type')
    assert.equal(actual.length, expected.length, path + ' length')
    actual.forEach((v, i) => nearEqual(v, expected[i], path + '[' + i + ']'))
  } else if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
    assert.deepEqual(Object.keys(actual), Object.keys(expected), path + ' keys')
    for (const k of Object.keys(actual)) nearEqual(actual[k], expected[k], path + '.' + k)
  } else {
    assert.equal(actual, expected, path)
  }
}
const countQ = (r) => r.windows.filter((w) => w.cast).length
const fav = (r) => r.ledger.events.filter((e) => e.favonius)
const before = (r, until) => r.attempts.filter((a) => a.frame < until).map((a) => [a.id, a.frame, a.ability, a.crit])

test('real footage and simulated receipts retain different clocks and provenance', () => {
  assert.equal(energyMarkdown(data), readFileSync(new URL('../examples/validation/energy.md', import.meta.url), 'utf8'))
  assert.deepEqual(data.cycles, cycles)
  assert.deepEqual(data.skills, skills)
  assert.deepEqual(data.favonius, observedFavonius)
  assert.equal(data.favonius.filter((f) => f.proc).length, 11)
  assert.equal(data.favonius.filter((f) => f.proc == null).length, 1)
  for (const c of data.cycles) {
    const batch = data.skills.filter((s) => s.cycle === c.cycle)
    assert.equal(new Set(batch.map((s) => s.id)).size, 4)
    assert.ok(batch.every((s) => s.clock >= c.from && s.clock < c.to))
    assert.ok(c.skillFrame < c.flashFrame && c.flashFrame < c.readyFrame && c.readyFrame < c.burstFrame)
  }
  for (const r of data.runs) {
    assert.deepEqual(r.ledger.warnings, [])
    assert.equal(r.ledger.decisions.filter((d) => d.id === 'anastasya' && d.cast).length, countQ(r))
    assert.ok(r.ledger.decisions.filter((d) => d.cast).every((d) => d.ready && d.value >= d.need && !d.cdFrames))
    for (const e of fav(r)) {
      assert.equal(e.count, 3)
      assert.ok(
        r.attempts.some((h) => h.id === e.sourceId && h.active === h.id && h.frame === e.produced && h.crit && !h.icd),
      )
    }
  }
})

test('unconditioned recordings reproduce identically in the historical observer', () => {
  assert.equal(data.originalConfig, originalConfig)
  assert.equal(data.config, cases[0].config)
  for (const [key, config] of [
    ['current', originalConfig],
    ['revised', data.config],
    ['travel', data.travelConfig],
  ]) {
    const trace = traceVideo({ ...cases[0], config }, historicalObserver())
    const ledger = energyLedger(trace, config, { seconds: data.duration })
    nearEqual(JSON.parse(JSON.stringify(ledger)), runs[key].ledger)
    assert.equal(runs[key].configSha256, createHash('sha256').update(config).digest('hex'))
  }
  const v = video.cases.find((c) => c.id === 'ice').video
  close(data.experiments.revised.meanDps, v.meanDps)
  close(runs.revised.dps, v.trace.dps)
  assert.equal(data.experiments.revised.counts[6], v.characters.anastasya.bursts.find((b) => b.n === 6).count)
}, 120000)

test('isolating exactly one R5 proc fixes the fifth Q without a second lucky roll', () => {
  const { baseline, current, paired, danica } = runs
  const fifth = baseline.windows[4]
  close(fifth.value, 45.05646)
  assert.deepEqual([fifth.cast, fifth.checks, fifth.first, fifth.frame, fifth.cd], [false, 13, 5656, 5680, 0])
  const batch = (r) => r.ledger.events.find((e) => e.key === 'electro-res' && e.produced === 4455)
  assert.equal(batch(baseline).frame, 4455)
  assert.equal(batch(baseline).recipients[0].delta, 0)
  assert.equal(batch(current).frame, 4489)
  close(current.windows[4].value - fifth.value, 1.3821)
  assert.equal(current.windows[4].cast, false)
  for (const [r, frame, amount] of [
    [paired, 5103, 4.97556],
    [danica, 5528, 8.2926],
  ] as [any, number, number][]) {
    assert.equal(r.configSha256, baseline.configSha256)
    const old = before(baseline, fifth.first)
    const hits = before(r, fifth.first)
    assert.equal(hits.length, old.length)
    assert.deepEqual(
      hits.filter((h, i) => h[3] !== old[i][3]),
      [[r.condition.id, r.condition.frame, r.condition.ability, true]],
    )
    const added = fav(r).filter((e) => e.frame > 4488 && e.frame < fifth.first)
    assert.equal(added.length, 1)
    assert.equal(added[0].frame, frame)
    close(added[0].recipients[0].delta, amount)
    assert.equal(r.windows[4].frame, 5656)
    assert.equal(countQ(r), 6)
  }
})

test('conditioned footage is separate from natural trials, including unmatched cues', () => {
  assert.equal(countQ(runs.revised), 5)
  close(runs.revised.windows[5].deficit, 0.52082)
  assert.equal(countQ(runs.entry), 6)
  assert.equal(runs.film.condition.length, critMarks.length)
  for (const [i, mark] of critMarks.entries()) {
    const { index: _index, frame, matched, ...rest } = runs.film.condition[i]
    assert.deepEqual(rest, mark)
    assert.ok(matched)
    assert.ok(
      runs.film.attempts.some(
        (h) =>
          h.id === mark.id &&
          h.active === h.id &&
          h.frame === frame &&
          h.ability === mark.ability &&
          h.crit === mark.crit,
      ),
    )
  }
  assert.equal(fav(runs.film).length, 11)
  assert.equal(countQ(runs.film), 6)
  assert.equal(runs.film.configSha256, runs.revised.configSha256)
  assert.equal(runs.travelFilm.condition.filter((m) => !m.matched).length, 2)
  for (const e of Object.values(data.experiments)) {
    assert.equal(
      Object.values(e.counts).reduce((sum, x) => sum + x, 0),
      160,
    )
    assert.ok(e.counts[6] > 0 && e.counts[6] < 160)
  }
})
