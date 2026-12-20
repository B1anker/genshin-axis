import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../public/settings.ts'
import { build } from '../public/builds.ts'
import { abilityName } from '../public/ability-names.ts'
import { allowedSwitches, switches } from '../public/mechanics.ts'
import { prepare } from '../lib/config.ts'

test('revelation toggles survive a save round-trip and are sent to the character that owns them', () => {
  for (const id of ['wriothesley','cyno','yumemizukimizuki']) {
    const state = initial(catalog,'雷神国家队')
    state.team[0] = build(catalog.characters.find(c => c.id === id)!,catalog)
    assert.ok(switches(id,'kqm').revelation && allowedSwitches(id).revelation)
    state.team[0].unlocks = {revelation:false}
    const copy = JSON.parse(JSON.stringify(state))
    const {base} = prepare(copy,'kqm')
    assert.equal(base.split('revelation=0').length,2)
    assert.ok(base.split('\n').some(line=>line.startsWith(id+' char ') && line.includes('revelation=0')))
    assert.deepEqual(copy,state)
  }
  assert.equal(abilityName('wriothesley','Normal 5'), '第 5 段')
  assert.equal(abilityName('wriothesley','Normal 5 (Enhanced) (C6) (Stellar-Conduct)'), '强化斥逐拳·六命 · 星超导')
})
