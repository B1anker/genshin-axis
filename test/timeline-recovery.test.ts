import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { recoveryLog } from '../lib/adaptive.ts'
import { recoveryTimeline } from '../public/timeline.ts'

const team = [
  { id: 'xingqiu', name: '行秋', element: 'hydro' },
  { id: 'bennett', name: '班尼特', element: 'pyro' },
]
const event = (frame, text) => ({ event: 'user', frame, msg: 'recovery ' + text })
const render = (logs) => recoveryTimeline(recoveryLog(logs, team), team, 2400)

test('the timeline omits the disclosure for ordinary runs and choices outside the displayed replay', () => {
  assert.equal(recoveryTimeline(undefined, team, 2400), '')
  assert.equal(render([]), '')
  assert.equal(render([event(-1, 'favonius xingqiu 80 80 0'), event(2400, 'pickup bennett 45 60 15')]), '')
})

test('each decision links to its exact frame, including handoffs on the same frame and after a page boundary', () => {
  const html = render([
    event(0, 'favonius xingqiu 80 80 0'),
    event(1200, 'swap bennett 47.5 60 13.225'),
    event(1200, 'pickup bennett 47.5 60 13.225'),
    event(2399, 'cd xingqiu 80 80 0'),
    event(2398, 'finish xingqiu 79.999 80 0'),
  ])
  assert.match(html, /<details id="recoveryLog">\s*<summary>本场动态调整 · 5 次/)
  const rows = [...html.matchAll(/<button type="button" data-at="(\d+)">([\s\S]*?)<\/button>/g)]
  assert.deepEqual(
    rows.map((r) => Number(r[1])),
    [0, 1200, 1200, 2398, 2399],
  )
  assert.match(rows[0][2], /行秋.*西风可触发，补 A[\s\S]*能量 80 \/ 80/)
  assert.match(rows[1][2], /20\.00s[\s\S]*班尼特.*提前切人接球[\s\S]*能量 47\.5 \/ 60.*在途 13\.22/)
  assert.match(rows[2][2], /开 Q 前等球/)
  assert.match(rows[3][2], /接近满能，补 A[\s\S]*能量 &lt;80 \/ 80/)
  assert.match(rows[4][2], /能量已满，等 Q 冷却/)
  assert.doesNotMatch(html, /西风未触发|undefined|NaN/)
})
