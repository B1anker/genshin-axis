import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import data from '../examples/validation/results.json' with { type: 'json' }
import { cases as ice } from '../scripts/validation/ice.ts'
import { cases as danica } from '../scripts/validation/danica.ts'
import { cases as swirl, recorded as swirlRecorded } from '../scripts/validation/swirl.ts'
import { historicalObserver } from './historical-observer.ts'
import { fixtureBuilds, observeVideo, traceVideo } from '../scripts/validate-video.ts'
import { axisExecutable } from '../lib/axis.ts'

const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b)
const replay = (c) => observeVideo({ seed: data.seed + 2, warmupFrames: 0, ...c }, historicalObserver())
const first = (t, name) => t.hits.find((h) => h.ability === name)

test('a production observer rejects external crit marks before launch', () => {
  assert.throws(() => traceVideo(ice[0], axisExecutable(), { '1/1/1/Burst': true }), /离线/)
})

for (const c of [...ice, ...danica, ...swirl]) {
  test(c.id + ' exported clip matches the historical observer and exact dummy window', () => {
    const row = data.cases.find((r) => r.id === c.id)
    const t = replay(c)
    assert.equal(row.configSha256, createHash('sha256').update(c.config).digest('hex'))
    assert.deepEqual(row.builds, fixtureBuilds(c.config))
    assert.equal(
      Object.values(c.actual).reduce((a, b) => a + b),
      c.total,
    )
    assert.equal(row.measuredDps, c.reportedDps)
    close(t.dps, row.video.trace.dps, 1e-4)
    assert.ok(t.actions.length > 100 && t.actions.every((a) => a.t >= 0 && a.t < c.duration))
    assert.deepEqual(
      t.hits.map((h) => [h.frame, h.status]),
      row.video.trace.hits.map((h) => [h.frame, h.status]),
    )
    assert.ok(Object.values(t.initial).every((p) => p.energy === 0))
    for (const v of [row.after, row.video]) {
      close(Object.values(v.characters).reduce((n, c) => n + c.damage, 0) / row.duration, v.meanDps)
      for (const { bursts } of Object.values(v.characters)) {
        assert.equal(
          bursts.reduce((n, g) => n + g.count, 0),
          data.count,
        )
        close(bursts.reduce((n, g) => n + g.count * g.meanDps, 0) / data.count, v.meanDps)
      }
    }
    if (c.id === 'ice') {
      const q = t.hits.filter((h) => h.byTime)
      assert.equal(q.length, 6)
      assert.equal(q[4].status, 'matched')
      close(q[4].simulatedTime, 96.2, 0.01)
      assert.equal(q[5].status, 'missing')
      assert.equal(q[5].failedChecks.at(-1).need, 50)
      close(q[5].failedChecks.at(-1).value, 49.47918, 0.001)
      assert.deepEqual(
        t.hits.filter((h) => h.ability.startsWith('Storm Anchor')).map((h) => h.frame),
        [553, 597, 1818],
      )
      close(first(t, 'Skill (Hold)').calc.cd, 1.82)
      for (const h of t.hits.filter((h) => h.ability === "Coda at Dawn's Tolling")) {
        close(h.calc.res, -0.2)
        close(h.compared, 9813, 2)
      }
    } else if (c.id === 'danica') {
      assert.equal(t.hits.filter((h) => h.status === 'matched').length, c.hits.length)
      const [a, b] = t.hits.filter((h) => h.ability === 'Storm Anchor Normal 3')
      assert.equal(b.frame - a.frame, 52)
      assert.ok(t.actions.some((x) => x.action === 'dash' && x.frame > a.frame && x.frame < b.frame))
      close(first(t, 'Adagio: Phantom Night Dancers').compared, 9845, 2)
      close(first(t, "Coda at Dawn's Tolling (Stellar-Conduct)").errorPct, 0, 0.03)
      const [one, two, three] = t.hits.filter((h) => h.ability === "Coda at Dawn's Tolling")
      close(one.compared, 11650, 3)
      close(two.compared, 12522, 3)
      close(two.compared, three.compared)
    } else {
      const e = first(t, 'Rechitativ: Sonorous Dawn'),
        horn = first(t, "Horn of Spring's Call")
      assert.equal(horn.frame - e.frame, 190)
      close(e.calc.res, -0.2)
      close(horn.calc.res, e.calc.res)
      close(e.calc.flat_dmg, 0)
      close(horn.calc.flat_dmg, 2929.47, 0.01)
      assert.ok(t.hits.filter((h) => h.id === 'vodyanitsa').every((h) => Math.abs(h.compared - h.damage) < 1))
    }
  }, 120000)
}

test('the corrected swirl replay lands every labelled contact, including the closing charged attack', () => {
  const t = observeVideo({ seed: 730003, ...swirlRecorded }, axisExecutable())
  assert.equal(t.hits.length, 58)
  for (const h of t.hits) {
    assert.equal(h.status, 'matched', h.ability + ' ' + h.ordinal)
    assert.ok(Math.abs(h.offset) < 0.4, h.ability + ' ' + h.ordinal + ' ' + h.offset)
  }
}, 120000)
