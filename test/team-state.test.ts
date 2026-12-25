import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import recording from '../public/recording-team.json' with { type: 'json' }
import { initial, presets } from '../shared/team/settings.ts'
import { conditionsOf, moveMember, presetNameOf, recordingName, replaceMember } from '../shared/team/state.ts'
import { commit, redo, startHistory, undo } from '../ui/src/lib/history.ts'

test('a team is named after its preset until a member changes', () => {
  for (const name of Object.keys(presets)) assert.equal(presetNameOf(initial(catalog, name), recording as any), name)
  assert.equal(presetNameOf(recording as any, recording as any), recordingName)
  const other = replaceMember(initial(catalog, '胡桃双水'), 0, initial(catalog, '火神融化').team[0])
  assert.equal(presetNameOf(other, recording as any), '')
})

test('replacing a member drops the driver and energy settings that belonged to it', () => {
  const state = { ...initial(catalog, '胡桃双水'), driver: 'hutao', emptyById: { hutao: true, yelan: true } }
  const slot = state.team.findIndex((c) => c.id === 'hutao')
  const swapped = replaceMember(state, slot, { id: 'mavuika' })
  assert.equal(swapped.driver, '')
  assert.deepEqual(swapped.emptyById, { yelan: true })
  assert.deepEqual(state.emptyById, { hutao: true, yelan: true })

  const technique = { ...state, team: state.team.map((c, i) => (i === slot ? { ...c, technique: 'fast' } : c)) }
  const edited = replaceMember(technique, slot, { id: 'hutao', cons: 6 })
  assert.equal(edited.driver, 'hutao')
  assert.deepEqual(edited.team[slot], { id: 'hutao', cons: 6, technique: 'fast' })
})

test('moving members keeps the battle conditions, and each condition is told apart', () => {
  const state = initial(catalog, '胡桃双水')
  const ids = state.team.map((c) => c.id)
  assert.deepEqual(
    moveMember(state, 0, 2).team.map((c) => c.id),
    [ids[1], ids[2], ids[0], ids[3]],
  )
  assert.equal(conditionsOf(moveMember(state, 0, 2)), conditionsOf(state))
  assert.equal(conditionsOf({ ...state, polestarMs: 4000 }), conditionsOf(state))
  for (const patch of [{ duration: 1 }, { deep: true }, { empty: true }, { driver: 'hutao' }, { delay: 99 }])
    assert.notEqual(conditionsOf({ ...state, ...patch }), conditionsOf(state))
})

test('undo and redo walk the same steps and a new edit forgets the redone ones', () => {
  let history = startHistory(0)
  assert.equal(undo(history), history)
  for (let i = 1; i <= 25; i++) history = commit(history, i)
  assert.equal(history.past.length, 20)
  history = undo(undo(history))
  assert.equal(history.present, 23)
  assert.equal(redo(history).present, 24)
  assert.equal(redo(redo(redo(history))).present, 25)
  history = commit(history, 99)
  assert.deepEqual(history.future, [])
  assert.equal(undo(history).present, 23)
})
