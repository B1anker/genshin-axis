import { test } from 'bun:test'
import assert from 'node:assert/strict'
import audit from '../examples/validation/audit.json' with { type: 'json' }
import { recorded } from '../scripts/validation/recorded.ts'
import { observations } from '../scripts/validation/observations.ts'
import { cases } from '../scripts/validation/ice.ts'
import { cases as danica } from '../scripts/validation/danica.ts'
import { controls } from '../scripts/validate-hits.ts'
import { align, replay, ids } from '../scripts/validation/hit-replay.ts'
import { fixtureBuilds, observeVideo, traceVideo } from '../scripts/validate-video.ts'
import { axisExecutable } from '../lib/node/axis.ts'
import { parseSample } from '../lib/sample.ts'

const sum = (xs, get) => xs.reduce((v, x) => v + get(x), 0)
const near = (x, y, e = 1e-5) => assert.ok(Math.abs(x - y) < e, x + ' vs ' + y)
test('P1 observations reconcile each final counter without discarding repeated rows', () => {
  assert.equal(observations.length, 493)
  assert.equal(
    sum(observations, (r) => r.damage),
    17164657,
  )
  assert.deepEqual(
    ['mark', 'tier', 'unknown'].map((s) => observations.filter((r) => r.source === s).length),
    [32, 460, 1],
  )
  assert.equal(audit.total - audit.observedTotal, 230)
  for (const [i, id] of ids.entries()) {
    const hits = observations.filter((r) => r.id === id)
    assert.equal(hits.length, [142, 93, 135, 123][i])
    assert.equal(audit.byId[id].actual - sum(hits, (h) => h.damage), [77, 45, 64, 44][i])
  }
  assert.deepEqual(
    observations.filter((r) => r.damage === 122769 && r.t > 99 && r.t < 101).map((r) => r.t),
    [99.9, 100.5],
  )
  assert.ok(observations.filter((r) => r.id === 'danica' && [1053, 1116, 1114].includes(r.damage)).every((r) => r.crit))
  assert.deepEqual(
    audit.bursts.map((q) => q.t),
    [16.5, 37.44, 57.27, 76.62, 96.36, 115.08],
  )
})

test('matching is one-to-one, ordered, and blind to damage and crit', () => {
  const make = (t) => ({ t, id: 'anastasya', ability: 'Normal 3', damage: 99, crit: true })
  const hits = [59, 72, 130].map((frame, i) => ({
    frame,
    ability: 'Normal 3',
    index: 0,
    damage: i === 1 ? 99 : 1,
    crit: false,
  }))
  const a = align([make(1), make(2.2)], hits)
  assert.deepEqual(
    a.pairs.map((h) => h.frame),
    [59, 130],
  )
  assert.equal(a.extras[0], hits[1])
  assert.deepEqual(align([make(1), make(1.1), make(2.2)], [hits[0]]).pairs, [hits[0], null, null])
  assert.equal(align([make(1)], [{ ...hits[0], index: 1 }]).pairs[0], null)
  assert.equal(align([make(4)], hits).pairs[0], null)
})

