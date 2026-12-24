import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { build } from '../shared/team/builds.ts'
import { initial } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { summary } from '../lib/simulation/summary.ts'
import { supportCombo } from '../lib/support-actions.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()

function config(variant, empty) {
  const team = ['durin', 'xingqiu', 'bennett', 'fischl'].map((id) =>
    build(
      catalog.characters.find((c) => c.id === id),
      catalog,
    ),
  )
  const { base } = prepare({ ...initial(catalog), team, duration: 20, iterations: 8, empty })
  return (
    base +
    `active durin;
while 1 {
  ${supportCombo('durin', variant).script}
  xingqiu attack:3;
}
`
  )
}

test('Durin defaults to white form and other characters use the regular planner', () => {
  assert.deepEqual(supportCombo('durin'), supportCombo('durin', 0))
  assert.equal(supportCombo('xingqiu', 1), null)
})

for (const [variant, skill, dragon] of [
  [0, 'Confirmation of Purity', 'Dragon of White Flame'],
  [1, 'Denial of Darkness', 'Dragon of Dark Decay'],
]) {
  test('Durin casts ' + dragon + ' after the corresponding skill follow-up', async () => {
    const {
      characters: [durin],
    } = summary(await simulate(config(variant, false)))
    assert.ok(durin.sources[skill] > 0)
    assert.ok(durin.sources[dragon] > 0)
    assert.equal(durin.actions.skill, variant === 0 ? 4 : 2)
  })

  test('Durin variant ' + variant + ' yields the field even with no starting energy', async () => {
    const result = summary(await simulate(config(variant, true)))
    assert.equal(result.duration, 20)
    assert.ok(result.characters[0].sources[skill] > 0)
    assert.ok(result.characters[1].actions.attack > 0)
  })
}
