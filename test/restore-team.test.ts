import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import recording from '../public/recording-team.json' with { type: 'json' }
import { build } from '../shared/team/builds.ts'
import { isTeamState, readBaseline, restoreTeam } from '../shared/team/schema.ts'
import { initial, presets } from '../shared/team/settings.ts'
import { CrashNotice, ErrorBoundary } from '../ui/src/components/common/ErrorBoundary.tsx'

const team = () => structuredClone(initial(catalog, '冰神双冰双雷')) as any
const fallback = initial(catalog, '雷神国家队')
const changed = (edit: (state: any) => void) => {
  const state = team()
  edit(state)
  return state
}

test('every bundled team and character can be stored and read back unchanged', () => {
  for (const name of Object.keys(presets)) {
    const stored = JSON.parse(JSON.stringify(initial(catalog, name)))
    assert.equal(restoreTeam(stored, catalog, fallback), stored, name)
  }
  assert.ok(isTeamState(recording, catalog))
  for (const c of catalog.characters)
    assert.ok(isTeamState({ ...team(), team: Array(4).fill(build(c, catalog)) }, catalog), c.id)
})

test('teams from before some settings existed, or with a value to correct, are kept', () => {
  const older = changed((s) => {
    for (const key of ['driver', 'deep', 'empty', 'emptyById', 'particleDelay', 'polestarMs']) delete s[key]
    delete s.enemy.immune
    for (const c of s.team) for (const key of ['hp', 'unlocks', 'technique']) delete c[key]
  })
  assert.equal(restoreTeam(older, catalog, fallback), older)
  const tooHigh = changed((s) => (s.team[0].cons = 9))
  assert.equal(restoreTeam(tooHigh, catalog, fallback), tooHigh)
})

test('a stored team the page could not draw is replaced instead', () => {
  const unreadable: [string, any][] = [
    ['nothing', null],
    ['text', 'team'],
    ['list', []],
    ['no team', changed((s) => delete s.team)],
    ['three members', changed((s) => s.team.pop())],
    ['empty slot', changed((s) => (s.team[1] = null))],
    ['unknown character', changed((s) => (s.team[0].id = 'renamed'))],
    ['unknown weapon', changed((s) => (s.team[0].weapon = 'renamed'))],
    ['no talents', changed((s) => delete s.team[0].talents)],
    ['no pieces', changed((s) => delete s.team[0].pieces)],
    ['broken piece', changed((s) => (s.team[0].pieces[2] = { main: 'em' }))],
  ]
  for (const [name, value] of unreadable) {
    assert.equal(isTeamState(value, catalog), false, name)
    assert.equal(restoreTeam(value, catalog, fallback), fallback, name)
  }
})

test('unreadable settings do not cost the user the team', () => {
  for (const edit of [(s) => delete s.enemy, (s) => delete s.enemy.res, (s) => (s.duration = '60')]) {
    const stored = changed(edit)
    const restored = restoreTeam(stored, catalog, fallback)
    assert.equal(restored.team, stored.team)
    assert.equal(restored.enemy, fallback.enemy)
    assert.ok(isTeamState(restored, catalog))
  }
})

test('a baseline keeps its numbers when only its team is unreadable', () => {
  const numbers = { names: 'A', dps: 1 }
  const complete = { ...numbers, state: team() }
  assert.equal(readBaseline(complete, catalog), complete)
  assert.equal(readBaseline(numbers, catalog), numbers)
  assert.deepEqual(readBaseline({ ...numbers, state: { team: [] } }, catalog), numbers)
  for (const value of [null, 'A', [], {}, { names: 'A', dps: null }]) assert.equal(readBaseline(value, catalog), null)
})

test('a page that cannot be drawn says so, and offers a reset only where data may be the cause', () => {
  const { error } = ErrorBoundary.getDerivedStateFromError('boom')
  assert.equal(error.message, 'boom')
  const buttons = (props: object) =>
    renderToStaticMarkup(createElement(CrashNotice, { error, ...props })).match(/<button/g)?.length
  assert.equal(buttons({}), 1)
  assert.equal(buttons({ onReset() {} }), 2)
})
