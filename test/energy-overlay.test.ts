import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { simulate } from '../lib/node/engine.ts'

// Exercise the same energy rules with two different fourth slots.
function team(extra, seconds, { energy = 0, targets = 1 } = {}) {
  return `options iteration=4 duration=${seconds} workers=2 swap_delay=12;
${'target lvl=100 resist=0.1 pos=0,0 radius=0.75;\n'.repeat(targets)}
keqing char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=${energy}];
keqing add weapon="lionsroar" refine=5 lvl=90/90;
keqing add stats er=0.33;
fischl char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];
fischl add weapon="thestringless" refine=5 lvl=90/90;
nahida char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];
nahida add weapon="sacrificialfragments" refine=5 lvl=90/90;
${extra} char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=0];
${extra} add weapon="lionsroar" refine=5 lvl=90/90;
`
}

async function recorded(config) {
  const sample = await simulate(config, true, undefined, true)
  const trace = sample.replay
  assert.ok(!trace.warning, trace.warning)
  const receipts = (data) =>
    data.logs
      .filter((e) => e.event === 'energy' && e.msg !== 'particle queued')
      .map(({ frame, char_index, msg, logs: l }) => [frame, char_index, msg, l.source, l.amt, l.post_recovery])
  assert.deepEqual(receipts(trace), receipts(sample))
  return trace
}

for (const [engine, extra] of [
  ['Kaeya', 'kaeya'],
  ['Odette', 'odette'],
]) {
  test(engine + ' hands the resonance particle to the new active slot before allowing Q', async () => {
    // The only receipt in the window is one Electro particle. Keqing
    // needs 3 so catching it on field (3.99 vs 2.394) changes her Q.
    const config =
      team(extra, 4, { energy: 37 }) +
      `active nahida;
set_particle_delay("nahida",350);
set_particle_delay("fischl",119);
set_particle_delay("keqing",5);
nahida skill; fischl skill; keqing swap;
wait(185-f()); if .keqing.burst.ready { keqing burst; }
wait(200-f()); if .keqing.burst.ready { keqing burst; }
wait(300);
`
    const trace = await recorded(config)
    const particles = trace.logs.filter((e) => e.msg === 'particle')
    assert.equal(particles.length, 4)
    const [{ frame, logs: l }] = particles
    assert.deepEqual([l.source, l.is_active, l.amt, l.post_recovery], ['electro-res', true, 3.99, 40])
    const swap = trace.active.find((a) => a.data === 0).frame
    assert.ok(l.produced < swap && swap < frame)
    assert.equal(frame - l.produced, 119)
    assert.deepEqual(
      trace.decisions.map((d) => [d.frame, d.value, d.ready, d.cast]),
      [
        [185, 37, false, false],
        [200, 40, true, false],
        [200, 40, true, true],
      ],
    )
    const rank = await simulate(config)
    assert.equal(rank.statistics.character_actions[0].sources.burst.min, 1)
  })

  test(
    engine + ' shares the 5 s resonance cooldown across targets from generation, including zero-delay pickup',
    async () => {
      const trace = await recorded(
        team(extra, 12, { targets: 2 }) +
          `active nahida;
set_particle_delay("fischl",460); set_particle_delay("keqing",0);
nahida skill; fischl skill; keqing attack:8; wait(800);
`,
      )
      const events = trace.logs.filter((e) => e.event === 'energy' && e.logs.source === 'electro-res')
      const batches = events.filter((e) => e.msg === 'particle queued')
      assert.equal(batches.length, 2)
      const [a, b] = batches
      assert.ok(b.frame - a.frame >= 300 && b.frame < a.frame + 460)
      const caught = events.filter((e) => e.char_index === 0)
      assert.deepEqual(
        caught.map((e) => [e.logs.produced, e.frame]),
        [
          [b.frame, b.frame],
          [a.frame, a.frame + 460],
        ],
      )
    },
  )

  test(
    engine + ' grants flat normal and charged attack energy only if the shooter is still on field at impact',
    async () => {
      // Delay all hits past the swap. With 22 hits the bow's +5% per
      // failed roll guarantees at least one proc in the on-field control.
      for (const shot of ['attack', 'aim'])
        for (const swap of [true, false]) {
          const trace = await recorded(
            team(extra, 78) +
              'active fischl; fischl ' +
              shot +
              '[travel=2200]:22; ' +
              (swap ? 'keqing swap; ' : '') +
              'wait(4800);\n',
          )
          const arrows = trace.logs.filter((e) => e.event === 'damage' && e.char_index === 1)
          assert.equal(arrows.length, 22)
          if (swap) assert.ok(trace.active.find((a) => a.data === 0).frame < arrows[0].frame)
          const grants = trace.logs.filter((e) => e.event === 'energy' && e.logs.source === 'na-ca-on-hit')
          assert.equal(grants.length > 0, !swap)
          assert.ok(grants.every((e) => e.char_index === 1 && e.logs["rec'd"] === 1))
        }
    },
  )
}
