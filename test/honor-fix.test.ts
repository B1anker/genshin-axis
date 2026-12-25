import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { effectWindows } from '../lib/effects.ts'
import { parseSample } from '../lib/sample.ts'
import { axisExecutable } from '../lib/node/axis.ts'
import { traceVideo } from '../scripts/validate-video.ts'

function play(sequence, cons = 6) {
  const input = { ...initial(catalog, '冰神双冰双雷'), duration: 30, iterations: 8 }
  input.team[0].cons = cons
  const { team, base } = prepare(input)
  const config = base + 'active anastasya; anastasya skill[hold=1], burst, ' + sequence + '; wait(710);\n'
  const trace = traceVideo({ config, seed: 1, duration: 1 }, axisExecutable())
  const { hits, actions } = parseSample(trace, team)
  const effects = effectWindows(trace, team, input.duration * 60)
  const by = (key) => effects.filter((e) => e.key === 'anastasya-' + key)
  return { actions, hits, by, fifth: hits.filter((h) => h.ability.startsWith('Normal 4')) }
}

test('C6 can interrupt the fifth wind-up without spending a teammate’s Doom', () => {
  const { actions, hits, by, fifth } = play(
    'attack:4,attack[cut=0],skill,skill[unseal=2],skill[unseal=3],skill[unseal=4]',
  )
  const start = actions.filter((a) => a.action === 'attack')[4].frame
  const skill = actions.find((a) => a.action === 'skill').frame
  assert.equal(skill - start, 16)
  assert.deepEqual(fifth, [])
  const release = start + 32
  assert.deepEqual(
    by('sealed').map((e) => e.end),
    Array(3).fill(release),
  )
  assert.deepEqual(
    by('a1-sealed').map((e) => [e.start, e.end]),
    Array(3).fill([release, release + 480]),
  )
  assert.deepEqual(
    actions.filter((a) => a.action.startsWith('unseal')).map((a) => a.action),
    ['unseal2', 'unseal3', 'unseal4'],
  )
  const third = hits.filter((h) => h.ability.startsWith('Doom 3'))
  assert.equal(third.length, 2)
  assert.match(third[0].ability, /C6/)
  assert.equal(third[0].frame, skill + 74)
  assert.doesNotMatch(third[1].ability, /C6/)
  assert.equal(by('burst-honor')[0].end, third[1].frame)
})

test('Four normals and a C6 skill alone do not finish the seal', () => {
  const { actions, hits, by } = play('attack:4,skill,attack:2')
  const extra = hits.find((h) => h.ability.includes('(C6)'))
  assert.ok(extra)
  const last = actions.filter((a) => a.action === 'attack').at(-1)
  assert.ok(extra.frame < last.frame)
  assert.equal(by('sealed')[0].end, last.frame)
})

test('An early C6 after N1 leaves the next uninterrupted chain intact', () => {
  const { actions, hits, by, fifth } = play('attack,skill,attack:5')
  assert.equal(hits.filter((h) => h.ability.includes('(C6)')).length, 1)
  assert.equal(fifth.length, 3)
  const last = actions.filter((a) => a.action === 'attack').at(-1)
  assert.equal(by('sealed')[0].end, last.frame + 32)
  assert.equal(by('sealed')[0].end, fifth[0].frame)
})

test('Only an actual wind-up cancel suppresses all three contacts', () => {
  const normal = play('attack:5')
  const frames = (r) => r.fifth.map((h) => h.frame)
  assert.equal(normal.fifth.length, 3)
  assert.deepEqual(frames(play('attack:4,attack[cut=0]')), frames(normal))
  assert.deepEqual(frames(play('attack:4,attack[cut=0]', 0)), frames(normal))
  for (const n of [1, 2]) {
    assert.deepEqual(frames(play('attack:4,attack[cut=' + n + ']')), frames(normal).slice(0, n))
  }
})

test('the three fourth-normal hitmarks are shared by C0 and C6', () => {
  for (const cons of [0, 6]) {
    const { actions, hits } = play('attack:5', cons)
    const start = actions.filter((a) => a.action === 'attack')[3].frame
    assert.deepEqual(
      hits.filter((h) => h.ability.startsWith('Normal 3')).map((h) => h.frame - start),
      [12, 27, 35],
    )
  }
})
