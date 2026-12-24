import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { axisExecutable, engineDir } from '../lib/node/axis.ts'
import { observeVideo } from '../scripts/validate-video.ts'
import { p12, p12Scoreboard } from '../scripts/validation/swirl-p12.ts'
import { cases } from '../scripts/validation/swirl.ts'

test('P12 scoreboard increments recover each final counter in video order', () => {
  assert.equal(p12Scoreboard.length, 543)
  const totals: Record<string, number> = {}
  const seen = new Set<string>()
  let previous = -1
  for (const { frame, id, increment, cumulative } of p12Scoreboard) {
    assert.ok(Number.isInteger(frame) && frame >= previous && id in p12.actual)
    previous = frame
    const key = frame + '/' + id
    assert.ok(!seen.has(key), key)
    seen.add(key)
    assert.ok(Number.isInteger(increment) && increment > 0)
    totals[id] = (totals[id] ?? 0) + increment
    assert.equal(totals[id], cumulative, key)
  }
  assert.deepEqual(totals, p12.actual)
  assert.equal(
    Object.values(totals).reduce((a, b) => a + b, 0),
    p12.total,
  )
  assert.equal(cases[0].hits.length, 26)
  assert.equal(p12.hits.length, 58)
  assert.equal(new Set(p12.hits.map((h) => [h.id, h.ability, h.ordinal].join('/'))).size, p12.hits.length)
  assert.deepEqual(
    p12.hits.slice(-3).map((h) => h.damage),
    [3786, 102783, 122081],
  )
})

const rust = join(engineDir(), process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust')
for (const [name, bin] of [
  ['Go', axisExecutable()],
  ['Rust', rust],
]) {
  test.skipIf(name === 'Rust' && !existsSync(bin))(
    name + ' P12 replay lands all 58 labelled contacts including the closing charged attack',
    () => {
      const replay = observeVideo({ ...p12, seed: 730003 }, bin)
      assert.equal(replay.hits.length, 58)
      for (const hit of replay.hits) {
        assert.equal(hit.status, 'matched', hit.ability + ' ' + hit.ordinal)
        assert.ok(Math.abs(hit.offset) < 0.4, hit.ability + ' ' + hit.ordinal + ' ' + hit.offset)
      }
    },
    120000,
  )
}