test('published totals separate signed and absolute errors and keep unresolved damage', () => {
  const common = audit.rows.filter((r) => r.common)
  assert.equal(common.length, audit.comparedCount)
  assert.equal(common.length, 490)
  assert.equal(audit.matchedCount, 491)
  for (const r of common) assert.equal(r.crit, r.simCrit)
  assert.equal(
    sum(common, (r) => r.damage),
    audit.matchedTotal,
  )
  for (const key of ['before', 'compared']) {
    const base = sum(common, (r) => r.damage)
    near(
      sum(common, (r) => r[key]),
      audit[key + 'Total'],
    )
    near(
      (100 * sum(common, (r) => Math.abs(r[key] - r.damage))) / base,
      key === 'before' ? audit.beforeWape : audit.wape,
    )
  }
  assert.ok(audit.wape < audit.beforeWape)
  assert.ok(audit.wape < 2.01)
  assert.deepEqual(
    audit.rows.filter((r) => r.status === 'missing').map((r) => [r.t, r.id, r.ability, r.damage]),
    [
      [99.9, 'anastasya', 'Unknown', 122769],
      [119.76, 'danica', 'Skill (Coordinated)', 1159],
    ],
  )
  assert.equal(audit.extraCount, 3)
  assert.equal(audit.rows.filter((r) => r.status === 'extra').length, audit.extraCount)
  near(
    sum(audit.rows, (r) => r.compared ?? 0),
    audit.stages.at(-1).total,
  )
  const shots = audit.rows.filter(
    (r) => r.id === 'alyosha' && ['Burst', 'Tugarin'].includes(r.ability) && r.status !== 'extra',
  )
  assert.equal(shots.length, 113)
  assert.equal(shots.filter((r) => r.common).length, 113)
  assert.ok(shots.every((r) => r.common && Math.abs(r.damage - r.compared) < 3))
  assert.ok(audit.bursts.every((q) => Math.abs((q.adjacent ?? q).verified / q.damage - 1) < 0.0001))
  assert.ok(audit.bursts[2].verified / audit.bursts[2].damage > 1.049)
  assert.equal(audit.fieldReadings.length, 29)
  assert.equal(audit.fieldReadings.filter((r) => r.transition).length, 27)
  assert.equal(audit.fieldReadings.filter((r) => r.observed === r.simulated).length, 20)
})

test('production checks held-out contacts and the last energy gate with the measured Plume timing', () => {
  const live = controls()
  for (const [i, result] of live.clips.entries()) {
    const expected = audit.production.clips[i]
    const frames = expected.frames.slice()
    if (result.id === 'danica') {
      // The archived run granted the reaction bonus before the third hit.
      // Keep both observations. The corrected result is further from the film.
      const trace = traceVideo({ seed: 730003, ...danica[0] }, axisExecutable())
      const first = parseSample(trace).hits.find(
        (h) => h.frame === 397 && h.ability === 'Skill (DoT) (Stellar-Conduct)',
      )
      near(first.calc.react_bonus, 0.5)
      near(first.damage, 3416.5905158740193)
      near(expected.dps, 320056.61877265066)
      near(expected.wape, 0.042908912417406526)
      // Tap at F249, first crown at +142, second at +119. The two
      // observed contacts at video frames 145/148 are the second pair.
      frames[6] = 249 + 142 + 119
      frames[7] = frames[6] + 6
      // No more additional crown hits after Triumph until the next Q.
      const crown = trace.logs.filter(
        (e) =>
          e.event === 'calc' &&
          (e.msg.startsWith('Burst (DoT)') || e.msg.startsWith('Triumph') || e.msg === 'To the New World'),
      )
      assert.deepEqual(
        crown.filter((e) => e.frame >= 2479 && e.frame <= 2743).map((e) => e.frame),
        [2479, 2566, 2705, 2743],
      )
      near(result.dps, 337027.0365113338)
      near(result.wape, 0.8568249981118393)
    } else if (result.id === 'swirl') {
      // Replacing the dance and moving Wind Pinions to their impact frames
      // both change the particle arrivals before Vesna's first burst.
      frames[8] = 320 + 3
      frames[19] = 2199
      frames[21] = 3795
      frames[25] = 6813
      near(expected.dps, 178280.48631787166)
      near(result.dps, 177824.42698047834)
      near(result.wape, 1.0577006089915573)
      assert.ok(result.wape < expected.wape)
    } else {
      // Moving the first Plume changes the rolls on this frozen seed.
      // Keep the failed sixth burst visible and verify the last energy check.
      const last = observeVideo(cases[0], axisExecutable()).hits.at(-1)
      assert.equal(last.status, 'missing')
      assert.equal(last.failedChecks.at(-1).need, 50)
      near(last.failedChecks.at(-1).value, 47.43856)
      frames[frames.length - 1] = null
      assert.equal(result.matched, 33)
      // Earlier anchor contacts move two field boundaries. This seed's
      // 56.79s and 76.62s bursts are further from the P1 observations.
      near(result.dps, 136292.25245501308)
      near(result.wape, 3.455552351824561)
    }
    assert.deepEqual(result.frames, frames)
    assert.equal(result.actions, expected.actions - (result.id === 'ice' ? 3 : 0))
  }
  // P1 has no Wing at frame 5193 between the two Adagio summons.
  near(live.recorded.dps, 143739.60430506567)
  assert.equal(live.recorded.count, audit.production.recorded.count - 2)
  assert.equal(live.clips[1].matched, 28)
  assert.equal(live.clips[2].matched, 26)
  assert.ok(live.clips[2].wape < 1.71)
}, 30000)

