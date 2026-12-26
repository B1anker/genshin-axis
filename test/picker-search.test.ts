import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { gridStep, matchRank } from '../ui/src/components/calculator/picker-search.ts'

const char = (id: string) => catalog.characters.find((c) => c.id === id)

test('a character whose name starts with the query ranks above one that only contains it', () => {
  assert.equal(matchRank(char('hutao'), 'hu'), 1)
  assert.equal(matchRank(char('baizhu'), 'hu'), 2)
  assert.equal(matchRank(char('hutao'), 'hutao'), 0)
  assert.equal(matchRank(char('hutao'), '胡桃'), 0)
  assert.equal(matchRank(char('anastasya'), '冰神'), 0)
  assert.equal(matchRank(char('hutao'), 'zzz'), -1)
  assert.equal(matchRank(char('hutao'), ''), 0)
})

test('arrow keys walk the character grid, skip teammates and leave it at the top', () => {
  // Four columns, the last row has two. Slots 1 and 5 are already in the team.
  const enabled = Array.from({ length: 10 }, (_, i) => i !== 1 && i !== 5)
  const step = (key: string, from: number) => gridStep(key, from, 4, enabled)
  assert.equal(step('ArrowRight', 0), 2)
  assert.equal(step('ArrowLeft', 2), 0)
  assert.equal(step('ArrowLeft', 0), 0)
  assert.equal(step('ArrowRight', 9), 9)
  assert.equal(step('ArrowDown', 0), 4)
  assert.equal(step('ArrowDown', 7), 9)
  assert.equal(step('ArrowDown', 9), 9)
  assert.equal(step('ArrowUp', 9), -1)
  assert.equal(step('ArrowUp', 6), 2)
  assert.equal(step('ArrowUp', 3), -1)
  assert.equal(step('Home', 7), 0)
  assert.equal(step('End', 0), 9)
  assert.equal(step('Enter', 0), null)
})
