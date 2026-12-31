import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { loadGameText } from '../ui/src/lib/i18n/index.ts'
import { matchesRosterQuery, rosterTarget } from '../ui/src/lib/roster-filter.ts'

test('a saved Traveler can only replace the existing Traveler regardless of twin and element', () => {
  const team = ['bennett', 'xingqiu', 'aethercryo', 'xiangling'].map((id) => ({ id }))
  assert.deepEqual(rosterTarget(team, 'aetheranemo'), { slot: 2, current: false })
  assert.deepEqual(rosterTarget(team, 'luminecryo'), { slot: 2, current: false })
  assert.deepEqual(rosterTarget(team, 'aethercryo'), { slot: 2, current: true })
  assert.deepEqual(rosterTarget(team, 'bennett'), { slot: 0, current: true })
  assert.equal(rosterTarget(team, 'hutao'), null)
  assert.equal(rosterTarget(team.with(2, { id: 'hutao' }), 'luminegeo'), null)
})

test('roster search follows the display language while preserving Chinese name and ID matches', async () => {
  await Promise.all([loadGameText('ja'), loadGameText('ko'), loadGameText('en')])
  const char = { id: 'bennett', name: '班尼特' }
  assert.ok(matchesRosterQuery(char, 'ベネット', 'ja'))
  assert.ok(matchesRosterQuery(char, '베넷', 'ko'))
  assert.ok(matchesRosterQuery(char, '班尼', 'ja'))
  assert.ok(matchesRosterQuery(char, ' BENNETT ', 'ko'))
  assert.ok(matchesRosterQuery({ id: 'raiden', name: '雷电将军' }, 'Raiden Shogun', 'en'))
  assert.ok(matchesRosterQuery(char, ' ', 'zh-CN'))
  assert.equal(matchesRosterQuery(char, '胡桃', 'zh-CN'), false)
})
