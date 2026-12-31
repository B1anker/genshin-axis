import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CalculatorHeader } from '../ui/src/components/calculator/CalculatorHeader.tsx'
import { ImportActions } from '../ui/src/components/calculator/ImportDialog.tsx'

function header(presetName: string) {
  return renderToStaticMarkup(
    createElement(CalculatorHeader, {
      presetName,
      element: 'pyro',
      runtime: { mode: 'native' },
      wasm: false,
      onPreset() {},
      onImport() {},
      onArchive() {},
      onHelp() {},
    }),
  )
}

test('the calculator header exposes import separately from the roster and labels only presets as examples', () => {
  const example = header('火神融化')
  assert.match(example, /<small>示例<\/small>/)
  assert.doesNotMatch(header(''), /<small>示例<\/small>/)
  assert.match(example, /<button [^>]*class="lab-nav-import"[^>]*aria-label="导入配装"/)
  assert.match(example, /<button [^>]*aria-label="角色库"/)
})

function actions(selectedIds: string[], teamMatchedCount = 0) {
  const html = renderToStaticMarkup(createElement(ImportActions, { selectedIds, teamMatchedCount, onAction() {} }))
  const teamButton = html.match(/<button ([^>]*)>载入 4 人并模拟<\/button>/)
  assert.ok(teamButton, 'the team action should always be visible')
  assert.match(teamButton[1], /aria-describedby=/)
  return { html, disabled: teamButton[1].includes('disabled=""') }
}

test('import explains how to reach a four-member team for empty, partial and large selections', () => {
  for (const [count, hint] of [
    [0, '再选 4 人'],
    [3, '再选 1 人'],
    [5, '取消选择 1 人'],
    [8, '取消选择 4 人'],
  ] as const) {
    const { html, disabled } = actions(Array.from({ length: count }, (_, i) => String(i)))
    assert.equal(disabled, true)
    assert.ok(html.includes(`已选 ${count} 人 · ${hint}`))
  }
})

test('import blocks multiple Travelers and duplicate characters even with four rows selected', () => {
  const travelers = actions(['aetheranemo', 'luminegeo', 'bennett', 'xingqiu'])
  assert.equal(travelers.disabled, true)
  assert.match(travelers.html, /只能有一位旅行者/)
  const duplicate = actions(['bennett', 'bennett', 'xiangling', 'xingqiu'])
  assert.equal(duplicate.disabled, true)
  assert.match(duplicate.html, /同一角色只能选一次/)
})

test('import keeps roster and partial sync separate from loading a valid team and discloses overwrites', () => {
  const { html, disabled } = actions(['aetheranemo', 'bennett', 'xiangling', 'xingqiu'], 2)
  assert.equal(disabled, false)
  assert.match(html, /更新队中 2 人/)
  assert.match(html, /存入角色库 \(4\)/)
  assert.match(html, /所选配装存入角色库，覆盖/)
})
