import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { CommandBar } from '../ui/src/components/calculator/CommandBar.tsx'
import { SearchTheatre } from '../ui/src/components/calculator/SearchTheatre.tsx'
import { overallPercent, stageCount } from '../ui/src/lib/progress.ts'
import { translate } from '../ui/src/lib/i18n/index.ts'

const state = initial(catalog, '冰神双冰双雷')
const findChar = (id: string) => catalog.characters.find((c) => c.id === id)
const members = state.team.map(({ id }) => findChar(id))
const progress = { stage: 'timing', done: 10, total: 20, bestDps: 205000, elapsedMs: 3200 }
const t = (key: string, vars?: Record<string, string | number>) => translate('zh-CN', key, vars)

function consoleHtml({ stage = 'timing', comparing = false, example = false, retesting = false, total = 20 } = {}) {
  const fixed = stage === 'evaluate'
  return renderToStaticMarkup(
    createElement(CommandBar, {
      state,
      simulation: {
        result: null,
        members,
        status: retesting ? 'idle' : 'running',
        progress: retesting
          ? null
          : fixed
            ? { stage, done: 0, total: 1, bestDps: null, elapsedMs: 0 }
            : { ...progress, stage, total },
        isStale: false,
        retesting,
      },
      phase: comparing ? 'pending' : null,
      example,
      leadElement: members[0].element,
      findChar,
      onEndComparison() {},
      onRun() {},
      onSettings() {},
      onReport() {},
      onCancel() {},
      onShowProgress() {},
    }),
  )
}

test('a collapsed search keeps the team, overall progress and current round distinct', () => {
  const example = consoleHtml({ example: true })
  assert.match(example, /正在试算示例队/)
  assert.match(example, /<details[^>]*lab-progress-stage[^>]*>.*反应与循环时机优化.*<\/details>/)
  assert.match(example, /整体 49%/)
  assert.match(example, /本轮已尝试 10 \/ 20 套/)
  assert.match(example, /暂估最高 DPS · 最终可能回落/)
  assert.match(example, /展开进度/)
  assert.match(consoleHtml(), /正在模拟你的队伍/)
  assert.match(consoleHtml({ comparing: true, example: true }), /正在模拟方案 B/)
  assert.match(consoleHtml({ stage: 'retest' }), /正在复测领先手法/)
  assert.match(consoleHtml({ stage: 'sample' }), /正在生成时间轴/)
})

test('stage counts use the actual unit and stay separate from the overall percentage', () => {
  assert.equal(stageCount({ ...progress, stage: 'observe' }, t), '本轮已检查 10 / 20 套')
  assert.equal(stageCount({ ...progress, stage: 'retest' }, t), '本轮已复测 10 / 20 套')
  assert.equal(stageCount({ stage: 'sample', done: 1, total: 2 }, t), '已生成 1 / 2 条时间轴')
  const html = renderToStaticMarkup(createElement(SearchTheatre, { members, shown: progress, finished: false }))
  assert.match(html, /aria-valuetext="整体 49% · 本轮已尝试 10 \/ 20 套"/)
  assert.match(html, /整体进度/)
})

test('fixed, paired and indeterminate runs avoid placeholder percentages and candidate counts', () => {
  const fixed = consoleHtml({ stage: 'evaluate', comparing: true })
  assert.match(fixed, /正在用 A 的手法模拟 B/)
  assert.match(fixed, /固定手法/)
  assert.doesNotMatch(fixed, /初筛|暂估最高|0 \/ 1|整体 0%|0\.0s/)
  assert.match(consoleHtml({ comparing: true, retesting: true }), /正在复测 A 与 B/)
  assert.doesNotMatch(consoleHtml({ total: 0 }), /整体 \d+%|本轮已尝试/)
  for (const shown of [
    { stage: 'evaluate', done: 0, total: 1 },
    { stage: 'start', done: 0, total: 1 },
    { stage: 'timing', done: 0, total: 0 },
    { stage: 'observe', done: 0 },
  ]) {
    assert.ok(Number.isFinite(overallPercent(shown)))
    const html = renderToStaticMarkup(createElement(SearchTheatre, { members, shown, finished: false }))
    assert.match(html, /计算中/)
    assert.doesNotMatch(html, /aria-valuenow|NaN|0 \/ 1|整体 \d+%/)
  }
})
