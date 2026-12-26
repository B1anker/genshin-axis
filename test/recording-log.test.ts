import { describe, test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { isDeepStrictEqual } from 'node:util'
import {
  checkTotal,
  elementIds,
  hitsTsv,
  nameResolver,
  parseRow,
  readLog,
  type RawFrame,
} from '../scripts/recording/log.ts'
import { knownNames, parseFrames } from '../scripts/read-log.ts'
import { observations as iceHits } from '../scripts/validation/observations.ts'

const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const table = (path: string) =>
  read(path)
    .trimEnd()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'))
const known = knownNames()
const nameOf = new Map([...known].map(([name, id]) => [id, name]))
const elementOf = new Map(Object.entries(elementIds).map(([name, id]) => [id, name]))

interface Truth {
  time: number
  id: string
  damage: number
  element: string
  units: number
}
const units = (path: string) => new Map(table(path).map(([ordinal, , , applied]) => [+ordinal, +applied]))
const c6Units = units('examples/validation/recording/units.tsv')
const c6: Truth[] = table('examples/validation/recording/hits.tsv').map(([t, id, element, damage], i) => ({
  time: +t,
  id,
  damage: +damage,
  element,
  units: c6Units.get(i + 1) ?? 0,
}))
// The 493-hit transcription has no element column. The voter only needs a stable one.
const ice: Truth[] = iceHits.map((h) => ({
  time: h.t,
  id: h.id,
  damage: h.damage,
  element: h.id === 'danica' ? 'electro' : h.id === 'alyosha' ? 'physical' : 'cryo',
  units: 0,
}))

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
// The panel as a 30 fps recording shows it: ten rows, a clock and units column that
// repaints one frame late, misread characters, and flashes that hide rows.
function film(hits: Truth[], seed: number, { every = 3, noise = 0.04, flash = 0.02, from = 5, tail = 3, at = 0 } = {}) {
  const rand = random(seed)
  const frames: RawFrame[] = []
  const swap = (s: string) => {
    const k = Math.floor(rand() * s.length)
    return s.slice(0, k) + (/\d/.test(s[k]) ? String(Math.floor(rand() * 10)) : '，') + s.slice(k + 1)
  }
  const shown = hits.map((h) => Math.ceil((h.time + from) * 30 + rand() * 2))
  for (let i = 1; i < shown.length; i++) shown[i] = Math.max(shown[i], shown[i - 1])
  let dark = 0
  for (let i = 0; i < shown.at(-1) + tail * 30; i++) {
    dark = dark > 0 ? dark - 1 : rand() < flash ? Math.floor(rand() * 18) : 0
    if (i % every) continue
    const body = shown.findLastIndex((f) => f <= i)
    const clock = shown.findLastIndex((f) => f < i)
    const rows: RawFrame['rows'] = []
    for (let r = 0; r < 10; r++) {
      const h = hits[body - r]
      const t = hits[clock - r]
      let text = (t ? t.time.toFixed(2) + '秒' : '') + (h ? nameOf.get(h.id) + h.damage + elementOf.get(h.element) : '')
      if (h && t?.units) text += t.units + '单位'
      if (text && rand() < noise) text = swap(text)
      if (dark && rand() < 0.8) text = rand() < 0.5 ? '' : swap(swap(swap(text || '1')))
      rows.push([text, 0.8 + rand() * 0.15])
    }
    frames.push({ i: i + at, pts: (i + at) / 30, rows })
  }
  return frames
}
const plain = (hits) => hits.map((h) => [h.time, h.id, h.damage, h.element])

test('rows parse with the spacing, punctuation and dropped marks the recognizer produces', () => {
  const full = { confidence: 1, time: 23.46, name: '安娜丝塔夏', damage: 24490, element: '冰', units: 1 }
  for (const text of [
    '23.46秒 安娜丝塔夏 24490 冰 1单位',
    '23.46秒安娜丝塔夏24490冰1单位：',
    '2346秒.安娜丝塔夏 24490冰1单',
  ])
    assert.deepEqual(parseRow(text), full)
  assert.deepEqual(parseRow('26.46秒奥黛塔3748物理').element, '物理')
  assert.equal(parseRow('103.98秒阿罗夏2964物理').time, 103.98)
  for (const text of ['9.30秒纳西妲18763草1.5单位', '9.30秒 纳西妲 18763 草 1,5单位'])
    assert.deepEqual([parseRow(text).damage, parseRow(text).units], [18763, 1.5])
  // Without the element, 2353 followed by "1单位" could be 23531. Keep the clock only.
  assert.deepEqual(parseRow('23.64秒达妮卡23531单位'), { confidence: 1, time: 23.64 })
  for (const text of ['', '近期出伤顺序', '秒', '安娜丝塔夏']) assert.equal(parseRow(text).time, undefined)
})

test('names snap to members seen in the clip and unknown nicknames survive', () => {
  const names = [...Array(50).fill('沃雅妮莎'), ...Array(50).fill('达妮卡'), ...Array(20).fill('派蒙最好'), '沃雅妮萝']
  const resolve = nameResolver(names, known)
  assert.equal(resolve('沃雅妮萝'), '沃雅妮莎')
  assert.equal(resolve('达妮'), '达妮卡')
  assert.equal(resolve('派蒙最好'), '派蒙最好')
  assert.equal(resolve('钟离'), null)
})
test('names the recognizer always gets wrong by one character are still found', () => {
  const names = [
    ...Array(30).fill('拉乌玛'),
    ...Array(30).fill('乌玛'),
    ...Array(30).fill('纳西姐'),
    ...Array(30).fill('妮露'),
  ]
  const resolve = nameResolver(names, known)
  assert.deepEqual(['拉乌玛', '乌玛', '纳西姐', '妮露'].map(resolve), ['菈乌玛', '菈乌玛', '纳西妲', '妮露'])
})

describe('real frames of the 73.29 s recording', () => {
  const { frames } = parseFrames(read('examples/validation/recording/log-ocr.jsonl'))
  const truth = new Set(c6.map((h) => [nameOf.get(h.id), h.damage].join()))

  test('79 of 80 rows carry the transcribed damage', () => {
    const rows = frames.flatMap((f) => f.rows.map(([text]) => parseRow(text)))
    assert.equal(rows.length, 80)
    const wrong = rows.filter((r) => !truth.has([r.name, r.damage].join()))
    // A white flash covers this one in frame 917. Frame 938 reads 2883.
    assert.deepEqual(
      wrong.map((r) => [r.time, r.damage]),
      [[23.73, 2888]],
    )
  })

  test('a torn frame does not move damage onto the previous clock', () => {
    const at = (i: number) => frames.find((f) => f.i === i)
    assert.match(at(1877).rows[0][0], /^55\.59秒奥黛塔30757/) // drawn on screen, never happened
    const hold = [0, 1, 2, 3].map((k) => ({ ...at(1834), i: 1834 + k }))
    const [run] = readLog([...hold, at(1877)], known)
    const hit = (damage: number) => run.hits.find((h) => h.damage === damage)
    assert.equal(run.tornFrames, 1)
    assert.equal(hit(2205).time, 55.59)
    assert.equal(hit(35586).time, 55.5)
    assert.equal(hit(4814).time, 54.24)
    assert.equal(hit(30757).time, null)
    assert.ok(hit(30757).flags.includes('no-time'))
  })
})

test('the whole 73.29 s recording matches the transcription, except for its one typo', () => {
  const file = new URL('../examples/validation/recording/log-ocr-full.jsonl.gz', import.meta.url)
  const { meta, frames } = parseFrames(gunzipSync(readFileSync(file)).toString())
  assert.deepEqual([meta.width, meta.height, frames.length], [2560, 1440, 803])
  const [previous, run, ...rest] = readLog(frames, known)
  // The clip opens on the last ten rows of the attempt before.
  assert.deepEqual([previous.hits.length, previous.hits.at(-1).time, rest.length], [10, 76.29, 0])
  const wrong = plain(run.hits).flatMap((h, i) => (isDeepStrictEqual(h, plain(c6)[i]) ? [] : [[h, c6[i].damage]]))
  // Every frame of the recording shows 484413. The transcription has 484418.
  assert.deepEqual(wrong, [[[65.61, 'anastasya', 484413, 'cryo'], 484418]])
  assert.equal(run.hits.length, 253)
  assert.ok(run.hits.every((h) => !h.flags.length))
  assert.ok(run.tornFrames > 0)
  assert.equal(checkTotal(run.hits, 32651700).ok, true)
  // The transcription lists units for the ice and electro hits only.
  const aura = (h: { element: string }) => h.element === 'cryo' || h.element === 'electro'
  assert.deepEqual(
    run.hits.filter(aura).map((h) => h.units),
    c6.filter(aura).map((h) => h.units),
  )
})

describe('simulated panel', () => {
  // A flash over the very first hits can leave a doubtful extra row. That may
  // happen now and then, but a result that differs from the truth must say so.
  function recover(hits: Truth[], seeds: number, options = {}) {
    let exact = 0
    for (let seed = 1; seed <= seeds; seed++) {
      const runs = readLog(film(hits, seed, options), known)
      const read = runs.flatMap((r) => r.hits)
      if (isDeepStrictEqual(plain(read), plain(hits))) exact++
      else
        assert.ok(
          read.some((h) => h.flags.length),
          'unflagged error, seed ' + seed,
        )
    }
    return exact
  }

  test('both transcriptions survive tearing, misreads and flashes', () => {
    assert.ok(recover(c6, 20) >= 19)
    assert.ok(recover(ice, 20) >= 19)
  })

  test('sparse sampling and heavy noise never fail silently', () => {
    recover(ice, 10, { every: 10 })
    recover(ice, 10, { every: 6, noise: 0.1, flash: 0.05 })
  })

  test('start of the dummy clock is recovered from the hits', () => {
    const [run] = readLog(film(c6, 2), known)
    assert.ok(Math.abs(run.start - 5) < 0.12)
    assert.ok(run.tornFrames > 0)
    assert.equal(run.gaps, 0)
  })

  test('aura units follow the hit although their column repaints with the clock', () => {
    const [run] = readLog(film(c6, 3), known)
    assert.deepEqual(
      run.hits.map((h) => h.units),
      c6.map((h) => h.units),
    )
  })

  test('identical ticks are counted, not merged', () => {
    const ticks = Array.from({ length: 30 }, (_, i) => ({
      time: +(1 + i * 0.3).toFixed(2),
      id: 'danica',
      damage: 510,
      element: 'electro',
      units: 0,
    }))
    assert.ok(recover(ticks, 20) >= 19)
  })

  test('a torn first frame does not shift the whole run', () => {
    const frames = film(c6, 4, { every: 1, noise: 0, flash: 0 })
    const torn = frames.findIndex(
      (f, i) =>
        i > 900 &&
        f.rows[0][0].slice(0, 5) === frames[i - 1].rows[0][0].slice(0, 5) &&
        f.rows[0][0] !== frames[i - 1].rows[0][0],
    )
    const [run] = readLog(frames.slice(torn), known)
    const good = run.hits.filter((h) => h.time !== null && h.damage !== null)
    assert.deepEqual(plain(good), plain(c6.slice(-good.length)))
    assert.ok(good.length > 100)
  })

  test('a restart opens a new run', () => {
    const first = film(c6.slice(0, 80), 5)
    const second = film(c6, 6, { at: first.at(-1).i + 30 })
    const runs = readLog([...first, ...second], known)
    assert.deepEqual(
      runs.map((r) => r.hits.length),
      [80, 253],
    )
    assert.deepEqual(plain(runs[1].hits), plain(c6))
  })

  test('a hit legible only in part before the panel vanished is not counted twice', () => {
    const line = (k: number) => `${(k / 2).toFixed(2)}秒奥黛塔${1000 + k * 37}冰1单位`
    const screen = (i: number, newest: number, spoil = false): RawFrame => ({
      i,
      pts: 5 + i / 10,
      rows: Array.from({ length: 10 }, (_, r) => [
        spoil && r === 0 ? `${(newest / 2).toFixed(2)}秒奥黛塔` : line(newest - r),
        0.9,
      ]),
    })
    const frames = [
      ...[0, 1, 2, 3].map((i) => screen(i, 11)),
      screen(4, 12, true),
      ...[20, 21, 22, 23].map((i) => screen(i, 21)),
    ]
    const [run] = readLog(frames, known)
    assert.deepEqual(
      run.hits.map((h) => h.damage),
      Array.from({ length: 20 }, (_, k) => 1000 + (k + 2) * 37),
    )
    assert.equal(run.gaps, 0)
  })

  test('hits that scroll past unseen are reported', () => {
    const frames = film(c6, 7, { noise: 0, flash: 0 }).filter((f) => f.pts < 35 || f.pts > 48)
    const [run] = readLog(frames, known)
    assert.equal(run.gaps, 1)
    assert.ok(run.hits.length < c6.length)
    assert.equal(run.hits.filter((h) => h.flags.includes('after-gap')).length, 1)
  })
})

test('the total catches a missing hit and a wrong digit', () => {
  const [run] = readLog(film(c6, 8), known)
  assert.deepEqual(checkTotal(run.hits, 32651700), { sum: 32651536, diff: 164, ok: true })
  assert.equal(checkTotal(run.hits.slice(1), 32651700).ok, false)
  assert.equal(checkTotal([{ ...run.hits[0], damage: 1903 }, ...run.hits.slice(1)], 32651700).ok, false)
})

test('hits.tsv has the columns of the published transcription', () => {
  const lines = hitsTsv(readLog(film(c6, 9), known)[0])
    .trimEnd()
    .split('\n')
  const published = read('examples/validation/recording/hits.tsv').trimEnd().split('\n')
  assert.equal(lines[0], published[0])
  const key = (l: string) => l.split('\t').slice(0, 4).join()
  assert.deepEqual(lines.map(key), published.map(key))
})
