import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { OpeningRotation, openingSteps } from '../ui/src/components/calculator/OpeningRotation.tsx'
import { ReportView } from '../ui/src/components/calculator/ReportView.tsx'
import { getLocale, switchLocale } from '../ui/src/lib/i18n/index.ts'

const chars = [
  { id: 'mavuika', element: 'pyro', name: '玛薇卡' },
  { id: 'danica', element: 'electro', name: '达妮卡' },
]
const actions = [
  { frame: 1, index: 1, action: 'swap' },
  { frame: 1, index: 1, action: 'skill', variant: 'danica_entry' },
  { frame: 12, index: 1, action: 'skill' },
  { frame: 60, index: 0, action: 'swap' },
  { frame: 65, index: 0, action: 'hold' },
  { frame: 120, index: 0, action: 'attack' },
  { frame: 140, index: 0, action: 'attack' },
  { frame: 180, index: 1, action: 'skill', variant: 'danica_guard' },
  { frame: 240, index: 0, action: 'burst' },
  { frame: 300, index: 1, action: 'burst' },
  { frame: 360, index: 0, action: 'attack' },
]

test('opening links use the first five on-field turns, starting at the swap frame', () => {
  const steps = openingSteps(actions, 600)
  assert.deepEqual(steps, [
    { frame: 1, index: 1, moves: '自动盾 E' },
    { frame: 60, index: 0, moves: '长E A×2' },
    { frame: 180, index: 1, moves: 'E开盾' },
    { frame: 240, index: 0, moves: 'Q' },
    { frame: 300, index: 1, moves: 'Q' },
  ])
  assert.deepEqual(openingSteps(actions, 180), steps.slice(0, 2))
  assert.equal(
    renderToStaticMarkup(createElement(OpeningRotation, { chars, actions: [], totalFrames: 600, onJump() {} })),
    '',
  )
})

test('the sample opening distinguishes a shield on entry from pressing E in translated labels', async () => {
  const previous = getLocale()
  try {
    await switchLocale('en')
    const html = renderToStaticMarkup(createElement(OpeningRotation, { chars, actions, totalFrames: 600, onJump() {} }))
    assert.match(html, /One sample run/)
    assert.match(html, /aria-label="View 0.02s on the timeline [^"]*Auto shield E"/)
    assert.match(html, /aria-label="View 1.00s on the timeline [^"]*Hold E A×2"/)
    assert.match(html, /aria-label="View 3.00s on the timeline [^"]*E shield"/)
  } finally {
    await switchLocale(previous)
  }
})

function overview(fixed: boolean, retested: boolean) {
  const iterations = fixed ? 160 : retested ? 96 : 48
  const data = {
    sample: { actions, hits: [], effects: [] },
    ranking: [{ driver: chars[0].id, title: '测试' }],
    firstPass: 200,
    optimization: { retested, searchIterations: fixed ? 160 : 48, retestIterations: 96, initial: { sd: 1 } },
    best: {
      kind: fixed ? 'fixed' : 'timed',
      driver: chars[0].id,
      title: '测试',
      iterations,
      duration: 10,
      dps: 200,
      total: 2000,
      sd: 1,
      q1: 199,
      q3: 201,
      warnings: {},
      characters: chars.map(({ id }) => ({ id, dps: 100, field: 5 })),
    },
  }
  return renderToStaticMarkup(
    createElement(ReportView, { data, chars, baseline: null, currentSnapshot: {}, setTab() {} }),
  )
}

test('the overview labels damage share and reports only the runs actually used for the mean', () => {
  const search = overview(false, true)
  assert.match(search, /单场示例/)
  assert.match(search, /伤害占比/)
  assert.match(search, /初筛每套 48 场 · 复测 96 场取均值/)
  const fixed = overview(true, false)
  assert.match(fixed, /160 场均值/)
  assert.doesNotMatch(fixed, /初筛|复测/)
  const unverified = overview(false, false)
  assert.match(unverified, /48 场均值/)
  assert.doesNotMatch(unverified, /复测 96 场/)
})
