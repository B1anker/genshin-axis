import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { simulate } from '../lib/node/engine.ts'

// Guarantee or exclude Favonius in a controlled fixture. Only the idle
// non-Hydro teammate changes to exercise the public router for both engines.
function setup(teammate, { delay = 150, crit = 1, drops = false } = {}) {
  return `options iteration=4 duration=6 workers=2 swap_delay=6${drops ? ' damage_mode_duration=6' : ''};
target lvl=100 resist=0.1 pos=0,0 radius=0.75${drops ? ' hp=1000000000 particle_threshold=4000 particle_drop_count=1' : ''};
yelan char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];
yelan add weapon="favoniuswarbow" refine=5 lvl=90/90;
yelan add stats cr=${crit};
xingqiu char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=58];
xingqiu add weapon="lionsroar" refine=5 lvl=90/90;
xingqiu add stats er=0.5;
${teammate} char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];
${teammate} add weapon="lionsroar" refine=5 lvl=90/90;
skirk char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];
skirk add weapon="lionsroar" refine=5 lvl=90/90;
active yelan;
set_particle_delay("yelan",${delay});
`
}

async function inspect(config) {
  const { replay } = await simulate(config, true, undefined, true)
  assert.ok(!replay.warning, replay.warning)
  assert.equal(replay.frames, 360)
  const readings = replay.logs
    .filter((l) => l.event === 'user')
    .map((l) => l.msg.split(' ').map((value) => Number(Number(value).toFixed(6))))
  return { ...replay, readings }
}

for (const [engine, teammate] of [
  ['Keqing', 'keqing'],
  ['Odette', 'odette'],
]) {
  const read = `print(f()," ",.xingqiu.incoming," ",.xingqiu.incomingoff," ",.xingqiu.arrival,
    " ",.xingqiu.energy," ",.xingqiu.onfield," ",.${teammate}.incoming," ",.skirk.incoming);`
  const q = 'if .xingqiu.burst.ready { xingqiu burst; }'
  const route = `${read} yelan skill;
    wait(66-f()); ${read} wait(1); ${read}
    if .yelan.status.favonius-cd > 0 && .xingqiu.onfield == 0 &&
      .xingqiu.energy + .xingqiu.incomingoff < .xingqiu.energymax &&
      .xingqiu.energy + .xingqiu.incoming >= .xingqiu.energymax { xingqiu swap; }
    wait(186-f()); ${read} ${q} wait(1); ${read} ${q} wait(600);`

  test(engine + ' forecasts simultaneous skill and Favonius drops without advancing Q readiness', async () => {
    const config = setup(teammate) + route
    const { readings, active, decisions } = await inspect(config)
    // Four Hydro and three clear particles at 150% ER, 60% off-field share.
    // Xingqiu only needs 22 energy. The uncapped forecast is still 27.
    assert.deepEqual(readings, [
      [1, 0, 0, 0, 58, 0, 0, 0],
      [66, 0, 0, 0, 58, 0, 0, 0],
      [67, 27, 16.2, 120, 58, 0, 10, 0],
      [186, 27, 16.2, 1, 58, 1, 10, 0],
      [187, 0, 0, 0, 80, 1, 0, 0],
    ])
    assert.deepEqual(active, [
      { frame: 0, data: 0 },
      { frame: 73, data: 1 },
    ])
    assert.deepEqual(
      decisions.map((d) => [d.frame, d.ready, d.cast]),
      [
        [186, false, false],
        [187, true, false],
        [187, true, true],
      ],
    )
    const { statistics } = await simulate(config)
    const burst = statistics.character_actions[1].sources.burst
    assert.deepEqual([statistics.iterations, burst.min, burst.max], [4, 1, 1])
  })

  test(engine + ' does not credit a failed Favonius roll or pre-emptively switch', async () => {
    const { readings, active, decisions } = await inspect(setup(teammate, { crit: -1 }) + route)
    assert.deepEqual(readings[2], [67, 18, 10.8, 120, 58, 0, 4, 0])
    assert.deepEqual(readings.at(-1), [187, 0, 0, 0, 68.8, 0, 0, 0])
    assert.equal(active.length, 1)
    assert.ok(decisions.every((d) => !d.cast && !d.ready))
  })

  test(engine + ' keeps instant receipts out of the forecast', async () => {
    const { readings } = await inspect(setup(teammate, { delay: 0 }) + 'yelan skill; ' + read + ' wait(600);')
    assert.deepEqual(readings, [[41, 0, 0, 0, 74.2, 0, 0, 0]])
  })

  test(engine + ' forecasts a threshold drop separately and stops at the configured duration', async () => {
    const config =
      setup(teammate, { delay: 90, drops: true }) +
      `yelan skill; yelan attack;
      wait(126-f()); ${read} wait(1); ${read} wait(166-f()); ${read} wait(600);`
    const { readings, logs } = await inspect(config)
    const enemy = logs.find((l) => l.msg === 'particle queued' && l.logs.source === 'hp_drop')
    assert.deepEqual([enemy.frame, enemy.logs.count, enemy.logs.delay], [66, 1, 100])
    assert.deepEqual(readings, [
      [126, 30, 18, 1, 58, 0, 12, 0],
      [127, 3, 1.8, 39, 74.2, 0, 2, 0],
      [166, 0, 0, 0, 76, 0, 0, 0],
    ])
    const {
      statistics: { duration, iterations },
    } = await simulate(config)
    assert.deepEqual([duration.min, duration.max, iterations], [6, 6, 4])
  })
}
