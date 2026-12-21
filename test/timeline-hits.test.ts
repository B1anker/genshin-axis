import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { hitShape, isCritical, layoutHitRows } from '../ui/src/components/calculator/timelineHits.ts'

const direct = { index: 0, damage: 100, tag: 1, element: 'cryo' }
const star = { ...direct, tag: 36, reaction: 'stellar-conduct' }
const moon = { ...direct, tag: 32, element: 'electro', reaction: 'lunarcharged' }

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
    assert.equal(isCritical(hit), false)
    assert.equal(isCritical(crit), true)
    assert.equal(hitShape(crit), hitShape(hit))
  }
  const shared = { ...moon, tag: 30, shared: true, crit: true }
  assert.equal(hitShape(shared), 'moon')
  assert.equal(isCritical(shared), false)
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

test('adjacent frames across a bin edge fold at the selected hit position and separate when zoomed in', () => {
  const next = { ...direct, damage: 10 }
  const frames = [
    { frame: 7, data: [direct] },
    { frame: 8, data: [next] },
  ]
  const [dense] = layoutHitRows(frames, 0, 100, 100, 1, next)
  assert.equal(dense.length, 1)
  assert.equal(dense[0].cx, 8)
  assert.equal(dense[0].clusterDamage, 110)
  const [zoomed] = layoutHitRows(frames, 6, 4, 100, 1, next)
  assert.deepEqual(new Set(zoomed.map((m) => m.cx)), new Set([25, 50]))
  assert.ok(zoomed.every((m) => m.clusterCount === 1))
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
