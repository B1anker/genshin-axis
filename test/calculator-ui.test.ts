import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { build } from '../public/builds.ts'
import { coverage } from '../public/mechanics.ts'
import { initial, presets, startFlags } from '../public/settings.ts'
import { prepare } from '../lib/config.ts'
import { makeSlotDraft, toMemberBuild } from '../ui/src/components/calculator/CharacterEditDialog.tsx'
import { TeamCards } from '../ui/src/components/calculator/TeamCards.tsx'
import {
  TimelineView,
  computeRowCoverage,
  hitsMatchingEffect,
  matchHitEffects,
  pickSpanJumpFrame,
} from '../ui/src/components/calculator/TimelineView.tsx'
import {
  MIN_SPAN_FRAMES,
  classifyWheelGesture,
  computeDamageStack,
  frostLayout,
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

test('computeRowCoverage distinguishes always-on, gapped, low-uptime, and trigger-only rows', () => {
  const always = computeRowCoverage([{ start: 0, end: 1200, instant: false }], 0, 1200)
  assert.equal(always.isAlwaysOn, true)
  assert.equal(always.uptimePct, 100)
  assert.equal(always.hasGap, false)

  const gapped = computeRowCoverage(
    [
      { start: 0, end: 580, instant: false },
      { start: 600, end: 1200, instant: false },
    ],
    0,
    1200
  )
  assert.equal(gapped.isAlwaysOn, false)
  assert.equal(gapped.hasGap, true)
  assert.equal(gapped.uptimePct, 98)

  const lowUptime = computeRowCoverage([{ start: 100, end: 700, instant: false }], 0, 1200)
  assert.equal(lowUptime.isAlwaysOn, false)
  assert.equal(lowUptime.uptimePct, 50)

  const triggerOnly = computeRowCoverage(
    [
      { start: 60, end: 61, instant: true },
      { start: 120, end: 121, instant: true },
    ],
    0,
    1200
  )
  assert.equal(triggerOnly.isAlwaysOn, false)
  assert.equal(triggerOnly.instantCount, 2)
  assert.equal(triggerOnly.uptimePct, 0)
})

test('timeline renders full-width Scheme C layout with always-on bar, counts, and open active effects', () => {
  const sample = {
    trace: { warning: 'no replay' },
    actions: [],
    hits: [],
    effects: [
      {
        kind: 'set',
        key: 'tom-4pc',
        source: 0,
        recipient: 0,
        label: '千岩牢固 4件',
        detail: '攻击力 +20%',
        start: 0,
        end: 3600,
      },
      {
        kind: 'skill',
        key: 'odette-snow-swans-dream',
        source: 1,
        recipient: 1,
        label: '雪鹄之梦',
        detail: '星烁反应伤害加成',
        start: 60,
        end: 420,
      },
    ],
  }
  const html = renderToStaticMarkup(createElement(TimelineView, { sample, chars: party, seconds: 60 }))
  assert.match(html, /常驻生效 \(1\)/)
  assert.match(html, /隐藏常驻/)
  assert.match(html, /当前帧生效效果/)
  assert.match(html, /实时面板/)
  assert.match(html, /全部<span[^>]*>2<\/span>/)
  assert.match(html, /雪鹄之梦/)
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

test('classifyWheelGesture keeps vertical scroll on canvas while supporting ruler/pinch zoom and horizontal pan', () => {
  // Plain vertical wheel on canvas must scroll the list/page, not hijack into zoom
  assert.deepEqual(
    classifyWheelGesture({ deltaX: 0, deltaY: 120, deltaMode: 0 }, 'canvas'),
    { kind: 'scroll' }
  )
  // Ctrl/Cmd + wheel (and trackpad pinch) zooms on canvas
  assert.deepEqual(
    classifyWheelGesture({ deltaX: 0, deltaY: -80, deltaMode: 0, ctrlKey: true }, 'canvas'),
    { kind: 'zoom', delta: -80 }
  )
  assert.deepEqual(
    classifyWheelGesture({ deltaX: 0, deltaY: 60, deltaMode: 0, metaKey: true }, 'canvas'),
    { kind: 'zoom', delta: 60 }
  )
  // Horizontal swipe or Shift+wheel pans on canvas
  assert.deepEqual(
    classifyWheelGesture({ deltaX: 90, deltaY: 10, deltaMode: 0 }, 'canvas'),
    { kind: 'pan', delta: 90 }
  )
  assert.deepEqual(
    classifyWheelGesture({ deltaX: 0, deltaY: 100, deltaMode: 0, shiftKey: true }, 'canvas'),
    { kind: 'pan', delta: 100 }
  )
  // Ruler wheel zooms directly on vertical deltaY
  assert.deepEqual(
    classifyWheelGesture({ deltaX: 0, deltaY: -100, deltaMode: 0 }, 'ruler'),
    { kind: 'zoom', delta: -100 }
  )
})

test('matchHitEffects pairs active and snapshotted buffs and pickSpanJumpFrame prefers viewport span', () => {
  const rowsMeta = [
    {
      rowKey: 'skill/1/雪鹄之梦',
      kind: 'skill',
      row: {
        source: 1,
        label: '雪鹄之梦',
        items: [{ key: 'odette-snow-swans-dream', start: 60, end: 420 }],
      },
    },
    {
      rowKey: 'set/0/千岩牢固 4件',
      kind: 'set',
      row: {
        source: 0,
        label: '千岩牢固 4件',
        items: [{ key: 'tom-4pc', start: 0, end: 300 }],
      },
    },
    {
      rowKey: 'skill/2/无关效果',
      kind: 'skill',
      row: {
        source: 2,
        label: '无关效果',
        items: [{ key: 'other-buff', start: 0, end: 600 }],
      },
    },
  ]
  const hit = {
    frame: 360,
    applied: [
      { key: 'odette-snow-swans-dream', kind: 'skill', source: 1, label: '雪鹄之梦', detail: '+20%' },
      { key: 'tom-4pc', kind: 'set', source: 0, label: '千岩牢固 4件', detail: '攻击力 +20%' },
    ],
  }
  const matched = matchHitEffects(hit, rowsMeta, party)
  assert.equal(matched.size, 2)
  assert.equal(matched.get('skill/1/雪鹄之梦')?.isSnapshot, false)
  // tom-4pc ended at 300 while hit landed at 360 -> detected as snapshotted buff
  assert.equal(matched.get('set/0/千岩牢固 4件')?.isSnapshot, true)
  assert.equal(matched.has('skill/2/无关效果'), false)

  // pickSpanJumpFrame picks the span inside [1200, 2400] rather than yanking to t=60
  const spans = [
    { start: 60, end: 300, instant: false },
    { start: 1500, end: 1800, instant: false },
    { start: 2700, end: 3000, instant: false },
  ]
  assert.equal(pickSpanJumpFrame(spans, 1600, 1200, 2400, 0)?.frame, 1500)
  // Repeated jump cycles to the next span
  assert.equal(pickSpanJumpFrame(spans, 1600, 1200, 2400, 1)?.frame, 2700)
  assert.equal(pickSpanJumpFrame(spans, 1600, 1200, 2400, 2)?.frame, 60)

  // Repeated short labels across different owners retain their character prefix for disambiguation
  const dupSample = {
    trace: { warning: 'no replay' },
    actions: [],
    hits: [],
    effects: [
      { kind: 'skill', key: 'a', source: 0, recipient: 0, label: `${party[0].name} · 爆发`, start: 10, end: 120 },
      { kind: 'skill', key: 'b', source: 1, recipient: 1, label: `${party[1].name} · 爆发`, start: 120, end: 240 },
    ],
  }
  const dupHtml = renderToStaticMarkup(createElement(TimelineView, { sample: dupSample, chars: party, seconds: 60 }))
  assert.ok(dupHtml.includes(`${party[0].name} · 爆发`))
  assert.ok(dupHtml.includes(`${party[1].name} · 爆发`))

  // Inverse attribution: hitsMatchingEffect returns only visible hits consuming the focused buff
  const h1 = { frame: 200, damage: 50000, applied: [{ key: 'odette-snow-swans-dream', kind: 'skill', source: 1, label: '雪鹄之梦' }] }
  const h2 = { frame: 240, damage: 10000, applied: [{ key: 'other-buff', kind: 'skill', source: 2, label: '无关效果' }] }
  const h3 = { frame: 900, damage: 40000, applied: [{ key: 'odette-snow-swans-dream', kind: 'skill', source: 1, label: '雪鹄之梦' }] }
  const matchedHits = hitsMatchingEffect(
    [{ frame: 200, data: [h1] }, { frame: 240, data: [h2] }, { frame: 900, data: [h3] }],
    0,
    600,
    rowsMeta[0],
    party
  )
  assert.equal(matchedHits?.size, 1)
  assert.equal(matchedHits?.has(h1), true)
  assert.equal(matchedHits?.has(h2), false)
  assert.equal(matchedHits?.has(h3), false)
})

test('frost stays anchored while the snowflake and release target adapt to the visible interval', () => {
  const view = { start: 100, span: 200, width: 400, total: 600 }
  const layout = (start: number, end: number) => frostLayout({ start, end }, view)
  const left = layout(80, 120)
  assert.equal(left.x0, -40)
  assert.equal(left.snowflakeX, 20)
  assert.equal(left.releaseX, 40)
  assert.equal(layout(80, 108).releaseX, 16)
  assert.equal(layout(80, 108).snowflakeX, null)
  assert.equal(layout(80, 107).releaseX, null)
  const right = layout(260, 330)
  assert.equal(right.x1, 460)
  assert.equal(right.snowflakeX, 360)
  assert.equal(right.releaseX, null)
  assert.equal(layout(80, 340).snowflakeX, 200)
  const final = frostLayout({ start: 450, end: 600 }, { ...view, start: 400 })
  assert.equal(final.openEnd, true)
  assert.equal(final.releaseX, null)
})

test('timeline renders frost-seal state on sealed teammates and self-sealed archon at active frame', () => {
  const teamSealSample = {
    trace: { warning: 'no replay' },
    actions: [],
    hits: [{ index: 0, element: 'cryo', ability: 'attack', frame: 200, target: 1, damage: 80000 }],
    effects: [
      { kind: 'skill', key: 'anastasya-sealed', source: 0, recipient: 1, label: '封存', detail: '暂时无法切入', start: 150, end: 360 },
      { kind: 'skill', key: 'anastasya-sealed', source: 0, recipient: 2, label: '封存', detail: '暂时无法切入', start: 150, end: 360 },
    ],
  }
  const teamHtml = renderToStaticMarkup(createElement(TimelineView, { sample: teamSealSample, chars: party, seconds: 60 }))
  assert.equal(teamHtml.match(/rotation-frost-frame/g)?.length, 2)
  assert.equal(teamHtml.match(/rotation-face-sealed/g)?.length, 2)
  assert.match(teamHtml, /冰封封存中/)
  assert.equal(teamHtml.match(/跳至解封帧/g)?.length, 1)
  assert.match(teamHtml, /解封 6\.00s/)
  assert.match(teamHtml, /冰封 2人/)
  const clipped = { ...teamSealSample, effects: teamSealSample.effects.map(e => ({ ...e, end: 3600 })) }
  const endHtml = renderToStaticMarkup(createElement(TimelineView, { sample: clipped, chars: party, seconds: 60 }))
  assert.match(endHtml, /持续至结束/)
  assert.doesNotMatch(endHtml, /跳至解封帧/)

  const selfSealSample = {
    trace: { warning: 'no replay' },
    actions: [],
    hits: [{ index: 1, element: 'cryo', ability: 'skill', frame: 200, target: 1, damage: 60000 }],
    effects: [
      { kind: 'skill', key: 'anastasya-sealed', source: 0, recipient: 0, label: '封存', detail: '暂时无法切入', start: 150, end: 360 },
    ],
  }
  const selfHtml = renderToStaticMarkup(createElement(TimelineView, { sample: selfSealSample, chars: party, seconds: 60 }))
  assert.equal(selfHtml.match(/rotation-frost-frame/g)?.length, 1)
  assert.equal(selfHtml.match(/rotation-face-sealed/g)?.length, 1)
  assert.match(selfHtml, /慈爱自封中/)
})

test('the compact overview counts matches beyond its first seven rows and inside folded effects', () => {
  const sample = {
    trace: { warning: 'no replay' },
    actions: [],
    hits: [{
      index: 2, element: 'electro', ability: 'skill', frame: 367, target: 1, damage: 9450,
      applied: ['visible', 'hidden', 'constant'].map(key => ({
        key, kind: 'skill', source: 2, label: key, detail: '元素精通 +120',
      })),
    }],
    effects: ['visible', 'a', 'b', 'c', 'd', 'e', 'f', 'hidden', 'constant'].map((key, i) => ({
      key, kind: 'skill', source: 2, recipient: 2,
      label: key === 'visible' ? party[2].name + ' · 1阶突破天赋 · 基准承压测验' : key,
      start: key === 'constant' ? 0 : 60 + i,
      end: key === 'constant' ? 3600 : 400,
    })),
  }
  const html = renderToStaticMarkup(createElement(TimelineView, { sample, chars: party, seconds: 60 }))
  assert.match(html, /本击 3<span[^>]*> · 可见 1/)
  assert.match(html, />基准承压测验<\/span>/)
  assert.match(html, /常驻生效 \(1\)/)
})

test('editing another character after swapping teammates preserves valid unlocks (Venti hexerei=false & Cyno revelation=false)', () => {
  const makeMember = (id: string) => build(character(id)!, catalog)

  const state = initial(catalog, '雷神国家队')
  state.team = ['venti', 'fischl', 'odette', 'bennett'].map(makeMember)

  let slots = state.team.map(m => makeSlotDraft(m, m.id))
  slots[0].draft.unlocks = { ...slots[0].draft.unlocks, hexerei: false }
  state.team = state.team.map((m, i) => toMemberBuild(slots[i], m, catalog))
  assert.deepEqual(state.team[0].unlocks, { hexerei: false })

  const savedOdette = structuredClone(state.team[2])
  state.team[2] = makeMember('xiangling')
  const afterSwap = prepare(state)
  assert.match(afterSwap.base, /venti char [^\n]*hexerei=0/)

  const beforeVentiJson = JSON.stringify(state.team[0])
  slots = state.team.map(m => makeSlotDraft(m, m.id))
  slots[2].draft.cons = '4'
  slots[3].draft.cons = '5'
  const nextTeam = state.team.map((m, i) => toMemberBuild(slots[i], m, catalog))
  // Venti must not be treated as a modified slot or have unlocks wiped
  assert.equal(JSON.stringify(nextTeam[0]), beforeVentiJson)
  state.team = nextTeam
  assert.deepEqual(state.team[0].unlocks, { hexerei: false })

  state.team[2] = savedOdette
  assert.deepEqual(state.team[0].unlocks, { hexerei: false })
  const cov = coverage(
    state.team.map(c => ({ ...character(c.id), unlocks: c.unlocks, cons: c.cons })),
    null
  )
  assert.ok(cov.labels.includes('魔导 1 人 · 未达双魔导'))
  const restored = prepare(state)
  assert.match(restored.base, /venti char [^\n]*hexerei=0/)

  const cynoTeam = ['cyno', 'fischl', 'xingqiu', 'nahida'].map(makeMember)
  let cynoSlots = cynoTeam.map(m => makeSlotDraft(m, m.id))
  cynoSlots[0].draft.unlocks = { ...cynoSlots[0].draft.unlocks, revelation: false }
  let savedCynoTeam: any[] = cynoTeam.map((m, i) => toMemberBuild(cynoSlots[i], m, catalog))
  savedCynoTeam[2] = makeMember('odette')
  cynoSlots = savedCynoTeam.map(m => makeSlotDraft(m, m.id))
  cynoSlots[1].draft.cons = '6'
  savedCynoTeam = savedCynoTeam.map((m, i) => toMemberBuild(cynoSlots[i], m, catalog))
  assert.deepEqual(savedCynoTeam[0].unlocks, { revelation: false })
})
