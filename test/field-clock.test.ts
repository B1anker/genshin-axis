import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { prepare } from '../lib/config.ts'
import { axisExecutable } from '../lib/node/axis.ts'
import { traceVideo } from '../scripts/validate-video.ts'

function config(enabler: string, polestarMs?: number, count = 1) {
  const input = { ...initial(catalog, '冰神双冰双雷'), duration: 46, iterations: 8, driver: '', polestarMs }
  input.team = ['lisa', 'charlotte', 'razor', enabler].map((id) =>
    build(
      catalog.characters.find((c) => c.id === id),
      catalog,
    ),
  )
  Object.assign(input.enemy, { count, spacing: 1.5, particles: 0 })
  return prepare(input)
}

test('Only Stellar-Conduct teams export a custom period in whole milliseconds', () => {
  assert.doesNotMatch(config('kaeya', 3910).base, /polestar_ms/)
  assert.equal(config('anastasya').base, config('anastasya', 4000).base)
  assert.match(config('aethercryo', 3800).base, /polestar_ms=3800\b/)
  for (const value of [3799, 3910.5, 4001]) {
    assert.throws(() => config('anastasya', value), /极星辉域结算周期/)
  }
})

// Both enable the reaction. Anastasya adds one stack per pulse, including creation.
for (const [name, enabler, bonus] of [
  ['Traveler', 'aethercryo', 0],
  ['Anastasya', 'anastasya', 1],
] as [string, string, number][]) {
  function play(script: string, ms?: number, count?: number) {
    const { base } = config(enabler, ms, count)
    const { logs } = traceVideo({ config: base + script + '\n', seed: 1, duration: 1 }, axisExecutable())
    const pulses = logs.filter((l) => l.msg === 'Updating polestar field buff stacks')
    const stored = logs.filter((l) => l.msg === 'Adding polestar field stored stacks')
    const applications = logs.filter((l) => l.msg === 'application')
    return { pulses, stored, applications }
  }

  test(name + ' preserves the pulse clock across reactions and carries fractional frames', () => {
    const script = 'active lisa; ' + 'lisa attack; charlotte attack; '.repeat(15) + 'wait(100);'
    const standard = play(script)
    const measured = play(script, 3910)
    assert.deepEqual(
      standard.applications.map((l) => l.frame),
      measured.applications.map((l) => l.frame),
    )
    const start = standard.pulses[0].frame
    for (const [trace, ms] of [
      [standard, 4000],
      [measured, 3910],
    ] as [any, number][]) {
      // A lone field expires in six seconds. The second reaction must
      // extend its lifetime without moving the scheduled second pulse.
      assert.ok(trace.pulses.length >= 9)
      assert.ok(trace.applications.some((l) => l.frame > start && l.frame < start + 360 && l.logs.existing?.length))
      assert.deepEqual(
        trace.pulses.map((l) => l.frame),
        trace.pulses.map((_, i) => start + Math.round((i * ms * 60) / 1000)),
      )
    }
  })

  test(name + ' ignores all targets of the opening AoE and counts later waves once each', () => {
    const { pulses, applications, stored } = play(
      'active charlotte; charlotte skill; razor skill[hold=1]; wait(600);',
      3910,
      3,
    )
    const [opening, next] = pulses
    const targetsAt = (frame) => new Set(applications.filter((l) => l.frame === frame).map((l) => l.logs.target))
    assert.equal(targetsAt(opening.frame).size, 3)
    assert.equal(opening.logs.new_stacks, bonus)
    assert.equal(stored.length, 2)
    for (const l of stored) {
      assert.ok(l.frame > opening.frame && l.frame < next.frame)
      assert.equal(targetsAt(l.frame).size, 3)
    }
    assert.equal(next.logs.new_stacks, bonus + 2)
  })

  test(name + ' discards unfinished stacks and fractional phase when the field expires', () => {
    // 3903 ms gives intervals 234, 234, 235. Reusing the old remainder
    // after it scheduled interval two would make the new interval 235.
    const { pulses, stored } = play(
      'active lisa; lisa attack; charlotte attack; wait(245); lisa attack; wait(340); charlotte attack; wait(630);',
      3903,
    )
    assert.equal(pulses.length, 4)
    const [opening, last, reopened, again] = pulses
    assert.equal(stored.length, 1)
    assert.ok(stored[0].frame > last.frame && stored[0].frame < opening.frame + 360)
    assert.ok(reopened.frame > opening.frame + 2 * 240)
    assert.equal(last.frame - opening.frame, 234)
    assert.equal(again.frame - reopened.frame, 234)
    assert.deepEqual(
      pulses.map((l) => l.logs.new_stacks),
      [bonus, bonus, bonus, bonus],
    )
  })
}
