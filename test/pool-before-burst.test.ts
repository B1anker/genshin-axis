import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { plans } from '../lib/planner.ts'
import { timingVariants } from '../lib/optimizer.ts'
import { simulate } from '../lib/node/engine.ts'

// Use the same build, starting balance and particle travel for both runs.
// Only the optimizer's bounded-wait variant may change the action script.
const weapons = {
  anastasya: 'slingshot',
  xiao: 'blacktassel',
  raidenshogun: 'blacktassel',
  yaemiko: 'emeraldorb',
  barbara: 'emeraldorb',
  qiqi: 'lionsroar',
  noelle: 'debateclub',
}
const party = (id) => [id, 'qiqi', 'barbara', 'noelle'].map((id) => ({ id, name: id }))
function variants(plan, team, id) {
  const characters = team.map(({ id }) => ({ id, actions: { skill: 1, burst: 1 } }))
  return timingVariants({ ...plan, characters }, team, {
    energy: [{ id, cd: 0, wait: 110, deficit: 18 }],
    aura: [],
    reactions: [],
  }).filter((p) => p.kind === 'energy')
}

async function compare(id, energy, delay = 100) {
  const support = ['raidenshogun', 'yaemiko'].includes(id)
  const team = party(id)
  const base = plans(team).find(
    (p) => p.driver === (support ? 'qiqi' : id) && p.title === (support ? '集中爆发' : '短轴快切'),
  )
  const [pooled] = variants(base, team, id)
  assert.ok(pooled)
  assert.doesNotMatch(base.script, /let check/)
  assert.ok(pooled.script.indexOf('wait(5)') < pooled.script.indexOf('.' + id + '.burst.ready'))
  const config = `options iteration=4 duration=20 workers=2 swap_delay=12;
target lvl=100 resist=0.1 pos=0,0 radius=0.75;
${team
  .map(
    ({ id }, i) => `${id} char lvl=90/90 cons=0 talent=9,9,9 +params=[start_energy=${i ? 0 : energy}];
${id} add weapon="${weapons[id]}" refine=1 lvl=90/90;`,
  )
  .join('\n')}
set_particle_delay("${id}",${delay});
`
  async function run(plan) {
    const { replay } = await simulate(config + plan.script + '\n', true, undefined, true)
    assert.ok(!replay.warning, replay.warning)
    const decisions = replay.decisions.filter((d) => d.index === 0)
    const actions = replay.logs.filter((e) => e.event === 'action' && e.char_index === 0 && e.logs.action)
    const pickup = replay.logs.find((e) => e.msg === 'particle' && e.char_index === 0 && e.logs.source === id)
    const casts = decisions.filter((d) => d.cast)
    assert.ok(casts.every((d) => d.ready && d.value >= d.need && d.until <= d.frame))
    return { check: decisions[0], cast: casts[0], pickup, actions }
  }
  return Promise.all([run(base), run(pooled)])
}

for (const [id, start, delay] of [
  ['anastasya', 36, 100],
  ['xiao', 60, 100],
  ['yaemiko', 89, 45],
] as [string, number, number][]) {
  test(id + ' waits before the guarded combo, then starts Q on the first poll after pickup', async () => {
    const [base, pooled] = await compare(id, start, delay)
    assert.equal(base.check.ready, false)
    assert.ok(base.check.frame < pooled.pickup.frame)
    assert.equal(pooled.check.ready, true)
    assert.ok(pooled.cast.frame >= pooled.pickup.frame && pooled.cast.frame < pooled.pickup.frame + 5)
    assert.ok(pooled.cast.frame < base.cast.frame)
    assert.ok(pooled.actions.every((e) => e.frame >= pooled.cast.frame || ['swap', 'skill'].includes(e.logs.action)))
  })
}

test('Raiden and Xiao skip the combo after the limit and Xiao uses his normal fallback', async () => {
  for (const [id, start] of [
    ['raidenshogun', 89],
    ['xiao', 60],
  ]) {
    const [base, pooled] = await compare(id, start, 700)
    assert.equal(pooled.check.frame - base.check.frame, 115)
    assert.equal(pooled.check.ready, false)
    if (id === 'xiao')
      assert.ok(pooled.actions.some((e) => e.frame === pooled.check.frame && e.logs.action === 'attack'))
    else
      assert.deepEqual(
        pooled.actions.filter((e) => e.frame < pooled.check.frame + 120).map((e) => e.logs.action),
        ['skill'],
      )
  }
})

test('a large deficit skips waiting and special resource checks cannot be replaced by ordinary pooling', async () => {
  const [base, pooled] = await compare('anastasya', 0)
  assert.equal(base.check.frame, pooled.check.frame)
  assert.equal(pooled.check.ready, false)
  for (const id of ['skirk', 'mavuika', 'varesa', 'flins']) {
    const team = party(id)
    for (const p of plans(team)) {
      assert.equal(p.adjust({ poolQ: { id, frames: 115, deficit: 18 } }).script, p.script)
      assert.deepEqual(variants(p, team, id), [])
    }
  }
})
