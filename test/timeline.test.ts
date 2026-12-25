import { beforeAll, describe, test } from 'bun:test'
import assert from 'node:assert/strict'
import { verifyRuntime as verify } from '../lib/node/axis.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { matchesReplay } from '../lib/replay.ts'
import { effectWindows } from '../lib/effects.ts'
import { parseSample } from '../lib/sample.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import {
  actionTitle,
  atFrame,
  collapseActions,
  turns,
  turnLabel,
  effectRows,
  resistanceNotes,
} from '../shared/combat/timeline.ts'

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' ≠ ' + b)

describe('same-seed CLI replay preserves dual-target hits, four panels and effect boundaries', () => {
  let input: any, team: any, sample: any, trace: any, actions: any, hits: any, effects: any

  beforeAll(async () => {
    verify()
    input = initial(catalog, '草行久超绽放')
    input.duration = 40
    input.enemy.count = 2
    const prepared = prepare(input)
    team = prepared.team
    // Rotate through all four recipients, then stay idle until both the field
    // and the last refreshed Deepwood debuff have actually expired.
    const config =
      prepared.base +
      `active nahida;
nahida skill, burst;
xingqiu burst, skill;
yelan skill, burst;
kukishinobu skill;
nahida attack:4;
wait(2400);
`
    sample = await simulate(config, true, undefined, true)
    trace = sample.replay
    assert.ok(!trace.warning, trace.warning)
    assert.equal(trace.frames, input.duration * 60)
    ;({ actions, hits } = parseSample(sample, team))
    effects = effectWindows({ ...sample, ...trace }, team, trace.frames)
  })

  test('the real seed reproduces ordered hits and actions, and differences fail validation', () => {
    assert.match(sample.seed, /^\d+$/)
    assert.ok(hits.some((h) => h.reaction === 'hyperbloom'))
    assert.ok(matchesReplay(sample, trace))
    const logs = trace.logs.slice()
    const hit = logs.findIndex((e) => e.event === 'damage' && e.logs.damage > 0 && e.logs.target === 2)
    assert.ok(hit >= 0)
    const original = logs[hit]
    logs[hit] = { ...original, logs: { ...original.logs, damage: original.logs.damage + 1 } }
    assert.equal(matchesReplay(sample, { logs }), false)
    logs[hit] = { ...original, logs: { ...original.logs, target: 1 } }
    assert.equal(matchesReplay(sample, { logs }), false)
    logs[hit] = original
    const swap = logs.findIndex((e) => e.event === 'action' && e.logs.action === 'swap')
    assert.ok(swap >= 0)
    logs[swap] = { ...logs[swap], frame: logs[swap].frame + 1 }
    assert.equal(matchesReplay(sample, { logs }), false)
  })

  test('Deepwood lowers only Dendro resistance and expires independently on each enemy', () => {
    assert.deepEqual(Object.keys(trace.enemies), ['1', '2'])
    const dm = effects.filter((e) => e.key === 'dm-4pc')
    assert.equal(dm.length, 2)
    assert.deepEqual(new Set(dm.map((e) => e.target)), new Set([1, 2]))
    for (const e of dm) {
      assert.equal(e.source, 0)
      assert.ok(e.start > 0 && e.end < trace.frames)
      const series = trace.enemies[e.target]
      const before = atFrame(series, e.start - 1)
      const expected = before.slice()
      // The observer stores defense at slot 0 and Dendro resistance at 3.
      near(before[3], input.enemy.res.dendro / 100)
      expected[3] -= 0.3
      assert.deepEqual(atFrame(series, e.start), expected)
      assert.deepEqual(atFrame(series, e.end - 1), expected)
      assert.deepEqual(atFrame(series, e.end), before)
    }
    const rows = effectRows(dm, 0, trace.frames)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].items.length, 2)
    assert.equal(rows[0].spans.length, 1)
  })

  test('the triggering hit uses pre-shred resistance even though the frame ends with Deepwood', () => {
    const f = effects.find((e) => e.key === 'dm-4pc').start
    const first = hits.filter((h) => h.frame === f && h.element === 'dendro')
    assert.deepEqual(new Set(first.map((h) => h.target)), new Set([1, 2]))
    first.forEach((h) => near(h.calc.res, 0.1))
    const note = resistanceNotes(trace, f, first)
    assert.match(note, /目标 1 · 草抗在命中时为 10%，帧末为 -20%/)
    assert.match(note, /目标 2 · 草抗在命中时为 10%，帧末为 -20%/)
    assert.equal(resistanceNotes(trace, f + 1, first), '')
  })

  test('only the current character receives Nahida’s actual EM share, including swap frames', () => {
    assert.equal(trace.players.length, 4)
    const opening = trace.players.map((series, i) => {
      assert.equal(series[0].frame, 0)
      const { stats, hp, energy } = atFrame(series, 0)
      assert.equal(stats.length, 26)
      assert.ok(stats.every(Number.isFinite) && hp > 0 && Number.isFinite(energy))
      assert.equal(sample.character_details[i].name, team[i].id)
      near(stats[5], sample.character_details[i].snapshot[5])
      near(stats[8], sample.character_details[i].snapshot[8])
      return stats[8]
    })
    const bonus = Math.min(250, Math.max(...opening) * 0.25)
    const shares = effects.filter((e) => e.key === 'nahida-a1')
    assert.deepEqual(
      shares.map((e) => e.recipient),
      [0, 1, 3, 2, 0],
    )
    assert.ok(shares.every((e) => e.source === 0 && e.kind === 'skill'))
    assert.ok(shares[0].start > 0 && shares.at(-1).end < trace.frames)
    const swaps = actions.filter((a) => a.action === 'swap')
    assert.deepEqual(
      shares.slice(1).map((e) => e.start),
      swaps.map((a) => a.frame),
    )
    for (let frame = 0; frame < trace.frames; frame++) {
      const active = atFrame(trace.active, frame)
      const on = shares.filter((e) => e.start <= frame && frame < e.end)
      const buffed = frame >= shares[0].start && frame < shares.at(-1).end
      assert.equal(on.length, buffed ? 1 : 0)
      if (buffed) assert.equal(on[0].recipient, active)
      for (const [i, series] of trace.players.entries())
        near(atFrame(series, frame).stats[8], opening[i] + (buffed && i === active ? bonus : 0))
    }
  })
})

