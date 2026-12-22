import { test } from 'bun:test'
import assert from 'node:assert/strict'
import {
  critState,
  damageColors,
  hitMetrics,
  hitPaint,
  hitShape,
  hitStyle,
  layoutHitRows,
  pickHit,
  stackHitRow,
  timelineHitLabel,
} from '../ui/src/components/calculator/timelineHits.ts'

const direct = { index: 0, damage: 100, tag: 1, element: 'cryo' }
const star = { ...direct, tag: 36, reaction: 'stellar-conduct' }
const moon = { ...direct, tag: 32, element: 'electro', reaction: 'lunarcharged' }

test('damage colours use the hit element and preserve the separate reaction tints', () => {
  const elements = ['cryo', 'electro', 'pyro', 'anemo', 'hydro', 'dendro', 'geo', 'physical']
  const fills = elements.map((element) => hitPaint(element === 'physical' ? 'physical' : 'bar', element).fill)
  assert.equal(new Set(fills).size, elements.length)
  assert.equal(hitPaint('bar', 'cryo').fill, '#5ce0ec')
  assert.equal(hitPaint('swirl', 'electro', 'aggravate'), damageColors.electro)
  assert.notDeepEqual(hitPaint('dot', 'pyro', 'overload'), damageColors.pyro)
  assert.notDeepEqual(hitPaint('dot', 'cryo', 'superconduct'), damageColors.cryo)
  assert.equal(hitPaint('bar', 'pyro', 'melt'), damageColors.pyro)
})