test('fixed replay keeps gear, CDs, energy, and all matched crits and regenerates published damage', () => {
  assert.deepEqual(fixtureBuilds(recorded.config), fixtureBuilds(cases[0].config))
  assert.equal(recorded.config.split('wait(')[0], cases[0].config.split('wait(')[0])
  assert.equal(recorded.config, audit.rotation.config)
  assert.ok(Object.values(audit.rotation.initial).every((p) => !p.energy))
  const run = replay({}, recorded, { oldDanceReset: true, oldAnchorContact: true, oldHonorHits: true })
  near(run.dps, audit.stages.at(-1).dps)
  near(run.raw.dps, audit.stages[0].dps)
  // The delayed fourth normal changes the order of RNG draws. Check
  // the energy gates independently of the conditioned replay.
  const natural = run.raw.trace.decisions.filter((d) => d.cast && d.index === 0)
  assert.deepEqual(
    natural.map((d) => d.frame),
    [874, 2130, 3320, 4484, 5666, 6797],
  )
  assert.ok(natural.every((d) => d.ready && d.value >= d.need && d.need === 50 && d.until <= d.frame))
  const oldField = audit.rows.find((r) => r.id === 'alyosha' && r.t === 64.86)
  assert.equal(oldField.frame, 3892)
  assert.equal(Math.round(oldField.compared), 4716)
  assert.deepEqual(
    audit.bursts.map((q) => Math.round(q.compared)),
    [572035, 572035, 604771, 651698, 620686, 651698],
  )
  const shots = audit.rows.filter((r) => r.status !== 'extra')
  assert.equal(shots.length, observations.length)
  for (const [i, h] of run.pairs.entries()) {
    const r = shots[i]
    assert.equal(h?.frame, r.frame)
    if (!h) continue
    near(h.damage, r.compared)
    assert.equal(h.crit, r.crit)
  }
  const casts = run.trace.decisions.filter((d) => d.cast)
  assert.equal(casts.length, 18)
  assert.ok(casts.every((d) => d.ready && d.value >= d.need && d.until <= d.frame))
  for (const index of [0, 1, 3]) {
    const times = casts.filter((d) => d.index === index).map((d) => d.frame)
    assert.equal(times.length, 6)
    assert.ok(times.every((t, i) => !i || t - times[i - 1] >= 18 * 60))
  }
}, 120000)

test('unconditioned paired strikes share a roll per target only and use no clip opening buff', () => {
  const target = recorded.config.match(/target lvl=.*;/)[0]
  const trace = traceVideo(
    { ...recorded, config: recorded.config.replace(target, target + '\n' + target.replace('pos=0,0', 'pos=0.1,0')) },
    axisExecutable(),
  )
  near(trace.players[1][0].data.stats[5], 2473.05, 0.1)
  const hits = parseSample(trace).hits
  let pairs = 0,
    independent = false
  for (const h of hits) {
    if (!['"Wing" Dance Move', '"Plume" Dance Move', 'Burst'].includes(h.ability) || ![1, 2].includes(h.index)) continue
    const star = hits.find(
      (s) =>
        s.frame === h.frame &&
        s.index === h.index &&
        s.target === h.target &&
        s.ability === h.ability + ' (Stellar-Conduct)',
    )
    if (!star) continue
    pairs++
    assert.equal(h.crit, star.crit)
    if (
      hits.some(
        (s) =>
          s.frame === h.frame &&
          s.index === h.index &&
          s.target !== h.target &&
          s.ability === h.ability &&
          s.crit !== h.crit,
      )
    )
      independent = true
  }
  assert.ok(pairs > 60 && independent)
}, 30000)
