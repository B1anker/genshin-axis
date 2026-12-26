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

// Three more teams. Casts were checked against the frames by eye. See the README
// next to the readings.
describe('other teams', () => {
  const runs = [
    {
      title: '兹白：每次灵驹飞踏都让图标起火，没有冷却',
      file: 'hud-zibai.jsonl.gz',
      start: 6.0062,
      last: 87.06,
      party: ['哥伦比娅', '兹白', '莉奈娅', '叶洛亚'],
      field:
        'columbina0.0 linnea1.5 illuga2.4 zibai3.8 columbina14.4 linnea20.2 illuga21.3 columbina24.6 zibai27.4 columbina41.8 linnea43.3 illuga44.3 columbina47.5 linnea48.7 columbina51.7 zibai54.0 columbina66.5 linnea69.3 illuga70.8 zibai73.9',
      casts: {
        'columbina E': '0.3 18.0 42.0 66.6',
        'linnea E': '1.7 20.3 43.4 69.6',
        'illuga E': '2.8 21.8 44.6 71.0',
        'zibai E':
          '3.9 4.4 5.5 7.7 9.1 12.1 27.6 28.1 29.1 32.0 34.4 37.4 54.1 54.6 55.7 57.9 61.1 64.1 74.2 74.7 75.6 78.2 79.4 82.3',
        'illuga Q': '23.5 46.5 72.8',
        'columbina Q': '24.9 67.2',
        'zibai Q': '30.3 58.8 80.2',
        'linnea Q': '49.4',
      },
    },
    {
      title: '丝柯克：战技期间图标和 E 键都不在画面上',
      file: 'hud-skirk.jsonl.gz',
      start: 6.163,
      last: 68.97,
      party: ['丝柯克', '沃雅妮莎', '爱可菲', '芙宁娜'],
      field:
        'skirk0.0 vodyanitsa1.8 escoffier3.3 furina4.3 skirk5.8 escoffier23.9 vodyanitsa25.0 furina26.3 escoffier29.4 skirk31.7 vodyanitsa47.1 escoffier48.4 furina49.6 skirk53.4',
      casts: {
        'skirk E': '1.0 10.4 32.6 54.2',
        'vodyanitsa E': '2.2 25.3 47.6',
        'escoffier E': '3.3 24.2 48.7',
        'furina E': '4.7 26.6 49.9',
        'skirk Q': '6.2 34.0 59.2',
        'furina Q': '27.5 50.8',
        'escoffier Q': '29.8',
      },
    },
    {
      title: '菈乌玛：队伍栏比平时高 18 像素',
      file: 'hud-lauma.jsonl.gz',
      start: 6.38,
      last: 91.98,
      party: ['哥伦比娅', '菈乌玛', '妮露', '纳西妲'],
      field:
        'nahida0.0 nilou1.0 columbina3.7 lauma5.5 columbina8.1 lauma17.7 nilou19.5 nahida22.4 columbina25.8 lauma28.7 nilou34.8 nahida40.9 columbina42.0 nahida53.6 nilou56.4 lauma59.7 columbina61.3 lauma74.6 nahida76.7 nilou77.8 columbina80.8',
      casts: {
        'nahida E': '0.1 22.9 41.4 55.6 77.0',
        'nilou E': '1.3 19.9 38.3 56.7 77.9',
        'columbina E': '3.9 26.0 43.5 61.5 81.0',
        'lauma E': '5.9 18.1 30.8 59.9 74.8',
        'nahida Q': '23.2 53.6',
        'columbina Q': '26.5 47.6 72.3',
        'lauma Q': '31.8',
      },
    },
  ]
  const close = (times: number[], expected: string) => {
    const want = expected.split(' ').map(Number)
    assert.equal(times.length, want.length, `${times.map((t) => t.toFixed(1)).join(' ')}, expected ${expected}`)
    times.forEach((t, i) => assert(Math.abs(t - want[i]) < 0.11, `${t.toFixed(2)}, expected ${want[i]}`))
  }
  for (const { title, file, start, last, party, field, casts } of runs)
    test(title, () => {
      const read = readHud(load(file), known, start, start + last)
      assert.deepEqual(read.party, party)
      assert.equal(read.stretches.map((s) => s.id + (s.pts - start).toFixed(1)).join(' '), field)
      assert.deepEqual(
        read.casts.filter((c) => c.status !== 'observed'),
        [],
      )
      assert.equal(read.casts.length, Object.values(casts).join(' ').split(' ').length)
      for (const [key, times] of Object.entries(casts))
        close(
          read.casts.filter((c) => `${c.id} ${c.action}` === key).map((c) => c.pts - start),
          times,
        )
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
  shown: [true, true],
  contrast: 120,
  pink: -20,
  flame: -20,
  skill: '',
  art: star,
}
const gone: Hud = { ...lit, keys: [0, 0, 0, 0], names: [0, 0, 0, 0], shown: [false, false], contrast: 0 }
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
  test('a burst counts without a cooldown when the member leaves right after it', () => {
    const { casts } = clip([40, {}], [50, gone], [2, {}], [40, to(1)])
    assert.deepEqual(summary({ casts } as ReturnType<typeof clip>), [[40, 'Q', 'observed', 'cutscene', null]])
  })
  test('a switch straight into a burst belongs to the member coming in', () => {
    const { casts, stretches } = clip([40, {}], [50, gone], [40, { ...to(1), burst: '13.2' }])
    assert.deepEqual(
      casts.map((c) => [c.name, c.frame, c.cooldown]),
      [['奥黛塔', 40, 13.2]],
    )
    assert.deepEqual(
      stretches.map((s) => s.frame),
      [0, 40],
    )
  })
  test('no icon on screen, no casts', () => {
    // The mode hides E and its key box, and moving scenery takes their place.
    const scenery = (k: number): Partial<Hud> => ({
      shown: [false, true],
      contrast: k % 20 < 10 ? 120 : 20,
      art: k % 40 < 20 ? bars : star,
    })
    assert.deepEqual(summary(clip([40, {}], [200, scenery], [40, counting(7.8)])), [
      [40, 'E', 'observed', 'icon-gone', null],
    ])
  })
  test('dimming, lighting up and then cooling down is one press', () => {
    assert.deepEqual(summary(clip([40, {}], [8, { contrast: 20 }], [5, {}], [40, counting(16.9)])), [
      [40, 'E', 'observed', 'cooldown', 16.9],
    ])
  })
  test('a new symbol shortly before the cooldown is the same press', () => {
    const second = { art: bars }
    assert.deepEqual(summary(clip([40, {}], [12, second], [40, counting(17.4)])), [
      [40, 'E', 'observed', 'cooldown', 17.4],
    ])
    // A tap before that dates the press.
    assert.deepEqual(summary(clip([30, {}], [3, { pink: 30 }], [7, {}], [12, second], [40, counting(17.4)])), [
      [30, 'E', 'observed', 'cooldown', 17.4],
    ])
  })
  test('pressed as soon as the last cooldown ends', () => {
    const first = (k: number) => counting(1.9)(Math.min(k, 57))
    assert.deepEqual(summary(clip([58, first], [10, { contrast: 20 }], [40, counting(11.9)])), [
      [58, 'E', 'observed', 'cooldown', 11.9],
    ])
  })
  test('a burning icon that goes dark was pressed, a flash on the screen was not', () => {
    const dim = { contrast: 20 }
    const fire = (k: number): Partial<Hud> => ({ contrast: k < 1 ? 80 : 20, flame: 120, pink: 80 })
    assert.deepEqual(summary(clip([40, dim], [20, fire], [40, dim])), [[41, 'E', 'observed', 'icon-flame', null]])
    // Never seen lit: only the fire is left to go by.
    assert.deepEqual(summary(clip([40, dim], [20, (k) => ({ ...fire(k), ...dim })], [40, dim])), [
      [41, 'E', 'observed', 'icon-flame', null],
    ])
    assert.deepEqual(summary(clip([40, dim], [20, { ...dim, flame: 120, pink: 10 }], [40, dim])), [])
  })
  test('a burst without a cutscene needs a cooldown that counts down', () => {
    const cooling = (k: number) => ({ burst: (14.9 - k / 30).toFixed(1) })
    assert.deepEqual(summary(clip([40, {}], [40, cooling])), [[40, 'Q', 'observed', 'no-cutscene', 14.9]])
  })
  test('taps on E are listed even if nothing comes of them', () => {
    const { casts, taps } = clip([40, {}], [3, { pink: 30 }], [20, {}], [3, { pink: 30 }], [40, {}])
    assert.deepEqual(casts, [])
    assert.deepEqual(
      taps.map((t) => t.frame),
      [40, 63],
    )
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
  assert.deepEqual(readHud(frames, known), { party: [null, null, null, null], stretches: [], casts: [], taps: [] })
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
  const entry = { seconds: 0.1, id: 'danica', action: 'Switch-in' as const, hits: [log[2]] }
  const lines = castsTsv(casts, 1, [[log[0], log[2]]], [entry]).split('\n')
  assert.match(lines[1], /^0\.10\tdanica\tSwitch-in\t0\.90\t20\t\t\tinferred\tentry\t/)
  assert.match(lines[2], /^0\.33\tdanica\tE\t0\.50,0\.90\t120\t1\t/)
})
