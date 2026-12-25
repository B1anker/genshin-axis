import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { build } from '../shared/team/builds.ts'
import { initial } from '../shared/team/settings.ts'
import { prepare, Invalid } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { energyReport, auditCasts } from '../lib/energy.ts'
import { parseSample } from '../lib/sample.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()
const check = (id) => 'if .' + id + '.burst.ready { ' + id + ' burst; }'
async function run(id: string, script: string, { empty = false, emptyById, particles = 0, drop = '' }: any = {}) {
  const input = { ...initial(catalog), duration: 20, iterations: 8, empty, emptyById }
  input.enemy.particles = particles
  input.team = [id, 'xilonen', 'xingqiu', 'yelan'].map((key) =>
    build(
      catalog.characters.find((c) => c.id === key),
      catalog,
    ),
  )
  const { base, team } = prepare(input)
  const config = base + drop + 'active ' + id + ';\n' + script + '\nwait(1600);\n'
  const raw = await simulate(config, true, undefined, true)
  const trace = raw.replay
  assert.ok(!trace.warning, trace.warning)
  assert.equal(trace.frames, input.duration * 60)
  const { actions } = parseSample(raw, team)
  const report = energyReport(trace, team, actions)
  assert.deepEqual(report.warnings, [])
  return { config, team, actions, trace, report }
}

test('per-character starts override either global default and reject non-teammates and non-booleans', async () => {
  const { trace, report } = await run('bennett', check('bennett'), {
    empty: true,
    emptyById: { xilonen: false, xingqiu: false },
  })
  assert.deepEqual(
    trace.bursts.map((s) => s[0].data.value),
    [0, 60, 80, 0],
  )
  assert.equal(report.players[0].casts.length, 0)
  assert.equal(report.players[0].skips[0].value, 0)
  assert.deepEqual(report.players[1].full, [0])
  const other = await run('bennett', check('bennett'), { emptyById: { bennett: true } })
  assert.deepEqual(
    other.trace.bursts.map((s) => s[0].data.value),
    [0, 60, 80, 70],
  )
  for (const emptyById of [null, [], { yelan: false }, { bennett: 0 }, { xingqiu: 'false' }]) {
    assert.throws(() => prepare({ ...initial(catalog, '雷神国家队'), emptyById }), Invalid)
  }
})

test('threshold enemy drops charge the party in the same fixed duration as a no-drop run', async () => {
  const script = 'bennett skill, attack:2;'
  const off = await run('bennett', script, { empty: true })
  assert.doesNotMatch(off.config, /particle_threshold|damage_mode_duration|^target .*\bhp=/m)
  assert.ok(!off.report.events.some((e) => e.kind === 'enemy'))
  const { config, trace, report } = await run('bennett', script, { empty: true, particles: 1000 })
  assert.match(config, /damage_mode_duration=20\b/)
  assert.match(config, /hp=1000000000000 particle_threshold=1000 particle_drop_count=1/)
  const stats = (await simulate(config)).statistics
  assert.deepEqual([stats.duration.min, stats.duration.max, stats.iterations], [20, 20, 8])
  const drops = report.events.filter((e) => e.key === 'hp_drop')
  const triggers = trace.logs.filter((l) => l.msg === 'particle hp threshold triggered')
  assert.ok(drops.length > 0)
  assert.deepEqual(
    drops.map((e) => e.produced),
    triggers.map((e) => e.frame),
  )
  const first = drops[0]
  assert.deepEqual([first.kind, first.element, first.active, first.frame - first.produced], ['enemy', 'none', 0, 100])
  assert.equal(first.recipients.length, 4)
  assert.ok(first.recipients.every((r) => r.delta > 0 && r.post > r.pre))
})

test('the last visible frame credits all recipients, a delivery at the stop check is only in flight', async () => {
  for (const arrival of [1199, 1200]) {
    // Press E hits after 17 frames and its particles fly for 80 frames.
    const { report, trace } = await run('bennett', 'wait(' + (arrival - 97) + '); bennett skill;', { empty: true })
    const receipts = trace.logs.filter((l) => l.msg === 'particle' && l.logs.source === 'bennett')
    assert.deepEqual(
      receipts.map((l) => l.frame),
      Array(4).fill(arrival),
    )
    const deliveries = report.events.filter((e) => e.key === 'bennett')
    assert.equal(deliveries.length, 1)
    const [e] = deliveries
    assert.deepEqual([e.produced, e.frame, report.players[0].particles], [arrival - 80, arrival, e.count])
    assert.equal(e.recipients.length, arrival < 1200 ? 4 : 0)
    assert.equal(e.active, arrival < 1200 ? 0 : null)
    assert.equal(trace.bursts[0].at(-1).data.value, arrival < 1200 ? receipts[0].logs.post_recovery : 0)
  }
})

