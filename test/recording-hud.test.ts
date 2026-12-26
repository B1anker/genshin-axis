import { describe, test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { castsTsv, cooldown, fieldTsv, partyNames, readHud, type Hud, type HudFrame } from '../scripts/recording/hud.ts'
import { knownNames, parseFrames } from '../scripts/read-log.ts'

const dir = new URL('../examples/validation/recording/', import.meta.url)
const table = (name: string) =>
  readFileSync(new URL(name, dir), 'utf8')
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'))
const load = (name: string) => parseFrames(gunzipSync(readFileSync(new URL(name, dir))).toString()).hud
const known = knownNames()

// The run starts at this pts (frames.tsv) and its last hit is at 73.29 s.
const start = 6.556267
const end = start + 73.29
const owner = new Map(table('frames.tsv').map((r) => [+r[0], r[3]]))
// Entry skills fire on their own when the member comes in, so no E press shows.
const pressed = table('actions.tsv')
  .filter((r) => /战技|解封|元素爆发/.test(r[5]) && !r[5].startsWith('切入'))
  .map((r) => ({ frame: +r[1], name: r[4], action: r[5] === '元素爆发' ? 'Q' : 'E' }))

function check(frames: HudFrame[], frameLimit: number) {
  const { party, stretches, casts } = readHud(frames, known, start, end)
  assert.deepEqual(party, ['达妮卡', '奥黛塔', '安娜丝塔夏', '沃雅妮莎'])
  assert.equal(stretches.length, 15)
  let wrong = 0
  let total = 0
  for (const f of frames) {
    if (f.pts < start || f.pts > end) continue
    total++
    if (stretches.findLast((s) => s.pts <= f.pts)?.name !== owner.get(f.i)) wrong++
  }
  assert(wrong <= 15 * frameLimit, `${wrong} of ${total} frames name the wrong member`)
  const observed = casts.filter((c) => c.status === 'observed')
  assert.deepEqual(
    observed.map((c) => [c.name, c.action]),
    pressed.map((c) => [c.name, c.action]),
  )
  observed.forEach((c, i) => assert(Math.abs(c.frame - pressed[i].frame) <= frameLimit, `cast at frame ${c.frame}`))
  // At 69.3 s the icon locks for a second and a half without a press.
  assert.deepEqual(
    casts.filter((c) => c.status === 'unsure').map((c) => c.reason),
    ['icon-locked'],
  )
}

describe('real recording', () => {
  test('2560 x 1440 original', () => check(load('hud.jsonl.gz'), 2))
  test('re-encoded at 1920 x 1080', () => check(load('hud-1080.jsonl.gz'), 2))
  test('party slots stay with their member when the clip starts late', () => {
    const frames = load('hud.jsonl.gz')
    const { stretches } = readHud(frames, known, start + 40, end)
    assert.equal(stretches[0].name, '安娜丝塔夏')
    assert.equal(stretches.length, 6)
  })
})

// A lit symbol, a second one, and an unrelated picture.
const shape = (f: (x: number, y: number) => number) =>
  Array.from({ length: 144 }, (_, i) => f(i % 12, Math.floor(i / 12)).toString(16)).join('')
const star = shape((x, y) => (x === y || x + y === 11 ? 15 : 6))
const bars = shape((x) => (x % 4 < 2 ? 14 : 5))
const lit: Hud = {
  keys: [0, 0.9, 0.9, 0.9],
  names: [0.1, 0.1, 0.1, 0.1],
  contrast: 120,
  pink: -20,
  skill: '',
  art: star,
}
const gone: Hud = { ...lit, keys: [0, 0, 0, 0], names: [0, 0, 0, 0], contrast: 0 }
const party = ['达妮卡', '奥黛塔', '安娜丝塔夏', '沃雅妮莎']
const to = (slot: number): Partial<Hud> => ({ keys: [0, 1, 2, 3].map((k) => (k === slot ? 0 : 0.9)) })
function clip(...parts: [count: number, hud: Partial<Hud> | ((k: number) => Partial<Hud>)][]) {
  const frames: HudFrame[] = []
  for (const [count, hud] of parts)
    for (let k = 0; k < count; k++) {
      const i = frames.length
      const base: Hud = { ...lit, ...(typeof hud === 'function' ? hud(k) : hud) }
      frames.push({
        i,
        pts: i / 30,
        hud: { ...base, ...(i % 5 ? {} : { burst: base.burst ?? '' }), ...(i % 30 ? {} : { party }) },
      })
    }
  return readHud(frames, known)
}
const counting = (from: number) => (k: number) => ({ contrast: 90, art: bars, skill: (from - k / 30).toFixed(1) })
const summary = ({ casts }: ReturnType<typeof readHud>) =>
  casts.map((c) => [c.frame, c.action, c.status, c.reason, c.cooldown])

describe('casts', () => {
  test('dimmed icon, then a cooldown', () => {
    assert.deepEqual(summary(clip([40, {}], [10, { contrast: 20 }], [40, counting(17.9)])), [
      [40, 'E', 'observed', 'cooldown', 17.9],
    ])
  })
  test('a skill with a cast time counts from the pink ring, not from the cooldown', () => {
    assert.deepEqual(summary(clip([40, {}], [15, { pink: 30 }], [40, counting(15.9)])), [
      [40, 'E', 'observed', 'cooldown', 15.9],
    ])
  })
  test('an icon that goes dark and comes back is only a candidate', () => {
    assert.deepEqual(summary(clip([40, {}], [40, { contrast: 20 }], [40, {}])), [
      [40, 'E', 'unsure', 'icon-locked', null],
    ])
  })
  test('a flash behind the icon is not a cast', () => {
    assert.deepEqual(summary(clip([40, {}], [3, { contrast: 10, art: bars }], [40, {}])), [])
  })
  test('coming back during a running cooldown is not a cast', () => {
    const left = (from: number, slot: number) => (k: number) => ({ ...counting(from)(k), ...to(slot) })
    const result = clip(
      [40, {}],
      [10, { contrast: 20 }],
      [30, left(17.9, 0)],
      [60, { ...to(1), art: bars }],
      [40, left(14.9, 0)],
    )
    assert.deepEqual(
      result.stretches.map((s) => s.slot),
      [1, 2, 1],
    )
    assert.equal(summary(result).length, 1)
  })
  test('a skill used the moment a member comes in', () => {
    const dark = { ...to(1), contrast: 20 }
    const cooling = (k: number) => ({ ...counting(17.9)(k), ...to(1) })
    assert.deepEqual(summary(clip([40, {}], [10, dark], [40, cooling])), [[40, 'E', 'observed', 'cooldown', 17.9]])
    // The same digits without the dark icon belong to an older cast.
    assert.deepEqual(summary(clip([40, {}], [40, cooling])), [])
  })
  test('the icon unfolding after a burst is not a cast', () => {
    const after = { burst: '16.2' }
    assert.deepEqual(summary(clip([40, {}], [50, gone], [5, after], [8, { ...after, contrast: 10 }], [40, after])), [
      [40, 'Q', 'observed', 'cutscene', 16.2],
    ])
  })
  test('misread digits do not start a cooldown', () => {
    assert.deepEqual(summary(clip([40, {}], [5, { skill: '314' }], [40, {}])), [])
    assert.deepEqual(summary(clip([40, {}], [1, { skill: '12.5' }], [40, {}])), [])
  })
  test('hidden HUD is a burst only with a cooldown afterwards', () => {
    const after = { burst: '16.2' }
    assert.deepEqual(summary(clip([40, {}], [50, gone], [40, after])), [[40, 'Q', 'observed', 'cutscene', 16.2]])
    assert.deepEqual(summary(clip([40, {}], [50, gone], [40, {}])), [[40, 'Q', 'unsure', 'hud-hidden', null]])
  })
  test('a white flash does not split a cutscene', () => {
    const flash: Hud = { ...gone, keys: [0.9, 0.9, 0.9, 0.9] }
    assert.deepEqual(summary(clip([40, {}], [12, gone], [3, flash], [30, gone], [40, { burst: '16.2' }])), [
      [40, 'Q', 'observed', 'cutscene', 16.2],
    ])
  })
  test('field time bridges the cutscene', () => {
    const { stretches } = clip([40, {}], [50, gone], [40, { burst: '16.2' }], [40, to(2)])
    assert.deepEqual(
      stretches.map((s) => [s.slot, s.name, s.frame]),
      [
        [1, '达妮卡', 0],
        [3, '安娜丝塔夏', 130],
      ],
    )
  })
})

test('the names fade before the key box changes, and the fade sets the time', () => {
  const fading = { names: [0, 0.1, 0, 0] }
  const { stretches } = clip([40, {}], [2, fading], [30, { ...fading, ...to(1) }], [30, to(1)])
  assert.deepEqual(
    stretches.map((s) => s.frame),
    [0, 40],
  )
})
test('cooldown text', () => {
  assert.equal(cooldown('17.9'), 17.9)
  assert.equal(cooldown('(13。2）'), 13.2)
  assert.equal(cooldown('118'), 11.8)
  assert.equal(cooldown('RA'), null)
  assert.equal(cooldown(''), null)
})
test('party names survive stray characters', () => {
  assert.deepEqual(
    partyNames(
      [
        ['．达妮卡', '奥食塔', '“安娜丝塔夏一', '炒沃雅妮莎'],
        ['人达妮卡', '奥黛塔、', '客娜丝塔夏', '沃雅妮莎'],
        ['', '', '', ''],
      ],
      known,
    ),
    ['达妮卡', '奥黛塔', '安娜丝塔夏', '沃雅妮莎'],
  )
  assert.deepEqual(partyNames([['小明', '', '', '']], knownNames(['小明=aethercryo'])), ['小明', null, null, null])
})
test('no party list, no output', () => {
  const frames = Array.from({ length: 60 }, (_, i): HudFrame => ({ i, pts: i / 30, hud: gone }))
  assert.deepEqual(readHud(frames, known), { party: [null, null, null, null], stretches: [], casts: [] })
})
test('tables use dummy time', () => {
  const { stretches, casts } = clip([40, {}], [10, { contrast: 20 }], [40, counting(17.9)])
  const log = [
    { time: 0.5, id: 'danica', damage: 100 },
    { time: 0.7, id: 'odette', damage: 7 }, // off the field
    { time: 0.9, id: 'danica', damage: 20 },
  ]
  assert.deepEqual(fieldTsv(stretches, 1, log).split('\n')[1].split('\t').slice(0, 7), [
    '0.00',
    '1.97',
    '1.97',
    'danica',
    '1',
    '0.50,0.90',
    '120',
  ])
  assert.deepEqual(castsTsv(casts, 1).split('\n')[1].split('\t').slice(0, 9), [
    '0.33',
    'danica',
    'E',
    '',
    '',
    '1',
    '17.9',
    'observed',
    'cooldown',
  ])
  const entry = { seconds: 0.1, id: 'danica', hits: [log[2]] }
  const lines = castsTsv(casts, 1, [[log[0], log[2]]], [entry]).split('\n')
  assert.match(lines[1], /^0\.10\tdanica\tSwitch-in\t0\.90\t20\t\t\tinferred\tentry\t/)
  assert.match(lines[2], /^0\.33\tdanica\tE\t0\.50,0\.90\t120\t1\t/)
})
