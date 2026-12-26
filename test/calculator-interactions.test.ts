import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { moveMember } from '../shared/team/state.ts'
import { battleSettingsForm, validateBattleSettings } from '../ui/src/components/calculator/TeamDialogs.tsx'
import { isResultOf } from '../ui/src/hooks/useSimulation.ts'
import { commit, startHistory, undo } from '../ui/src/lib/history.ts'
import { historyShortcut } from '../ui/src/lib/shortcuts.ts'

const state = initial(catalog, '冰神双冰双雷')

test('a result is out of date after an edit and valid again once the edit is undone', () => {
  const pack = { stateKey: JSON.stringify(state) }
  const moved = commit(startHistory(state), moveMember(state, 0, 1))
  assert.equal(isResultOf(pack, moved.present), false)
  assert.equal(isResultOf(pack, undo(moved).present), true)
  // Moving the member back by hand is the same team too.
  assert.equal(isResultOf(pack, moveMember(moved.present, 1, 0)), true)
  assert.equal(isResultOf(null, state), false)
})

test('undo and redo shortcuts stay off while typing or while a dialog is open', () => {
  const page = (tagName = 'BODY', dialog = false) =>
    ({ activeElement: { tagName }, querySelector: () => (dialog ? {} : null) }) as any
  const key = { metaKey: false, ctrlKey: true, shiftKey: false, key: 'z' }
  assert.equal(historyShortcut(key, page()), 'undo')
  assert.equal(historyShortcut({ ...key, ctrlKey: false, metaKey: true }, page()), 'undo')
  assert.equal(historyShortcut({ ...key, shiftKey: true, key: 'Z' }, page()), 'redo')
  assert.equal(historyShortcut({ ...key, ctrlKey: false }, page()), null)
  assert.equal(historyShortcut({ ...key, key: 'y' }, page()), null)
  assert.equal(historyShortcut(key, page('INPUT')), null)
  assert.equal(historyShortcut(key, page('BUTTON', true)), null)
})

test('the battle settings form only differs from its team after an edit', () => {
  const form = battleSettingsForm(state, catalog.enemies)
  assert.equal(validateBattleSettings(form).firstError, '')
  assert.deepEqual(battleSettingsForm(structuredClone(state), catalog.enemies), form)
  assert.equal(form.duration, String(state.duration))
  const mixed = battleSettingsForm({ ...state, emptyById: { [state.team[0].id]: true } }, catalog.enemies)
  assert.equal(mixed.energyMode, 'mixed')
  assert.deepEqual(mixed.starts, ['empty', 'full', 'full', 'full'])
})
