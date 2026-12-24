import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { recoveryLog } from '../lib/adaptive.ts'
import { textOf } from './helpers/render.ts'
import { TimelineView } from '../ui/src/components/calculator/TimelineView.tsx'

const team = [
  { id: 'xingqiu', name: '行秋', element: 'hydro' },
  { id: 'bennett', name: '班尼特', element: 'pyro' },
]
const event = (frame, text) => ({ event: 'user', frame, msg: 'recovery ' + text })
const renderRows = (recovery) =>
  textOf(TimelineView, {
    sample: { trace: { warning: 'no replay' }, effects: [], actions: [], hits: [], recovery },
    chars: team,
    seconds: 40,
  })
const render = (logs) => renderRows(recoveryLog(logs, team))

test('the timeline omits the disclosure for ordinary runs and choices outside the displayed replay', () => {
  for (const text of [
    renderRows(undefined),
    render([]),
    render([event(-1, 'favonius xingqiu 80 80 0'), event(2400, 'pickup bennett 45 60 15')]),
  ])
    assert.doesNotMatch(text, /动态调整/)
})

test('each decision links to its exact frame, including handoffs on the same frame and after a page boundary', () => {
  const text = render([
    event(0, 'favonius xingqiu 80 80 0'),
    event(1200, 'swap bennett 47.5 60 13.225'),
    event(1200, 'pickup bennett 47.5 60 13.225'),
    event(2399, 'cd xingqiu 80 80 0'),
    event(2398, 'finish xingqiu 79.999 80 0'),
  ])
  assert.match(text, /动态调整 · 5 次/)
  const rows = text.split(/(?<!\d)(?=\d+\.\d{2}s \d+ 帧 (?:行秋|班尼特))/).slice(1)
  assert.deepEqual(
    rows.map((r) => Number(/s (\d+) 帧/.exec(r)[1])),
    [0, 1200, 1200, 2398, 2399],
  )
  assert.match(rows[0], /行秋.*西风可触发，补 A.*能量 80 \/ 80/)
  assert.match(rows[1], /20\.00s.*班尼特.*提前切人接球.*能量 47\.5 \/ 60.*在途 13\.22/)
  assert.match(rows[2], /开 Q 前等球/)
  assert.match(rows[3], /接近满能，补 A.*能量 <80 \/ 80/)
  assert.match(rows[4], /能量已满，等 Q 冷却/)
  assert.doesNotMatch(text, /西风未触发|undefined|NaN/)
})
