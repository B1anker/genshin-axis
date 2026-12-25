import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { assertBaseline, baselineRows, history, scenarios, validateArchive } from '../scripts/impact/scenarios.ts'
import { seed, measureConfig } from '../scripts/impact/run.ts'
import { axisExecutable } from '../lib/node/axis.ts'
import { offline, replayTrace } from '../scripts/validation/probe.ts'

test('frozen comparisons cover all ordered seeds, builds and fixed inputs', () => {
  validateArchive(seed, 160)
  assert.throws(() => validateArchive(seed + 1, 160), /历史场景/)
  assert.throws(() => validateArchive(seed, 159), /历史场景/)
  const rows = scenarios.flatMap((s) => Object.values(s.results))
  assert.equal(rows.length, 64)
  assert.equal(rows.flat().length, 10240)
  assert.equal(Object.keys(history.executables).length, 10)
  for (const s of scenarios) {
    assert.equal(s.results.before.length, 160)
    assert.equal(s.results.after.length, 160)
    assert.equal(baselineRows(s.key).length, 160)
  }
})

test('Axis comparison preserves the frozen team, duration and seed in live replay', async () => {
  const { config, duration } = scenarios.find((s) => s.key === 'danica-long')
  assert.throws(() => measureConfig('after', config, 1), /unknown audit profile/)
  const [row] = await measureConfig('axis', config, 1)
  const trace = replayTrace(axisExecutable(), config, seed)
  assert.equal(row.seed, seed)
  assert.equal(row.frames, duration * 60)
  assert.ok(Math.abs(trace.dps - row.dps) < 1e-5)
  // The archive kept Odette's previous dance active during Adagio's windup.
  const archived = replayTrace(offline({ oldDanceReset: true }), config, seed)
  assert.equal(archived.dps, baselineRows('danica-long')[0].dps)
  assert.equal(row.dps, 79842.74283953873)
}, 120000)

test('strict impact comparison catches cancelling errors, truncated runs and reordered seeds', () => {
  const key = 'danica-long'
  const rows = baselineRows(key)
  assertBaseline(key, rows)
  assert.throws(() => assertBaseline(key, rows.slice(1)), /场次数/)
  assert.throws(() => assertBaseline(key, rows.toReversed()), /730001/)
  rows[0].dps++
  rows[1].dps--
  assert.throws(() => assertBaseline(key, rows), /730001/)
})
