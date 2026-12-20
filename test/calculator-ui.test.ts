import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial, presets, startFlags } from '../public/settings.ts'
import { TeamCards } from '../ui/src/components/calculator/TeamCards.tsx'
import { TimelineView } from '../ui/src/components/calculator/TimelineView.tsx'

const character = (id: string) => catalog.characters.find(c => c.id === id)
const party = presets['冰神双冰双雷'].map(character)

function attributes(html: string, selector: string, name: string) {
  const values: string[] = []
  new HTMLRewriter().on(selector, {
    element(el) { values.push(el.getAttribute(name)) },
  }).transform(html)
  return values
}

function teamCards(state: ReturnType<typeof initial>) {
  return renderToStaticMarkup(createElement(TeamCards, {
    db: catalog, state, members: state.team.map(c => character(c.id)), starts: startFlags(state),
    panelsState: { status: 'ready', panels: state.team.map(() => ({ stats: {} })) },
    onMove() {}, onEdit() {}, onSwap() {}, onPanel() {}, onRetry() {},
  }))
}

test('the lineup shows equipment, initial panels and swap controls directly on the four cards', () => {
  const html = teamCards(initial(catalog, '冰神双冰双雷'))
  assert.deepEqual(attributes(html, 'button[aria-label^="编辑"]', 'aria-label'), party.map(c => '编辑' + c.name + '配装'))
  assert.deepEqual(attributes(html, 'button[aria-label^="查看"]', 'aria-label'), party.map(c => '查看' + c.name + '初始面板'))
  assert.deepEqual(attributes(html, 'button[aria-label^="替换"]', 'aria-label'), party.map(c => '替换' + c.name))
  assert.ok(!html.includes('/lab-party.webp'))
})

test('the cards follow team order when reordering or switching lineups', () => {
  for (const preset of ['冰神双冰双雷', '雷神国家队']) {
    const state = initial(catalog, preset)
    state.team.reverse()
    const html = teamCards(state)
    assert.deepEqual(attributes(html, 'img.face', 'src'),
      state.team.map(c => `/icons/characters/${character(c.id).icon}.png`))
    assert.deepEqual(attributes(html, 'button[aria-label^="将"][disabled]', 'aria-label'),
      ['将' + character(state.team[0].id).name + '左移', '将' + character(state.team[3].id).name + '右移'])
  }
})

test('the timeline selects the reaction hit even when another hit shares its frame', () => {
  const hit = { index: 1, element: 'cryo', ability: 'skill', frame: 390, target: 1 }
  const sample = {
    trace: { warning: 'no replay' }, effects: [], actions: [],
    hits: [
      { ...hit, frame: 24, damage: 300 },
      { ...hit, damage: 1010 },
      { ...hit, reaction: 'stellar-conduct', tag: 34, damage: 321045 },
    ],
  }
  const html = renderToStaticMarkup(createElement(TimelineView, { sample, chars: party, seconds: 60 }))
  const selected = attributes(html, 'button[aria-pressed="true"][aria-label]', 'aria-label')
  assert.ok(selected.some(label => label.includes('6.50s') && label.includes('星超导') && label.includes('321,045')))
})

test('the timeline shows Danica’s automatic shield separately from her next E', () => {
  const index = party.findIndex(c => c.id === 'danica')
  const sample = {
    trace: { warning: 'no replay' }, effects: [], hits: [],
    actions: [
      { index, frame: 0, action: 'swap' },
      { index, frame: 0, action: 'skill', variant: 'danica_entry' },
      { index, frame: 60, action: 'skill' },
    ],
  }
  const html = renderToStaticMarkup(createElement(TimelineView, { sample, chars: party, seconds: 60 }))
  assert.ok(attributes(html, 'button.tl-action', 'aria-label').some(label => label.includes('自动盾 E')))
  assert.match(html, /护持之志（切入自动开盾）/)
  assert.doesNotMatch(html, /E×2|战技 ×2/)
})
