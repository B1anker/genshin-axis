import { describe, test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { readLog, type RawFrame } from '../scripts/recording/log.ts'
import { readSums, reconcile } from '../scripts/recording/totals.ts'
import { knownNames, parseFrames } from '../scripts/read-log.ts'

const known = knownNames()
const party = ['奥黛塔', '达妮卡', '沃雅妮莎', '安娜丝塔夏']
interface Shot {
  time: number
  name: string
  damage: number
}
const zero = 5 // recording time of the dummy's 0.00 s
const steady: Shot[] = Array.from({ length: 24 }, (_, i) => ({
  time: 1 + i * 0.5,
  name: party[i % 3],
  damage: 1000 + i * 137,
}))

// Ten frames per second. `read` changes what the recognizer makes of a row or a
// total, `hidden` blanks the panel.
function film(
  hits: Shot[],
  { row = (s: string, _t: number) => s, total = (s: string, _t: number) => s, hidden = [0, 0], tail = 2 } = {},
) {
  const frames: RawFrame[] = []
  const last = hits.at(-1).time
  for (let i = 0; i <= (last + tail + zero) * 10; i++) {
    const pts = i / 10
    const now = pts - zero
    if (now >= hidden[0] && now < hidden[1]) {
      frames.push({ i, pts, rows: [['', 0]], sums: [['', 0]] })
      continue
    }
    const shown = hits.filter((h) => h.time <= now + 1e-9)
    const sum = (name: string) => shown.reduce((n, h) => n + (h.name === name ? h.damage + 0.4 : 0), 0)
    // Reactions count for the percentages but belong to nobody.
    const team = [...party, '剧变反应'].reduce((n, p) => n + sum(p), 0)
    frames.push({
      i,
      pts,
      rows: shown
        .slice(-10)
        .reverse()
        .map((h) => [row(`${h.time.toFixed(2)}秒${h.name}${h.damage}冰1单位`, now), 0.9]),
      sums: [
        [`共${(shown.at(-1)?.time ?? 0).toFixed(2)}秒，`, 0.9],
        ...party.map((p): [string, number] => [
          total(`${p}：${Math.floor(sum(p))}（${team ? ((sum(p) / team) * 100).toFixed(2) : '0.00'}%）`, now),
          0.9,
        ]),
      ],
    })
  }
  return frames
}
const check = (frames: RawFrame[]) => {
  const [run] = readLog(frames, known)
  return { run, totals: reconcile(run, readSums(frames, known)) }
}

describe('running totals', () => {
  test('a clean recording needs no correction', () => {
    const { run, totals } = check(film(steady))
    assert.deepEqual([totals.fixes, totals.hidden], [[], []])
    assert.deepEqual(
      run.hits.flatMap((h) => h.flags),
      [],
    )
    assert.deepEqual(
      totals.shown.slice(0, 3).map((m) => [m.name, m.hits]),
      party.slice(0, 3).map((p) => [p, 8]),
    )
  })

  test('reaction damage belongs to no member and does not upset the check', () => {
    const hits = steady.flatMap((h, i) => (i % 4 ? [h] : [h, { ...h, name: '剧变反应', damage: 6364 }]))
    const frames = film(hits)
    const { totals } = check(frames)
    assert.deepEqual([totals.fixes, totals.hidden], [[], []])
    assert(totals.shown.every((m) => m.total - m.sum <= m.hits))
    // Every reading still agrees with the percentages on screen.
    const reads = readSums(frames, known).members.get(party[0])
    assert(reads.filter((r) => r.pts > zero + 5).every((r) => r.weight === 3))
  })

  test('a digit that lost the vote wins when the total says so', () => {
    const wrong = steady[9]
    const misread = String(wrong.damage).replace('2', '8')
    const row = (s: string, now: number) =>
      s.startsWith(wrong.time.toFixed(2)) && now * 10 - Math.floor(now * 10) < 1 && Math.round(now * 10) % 3
        ? s.replace(String(wrong.damage), misread)
        : s
    const { run, totals } = check(film(steady, { row }))
    assert.deepEqual(totals.fixes, [{ time: wrong.time, name: wrong.name, from: +misread, to: wrong.damage }])
    assert.equal(run.hits[9].damage, wrong.damage)
    assert.deepEqual(run.hits[9].flags, [])
  })

  test('a lost repeated digit is restored although no frame shows it', () => {
    const hits = steady.map((h, i) => (i === 7 ? { ...h, damage: 11110 } : h))
    const { totals } = check(film(hits, { row: (s) => s.replace('11110', '1110') }))
    assert.deepEqual(totals.fixes, [{ time: hits[7].time, name: hits[7].name, from: 1110, to: 11110 }])
  })

  test('damage behind a burst cutscene is reported per member, not turned into hits', () => {
    // Fifteen hits land unseen, so the first five are gone when the log returns.
    const burst = Array.from({ length: 15 }, (_, i) => ({ time: 6.1 + i * 0.1, name: party[0], damage: 5000 + i }))
    const hits = [...steady.filter((h) => h.time < 6), ...burst, ...steady.filter((h) => h.time > 8)]
    const { run, totals } = check(film(hits, { hidden: [6.05, 7.95] }))
    assert.equal(run.hits.length, hits.length - 5)
    assert.equal(totals.hidden.length, 1)
    const [lost] = totals.hidden
    assert.equal(lost.name, party[0])
    assert(Math.abs(lost.damage - (5 * 5000 + 10)) <= 15, String(lost.damage))
    assert(lost.from <= 6.1 && lost.to >= 6.5 && lost.to < 8.2, `${lost.from} ${lost.to}`)
  })

  test('a misread total is ignored', () => {
    const total = (s: string, now: number) =>
      now > 5 && now < 5.25 ? s.replace(/(\d)(\d{3}（)/, (_, a, b) => `${(+a + 3) % 10}${b}`) : s
    const { totals } = check(film(steady, { total }))
    assert.deepEqual([totals.fixes, totals.hidden], [[], []])
  })

  test('the last hit takes its time from the clock above the log', () => {
    const last = steady.at(-1)
    const frames = film(steady, { tail: 0 })
    // The clock column of the log is a frame behind, and the recording ends there.
    frames.at(-1).rows = frames
      .at(-1)
      .rows.map(([text], k, all) => [
        text.replace(/^[\d.]+秒/, all[k + 1] ? /^[\d.]+秒/.exec(all[k + 1][0])[0] : '0.50秒'),
        0.9,
      ])
    const { run } = check(frames)
    const hit = run.hits.at(-1)
    assert.deepEqual([run.hits.length, hit.time, hit.damage], [steady.length, last.time, last.damage])
    assert.equal(hit.first.frame, frames.at(-1).i)
  })

  test('two hits that explain a difference equally well are left alone', () => {
    // Both are read 300 too low, and the total only shows their sum.
    const hits = steady.map((h) => ({ ...h }))
    hits.splice(12, 0, { time: 7, name: party[0], damage: 4400 }, { time: 7, name: party[0], damage: 4400 })
    const { run, totals } = check(film(hits, { row: (s) => s.replace('7.00秒奥黛塔4400', '7.00秒奥黛塔4100') }))
    assert.deepEqual(totals.fixes, [])
    assert.equal(run.hits.filter((h) => h.damage === 4100).length, 2)
    const shown = totals.shown.find((m) => m.name === party[0])
    assert(shown.total - shown.sum >= 600)
  })
})

describe('real recordings', () => {
  const load = (name: string) => {
    const file = new URL(`../examples/validation/recording/${name}.jsonl.gz`, import.meta.url)
    return check(parseFrames(gunzipSync(readFileSync(file)).toString()).frames)
  }
  test('丝柯克队：11110 总被读成 1110，由界面累计更正，之后总伤相符', () => {
    const { run, totals } = load('log-skirk')
    assert.deepEqual(totals.fixes, [{ time: 32.01, name: '沃雅妮莎', from: 1110, to: 11110 }])
    assert.deepEqual(totals.hidden, [])
    assert.equal(run.hits.length, 307)
    assert.equal(
      run.hits.reduce((n, h) => n + h.damage, 0),
      20630117,
    )
    assert.deepEqual(
      run.hits.flatMap((h) => h.flags),
      [],
    )
    assert.equal(
      totals.shown.reduce((n, m) => n + m.total, 0),
      20630265,
    )
  })

  test('菈乌玛队：特写前两帧和录像末帧的命中都在，特写挡住的伤害如实列出', () => {
    const { run, totals } = load('log-lauma')
    assert.equal(run.hits.length, 432)
    assert.equal(
      run.hits.reduce((n, h) => n + h.damage, 0),
      15239252,
    )
    const find = (time: number, damage: number) => run.hits.filter((h) => h.time === time && h.damage === damage).length
    assert.deepEqual([find(26.43, 30766), find(72.54, 37970), find(92.13, 17223)], [1, 1, 1])
    assert.deepEqual(
      totals.hidden.map((h) => [h.name, Math.round(h.damage / 100)]),
      [
        ['哥伦比娅', 1660],
        ['菈乌玛', 62],
      ],
    )
    assert(totals.hidden.every((h) => h.from > 26.4 && h.to < 28.5))
  })
})
