import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { isTeamState } from '../shared/team/schema.ts'
import { assembleParty, fillPartySlot, withParty } from '../ui/src/lib/party-picker.ts'
import { commit, startHistory, undo } from '../ui/src/lib/history.ts'
import { CalculatorHeader } from '../ui/src/components/calculator/CalculatorHeader.tsx'

test('the header exposes four-person composition beside import', () => {
  const html = renderToStaticMarkup(
    createElement(CalculatorHeader, {
      presetName: '冰神双冰双雷',
      element: 'cryo',
      runtime: { mode: 'native' },
      wasm: false,
      onCompose() {},
      onPreset() {},
      onImport() {},
      onArchive() {},
      onHelp() {},
    }),
  )
  assert.match(html, /aria-label="一次选四人"[\s\S]*>组队<\/span>[\s\S]*aria-label="导入配装"/)
})

test('four picks fill the first vacant slot and never admit a duplicate or two Travelers', () => {
  const slots = ['aethercryo', '', 'bennett', 'xingqiu']
  assert.equal(fillPartySlot(slots, 'bennett'), slots)
  assert.equal(fillPartySlot(slots, 'lumineanemo'), slots)
  const full = fillPartySlot(slots, 'xiangling')
  assert.deepEqual(full, ['aethercryo', 'xiangling', 'bennett', 'xingqiu'])
  assert.equal(fillPartySlot(full, 'hutao'), full)
  assert.equal(slots[1], '')
  const state = initial(catalog)
  assert.equal(assembleParty(state, slots, catalog), null)
  assert.equal(assembleParty(state, full.slice(1), catalog), null)
  assert.equal(assembleParty(state, full.with(1, 'lumineanemo'), catalog), null)
  assert.equal(assembleParty(state, full.with(2, 'xingqiu'), catalog), null)
  assert.equal(assembleParty(state, full.with(1, 'not-a-character'), catalog), null)
})

test('synchronizing builds preserves battle settings, while imported team options override them', () => {
  const state = initial(catalog, '雷神国家队')
  state.driver = 'raidenshogun'
  state.empty = true
  state.emptyById = { raidenshogun: false, xingqiu: true }
  const synced = withParty(
    state,
    state.team.map((member) => ({ ...member, cons: 1 })),
  )
  assert.equal(synced.driver, state.driver)
  assert.deepEqual(synced.emptyById, state.emptyById)
  const { team } = initial(catalog, '胡桃双水')
  const imported = withParty(state, team)
  assert.equal(imported.driver, '')
  assert.deepEqual(imported.emptyById, { xingqiu: true })
  const explicit = withParty(state, team, { empty: false, duration: 90, enemyLevel: 95 })
  assert.equal(explicit.empty, false)
  assert.deepEqual(explicit.emptyById, {})
  assert.equal(explicit.duration, 90)
  assert.equal(explicit.enemy.level, 95)
  assert.equal(state.enemy.level, 100)
})

test('a batch uses the live build first and saved builds only for new members, with a single undo', () => {
  const state = initial(catalog, '雷神国家队')
  state.driver = 'raidenshogun'
  state.emptyById = { raidenshogun: true, bennett: true }
  const retained = state.team[0]
  retained.cons = 1
  const [hutao, yelan] = initial(catalog, '胡桃双水').team
  const roster = { hutao: { build: { ...hutao, cons: 2 } }, raidenshogun: { build: { ...retained, cons: 3 } } }
  const ids = ['hutao', 'xingqiu', 'raidenshogun', yelan.id]
  const next = assembleParty(state, ids, catalog, roster)
  assert.ok(isTeamState(next, catalog))
  assert.deepEqual(
    next.team.map((m) => m.id),
    ids,
  )
  assert.equal(next.team[2], retained)
  assert.equal(next.team[0].cons, 2)
  assert.notEqual(next.team[0], roster.hutao.build)
  assert.equal(next.driver, 'raidenshogun')
  assert.deepEqual(next.emptyById, { raidenshogun: true })
  assert.deepEqual(undo(commit(startHistory(state), next)).present, state)
  assert.deepEqual(state.emptyById, { raidenshogun: true, bennett: true })
  const replaced = assembleParty(state, ids.with(2, 'zhongli'), catalog)
  assert.equal(replaced.driver, '')
  assert.deepEqual(replaced.emptyById, {})
  assert.equal(replaced.team[0].cons, 0)
})
