import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { axisExecutable } from '../lib/node/axis.ts'
import { traceVideo } from '../scripts/validate-video.ts'

function sample(
  driver: string,
  rotation: string,
  { hydro, opening = 'active danica; danica skill;' }: { hydro?: string; opening?: string } = {},
) {
  const config = `options iteration=1 duration=15 workers=1;
target lvl=100 resist=0.1 freeze_resist=0;
danica char lvl=90/90 cons=0 talent=1,9,10;
danica add weapon="favoniusgreatsword" refine=5 lvl=90/90;
${driver} char lvl=90/90 cons=0 talent=1,9,10;
${driver} add weapon="${driver === 'anastasya' ? 'chainbreaker' : 'thrillingtalesofdragonslayers'}" refine=5 lvl=90/90;
${
  hydro
    ? `${hydro} char lvl=90/90 cons=0 talent=1,9,10;
${hydro} add weapon="${hydro === 'barbara' ? 'thrillingtalesofdragonslayers' : 'hymnofthemaelstrom'}" refine=1 lvl=90/90;`
    : ''
}
${opening}
${rotation}
wait(950);`
  return traceVideo({ config, duration: 15, seed: 13 }, axisExecutable()).logs
}

test('达妮卡协同只在前台有效命中时出手，响应期和冷却各算一次', () => {
  for (const id of ['lisa', 'charlotte', 'barbara']) {
    const hits = sample(id, id + ' attack:19;').filter((l) => l.event === 'damage')
    const normals = hits.filter((h) => h.char_index === 1 && h.msg.startsWith('Normal '))
    assert.ok(normals.length >= 15, id)
    const expected = []
    let ready = 0
    for (const { frame } of normals) {
      if (id === 'barbara' || frame < ready) continue
      expected.push(frame + 7)
      ready = frame + 15 + 90
    }
    const actual = hits.filter((h) => h.msg === 'Skill (Coordinated)').map((h) => h.frame)
    assert.deepEqual(actual, expected, id)
  }
})

test('直接星超导按前台攻击处理，协同尚未就绪时不补发', () => {
  for (const delay of [84, 90]) {
    const hits = sample('anastasya', `anastasya skill[hold=1]; wait(${delay}); anastasya attack;`).filter(
      (l) => l.event === 'damage',
    )
    const start = hits.find((h) => h.msg === 'Skill (Hold)').frame
    const stellar = hits.find((h) => h.msg === 'Normal 0 (Stellar-Conduct)').frame
    const contacts = hits.filter((h) => h.msg === 'Skill (Coordinated)').map((h) => h.frame)
    if (delay === 84) {
      assert.ok(stellar - start >= 100 && stellar - start < 105)
      assert.deepEqual(contacts, [start + 7])
    } else {
      assert.ok(stellar - start > 105)
      assert.deepEqual(contacts, [start + 7, stellar + 10])
    }
  }
})

test('雷冰耗尽后下一跳水只挂底，后续冰命中再触发冻结与武器强化', () => {
  const logs = sample('charlotte', 'vodyanitsa skill; wait(30); charlotte attack:14;', { hydro: 'vodyanitsa' })
  const applied = logs.filter((l) => l.event === 'element' && l.msg === 'application')
  const i = applied.findIndex((l) => l.logs.abil === "Horn of Spring's Call")
  assert.ok(i > 1)
  const [ice, lightning, water, frozen] = applied.slice(i - 2, i + 2)
  assert.deepEqual(
    [ice, lightning, water, frozen].map((h) => h.logs.applied_ele),
    ['cryo', 'electro', 'hydro', 'cryo'],
  )
  assert.equal(lightning.logs.abil, 'Skill (Coordinated)')
  assert.ok(lightning.logs.existing.some((a) => a.startsWith('cryo:')))
  assert.equal(lightning.logs.after?.length ?? 0, 0)
  assert.deepEqual(
    water.logs.after.map((a) => a.split(':')[0]),
    ['hydro'],
  )
  assert.ok(frozen.logs.after.some((a) => a.startsWith('frozen:')))
  const proc = logs.filter((l) => l.logs.key === 'maelstrom-bonus').map((h) => h.frame)
  assert.ok(!proc.includes(water.frame))
  assert.ok(proc.includes(frozen.frame))
})

test('达妮卡普通战技保留冻结，入场战技命中同帧造成一次碎冰', () => {
  const frozen = (auras) => auras?.some((a) => a.startsWith('frozen:'))
  const plain = sample('charlotte', 'barbara attack; charlotte attack; danica skill;', {
    hydro: 'barbara',
    opening: 'active barbara;',
  })
  const strike = plain.find((l) => l.event === 'element' && l.msg === 'application' && l.logs.abil === 'Skill')
  assert.equal(strike.logs.applied_ele, 'electro')
  assert.ok(frozen(strike.logs.existing) && frozen(strike.logs.after))
  assert.ok(!plain.some((l) => l.event === 'damage' && l.msg === 'shatter'))

  const entry = sample('charlotte', 'charlotte attack:4,skill; barbara attack; danica swap;', { hydro: 'barbara' })
  const impact = entry.find((l) => l.event === 'damage' && l.msg === 'Skill Entry')
  const previous = entry.findLast((l) => l.event === 'element' && l.msg === 'application' && l.frame < impact.frame)
  assert.ok(frozen(previous.logs.after))
  const shatter = entry.filter((l) => l.event === 'damage' && l.msg === 'shatter')
  assert.deepEqual(
    shatter.map((l) => [l.char_index, l.frame]),
    [[0, impact.frame]],
  )
})
