import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { build } from '../public/builds.ts'
import { coverage } from '../public/mechanics.ts'
import { initial, presets, startFlags } from '../public/settings.ts'
import { prepare } from '../lib/config.ts'
import { resolveEngineIdForTeam } from '../lib/engine-runtime.ts'
import { makeSlotDraft, toMemberBuild } from '../ui/src/components/calculator/CharacterEditDialog.tsx'
import { TeamCards } from '../ui/src/components/calculator/TeamCards.tsx'
import { TimelineView } from '../ui/src/components/calculator/TimelineView.tsx'
import {
  MIN_SPAN_FRAMES,
  computeDamageStack,
  panViewport,
  zoomViewport,
} from '../ui/src/components/calculator/PixiTimeline.tsx'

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

test('the timeline left column uses real character avatars instead of party panorama crops', () => {
  const sample = { trace: { warning: 'no replay' }, effects: [], actions: [], hits: [] }
  const html = renderToStaticMarkup(createElement(TimelineView, { sample, chars: party, seconds: 60 }))
  assert.deepEqual(
    attributes(html, '.rotation-member-label img.face', 'src'),
    party.map(c => `/icons/characters/${c.icon}.png`)
  )
  assert.ok(!html.includes('/lab-party.webp') && !html.includes('lab-portrait'))
})

test('timeline drag pan and wheel zoom preserve cursor anchor and clamp within simulation bounds', () => {
  const total = 3600
  // Dragging right (positive deltaPx) shifts viewport toward earlier frames and clamps at 0
  assert.equal(panViewport(600, 1200, total, 200, 800), 300)
  assert.equal(panViewport(100, 1200, total, 800, 800), 0)
  // Dragging left (negative deltaPx) shifts toward later frames and clamps at total - span
  assert.equal(panViewport(2000, 1200, total, -800, 800), 2400)

  // Wheel zoom in keeps the frame under anchorRatio stationary
  const anchorRatio = 0.25
  const anchorBefore = 600 + anchorRatio * 1200
  const zoomedIn = zoomViewport(600, 1200, total, -150, anchorRatio)
  assert.ok(zoomedIn.span < 1200 && zoomedIn.span >= MIN_SPAN_FRAMES)
  assert.ok(Math.abs(zoomedIn.start + anchorRatio * zoomedIn.span - anchorBefore) < 1e-6)

  // Extreme zoom in/out clamps to [MIN_SPAN_FRAMES, total]
  const maxIn = zoomViewport(600, 150, total, -5000, 0.5)
  assert.equal(maxIn.span, MIN_SPAN_FRAMES)
  const maxOut = zoomViewport(600, 2400, total, 5000, 0.5)
  assert.equal(maxOut.span, total)
  assert.equal(maxOut.start, 0)

  // Damage track height stays fixed across zoom levels even as vertical stacking depth grows
  const denseHits = Array.from({ length: 20 }, (_, i) => ({ frame: 600 + i * 2, data: [{}] }))
  const zoomedInStack = computeDamageStack(denseHits, 120, 800, 64)
  const zoomedOutStack = computeDamageStack(denseHits, 3600, 800, 64)
  assert.ok(zoomedOutStack.depth > zoomedInStack.depth)
  assert.equal(zoomedInStack.height, 64)
  assert.equal(zoomedOutStack.height, 64)
})

test('editing another character after swapping across engines preserves hidden valid unlocks (Venti hexerei=false & Cyno revelation=false)', () => {
  const makeMember = (id: string) => build(character(id)!, catalog)

  // Step 1: Team [venti, fischl, odette, bennett] in default dual-engine (legacy) mode -> kqm engine
  const state = initial(catalog, '雷神国家队')
  state.team = ['venti', 'fischl', 'odette', 'bennett'].map(makeMember)
  assert.equal(resolveEngineIdForTeam(state.team, { mode: 'legacy' }), 'kqm')

  // Step 2: Turn off Venti's hexerei in CharacterEditDialog and save all 4 slots
  let slots = state.team.map(m => makeSlotDraft(m, m.id))
  slots[0].draft.unlocks = { ...slots[0].draft.unlocks, hexerei: false }
  state.team = state.team.map((m, i) => toMemberBuild(slots[i], m, catalog))
  assert.deepEqual(state.team[0].unlocks, { hexerei: false })

  // Step 3: Swap Odette -> Xiangling; legacy mode routes team to standard engine
  const savedOdette = structuredClone(state.team[2])
  state.team[2] = makeMember('xiangling')
  const stdEngine = resolveEngineIdForTeam(state.team, { mode: 'legacy' })
  assert.equal(stdEngine, 'standard')
  // Standard engine parameter generation filters out unsupported Venti hexerei=0 without mutating build
  const stdPrepared = prepare(state, stdEngine)
  assert.doesNotMatch(stdPrepared.base, /venti char [^\n]*hexerei=0/)

  // Step 4: Edit Xiangling (or Bennett) in CharacterEditDialog while on standard engine and save
  const beforeVentiJson = JSON.stringify(state.team[0])
  slots = state.team.map(m => makeSlotDraft(m, m.id))
  slots[2].draft.cons = '4'
  slots[3].draft.cons = '5'
  const nextTeam = state.team.map((m, i) => toMemberBuild(slots[i], m, catalog))
  // Venti must not be treated as a modified slot or have unlocks wiped
  assert.equal(JSON.stringify(nextTeam[0]), beforeVentiJson)
  state.team = nextTeam
  assert.deepEqual(state.team[0].unlocks, { hexerei: false })

  // Step 5: Swap Xiangling back to Odette -> kqm engine sees Venti's hexerei still disabled!
  state.team[2] = savedOdette
  const kqmEngine = resolveEngineIdForTeam(state.team, { mode: 'legacy' })
  assert.equal(kqmEngine, 'kqm')
  assert.deepEqual(state.team[0].unlocks, { hexerei: false })
  const cov = coverage(
    state.team.map(c => ({ ...character(c.id), unlocks: c.unlocks, cons: c.cons })),
    null,
    kqmEngine
  )
  assert.ok(cov.labels.includes('魔导 1 人 · 未达双魔导'))
  const kqmPrepared = prepare(state, kqmEngine)
  assert.match(kqmPrepared.base, /venti char [^\n]*hexerei=0/)

  // Symmetric check: Cyno revelation=false configured under standard engine survives editing under kqm engine
  const cynoTeam = ['cyno', 'fischl', 'xingqiu', 'nahida'].map(makeMember)
  let cynoSlots = cynoTeam.map(m => makeSlotDraft(m, m.id))
  cynoSlots[0].draft.unlocks = { ...cynoSlots[0].draft.unlocks, revelation: false }
  let savedCynoTeam: any[] = cynoTeam.map((m, i) => toMemberBuild(cynoSlots[i], m, catalog))
  savedCynoTeam[2] = makeMember('odette') // switches to kqm where Cyno revelation checkbox is hidden
  assert.equal(resolveEngineIdForTeam(savedCynoTeam, { mode: 'legacy' }), 'kqm')
  cynoSlots = savedCynoTeam.map(m => makeSlotDraft(m, m.id))
  cynoSlots[1].draft.cons = '6'
  savedCynoTeam = savedCynoTeam.map((m, i) => toMemberBuild(cynoSlots[i], m, catalog))
  assert.deepEqual(savedCynoTeam[0].unlocks, { revelation: false })
})