test('atFrame uses the last recorded change without looking ahead or interpolating', () => {
  const series = [
    { frame: 3, data: 2 },
    { frame: 10, data: 0 },
    { frame: 11, data: 3 },
  ]
  assert.equal(atFrame([], 0), undefined)
  assert.equal(atFrame(series, 2), undefined)
  assert.equal(atFrame(series, 9), 2)
  assert.equal(atFrame(series, 10), 0)
  assert.equal(atFrame(series, 999), 3)
})

test('short actions survive swaps and page edges without counting attacks on both pages', () => {
  const actions = [
    [295, 0, 'swap'],
    [295, 0, 'skill'],
    [297, 1, 'swap'],
    [298, 1, 'hold'],
    [304, 2, 'swap'],
    [304, 2, 'attack'],
    [599, 2, 'attack'],
    [600, 2, 'attack'],
    [601, 2, 'attack'],
    [602, 2, 'dash'],
    [899, 3, 'swap'],
    [900, 3, 'burst'],
  ].map(([frame, index, action]) => ({ frame, index, action }))
  const result = turns(actions, 900)
  assert.deepEqual(
    result.map((g) => [g.index, g.start, g.end]),
    [
      [0, 295, 297],
      [1, 297, 304],
      [2, 304, 899],
      [3, 899, 900],
    ],
  )
  assert.equal(turnLabel(result[0], 0, 300), 'E')
  assert.equal(turnLabel(result[1], 0, 300), '长E')
  assert.equal(turnLabel(result[1], 300, 600), '续长E')
  assert.equal(turnLabel(result[2], 300, 600), 'A×2')
  assert.equal(turnLabel(result[2], 600, 900), 'A×2 冲')
  assert.equal(turnLabel(result[3], 600, 900), '切')
})

test('Danica guards on re-entry before her manual E, even if the replay ends before impact', async () => {
  const input = { ...initial(catalog, '冰神双冰双雷'), duration: 30, iterations: 8 }
  const { base, team } = prepare(input)
  const sample = await simulate(
    base +
      `active danica;
danica skill;
anastasya skill[hold=1], attack:3;
wait(960);
danica skill;
wait(1800);
`,
    true,
    undefined,
    true,
  )
  assert.ok(!sample.replay.warning, sample.replay.warning)
  for (const { logs } of [sample, sample.replay]) {
    const shield = logs.find((e) => e.event === 'shield' && e.msg === 'shield added' && e.logs.name === 'Danica Skill')
    assert.ok(shield && logs.some((e) => e.msg === 'Skill Entry' && e.frame > shield.frame))
    const { actions } = parseSample({ logs }, team)
    const turnsInOrder = turns(actions, input.duration * 60)
    assert.equal(turnLabel(turnsInOrder[0]), 'E')
    const guard = turnsInOrder.at(-1)
    assert.equal(turnLabel(guard), '自动盾 E')
    assert.deepEqual(
      guard.actions.map((a) => a.action),
      ['skill', 'skill'],
    )
    assert.deepEqual(collapseActions(guard.actions).map(actionTitle), ['护持之志（切入自动开盾）', '战技'])
    assert.equal(guard.actions[0].frame, shield.frame)
    const cut = parseSample({ logs: logs.filter((e) => e.frame <= shield.frame) })
    assert.equal(turnLabel(turns(cut.actions, shield.frame + 1).at(-1)), '自动盾')
  }
})

test('on-field guard is a manual E and hitlag or a different actor cannot create a second guard', () => {
  const status = (frame, msg) => ({ event: 'status', frame, char_index: 1, msg, logs: { key: 'danica-maid-defend' } })
  const skill = (frame, char_index) => ({ event: 'action', frame, char_index, logs: { action: 'skill' } })
  const { actions } = parseSample({
    logs: [
      status(1, 'status mod added'),
      skill(1, 1),
      status(61, 'mod extended'),
      skill(61, 1),
      status(121, 'status mod added'),
      skill(121, 0),
      skill(180, 0),
    ],
  })
  const [guard, other] = turns(actions, 240)
  assert.equal(turnLabel(guard), 'E开盾 E')
  assert.equal(turnLabel(other), 'E×2')
})
