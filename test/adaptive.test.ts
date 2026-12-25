import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { simulate } from '../lib/node/engine.ts'
import { recoveryOptions, retryAttack, leaveTurn, awaitPickup, lastChance } from '../lib/adaptive.ts'

// Use the planner's generated guards verbatim. A guaranteed or excluded
// crit makes the weapon branch deterministic without altering the engine.
function fixture({ holder = 'yelan', energy = 50, crit = 1, extra = 'kaeya', secondBurst = false } = {}) {
  const driver = holder === 'yelan' ? 'bennett' : 'yelan'
  const team = [
    ['yelan', holder === 'yelan' ? 'favoniuswarbow' : 'slingshot'],
    ['bennett', holder === 'bennett' ? 'favoniussword' : 'lionsroar'],
    ['barbara', 'emeraldorb'],
    [extra, 'lionsroar'],
  ].map(([id, weapon]) => ({ id, name: id, weapon }))
  const base = `options iteration=4 duration=6 workers=2 swap_delay=6;
target lvl=100 resist=0.1 pos=0,0 radius=0.75;
${team
  .map(
    ({ id, weapon }) => `${id} char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=${id === driver ? energy : 0}];
${id} add weapon="${weapon}" refine=5 lvl=90/90;`,
  )
  .join('\n')}
${holder} add stats cr=${crit};
active ${holder};
set_particle_delay("${holder}",100);
`
  const script = driver + ' burst;' + (secondBurst ? '\n' + extra + ' burst;' : '')
  const options = recoveryOptions(team, { driver, order: [holder, 'barbara', extra], script, delay: 6 })
  const pick = (match) => {
    const policy = options.find((o) => match(o.policy))?.policy
    assert.ok(policy, 'required policy missing from candidate list')
    return policy
  }
  const exit = pick((p) => p.stages[holder] === 'exit' && p.hits === 2 && !p.catch)
  const catchOnly = (kind) => pick((p) => p.catch === kind && !Object.keys(p.stages).length)
  async function run(script) {
    const { replay } = await simulate(base + script + '\nwait(600);', true, undefined, true)
    assert.ok(!replay.warning, replay.warning)
    const { logs, active, decisions } = replay
    const attacks = logs.filter((e) => e.event === 'action' && e.logs.action === 'attack')
    const procs = logs.filter((e) => e.msg === "favonius proc'd")
    const receipts = logs.filter((e) => e.msg === 'particle' && team[e.char_index].id === driver)
    return { attacks, procs, receipts, active, casts: decisions.filter((d) => d.cast) }
  }
  return { pick, run, exit, catchOnly }
}

test('Bennett checks the actual Favonius cooldown before each additional attack', async () => {
  const { run, exit } = fixture({ holder: 'bennett', energy: 0 })
  assert.equal(retryAttack(exit, 'bennett', 'before'), '')
  const retry = leaveTurn(exit, 'bennett')
  const hit = await run('bennett skill; ' + retry)
  assert.equal(hit.procs.length, 1)
  assert.equal(hit.attacks.length, 0)
  const first = await run(retry)
  assert.equal(first.attacks.length, 1)
  assert.equal(first.procs.length, 1)
  assert.ok(first.procs[0].frame > first.attacks[0].frame)
  const miss = await fixture({ holder: 'bennett', energy: 0, crit: -1 }).run('bennett skill; ' + retry)
  assert.equal(miss.procs.length, 0)
  assert.equal(miss.attacks.length, 2)
  assert.ok(miss.attacks.every((a) => a.char_index === 1))
  const swapped = await run('barbara swap; ' + retry)
  assert.equal(swapped.attacks.length, 0)
  assert.equal(swapped.active.at(-1).data, 2)
})

const hit = 'yelan skill; wait(67-f()); '
const conditionalQ = ' if .bennett.onfield && .bennett.burst.ready { bennett burst; }'

test('Yelan skips retries when incoming skill particles alone cover the off-field deficit', async () => {
  const { run, exit } = fixture({ energy: 58, crit: -1 })
  const script = hit + leaveTurn(exit, 'yelan')
  const full = await run(script)
  assert.equal(full.procs.length, 0)
  assert.equal(full.attacks.length, 0)
  assert.equal(full.receipts[0].logs.is_active, false)
  assert.equal(full.receipts[0].logs.post_recovery, 60)
  const short = await fixture({ energy: 50, crit: -1 }).run(script)
  assert.equal(short.attacks.length, 2)
  assert.equal(short.procs.length, 0)
})