test('Bennett is unavailable during his windup and the audit rejects tampered energy, CD and actions', async () => {
  const { trace, team, actions, report } = await run('bennett', check('bennett') + ' ' + check('bennett'))
  const p = report.players[0]
  const [q] = p.casts
  assert.deepEqual([q.cdStart - q.frame, q.drain - q.frame, q.cdEnd - q.cdStart], [34, 36, 900])
  assert.deepEqual(p.pending, [[q.frame, q.cdStart]])
  assert.deepEqual(p.windows, [{ start: 0, end: q.frame, mode: 'normal' }])
  assert.equal(p.skips[0].until, q.cdEnd)
  for (const patch of [
    { value: q.need - 1 },
    { until: q.frame + 1 },
    { charges: 0 },
    { ready: false },
    { frame: q.frame + 1 },
  ]) {
    const decisions = trace.decisions.map((d) => (d.cast ? { ...d, ...patch } : d))
    assert.ok(auditCasts({ ...trace, decisions }, team, actions).length > 0, JSON.stringify(patch))
  }
  assert.ok(auditCasts(trace, team, []).length > 0)
  const logs = trace.logs.filter((l) => l.msg !== 'draining energy')
  assert.ok(energyReport({ ...trace, logs }, team, actions).warnings.some((w) => w.includes('班尼特')))
  assert.equal(energyReport({ ...trace, warning: 'unavailable' }, team, actions), null)
})

test('Mavuika gains spirit from Xilonen and spends the observed balance, independent of energy particles', async () => {
  const q = check('mavuika')
  const { report } = await run('mavuika', [q, 'xilonen skill, attack:2;', q, 'xilonen attack:3;', q].join('\n'), {
    emptyById: { mavuika: true },
  })
  const [cast] = report.players[0].casts
  assert.deepEqual([cast.mode, cast.need, cast.max], ['spirit', 100, 200])
  assert.ok(cast.value >= 100 && cast.value < 200)
  for (const key of ['nightsoul', 'normal']) {
    const e = report.events.find((e) => e.key === key)
    assert.deepEqual([e.type, e.resource, e.source, e.recipients[0].index], ['special', '战意', 1, 0])
    assert.ok(e.recipients[0].delta > 0)
  }
  const spend = report.events.find((e) => e.key === 'mavuika-burst')
  assert.deepEqual([cast.drain, spend.frame, spend.recipients[0].delta], [cast.frame, cast.frame, -cast.value])
  assert.ok(report.events.some((e) => e.type === 'particle' && e.recipients[0].delta === 0))
})

test('Skirk spends subtlety on Ruin while Flash can cast below 50 without a separate drain', async () => {
  const q = check('skirk')
  const { report } = await run('skirk', q, { empty: true, emptyById: { skirk: false } })
  const [normal] = report.players[0].casts
  const spend = report.events.find((e) => e.key === 'skirk-burst-ruin')
  assert.deepEqual([normal.mode, normal.need, normal.drain - normal.frame], ['subtlety', 50, 7])
  assert.deepEqual([spend.frame, spend.resource, spend.recipients[0].delta], [normal.drain, '蛇之狡谋', -100])
  const { report: flash } = await run('skirk', q + ' skirk skill; ' + q, { empty: true })
  const [cast] = flash.players[0].casts
  assert.deepEqual([cast.mode, cast.need, cast.drain], ['flash', 0, null])
  assert.ok(cast.value > 0 && cast.value < 50)
  assert.ok(flash.events.some((e) => e.key === 'skirk-skill' && e.recipients[0].delta > 0))
  assert.ok(flash.events.some((e) => e.key === 'skirkskill' && e.recipients[0].delta < 0))
})

for (const [id, setup, mode] of [
  ['flins', 'skill, skill', 'symphony'],
  ['varesa', 'skill, charge, high_plunge', 'apex'],
]) {
  test(id + ' alternate burst preserves the original cooldown but still requires 30 energy', async () => {
    const { report, trace, team, actions } = await run(id, id + ' burst, ' + setup + '; ' + check(id), {
      drop: 'energy once interval=65 amount=16;\n',
    })
    const [first, second] = report.players[0].casts
    assert.equal(second.mode, mode)
    assert.deepEqual([second.need, second.cdStart, second.cdEnd], [30, null, null])
    assert.ok(second.frame < first.cdEnd && second.until === first.cdEnd)
    const decisions = trace.decisions.map((d) => (d.cast && d.mode === mode ? { ...d, value: 29 } : d))
    assert.ok(auditCasts({ ...trace, decisions }, team, actions).length > 0)
  })
}
