import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { abilityName } from '../shared/combat/ability-names.ts'
import { allowedSwitches, switches } from '../shared/team/mechanics.ts'
import { prepare } from '../lib/config.ts'

test('revelation toggles survive a save round-trip and are sent to the character that owns them', () => {
  for (const id of ['beidou', 'wriothesley', 'cyno', 'yumemizukimizuki']) {
    const state = initial(catalog, '雷神国家队')
    state.team[0] = build(catalog.characters.find((c) => c.id === id)!, catalog)
    assert.ok(switches(id).revelation && allowedSwitches(id).revelation)
    state.team[0].unlocks = { revelation: false }
    const copy = JSON.parse(JSON.stringify(state))
    const { base } = prepare(copy)
    assert.equal(base.split('revelation=0').length, 2)
    assert.ok(base.split('\n').some((line) => line.startsWith(id + ' char ') && line.includes('revelation=0')))
    assert.deepEqual(copy, state)
  }
  assert.equal(abilityName('wriothesley', 'Normal 5'), '第 5 段')
  assert.equal(abilityName('wriothesley', 'Normal 5 (Enhanced) (C6) (Stellar-Conduct)'), '强化斥逐拳·六命 · 星超导')
})

test('Beidou talent data regenerates exactly and explicit hold reaches the CLI', async () => {
  const { readFileSync } = await import('node:fs')
  const { beidouTalents } = await import('../scripts/talents.ts')
  const { simulate } = await import('../lib/node/engine.ts')
  assert.equal(
    readFileSync(new URL('../engine/internal/characters/beidou/talents_gen.go', import.meta.url), 'utf8'),
    beidouTalents(),
  )
  const state = initial(catalog, '雷神国家队')
  state.team[0] = build(catalog.characters.find((c) => c.id === 'beidou')!, catalog)
  const prefix = prepare(state).base + 'active beidou; beidou skill'
  const cast = (params: string) => simulate(prefix + params + '; wait(400);', true, undefined, true, '41')
  for (const [params, frame, ability] of [
    ['', 23, 'Tidecaller'],
    ['[hold=48]', 71, 'Tidecaller (Level 1)'],
    ['[counter=2]', 23, 'Tidecaller (Level 2)'],
  ] as const) {
    const raw = await cast(params)
    const hit = raw.logs.find((e) => e.event === 'damage' && e.msg === ability)
    const start = raw.logs.find((e) => e.event === 'action' && e.logs.action === 'skill')
    assert.equal(hit.frame - start.frame, frame)
  }
  await assert.rejects(cast('[unrelated=1]'), /unrelated/)
})
