import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { engineDir } from '../lib/node/axis.ts'
import { firstDanceSteps } from '../scripts/validate-odette.ts'
import { offline } from '../scripts/validation/probe.ts'
import { fieldControls } from '../scripts/validation/field-controls.ts'
import { align } from '../scripts/validation/hit-replay.ts'

test('field annotations preserve grouped HUD reads, contact counts and per-character counters', () => {
  for (const [run, actor, n, total] of [
    ['sandrone-field', 'odette', 100, 5858551],
    ['sandrone-field', 'anastasya', 111, 10837221],
    ['sandrone-field', 'sandrone', 204, 21918235],
    ['vesna-c2', 'odette', 72, 4205584],
    ['vesna-c2', 'anastasya', 91, 3878553],
    ['vesna-p12', 'odette', 146, 4164247],
    ['vesna-p12', 'luminecryo', 117, 3125858],
  ] as const) {
    const lines = readFileSync(join(import.meta.dir, '../examples/validation/field-controls', run + '.tsv'), 'utf8')
      .trim()
      .split(/\r?\n/)
    assert.equal(lines.shift(), 'time\tactor\tability\tdamage\tinferred_crit')
    const rows = lines.map((s) => s.split('\t'))
    for (const [i, [time, , ability, value, marks]] of rows.entries()) {
      assert.ok(+time >= +(rows[i - 1]?.[0] ?? 0) && +value > 0)
      assert.equal(ability.split('|').length, marks.length)
      assert.match(marks, /^[01?]+$/)
    }
    const owned = rows.filter((r) => r[1] === actor)
    assert.equal(
      owned.reduce((s, r) => s + r[4].length, 0),
      n,
    )
    assert.equal(
      owned.reduce((s, r) => s + Number(r[3]), 0),
      total,
    )
  }
})

test('custom replay rosters keep identical skills on different actors independent', () => {
  const rows = [1, 1.1].map((t) => ({ t, id: 'luminecryo', ability: 'Normal 0', damage: 99 }))
  const contacts = [0, 1].map((index) => ({ index, frame: 60, ability: 'Normal 0', damage: index ? 1 : 99 }))
  const { pairs, extras } = align(rows, contacts, 60, ['odette', 'luminecryo'])
  assert.deepEqual(pairs, [contacts[1], null])
  assert.deepEqual(extras, [contacts[0]])
})

const native = join(engineDir(), process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust')
test.skipIf(!existsSync(native))(
  'Rust replays guard actor timing, stack windows and previously disputed hits without locking in known errors',
  () => {
    const controls = fieldControls(native)
    const byId = Object.fromEntries(controls.map((c) => [c.id, c]))
    assert.equal(Object.keys(byId).length, 4)
    for (const c of controls) {
      assert.match(c.source, /#[\da-f]{64}$/)
      assert.ok(Object.values({ ...c.metrics, ...c.marks }).every((x) => Number.isFinite(x) && x >= 0))
      for (const [k, v] of Object.entries(c.metrics)) {
        if (k.endsWith('.damage')) {
          const actor = k.split('.')[0]
          if (actor.startsWith('round')) continue
          assert.ok(v >= c.metrics[actor + '.maxDamage'])
          assert.ok(c.metrics[actor + '.frames'] >= c.metrics[actor + '.maxFrames'])
        }
      }
    }
    const sand = byId['sandrone-field']
    assert.ok(sand.metrics.stackWindows <= 4)
    const windows = Object.entries(sand.marks).filter(([k]) => k.startsWith('pulse.') && k.endsWith('.error'))
    assert.equal(windows.length, 23)
    assert.equal(
      windows.reduce((s, [, d]) => s + d, 0),
      sand.metrics.stackError,
    )
    assert.ok(sand.metrics.landmark <= 82303)
    assert.equal(sand.metrics['sandrone.missing'], 0)
    assert.equal(sand.metrics['sandrone.extra'], 0)
    for (const c of [sand, byId['vesna-c2']])
      for (const id of ['odette', 'anastasya']) {
        assert.equal(c.metrics[id + '.missing'], 0)
        assert.equal(c.metrics[id + '.extra'], 0)
      }
    assert.ok(byId['vesna-c2'].metrics.landmark <= 390)
    const p12 = byId['vesna-p12']
    assert.equal(p12.metrics.roundGaps, 0)
    assert.equal(p12.metrics['luminecryo.missing'], 0)
    assert.ok(p12.metrics['odette.missing'] <= 1)
    assert.ok(p12.metrics.landmark <= 5)
    const p1 = byId['ice-p1']
    assert.equal(Object.keys(p1.marks).filter((k) => k.endsWith('.frames')).length, 34)
    assert.ok(p1.metrics['anastasya.missing'] <= 1)
    assert.ok(!Object.keys(p1.metrics).some((k) => k.endsWith('.extra')))
  },
  30000,
)

test('delaying the first transfer keeps two stacks on the first Wing in the five readable C6 rounds', () => {
  const [old, fresh] = firstDanceSteps(offline({ delayOdetteTransfer: true }))
  assert.deepEqual([old.id, fresh.id], ['old', 'new'])
  // The last new round has no reliable stack reading. Do not infer its value.
  const visible = [...old.rounds, ...fresh.rounds.slice(0, 2)]
  assert.equal(visible.length, 5)
  for (const steps of visible) {
    assert.deepEqual(
      steps.map((h) => [h.step, h.stacks]),
      [
        ['Plume', 3],
        ['Wing', 2],
      ],
    )
  }
}, 120000)