for (const [engine, extra] of [
  ['Kaeya', 'kaeya'],
  ['Odette', 'odette'],
]) {
  test(engine + ' critical handoff requires a real catch that crosses the burst threshold', async () => {
    // Four Hydro and three clear particles restore 12.67 to an active
    // Bennett and 7.60 off field. Only the middle deficit merits a swap.
    const { catchOnly, run } = fixture({ extra })
    const turn = leaveTurn(catchOnly('critical'), 'yelan')
    const caught = await run(hit + turn + conditionalQ)
    assert.deepEqual(
      caught.active.map((a) => a.data),
      [0, 1],
    )
    assert.equal(caught.receipts.length, 2)
    assert.ok(caught.receipts.every((e) => e.logs.is_active && e.frame > caught.active[1].frame))
    assert.equal(caught.casts.length, 1)
    const [cast] = caught.casts
    assert.equal(cast.frame, caught.receipts.at(-1).frame)
    assert.equal(cast.value, 60)
    assert.ok(cast.ready)
    for (const energy of [40, 55]) {
      const skipped = await fixture({ extra, energy }).run(hit + turn + conditionalQ)
      assert.equal(skipped.active.length, 1)
      assert.ok(skipped.receipts.every((e) => !e.logs.is_active))
      assert.equal(skipped.receipts.at(-1).logs.post_recovery === 60, energy === 55)
      assert.equal(skipped.casts.length, 0)
    }
    const noFlights = await run(turn + conditionalQ)
    assert.equal(noFlights.active.length, 1)
    assert.equal(noFlights.receipts.length, 0)
    const tooLate = await run('yelan skill; wait(132-f()); ' + turn + conditionalQ)
    assert.equal(tooLate.active.length, 1)
    assert.equal(tooLate.receipts.length, 2)
    assert.equal(tooLate.casts.length, 0)
  })
}

test('early catches can help a larger deficit but never unlock an undercharged Q', async () => {
  const { catchOnly, run } = fixture({ energy: 40 })
  const early = catchOnly('early')
  const caught = await run(hit + leaveTurn(early, 'yelan') + conditionalQ)
  assert.equal(caught.active.at(-1).data, 1)
  assert.ok(caught.receipts.at(-1).logs.post_recovery < 60)
  assert.equal(caught.casts.length, 0)
  const waiting = await fixture().run(hit + awaitPickup(early, 'bennett') + conditionalQ)
  assert.equal(waiting.casts.length, 1)
  assert.ok(waiting.casts[0].frame >= waiting.receipts[0].frame)
  assert.ok(waiting.casts[0].frame - waiting.receipts[0].frame < 5)
})

test('last-chance attacks are bounded and only attempted on field within two energy', async () => {
  const { pick, run } = fixture({ energy: 58 })
  const finish = lastChance(
    pick((p) => p.finish === 'bennett'),
    'bennett',
  )
  const script = 'bennett swap; ' + finish + conditionalQ
  const near = await run(script)
  assert.equal(near.attacks.length, 2)
  assert.ok(near.attacks.every((a) => a.char_index === 1))
  assert.ok(near.casts.every((d) => d.ready && d.value === 60))
  const offField = await run(finish + conditionalQ)
  assert.equal(offField.attacks.length, 0)
  const short = await fixture({ energy: 57 }).run(script)
  assert.equal(short.attacks.length, 0)
  assert.equal(short.casts.length, 0)
  const full = await fixture({ energy: 60 }).run(script)
  assert.equal(full.attacks.length, 0)
  assert.equal(full.casts.length, 1)
})

test('team-wide retries consider an empty Kaeya after Bennett fills, but skip an empty Skirk', async () => {
  for (const extra of ['kaeya', 'skirk']) {
    const { pick, run } = fixture({ extra, secondBurst: true, energy: 60, crit: -1 })
    const policy = pick((p) => p.catch === 'critical' && p.stages.yelan === 'exit' && p.hits === 2)
    const result = await run(hit + leaveTurn(policy, 'yelan'))
    assert.equal(result.procs.length, 0)
    assert.equal(result.attacks.length, extra === 'kaeya' ? 2 : 0)
    assert.equal(result.active.length, 1)
  }
})

test('special-resource and alternate-cost bursts never become ordinary catch or retry targets', () => {
  const ids = ['mavuika', 'skirk', 'flins', 'varesa']
  const weapons = {
    mavuika: 'favoniusgreatsword',
    skirk: 'favoniussword',
    flins: 'favoniuslance',
    varesa: 'favoniuscodex',
    bennett: 'favoniussword',
  }
  const member = (id) => ({ id, name: id, weapon: weapons[id] })
  const special = ids.map(member)
  const options = (team) =>
    recoveryOptions(team, {
      driver: team[0].id,
      order: team.slice(1).map((c) => c.id),
      script: team.map((c) => c.id + ' burst;').join('\n'),
      delay: 6,
    })
  assert.deepEqual(options(special), [])
  for (const id of ids) assert.equal(lastChance({ finish: id }, id), '')
  const mixed = options([...special.slice(0, 3), member('bennett')])
  assert.ok(mixed.length)
  for (const { policy } of mixed) {
    assert.deepEqual(policy.targets, ['bennett'])
    assert.deepEqual(policy.receivers, ['bennett'])
    for (const id of ids) assert.equal(awaitPickup(policy, id), '')
  }
})