test('stellar and lunar highlights run in opposite directions and distinguish each damage element', () => {
  for (const element of ['cryo', 'electro', 'anemo']) {
    const { fill } = hitPaint('star', element)
    assert.ok(Array.isArray(fill))
    assert.equal(fill[0].color, '#ffffff')
    assert.notEqual(fill[1].color, '#ffffff')
  }
  assert.notDeepEqual(hitPaint('star', 'cryo'), hitPaint('star', 'electro'))
  assert.notDeepEqual(hitPaint('star', 'cryo'), hitPaint('star', 'anemo'))
  const tints = ['electro', 'dendro', 'geo'].map((element) => {
    const { fill } = hitPaint('moon', element)
    assert.ok(Array.isArray(fill))
    assert.match(fill[1].color, /^#f.f.f.$/)
    return fill[0].color
  })
  assert.equal(new Set(tints).size, 3)
})

test('elemental crits have no border and regular hits have a light tint on each theme', () => {
  for (const [element, { fill }] of Object.entries(damageColors)) {
    if (element === 'physical') continue
    for (const dark of [false, true]) {
      const normal = hitStyle('bar', element, undefined, false, dark)
      const crit = hitStyle('bar', element, undefined, true, dark)
      assert.equal(crit.fill, fill)
      assert.equal(crit.stroke, 0)
      assert.notEqual(normal.fill, crit.fill)
      assert.notEqual(normal.fill, dark ? '#1b202d' : '#ffffff')
      assert.ok(normal.stroke > 0)
    }
  }
  assert.equal(hitStyle('bar', 'cryo', undefined, false, false).fill, '#e0f8fc')
  assert.notEqual(hitStyle('physical', 'physical', undefined, false, false).fill, '#ffffff')
  assert.ok(hitMetrics('bar').w > 7)
  assert.ok(hitMetrics('star', 15).h < 15)
})

test('the six reaction gradients retain their stops and only outline the white end', () => {
  for (const [shape, element, top, bottom] of [
    ['star', 'cryo', '#ffffff', '#74eaff'],
    ['star', 'electro', '#ffffff', '#aa87ff'],
    ['star', 'anemo', '#ffffff', '#54efc4'],
    ['moon', 'electro', '#bd69ff', '#fcfaff'],
    ['moon', 'dendro', '#73d833', '#fcfff6'],
    ['moon', 'geo', '#ffae30', '#fffef7'],
  ] as const) {
    const crit = hitStyle(shape, element, undefined, true, false)
    assert.deepEqual(crit.fill, [
      { offset: 0.16, color: top },
      { offset: 0.84, color: bottom },
    ])
    assert.ok(Array.isArray(crit.edge))
    assert.deepEqual(
      crit.edge.map((s) => s.color.slice(-2)),
      shape === 'star' ? ['80', '00'] : ['00', '80'],
    )
    const shared = hitStyle(shape, element, undefined, 'neutral', true)
    assert.equal(shared.fill, crit.fill)
    assert.equal(shared.edge, crit.edge)
    assert.equal(shared.details.length, 0)
    assert.equal(typeof hitStyle(shape, element, undefined, false, false).fill, 'string')
  }
})

test('core silhouettes and individual transformative crit rolls use the logged source and snapshot', () => {
  for (const [tag, reaction, shape] of [
    [26, 'bloom', 'bloom'],
    [27, 'bountifulcore', 'bloom'],
    [28, 'burgeon', 'burgeon'],
    [29, 'hyperbloom', 'hyperbloom'],
  ] as const) {
    const hit = { ...direct, tag, reaction, element: 'dendro', crit: false, calc: { cr: 0 } }
    assert.equal(hitShape(hit), shape)
    assert.equal(critState(hit), 'neutral')
    assert.equal(critState({ ...hit, calc: { cr: 0.2 } }), false)
    assert.equal(critState({ ...hit, calc: { cr: 0.2 }, crit: true }), true)
    assert.equal(hitStyle(shape, 'dendro', reaction, true, false).stroke, 0)
    assert.equal(hitStyle(shape, 'dendro', reaction, 'neutral', false).details.length, 1)
  }
  assert.equal(hitShape({ ...direct, tag: 33, reaction: 'lunarbloom' }), 'moon')
  const swirl = { ...direct, tag: 24, transformReaction: 'swirl-electro', reaction: 'aggravate', crit: false }
  assert.equal(critState(swirl), 'neutral')
  assert.equal(critState({ ...swirl, calc: { cr: 0.3 } }), false)
  assert.equal(critState({ ...direct, crit: false, calc: { cr: 0 } }), false)
})

test('timeline labels identify stellar damage and only show individual crit results', () => {
  const actor = { id: 'mitya' }
  assert.match(timelineHitLabel({ ...star, crit: true }, actor), /冰星超导 · 100 · 暴击/)
  assert.match(timelineHitLabel({ ...star, element: 'electro', crit: false }, actor), /雷星超导 · 100 · 未暴击/)
  const superconduct = { ...direct, tag: 18, reaction: 'superconduct', element: 'cryo', damage: 7506, crit: false }
  assert.equal(timelineHitLabel(superconduct, actor), '超导 · 7,506')
  const shared = { ...star, tag: 35, reaction: 'stellar-swirl', shared: true, crit: true }
  assert.equal(timelineHitLabel(shared, actor), '冰星扩散 · 共算 · 100 · 反应与旋涡')
  const lunarCharge = { ...moon, tag: 30, reaction: 'lunarcharged', shared: true, crit: true }
  assert.equal(timelineHitLabel(lunarCharge, actor), '月感电 · 共算 · 100 · 雷暴云定期劈雷')
  const lunarCrystallize = { ...moon, tag: 31, reaction: 'lunarcrystallize', shared: true, crit: true }
  assert.equal(timelineHitLabel(lunarCrystallize, actor), '月结晶 · 共算 · 100 · 协同伤害')
  assert.doesNotMatch(timelineHitLabel(shared, actor), /暴击/)
  assert.doesNotMatch(timelineHitLabel(moon, actor), /暴击/)
  assert.doesNotMatch(timelineHitLabel(moon, actor), /无单独判定/)
})

test('crit focus surfaces folded hits without attributing crits to shared reactions', () => {
  const plain = { ...star, crit: false }
  const crit = { ...star, crit: true, damage: 20 }
  const shared = { ...moon, shared: true, crit: true }
  const frames = [
    { frame: 1, data: [plain, crit, shared] },
    { frame: 5, data: [direct, plain] },
  ]
  const layout = (focus: boolean | 'neutral' | null) => layoutHitRows(frames, 0, 10, 300, 1, plain, undefined, focus)
  const [unknown, reactions, common] = layout(true)
  assert.equal(reactions[0].hit, crit)
  assert.equal(reactions[0].clusterDamage, 120)
  assert.equal(reactions[0].dimmed, false)
  assert.equal(reactions[1].dimmed, true)
  assert.equal(common[0].dimmed, true)
  assert.equal(unknown[0].dimmed, true)
  const normal = layout(false)
  assert.equal(normal[1][0].hit, plain)
  assert.equal(normal[2][0].dimmed, true)
  assert.equal(normal[0][0].dimmed, true)
  const neutral = layout('neutral')
  assert.equal(neutral[0][0].dimmed, false)
  assert.equal(neutral[1][0].dimmed, true)
  assert.equal(neutral[2][0].dimmed, false)
  assert.ok(
    layout(null)
      .flat()
      .every((item) => !item.dimmed),
  )
})

test('damage shapes respect the source attack even with a secondary reaction', () => {
  assert.equal(hitShape({ ...direct, reaction: 'melt' }), 'bar')
  assert.equal(hitShape({ ...direct, element: 'physical' }), 'physical')
  assert.equal(hitShape({ ...direct, tag: 17, reaction: 'overload' }), 'dot')
  assert.equal(hitShape({ ...direct, tag: 23, reaction: 'swirl-cryo' }), 'swirl')
  assert.equal(hitShape({ ...direct, tag: 24, transformReaction: 'swirl-electro', reaction: 'aggravate' }), 'swirl')
  assert.equal(hitShape({ ...direct, tag: 37, reaction: 'stellar-swirl' }), 'star')
})

test('crit does not replace the damage glyph or apply to a shared reaction', () => {
  for (const hit of [direct, star, moon]) {
    const crit = { ...hit, crit: true }
    assert.equal(critState(hit), 'neutral')
    assert.equal(critState(crit), true)
    assert.equal(hitShape(crit), hitShape(hit))
  }
  const shared = { ...moon, tag: 30, shared: true, crit: true }
  assert.equal(hitShape(shared), 'moon')
  assert.equal(critState(shared), 'neutral')
})

test('simultaneous hits stay on separate character, reaction and shared rows with original segment indices', () => {
  const data = [star, { ...moon, index: 1 }, direct, { ...moon, shared: true, tag: 30 }, { ...direct, index: 1 }]
  const rows = layoutHitRows([{ frame: 50, data }], 0, 100, 300, 2)
  assert.ok(rows.every((row) => row.length === 1 && row[0].cx === 150))
  assert.deepEqual(
    rows.map(([m]) => [m.lane, m.shape, m.seg]),
    [
      [0, 'bar', 2],
      [0, 'star', 0],
      [1, 'bar', 4],
      [1, 'moon', 1],
      [2, 'moon', 3],
    ],
  )
})

test('selection wins over effect highlight and damage when reactions overlap', () => {
  const selected = { ...star, damage: 1 }
  const lit = { ...moon, damage: 5 }
  const frames = [{ frame: 32, data: [star, lit, selected] }]
  const highlights = new Set([lit])
  assert.equal(layoutHitRows(frames, 0, 100, 100, 1)[1][0].hit, star)
  assert.equal(layoutHitRows(frames, 0, 100, 100, 1, undefined, highlights)[1][0].hit, lit)
  const row = layoutHitRows(frames, 0, 100, 100, 1, selected, highlights)[1]
  assert.equal(row.length, 1)
  assert.equal(row[0].hit, selected)
  assert.equal(row[0].active, true)
  assert.equal(row[0].seg, 2)
  assert.equal(row[0].clusterCount, 3)
  assert.equal(row[0].clusterDamage, 106)
})

test('simultaneous stars overlap horizontally at full and maximum zoom with the selected hit in front', () => {
  const normal = { ...star, crit: false, damage: 5 }
  const crit = { ...star, crit: true }
  const frames = [{ frame: 719, data: [normal, direct, crit] }]
  for (const [start, span, width] of [
    [0, 3600, 240],
    [659, 120, 1200],
  ]) {
    for (const selected of [normal, crit]) {
      const [, row] = layoutHitRows(frames, start, span, width, 1, selected)
      const items = stackHitRow(row, 40, 20, width)
      assert.equal(items.length, 1)
      const [front] = items
      assert.equal(front.hit, selected)
      assert.equal(front.state, selected.crit)
      assert.equal(front.cx, ((719 - start) / span) * width)
      assert.equal(front.y + front.h / 2, 40)
      assert.equal(front.h, hitMetrics('star').h)
      assert.equal(front.cluster.sameFrame, true)
      assert.equal(front.cluster.clusterDamage, 105)
      assert.equal(front.cards.length, 1)
      const [back] = front.cards
      assert.equal(back.point.hit, selected === normal ? crit : normal)
      assert.ok(back.cx > front.cx && back.cx < front.cx + front.w)
      assert.ok(back.alpha > 0 && back.alpha < 1)
      assert.equal(pickHit(items, 0, front.cx, 40)?.folded, undefined)
      const exposedX = (front.cx + back.cx + front.w) / 2
      assert.equal(pickHit(items, 0, exposedX, 40)?.folded?.hit, back.point.hit)
    }
  }
})

test('a selected pair of lunar hits stays together when a stronger core arrives a frame later', () => {
  const a = { ...moon, crit: true, damage: 37190 }
  const b = { ...moon, crit: false, damage: 12128 }
  const core = { ...direct, element: 'dendro', tag: 26, reaction: 'bloom', damage: 42812 }
  const frames = [
    { frame: 1028, data: [a, b] },
    { frame: 1029, data: [core] },
  ]
  for (const selected of [a, b]) {
    const [, row] = layoutHitRows(frames, 968, 120, 1032, 1, selected)
    const items = stackHitRow(row, 40, 20, 1032)
    const [front] = items
    assert.equal(front.hit, selected)
    assert.equal(front.cluster.sameFrame, false)
    const [near, far] = front.cards
    assert.equal(near.point.hit, selected === a ? b : a)
    assert.equal(far.point.hit, core)
    const picked = pickHit(items, 0, (near.cx + far.cx + front.w) / 2, 40)
    assert.equal(picked?.folded?.hit, core)
    assert.equal(picked?.openFrame, false)
  }
  const [, lit] = layoutHitRows(frames, 968, 120, 1032, 1, a, new Set([core]))
  assert.equal(lit[0].behind[0].hit, core)
})

test('long stacks show at most two fading cards and retain all damage and frame details', () => {
  const hits = [direct, { ...direct }, { ...direct }, { ...direct }]
  const frames = [{ frame: 60, data: hits }]
  const [row] = layoutHitRows(frames, 0, 100, 100, 1)
  const items = stackHitRow(row, 24, 20, 100)
  assert.equal(items.length, 1)
  const [front] = items
  assert.equal(front.cluster.clusterCount, hits.length)
  assert.equal(front.cluster.clusterDamage, 400)
  assert.equal(front.cards.length, 2)
  const [near, far] = front.cards
  assert.ok(front.cx < near.cx && near.cx < far.cx)
  assert.ok(far.alpha > 0 && far.alpha < near.alpha && near.alpha < 1)
  assert.equal(pickHit(items, 0, (front.cx + near.cx + front.w) / 2, 24)?.openFrame, true)
  assert.equal(pickHit(items, 0, front.cx, 24)?.openFrame, false)
  assert.equal(pickHit(items, 1, front.cx, 24), undefined)
})

test('cards fan left at the viewport edge without moving the front hit', () => {
  const [row] = layoutHitRows([{ frame: 96, data: [direct, { ...direct }] }], 0, 100, 100, 1)
  const items = stackHitRow(row, 24, 20, 100)
  const [front] = items
  assert.equal(front.cx, 96)
  const [back] = front.cards
  assert.ok(back.cx < front.cx && back.cx > front.cx - front.w)
  assert.equal(pickHit(items, 0, (front.cx + back.cx - front.w) / 2, 24)?.folded?.hit, back.point.hit)
})

test('shared reactions retain their neutral state when folded', () => {
  const shared = [star, moon].map((hit) => ({ ...hit, shared: true }))
  const [, , common] = layoutHitRows([{ frame: 60, data: shared }], 0, 100, 100, 1)
  const [front] = stackHitRow(common, 32, 64, 100)
  assert.equal(front.state, 'neutral')
  assert.equal(front.cards[0].point.state, 'neutral')
})

test('adjacent frames retain their original times behind the front hit and separate when zoomed in', () => {
  const next = { ...direct, damage: 10 }
  const frames = [
    { frame: 7, data: [direct] },
    { frame: 8, data: [next] },
  ]
  const [dense] = layoutHitRows(frames, 0, 100, 100, 1, next)
  assert.equal(dense.length, 1)
  assert.equal(dense[0].cx, 8)
  assert.equal(dense[0].clusterDamage, 110)
  assert.equal(dense[0].sameFrame, false)
  const [front] = stackHitRow(dense, 24, 20, 100)
  assert.equal(front.cards[0].point.frame, 7)
  assert.equal(front.cards[0].point.hit, direct)
  const [zoomed] = layoutHitRows(frames, 6, 4, 100, 1, next)
  assert.deepEqual(new Set(zoomed.map((m) => m.cx)), new Set([25, 50]))
  assert.ok(zoomed.every((m) => m.clusterCount === 1))
  assert.ok(stackHitRow(zoomed, 24, 20, 100).every((m) => m.cards.length === 0))
})

test('the closer column gets the second layer even when its main hit has lower priority', () => {
  const frames = [10, 28, 30].map((frame) => ({ frame, data: [{ ...star, damage: 100 - frame }] }))
  const [, row] = layoutHitRows(frames, 0, 100, 100, 1)
  const items = stackHitRow(row, 20, 20, 100)
  assert.deepEqual(
    items.map((m) => m.cluster.clusterCount),
    [1, 2],
  )
  assert.equal(items[1].cluster.behind[0].frame, 28)
})

test('viewport includes only visible hits and invalid owners never leak into shared reactions', () => {
  const frames = [
    { frame: 4, data: [star] },
    { frame: 5, data: [direct, { ...star, index: 1 }] },
    { frame: 15, data: [moon] },
  ]
  const visible = layoutHitRows(frames, 5, 10, 100, 1).flat()
  assert.equal(visible.length, 1)
  assert.equal(visible[0].hit, direct)
  assert.equal(visible[0].cx, 0)
  assert.equal(layoutHitRows(frames, 5, 10, 0, 1).flat().length, 0)
})
