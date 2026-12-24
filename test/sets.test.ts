import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { effectStage } from '../shared/team/sets.ts'
import { chooseSet, parseSets, readSets, selectedSets, switchSetMode } from '../shared/team/set-selection.ts'
import { initial } from '../shared/team/settings.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initialPanel } from '../lib/node/panel.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { parseSample } from '../lib/sample.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

const emblem = 'emblemofseveredfate'
const noble = 'noblesseoblige'
const set = (id) => catalog.sets.find((s) => s.id === id)

test('legacy pairs map to a single selection for four pieces, and preserve other bonuses', () => {
  for (const [pair, mode, visible] of [
    [[emblem, emblem], 'four', [emblem]],
    [[emblem, noble], 'mixed', [emblem, noble]],
    [[emblem, ''], 'two', [emblem]],
    [['', emblem], 'two', [emblem]],
    [['', ''], 'none', []],
  ] as [string[], string, string[]][]) {
    const draft = parseSets(pair)
    assert.equal(draft.mode, mode)
    assert.deepEqual(selectedSets(draft), visible)
    assert.deepEqual(readSets(draft).filter(Boolean), pair.filter(Boolean))
  }
})

test('switching modes preserves separate unfinished drafts without changing the saved team', () => {
  const saved = [emblem, emblem]
  let draft = switchSetMode(parseSets(saved), 'mixed')
  assert.deepEqual(selectedSets(draft), [emblem, ''])
  assert.equal(chooseSet(draft, 1, emblem), draft)
  draft = chooseSet(draft, 1, noble)
  assert.equal(chooseSet(draft, 0, noble), draft)
  assert.deepEqual(readSets(draft), [emblem, noble])
  draft = switchSetMode(draft, 'none')
  assert.deepEqual(readSets(draft), ['', ''])
  draft = chooseSet(switchSetMode(draft, 'four'), 0, 'instructor')
  assert.deepEqual(readSets(draft), ['instructor', 'instructor'])
  draft = switchSetMode(draft, 'mixed')
  assert.deepEqual(readSets(draft), [emblem, noble])
  draft = switchSetMode(draft, 'two')
  assert.deepEqual(readSets(draft), [emblem, ''])
  assert.deepEqual(saved, [emblem, emblem])
})

test('unimplemented wearer resistance bonuses are not marked as simulated', () => {
  for (const [id, count] of [
    ['lavawalker', 2],
    ['thundersoother', 2],
    ['defenderswill', 4],
  ]) {
    assert.equal(effectStage(set(id), count, []), '暂未模拟')
  }
  assert.equal(effectStage(set('lavawalker'), 4, []), '战斗结算')
})

test('real panel and Raincutter damage distinguish four-piece, two pairs, single pair and no set', async () => {
  verify()
  const cfg = initial(catalog, '雷神国家队')
  let draft = parseSets(cfg.team[1].sets)
  async function measure() {
    cfg.team[1].sets = readSets(draft)
    const { base } = prepare(cfg)
    const { characters } = await initialPanel(cfg)
    const { stats, sources } = characters[1]
    const { hits } = parseSample(await simulate(base + 'active xingqiu;\nxingqiu burst, attack:3;\n', true))
    const burst = hits.find((h) => h.ability === 'Guhua Sword: Raincutter')
    return { er: stats.er, bonus: burst.calc.bonus_dmg, sources }
  }
  const four = await measure()
  assert.equal(effectStage(set(emblem), 2, four.sources), '已计入面板')
  assert.equal(effectStage(set(emblem), 4, four.sources), '战斗结算')
  draft = chooseSet(switchSetMode(draft, 'mixed'), 1, noble)
  const mixed = await measure()
  assert.equal(effectStage(set(noble), 2, mixed.sources), '战斗结算')
  draft = switchSetMode(draft, 'two')
  const two = await measure()
  draft = switchSetMode(draft, 'none')
  const none = await measure()
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6)
  near(two.er - none.er, 0.2)
  near(four.er, two.er)
  near(mixed.er, two.er)
  near(four.bonus - none.bonus, Math.min(0.75, 0.25 * four.er))
  near(mixed.bonus - none.bonus, 0.2)
  near(two.bonus, none.bonus)
})
