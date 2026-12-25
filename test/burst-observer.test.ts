import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { verifyRuntime as verify } from '../lib/node/axis.ts'
import { simulate } from '../lib/node/engine.ts'
import { prepare } from '../lib/config.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { build } from '../shared/team/builds.ts'
import { initial } from '../shared/team/settings.ts'
import { atFrame } from '../shared/combat/timeline.ts'

const checkQ = (id) => 'if .' + id + '.burst.ready { ' + id + ' burst; }'
async function observe(id, script, { empty = false, particles = false, c2 = false } = {}) {
  verify()
  const input = initial(catalog)
  input.duration = 25
  input.empty = empty
  input.enemy.particles = 0
  input.team = [id, 'xilonen', 'xingqiu', 'yelan'].map((key) =>
    build(
      catalog.characters.find((c) => c.id === key),
      catalog,
    ),
  )
  input.team[1].cons = c2 ? 2 : 0
  const { base } = prepare(input)
  // A single timed drop lets the special bursts reach 30 without charging
  // the full-cost burst. No enemy HP thresholds or random drop schedules.
  const drop = particles ? 'energy once interval=65 amount=16;\n' : ''
  const config = base + drop + 'active ' + id + ';\n' + script + '\nwait(1600);\n'
  const { logs, replay } = await simulate(config, true, undefined, true)
  assert.ok(!replay.warning, replay.warning)
  assert.equal(replay.bursts.length, 4)
  const casts = replay.decisions.filter((d) => d.cast)
  const checks = replay.decisions.filter((d) => !d.cast)
  const actual = logs.filter((l) => l.event === 'action' && l.logs.action === 'burst')
  assert.deepEqual(
    casts.map((d) => [d.frame, d.index]),
    actual.map((l) => [l.frame, l.char_index]),
  )
  assert.ok(casts.every((d) => d.ready && d.index === 0))
  return {
    casts,
    checks,
    at: (f) => atFrame(replay.bursts[0], f),
    events: (msg) => logs.filter((l) => l.char_index === 0 && l.msg === msg),
  }
}

test('Bennett checks energy before pressing Q, then starts cooldown and drains on separate frames', async () => {
  const { casts, checks, at, events } = await observe('bennett', checkQ('bennett'))
  assert.equal(casts.length, 1)
  const [cast] = casts
  assert.equal(checks[0].ready, true)
  assert.deepEqual([cast.mode, cast.max, cast.value, cast.need, cast.charges, cast.until], ['normal', 60, 60, 60, 1, 0])
  const start = events('burst cooldown triggered')[0].frame
  const drain = events('draining energy')[0].frame
  const end = events('burst cooldown ready')[0].frame
  assert.deepEqual([start - cast.frame, drain - cast.frame, end - start], [34, 36, 900])
  assert.equal(at(start - 1).until, 0)
  assert.deepEqual([at(start).until, at(start).charges, at(start).ready], [end, 0, false])
  assert.equal(at(drain - 1).value, 60)
  assert.equal(at(drain).value, 0)
  assert.equal(at(end - 1).until, end)
  assert.deepEqual([at(end).until, at(end).charges, at(end).ready], [0, 1, false])
})

test('empty start keeps a failed readiness check without inventing a cast', async () => {
  const { checks, casts, at } = await observe('bennett', checkQ('bennett'), { empty: true })
  assert.equal(at(0).value, 0)
  assert.deepEqual(
    checks.map((d) => [d.index, d.value, d.need, d.charges, d.ready]),
    [[0, 0, 60, 1, false]],
  )
  assert.equal(casts.length, 0)
})

test('Xilonen C2 moves the actual Raiden expiry six seconds earlier', async () => {
  const { at, events, checks } = await observe(
    'raidenshogun',
    'raidenshogun burst; xilonen skill, attack:2; ' + checkQ('raidenshogun'),
    { c2: true },
  )
  const reduction = events('burst cooldown forcefully reduced')[0].frame
  const end = events('burst cooldown ready')[0].frame
  assert.equal(at(reduction - 1).until, end + 360)
  assert.equal(at(reduction).until, end)
  assert.equal(at(reduction).value, 25)
  assert.equal(checks[0].until, end)
  assert.equal(checks[0].ready, false)
  assert.equal(at(end - 1).charges, 0)
  assert.equal(at(end).charges, 1)
  assert.equal(at(end).until, 0)
})

