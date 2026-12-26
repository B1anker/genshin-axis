import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import data from '../examples/validation/results.json' with { type: 'json' }
import { cases as ice } from '../scripts/validation/ice.ts'
import { cases as danica } from '../scripts/validation/danica.ts'
import { cases as swirl } from '../scripts/validation/swirl.ts'
import { fixtureBuilds, traceVideo } from '../scripts/validate-video.ts'
import { axisExecutable } from '../lib/node/axis.ts'

const close = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b)
const first = (t: any, name: string) => t.hits.find((h: any) => h.ability === name)

test('a production observer rejects external crit marks before launch', () => {
  assert.throws(() => traceVideo(ice[0], axisExecutable(), { '1/1/1/Burst': true }), /离线/)
})

for (const c of [...ice, ...danica, ...swirl]) {
  test(c.id + ' archived clip report reconciles with its fixture build, totals and dummy window', () => {
    const row = data.cases.find((r) => r.id === c.id)!
    const t: any = row.video.trace
    assert.equal(row.configSha256, createHash('sha256').update(c.config).digest('hex'))
    assert.deepEqual(row.builds, fixtureBuilds(c.config))
    assert.equal(
      Object.values(c.actual).reduce((a, b) => a + b),
      c.total,
    )
    assert.equal(row.measuredDps, c.reportedDps)
    assert.ok(t.actions.length > 100 && t.actions.every((a: any) => a.t >= 0 && a.t < c.duration))
    assert.ok(Object.values(t.initial).every((p: any) => p.energy === 0))
    for (const v of [row.after, row.video]) {
      close(Object.values(v.characters).reduce((n: number, ch: any) => n + ch.damage, 0) / row.duration, v.meanDps)
      for (const { bursts } of Object.values<any>(v.characters)) {
        assert.equal(
          bursts.reduce((n: number, g: any) => n + g.count, 0),
          data.count,
        )
        close(bursts.reduce((n: number, g: any) => n + g.count * g.meanDps, 0) / data.count, v.meanDps)
      }
    }
    if (c.id === 'ice') {
      const q = t.hits.filter((h: any) => h.byTime)
      assert.equal(q.length, 6)
      assert.equal(q[4].status, 'matched')
      close(q[4].simulatedTime, 96.2, 0.01)
      assert.equal(q[5].status, 'missing')
      assert.equal(q[5].failedChecks.at(-1).need, 50)
      close(q[5].failedChecks.at(-1).value, 49.47918, 0.001)
      assert.deepEqual(
        t.hits.filter((h: any) => h.ability.startsWith('Storm Anchor')).map((h: any) => h.frame),
        [553, 597, 1818],
      )
      close(first(t, 'Skill (Hold)').calc.cd, 1.82)
      for (const h of t.hits.filter((h: any) => h.ability === "Coda at Dawn's Tolling")) {
        close(h.calc.res, -0.2)
        close(h.compared, 9813, 2)
      }
    } else if (c.id === 'danica') {
      assert.equal(t.hits.filter((h: any) => h.status === 'matched').length, c.hits.length)
      const [a, b] = t.hits.filter((h: any) => h.ability === 'Storm Anchor Normal 3')
      assert.equal(b.frame - a.frame, 52)
      assert.ok(t.actions.some((x: any) => x.action === 'dash' && x.frame > a.frame && x.frame < b.frame))
      close(first(t, 'Adagio: Phantom Night Dancers').compared, 9845, 2)
      close(first(t, "Coda at Dawn's Tolling (Stellar-Conduct)").errorPct, 0, 0.03)
      const [one, two, three] = t.hits.filter((h: any) => h.ability === "Coda at Dawn's Tolling")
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
      assert.ok(t.hits.filter((h: any) => h.id === 'vodyanitsa').every((h: any) => Math.abs(h.compared - h.damage) < 1))
    }
  })
}
