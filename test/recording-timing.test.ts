import { test } from 'bun:test'
import assert from 'node:assert/strict'
import data from '../public/recording.json' with { type: 'json' }
import timing from '../public/recording-timing.json' with { type: 'json' }
import { timingCsv, timingHitCsv } from '../shared/validation/recording.ts'
import { measure, measuredProfile, replayInputs } from '../scripts/validate-timing.ts'
import { configs, runSample, withPreviousObserver } from '../scripts/validate-recording.ts'

const { controls, fixed, motion, early } = timing
const at = (trial, t) => trial.read.find((h) => h.t === t)

test('frame measurements keep field updates separate from real cooldowns', () => {
  const measured = measure()
  assert.deepEqual(measured, timing.timing)
  assert.deepEqual(measured.cooldownPairs, [480, 480, 480, 480])
  assert.deepEqual(measured.c6, [78, 78, 78])
  assert.deepEqual(measured.horn, [228, 226, 228])
  assert.deepEqual(measured.dance, [109, 125])
  assert.equal(measured.period, 3910)
  assert.deepEqual(
    measured.holdout.map((r) => [r.observed, r.predicted]),
    [
      [513, 513],
      [1685, 1686],
    ],
  )
  assert.deepEqual(controls.original.pulses[2], [639, 6])
  assert.deepEqual(controls.clock.pulses[2], [628, 6])
  assert.equal(at(controls.original, 10.68).layers, 4)
  assert.equal(at(controls.clock, 10.68).layers, 6)
  assert.equal(at(controls.clock, 10.68).frame, at(controls.original, 10.68).frame)
  assert.equal(at(motion, 10.68).frame, 637)
  assert.equal(at(motion, 10.68).coefficient, 1.7)
})

test('cancel is explicit and does not move any other input, change gear or shorten the tail', () => {
  assert.equal(replayInputs.original, configs.team)
  assert.equal(replayInputs.clock, configs.calibrated)
  const extra = 'wait(2486 - f()); anastasya attack[cut=0];\n'
  assert.equal(replayInputs.cancel.replace(extra, ''), configs.team)
  assert.equal(replayInputs.both.replace(extra, ''), configs.calibrated)
  assert.deepEqual(
    fixed.actions,
    data.actions.map((r) => r.wait),
  )
  assert.deepEqual(
    motion.actions.filter((f) => f !== 2486),
    fixed.actions,
  )
  for (const trial of [fixed, motion, controls.original, controls.cancel, early]) {
    assert.equal(trial.tailEnd - trial.unseal[0], 480)
  }
  assert.equal(fixed.cancelStart, null)
  assert.equal(fixed.tailEnd, 3115)
  assert.equal(motion.cancelStart, 2487)
  assert.deepEqual(motion.meter.at(-1), [motion.cancelStart + 32, 30, 0])
  assert.equal(motion.tailEnd, 2999)
  assert.equal(motion.c2End, 3005)
  assert.deepEqual(motion.weapon.slice(0, 2), [
    [2672, 2972],
    [2995, 3295],
  ])
  assert.equal(motion.aura.find((a) => a.frame === 2847).to, null)
  assert.equal(motion.aura.find((a) => a.frame === 2848).from, null)
  assert.ok(motion.aura.find((a) => a.frame === 2995).to[0].startsWith('frozen'))
  assert.deepEqual(
    [10.68, 49.92, 50.19, 50.67, 51.12, 51.39, 51.51].map((t) => {
      const h = at(motion, t)
      return Math.round(h.critical) - h.observed
    }),
    [46, 2975, 3, 2, -1, -1, 2],
  )
  assert.equal(at(fixed, 50.19).em, 156)
  assert.equal(at(motion, 50.19).em, 0)
  assert.equal(at(motion, 50.19).layers, 4)
  assert.equal(early.tailEnd, 2995)
  assert.equal(early.unseal[1], motion.unseal[1] - 4)
})

test('measured observer reproduces both stored traces without modifying the base simulator', () => {
  withPreviousObserver(
    (bin) => {
      for (const [script, trial] of [
        [replayInputs.clock, fixed],
        [replayInputs.both, motion],
      ]) {
        const { events, dps } = runSample(1, bin, script)
        assert.equal(+dps.toFixed(4), trial.samples[0].dps)
        assert.deepEqual(events.unseal, trial.unseal)
        assert.deepEqual(events.pulses, trial.pulses)
      }
    },
    {},
    measuredProfile(measure()),
  )
}, 120000)

test('exports retain all seeds including failed bursts and separate crit alternatives', () => {
  for (const trial of [fixed, motion]) {
    assert.deepEqual(
      trial.samples.map((s) => s.seed),
      data.samples.map((s) => s.seed),
    )
    assert.equal(trial.samples.length, 160)
    assert.equal(trial.expectedSeed1, trial.samples[0].expected)
    assert.ok(Math.abs(trial.samples.reduce((s, r) => s + r.expected, 0) / 160 - trial.expectedMean) < 0.0001)
    assert.equal(trial.completeCount, 159)
    assert.equal(trial.count, 245)
    assert.equal(trial.blocked[0].seed, 113)
    const { value, need } = trial.blocked[0].attempts[0]
    assert.ok(value < need)
    assert.ok(Math.abs(trial.samples.reduce((s, r) => s + r.dps, 0) / 160 - trial.mean) < 0.0001)
  }
  const csv = timingCsv(data, timing).split('\r\n')
  assert.equal(csv.length, 161)
  assert.ok(csv[113].includes(',' + motion.samples[112].dps + ',2,'))
  const hits = timingHitCsv(timing).split('\r\n')
  assert.equal(hits.length, motion.read.length + 1)
  assert.ok(hits[1].startsWith('10.68,518,23,3088395,'))
  assert.ok(hits[1].includes(',' + motion.read[0].normal + ',' + motion.read[0].critical + ','))
})
