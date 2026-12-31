import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { parseImport } from '../shared/team/importer.ts'
import { initial, type TeamState } from '../shared/team/settings.ts'
import { CommandBar } from '../ui/src/components/calculator/CommandBar.tsx'
import { ReportBar } from '../ui/src/components/calculator/ReportBar.tsx'
import { Tabs } from '../ui/src/components/ui/tabs.tsx'
import { isResultOf, rememberRun } from '../ui/src/hooks/useSimulation.ts'
import { translate } from '../ui/src/lib/i18n/core.ts'
import { canComparePrevious, emptyArtifactSlots, staleReason } from '../ui/src/lib/results.ts'

const original = initial(catalog, '冰神双冰双雷')
const edited = structuredClone(original)
edited.team[0].cons = 1
const findChar = (id: string) => catalog.characters.find((c) => c.id === id)
const members = original.team.map(({ id }) => findChar(id))
function run(state: TeamState, dps: number, buildId = 'native') {
  const result = {
    engineId: 'axis',
    buildId,
    best: { dps, duration: 60, bucketFrames: 60, damage: Array(60).fill(dps) },
    optimization: { retested: true },
  }
  return { state, members, result, stateKey: JSON.stringify(state) }
}

test('a repeated B keeps the last distinct successful A and undo can restore it', () => {
  const a = run(original, 220494)
  const b = run(edited, 248545)
  const first = rememberRun(null, null, a, 'native')
  assert.equal(first.previous, null)
  const next = rememberRun(first.pack, first.previous, b, 'native')
  const repeated = rememberRun(next.pack, next.previous, run(structuredClone(edited), 248540), 'native')
  assert.equal(repeated.previous, a)
  assert.ok(isResultOf(repeated.previous, original))
  assert.equal(isResultOf(repeated.previous, edited), false)
  const undo = rememberRun(repeated.pack, repeated.previous, a, 'native')
  assert.equal(undo.pack.result.best.dps, 220494)
  assert.equal(undo.previous.result.best.dps, 248540)
  assert.equal(rememberRun(a, null, run(edited, 1, 'wasm'), 'native').previous, null)
  assert.equal(rememberRun(run(original, 1, 'legacy'), null, b, 'native').previous, null)
})

test('pinned A, stale results and changes in battle conditions block a suggested gain', () => {
  assert.ok(canComparePrevious(original, edited, false, true))
  assert.equal(canComparePrevious(original, edited, true, true), false)
  assert.equal(canComparePrevious(original, edited, false, false), false)
  for (const patch of [{ duration: 90 }, { empty: true }, { enemy: { ...edited.enemy, count: 2 } }]) {
    assert.equal(canComparePrevious(original, { ...edited, ...patch }, false, true), false)
  }
})

test('the console previews the party, then offers the opening or comparison without losing rerun', () => {
  function render(result: any, previousDps?: number, isStale = false) {
    return renderToStaticMarkup(
      createElement(CommandBar, {
        state: original,
        simulation: { result, members, progress: null, status: 'idle', isStale, retesting: false },
        leadElement: 'cryo',
        phase: null,
        previousDps,
        findChar,
        example: true,
        onSwap() {},
        onEndComparison() {},
        onRun() {},
        onSettings() {},
        onReport() {},
        onCompare() {},
        onCancel() {},
      }),
    )
  }
  const preview = render(null)
  assert.match(preview, /模拟这支示例队/)
  assert.equal(preview.match(/aria-label="替换/g)?.length, 4)
  const { result } = run(edited, 248545)
  const done = render(result)
  assert.match(done, /看这队怎么打/)
  assert.match(done, /再算一次/)
  assert.match(done, /初筛每套 48 场/)
  const changed = render(result, 220494)
  assert.match(changed, /修改前 220,494 DPS/)
  assert.match(changed, /与修改前比较/)
  assert.match(changed, /\+12.7%/)
  const stale = render(result, 220494, true)
  assert.match(stale, /重新模拟/)
  assert.doesNotMatch(stale, /与修改前比较|看这队怎么打|12.7%/)
})

test('the stale notice identifies the old team and stays in the sticky bar over the timeline', () => {
  const swapped = structuredClone(original)
  swapped.team[3] = initial(catalog, '雷神国家队').team[0]
  const label = (before: TeamState, after: TeamState) =>
    staleReason(
      before,
      after,
      (id) => findChar(id).name,
      (key, vars) => translate('zh-CN', key, vars),
    )
  assert.match(label(edited, original), /安娜丝塔夏当时为 1 命/)
  assert.match(label(original, { ...original, duration: 90 }), /战斗设置已修改/)
  const notice = createElement('span', { role: 'status' }, label(swapped, original))
  const html = renderToStaticMarkup(
    createElement(
      Tabs,
      { value: 'timeline' },
      createElement(ReportBar, { tabs: [], active: 'timeline', chars: members, notice }),
    ),
  )
  assert.match(html, /lab-reports-wrap[\s\S]*role="status">上次结果 · 雷电将军已换为达妮卡/)
  assert.doesNotMatch(html, /lab-dock-team/)
})

test('the empty artifact warning follows the actual imported stats as slots are filled', () => {
  const characters = ['RaidenShogun', 'Xiangling', 'Bennett', 'Xingqiu'].map((key) => ({ key }))
  const team = parseImport({ characters }, catalog).characters.map((entry) => entry.build)
  assert.equal(emptyArtifactSlots(original.team), 0)
  assert.equal(emptyArtifactSlots(team), 20)
  team[0].pieces[0].value = 4780
  team[1].pieces[2].subs[0][1] = 5
  assert.equal(emptyArtifactSlots(team), 18)
})
