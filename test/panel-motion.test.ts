import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CountUp, Fresh } from '../ui/src/components/common/Motion.tsx'
import { UpgradeRace, raceOrder, type RaceLane } from '../ui/src/components/calculator/UpgradeRace.tsx'

const lanes: RaceLane[] = [
  { id: 'c1', label: '1 命', gain: 0.1, clear: true },
  { id: 'c2', label: '2 命', gain: 0.3, clear: true },
  { id: 'ref', label: '4★参考', gain: -0.1 },
  { id: 'c6', label: '6 命', gain: null },
  { id: 'sig', label: '专武', gain: null },
]
const race = (props: object) =>
  renderToStaticMarkup(createElement(UpgradeRace, { lanes, current: null, running: false, element: 'cryo', ...props }))

test('upgrade lanes are ranked by gain, with unfinished ones last in the order they run', () => {
  assert.deepEqual(
    raceOrder(lanes).map((lane) => lane.id),
    ['c2', 'c1', 'ref', 'c6', 'sig'],
  )
})

test('bars start at the zero line and losses run to its left', () => {
  const html = race({ running: true, current: 'c6' })
  assert.match(html, /mo-race-bar" style="left:25%;width:75%"/)
  assert.match(html, /mo-race-bar is-loss" style="left:0%;width:25%"/)
  assert.equal(html.match(/mo-race-comet/g)?.length, 1)
  assert.match(html, /计算中/)
  assert.match(html, /等待中/)
  assert.ok(!html.includes('is-winner'), 'no winner before the race is over')
})

test('only a clear gain wins, and lanes without a result leave after a stopped run', () => {
  const html = race({})
  assert.equal(html.match(/is-winner/g)?.length, 1)
  assert.match(html, /is-winner"><span class="mo-race-name" title="2 命"/)
  assert.ok(!html.includes('6 命') && !html.includes('等待中'))
  assert.ok(!race({ lanes: lanes.map((lane) => ({ ...lane, clear: false })) }).includes('is-winner'))
})

test('content is complete before any animation runs', () => {
  assert.equal(renderToStaticMarkup(createElement(CountUp, { value: 220494 })), '220,494')
  assert.equal(
    renderToStaticMarkup(createElement(Fresh, { value: 1, className: 'x' }, '9/9/9')),
    '<span class="x">9/9/9</span>',
  )
})

test('panel entrances apply to the open tab only and not with reduced motion', () => {
  const css = readFileSync(new URL('../ui/src/styles/motion.css', import.meta.url), 'utf8')
  // The tab library keeps a closing panel on the page for as long as it has an animation of its own.
  for (const [rule] of css.matchAll(/^.*\[data-slot=tabs-content\].*$/gm)) assert.match(rule, /\[data-state=active\]/)
  const start = css.indexOf('@media (prefers-reduced-motion: no-preference)')
  const moving = css.replace(/@keyframes.*/g, '')
  assert.ok(start > 0)
  assert.doesNotMatch(moving.slice(0, start), /\b(animation|transition):(?! opacity 240ms)/)
})