test('Mavuika gains fighting spirit from zero and spends all of it once over 100', async () => {
  const q = checkQ('mavuika')
  const { checks, casts, at, events } = await observe(
    'mavuika',
    [q, 'xilonen skill, attack:2;', q, 'xilonen attack:3;', q].join('\n'),
    { empty: true },
  )
  assert.deepEqual(
    checks.map((d) => d.ready),
    [false, false, true],
  )
  assert.equal(checks[0].value, 0)
  assert.ok(checks[1].value > 0 && checks[1].value < 100)
  assert.equal(casts.length, 1)
  const [cast] = casts
  assert.deepEqual([cast.mode, cast.max, cast.need], ['spirit', 200, 100])
  assert.ok(cast.value >= 100 && cast.value < cast.max)
  assert.equal(events('fighting spirit consumed')[0].logs.amount, cast.value)
  assert.equal(at(cast.frame).value, 0)
  assert.equal(at(cast.frame).until, cast.frame + 1080)
})

test('Skirk spends subtlety normally but Seven-Phase Flash bypasses the 50-point requirement', async () => {
  const q = checkQ('skirk')
  const normal = await observe('skirk', q)
  const [full] = normal.casts
  assert.deepEqual([full.mode, full.value, full.max, full.need], ['subtlety', 100, 100, 50])
  assert.equal(normal.at(full.frame + 6).value, 100)
  assert.equal(normal.at(full.frame + 7).value, 0)
  const { checks, casts, at } = await observe('skirk', q + ' skirk skill; ' + q, { empty: true })
  assert.deepEqual(
    checks.map((d) => [d.mode, d.need, d.ready]),
    [
      ['subtlety', 50, false],
      ['flash', 0, true],
    ],
  )
  assert.equal(casts.length, 1)
  const [flash] = casts
  assert.ok(checks[1].frame < flash.frame && checks[1].value > flash.value)
  assert.ok(flash.value > 0 && flash.value < 50)
  assert.equal(flash.need, 0)
  assert.equal(flash.mode, 'flash')
  assert.equal(at(flash.frame).value, flash.value)
  assert.equal(at(flash.frame).until, flash.frame + 900)
})

for (const [id, setup, mode, cd, delay] of [
  ['flins', 'skill, skill', 'symphony', 900, 3],
  ['varesa', 'skill, charge, high_plunge', 'apex', 1080, 0],
]) {
  test(id + ' can spend 30 during normal cooldown without resetting it, but still needs energy', async () => {
    const script = id + ' burst, ' + setup + '; ' + checkQ(id)
    const blocked = await observe(id, script)
    assert.equal(blocked.casts.length, 1)
    assert.deepEqual(
      blocked.checks.map((d) => [d.mode, d.need, d.ready]),
      [[mode, 30, false]],
    )
    assert.ok(blocked.checks[0].value < 30)

    const { checks, casts, at, events } = await observe(id, script, { particles: true })
    assert.equal(casts.length, 2)
    const [normal, special] = casts
    const end = normal.frame + cd
    assert.equal(normal.mode, 'normal')
    assert.equal(checks[0].ready, true)
    assert.deepEqual([special.mode, special.need, special.charges, special.until], [mode, 30, 0, end])
    assert.ok(special.frame < end && special.value >= 30 && special.value < special.max)
    const drain = events('draining energy')[1]
    assert.equal(drain.frame, special.frame + delay)
    assert.equal(drain.logs.pre_drain, special.value)
    assert.equal(at(drain.frame).value, special.value - 30)
    assert.equal(events('burst cooldown triggered').length, 1)
    assert.equal(at(end - 1).until, end)
    assert.equal(at(end).until, 0)
    assert.equal(at(end).charges, 1)
  })
}
