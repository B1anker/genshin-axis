import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { parseImport } from '../shared/team/importer.ts'
import { initial } from '../shared/team/settings.ts'
import { makeSlotDraft, resolveTeamDraft } from '../ui/src/components/calculator/member-draft.ts'

test('a trial edit preserves untouched preset builds and does not schedule any roster writes', () => {
  const { team } = initial(catalog, '冰神双冰双雷')
  const original = structuredClone(team)
  const slots = team.map((member) => makeSlotDraft(member, member.id))
  slots[0].draft.cons = '1'

  const trial = resolveTeamDraft(team, slots, catalog)
  assert.deepEqual(trial.dirtySlots, [true, false, false, false])
  assert.equal(trial.team[0].cons, 1)
  for (let i = 1; i < team.length; i++) assert.equal(trial.team[i], team[i])
  assert.deepEqual(trial.rosterBuilds, [])
  assert.deepEqual(team, original)

  const optedIn = resolveTeamDraft(team, slots, catalog, [team[0].id])
  assert.deepEqual(optedIn.rosterBuilds, [trial.team[0]])
})

test('reverting an edit ignores normalized defaults even with roster saving enabled', () => {
  const { team } = initial(catalog, '冰神双冰双雷')
  const slots = team.map((member) => makeSlotDraft(member, member.id))
  slots[2].draft.hp = '50'
  assert.deepEqual(resolveTeamDraft(team, slots, catalog).dirtySlots, [false, false, true, false])
  slots[2].draft.hp = '100'

  const reverted = resolveTeamDraft(team, slots, catalog, [team[2].id])
  assert.equal(reverted.team, team)
  assert.deepEqual(reverted.dirtySlots, [false, false, false, false])
  assert.deepEqual(reverted.rosterBuilds, [])
})

test('saving imported builds includes only the characters with outstanding changes', () => {
  const characters = ['RaidenShogun', 'Xiangling', 'Bennett', 'Xingqiu'].map((key) => ({ key }))
  const team = parseImport({ characters }, catalog).characters.map((entry) => entry.build)
  const slots = team.map((member) => makeSlotDraft(member, member.id))
  slots[0].draft.cons = '2'
  slots[2].draft.talents[0] = '7'

  const trial = resolveTeamDraft(team, slots, catalog)
  assert.deepEqual(trial.rosterBuilds, [])
  assert.deepEqual(trial.dirtySlots, [true, false, true, false])
  assert.deepEqual(resolveTeamDraft(team, slots, catalog, [team[0].id]).rosterBuilds, [])
  const approvedIds = [team[0].id, team[2].id]
  const optedIn = resolveTeamDraft(team, slots, catalog, approvedIds)
  assert.deepEqual(optedIn.rosterBuilds, [trial.team[0], trial.team[2]])

  slots[0].draft.cons = String(team[0].cons)
  assert.deepEqual(resolveTeamDraft(team, slots, catalog, approvedIds).rosterBuilds, [])
  const partial = resolveTeamDraft(team, slots, catalog, [team[2].id])
  assert.deepEqual(partial.rosterBuilds, [trial.team[2]])
  assert.equal(partial.team[0], team[0])
})
