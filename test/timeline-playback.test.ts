import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { atFrame } from '../shared/combat/timeline.ts'
import { TimelineView } from '../ui/src/components/timeline/TimelineView.tsx'
import { layoutHitRows, stackHitRow } from '../ui/src/components/timeline/hits.ts'
import { hitFlashes, playbackStartFrame, runningDamage, turnPage } from '../ui/src/components/timeline/playback.ts'

const hit = (index: number, damage: number, extra = {}) => ({
  index,
  damage,
  element: 'cryo',
  ability: 'skill',
  target: 1,
  ...extra,
})

test('playback turns the page when the pointer leaves the window, and only then', () => {
  const view = { start: 0, span: 1200, total: 3600 }
  assert.equal(turnPage(1100, 1199, view), null)
  assert.equal(turnPage(1199, 1201, view), 1153)
  // The last page ends with the fight.
  assert.equal(turnPage(2599, 2601, { ...view, start: 1400 }), 2400)
  // A window panned to another part of the fight is not dragged back.
  assert.equal(turnPage(1199, 1201, { ...view, start: 2000 }), null)
  assert.equal(turnPage(1201, 1210, view), null)
})

test('playback starts from 0 only when untouched or at the end, and resumes from user-located frames', () => {
  assert.equal(playbackStartFrame(496, 3599, false), 0)
  assert.equal(playbackStartFrame(496, 3599, true), 496)
  assert.equal(playbackStartFrame(3599, 3599, true), 0)
})

test('damage so far adds up to the fight, with shared reactions only in the team total', () => {
  const series = runningDamage(
    [
      { frame: 10, data: [hit(0, 100), hit(1, 40)] },
      { frame: 30, data: [hit(0, 60), hit(1, 500, { shared: true })] },
    ],
    2,
  )
  assert.equal(atFrame(series, 9), undefined)
  assert.deepEqual(atFrame(series, 29), { total: 140, byMember: [100, 40] })
  assert.deepEqual(atFrame(series, 30), { total: 700, byMember: [160, 40] })
})

test('every hit on the chart flashes once, and damage numbers do not pile up', () => {
  const frames = [
    { frame: 100, data: [hit(0, 9000), hit(0, 800), hit(0, 700)] },
    { frame: 104, data: [hit(0, 10000)] },
    { frame: 600, data: [hit(1, 8000)] },
    { frame: 700, data: [hit(1, 50)] },
    { frame: 1300, data: [hit(1, 9999)] },
  ]
  const items = layoutHitRows(frames, 0, 1200, 1000, 2).flatMap((row) => stackHitRow(row, 20, 16, 1000))
  const flashes = hitFlashes(items, 10000, 72)
  assert.deepEqual(
    flashes.map((flash) => flash.frame),
    // The 700 at frame 100 is the fourth hit of its marker, which draws three.
    [100, 100, 104, 600, 700],
  )
  assert.deepEqual(
    flashes.filter((flash) => flash.labelled).map((flash) => flash.hit.damage),
    [10000, 8000],
  )
  assert.equal(flashes.find((flash) => flash.hit.damage === 10000)!.weight, 1)
})

test('the timeline offers playback and shows damage shares until it plays', () => {
  const sample = {
    trace: { warning: 'no replay' },
    effects: [],
    actions: [{ index: 0, frame: 0, action: 'skill' }],
    hits: [hit(0, 1000, { frame: 24 })],
  }
  const chars = [{ id: 'a', name: '甲', element: 'cryo', icon: 'x' }]
  const html = renderToStaticMarkup(createElement(TimelineView, { sample, chars, seconds: 60, shares: { a: 61.5 } }))
  assert.match(html, /播放<\/button>/)
  assert.match(html, /aria-label="播放速度 1 倍"/)
  assert.match(html, /61\.5%/)
  assert.ok(!html.includes('累计伤害') && !html.includes('data-playing'))
})
