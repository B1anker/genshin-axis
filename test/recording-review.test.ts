import { afterAll, describe, test } from 'bun:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  agrees,
  applyReview,
  castKey,
  doubts,
  hitKeys,
  parseReview,
  recount,
  type Edit,
  type Log,
  type ReadHit,
} from '../lib/recording/review.ts'
import { createAppServer } from '../server.ts'
import { buildRows, moments } from '../ui/src/components/review/rows.ts'

const seen = (pts: number, row = 1) => ({ frame: Math.round(pts * 30), pts, row })
const hit = (time: number | null, damage: number | null, more: Partial<ReadHit> = {}): ReadHit => ({
  time,
  name: '达妮卡',
  id: 'danica',
  damage,
  element: 'electro',
  others: [],
  first: time === null ? null : seen(time + 6),
  last: time === null ? null : seen(time + 7, 9),
  flags: [],
  ...more,
})
const unread = { name: null, id: null, element: null, first: null, last: null, flags: ['no-damage'] }
const log: Log & { meta: any } = {
  meta: { width: 1280, height: 720, panel: [8, 330, 240, 15], rows: 10 },
  run: 1,
  start: 6,
  hits: [
    hit(1, 100),
    hit(1, 100),
    hit(2, 237, { flags: ['few-reads'] }),
    hit(3, null, unread),
    hit(3.2, 500),
    hit(4, 11110),
  ],
  totals: {
    shown: [{ name: '达妮卡', total: 17683, sum: 12047, hits: 5 }],
    fixes: [{ time: 4, name: '达妮卡', from: 1110, to: 11110 }],
    hidden: [
      { name: '达妮卡', from: 1.9, to: 2.1, damage: 2135 },
      { name: '达妮卡', from: 2.9, to: 3.1, damage: 3501 },
    ],
  },
  field: {
    party: ['达妮卡', '奥黛塔', null, null],
    stretches: [
      { slot: 1, name: '达妮卡', id: 'danica', pts: 6, end: 8 },
      { slot: 2, name: '奥黛塔', id: 'odette', pts: 8, end: 11 },
    ],
    casts: [
      {
        action: 'E',
        slot: 1,
        name: '达妮卡',
        id: 'danica',
        frame: 200,
        pts: 6.5,
        icon: 1,
        cooldown: null,
        status: 'unsure',
        reason: 'icon-locked',
      },
      {
        action: 'Q',
        slot: 2,
        name: '奥黛塔',
        id: 'odette',
        frame: 300,
        pts: 9,
        icon: null,
        cooldown: 15,
        status: 'observed',
        reason: 'cutscene',
      },
    ],
  },
}
const keys = hitKeys(log.hits)
const to = (time: number, damage: number) => ({ time, name: '达妮卡', id: 'danica', damage, element: 'electro' })

describe('applying corrections', () => {
  test('hits are corrected, removed and added without touching the readings', () => {
    const before = structuredClone(log)
    const { hits, missed } = applyReview(log, [
      { kind: 'hit', key: keys[1], to: null },
      { kind: 'hit', key: keys[2], to: to(2, 2372) },
      { kind: 'hit', key: keys[3], to: to(3, 3500) },
      { kind: 'new-hit', to: to(3.2, 7) },
    ])
    assert.deepEqual(
      hits.map((h) => [h.time, h.damage]),
      [
        [1, 100],
        [2, 2372],
        [3, 3500],
        [3.2, 500],
        [3.2, 7],
        [4, 11110],
      ],
    )
    assert(hits.every((h) => !h.flags.length && h.id === 'danica'))
    assert.deepEqual(missed, [])
    assert.deepEqual(log, before)
  })

  test('a hit whose time was wrong moves to its place', () => {
    const { hits } = applyReview(log, [{ kind: 'hit', key: keys[0], to: to(3.5, 100) }])
    assert.deepEqual(
      hits.map((h) => h.time),
      [1, 2, 3, 3.2, 3.5, 4],
    )
  })

  test('casts are confirmed, moved, removed and added', () => {
    const [e, q] = log.field.casts
    const run = (...edits: Edit[]) =>
      applyReview(log, edits).casts.map((c) => [c.id, c.action, +(c.pts - log.start).toFixed(2), c.status, c.frame])
    assert.deepEqual(run({ kind: 'cast', key: castKey(e), to: { time: 0.5 } })[0], [
      'danica',
      'E',
      0.5,
      'observed',
      200,
    ])
    // The frame no longer belongs to a time typed by hand.
    assert.deepEqual(run({ kind: 'cast', key: castKey(e), to: { time: 0.7 } })[0], [
      'danica',
      'E',
      0.7,
      'observed',
      null,
    ])
    assert.equal(run({ kind: 'cast', key: castKey(q), to: null }).length, 1)
    assert.deepEqual(run({ kind: 'new-cast', to: { time: 1, slot: 2, action: 'E' } })[1], [
      'odette',
      'E',
      1,
      'observed',
      null,
    ])
  })

  test('a correction to a reading that no longer exists is reported, never applied to another', () => {
    const gone: Edit[] = [
      { kind: 'hit', key: { ...keys[0], nth: 2 }, to: null },
      { kind: 'cast', key: { frame: 201, slot: 1, action: 'E' }, to: null },
    ]
    const { hits, casts, missed } = applyReview(log, gone)
    assert.deepEqual([hits.length, casts.length, missed], [6, 2, gone])
  })
})

describe('totals', () => {
  test('they follow the corrections, and rounding does not leave damage behind', () => {
    const edits: Edit[] = [{ kind: 'hit', key: keys[2], to: to(2, 2371) }]
    const half = recount(log.totals, log.hits, applyReview(log, edits).hits)
    // 2135 was missing and 2134 was found. The rest is the part the log cuts off.
    assert.deepEqual(half.hidden, [log.totals.hidden[1]])
    assert(!agrees(half.shown[0]))
    edits.push({ kind: 'hit', key: keys[3], to: to(3, 3500) })
    const full = recount(log.totals, log.hits, applyReview(log, edits).hits)
    assert.deepEqual(full.hidden, [])
    assert(agrees(full.shown[0]), JSON.stringify(full.shown))
  })

  test('damage found in part stays on the list with what is left', () => {
    const edits: Edit[] = [{ kind: 'new-hit', to: to(3, 1000) }]
    assert.equal(recount(log.totals, log.hits, applyReview(log, edits).hits).hidden[1].damage, 2501)
  })
})

describe('what needs a look', () => {
  test('doubtful hits, automatic corrections, casts and hidden damage are listed in order', () => {
    assert.deepEqual(
      doubts(log).map((d) => [d.kind, d.index, ...d.reasons]),
      [
        ['cast', 0, 'icon-locked'],
        ['hit', 2, 'few-reads'],
        ['hidden', 0, 'hidden'],
        ['hit', 3, 'no-damage'],
        ['hidden', 1, 'hidden'],
        ['hit', 5, 'fixed'],
      ],
    )
  })

  test('rows say what was done with them', () => {
    const edits: Edit[] = [
      { kind: 'cast', key: castKey(log.field.casts[0]), to: null },
      { kind: 'hit', key: keys[2], to: to(2, 2371) },
      { kind: 'hit', key: keys[5], to: to(4, 11110) },
      { kind: 'skip', key: { name: '达妮卡', from: 2.9 } },
    ]
    const { hidden } = recount(log.totals, log.hits, applyReview(log, edits).hits)
    const rows = buildRows(log, edits, hidden)
    assert.deepEqual(
      rows.doubts.map((r) => r.mark),
      ['removed', 'changed', 'changed', null, 'skipped', 'kept'],
    )
    assert.deepEqual([rows.hits.length, rows.casts.length], [6, 2])
  })

  test('a hit that was never read is shown where the next one was, that many rows down', () => {
    assert.deepEqual(moments({ kind: 'hit', index: 3 }, log), [{ key: 'around', pts: 9.2, row: 2 }])
    assert.deepEqual(
      moments({ kind: 'hit', index: 0 }, log).map((m) => [m.key, m.pts, m.row]),
      [
        ['first', 7, 1],
        ['last', 8, 9],
      ],
    )
  })
})

const review = { version: 1, run: 1, edits: [{ kind: 'hit', key: keys[2], to: to(2, 2371) }] }

test('a review file is checked field by field', () => {
  assert.deepEqual(parseReview(structuredClone(review)), review as any)
  const change = (edit: any) => parseReview({ ...review, edits: [{ ...review.edits[0], ...edit }] })
  assert.equal(change({ kind: 'nope' }), null)
  assert.equal(change({ kind: 'constructor' }), null)
  assert.equal(change({ extra: 1 }), null)
  assert.equal(change({ to: { ...to(2, 2371), damage: 1.5 } }), null)
  assert.equal(change({ to: { ...to(2, 2371), element: 'light' } }), null)
  // Tables are tab separated.
  assert.equal(change({ to: { ...to(2, 2371), name: '达妮\t卡' } }), null)
  for (const bad of [null, [], {}, { ...review, run: 0 }, { ...review, version: 2 }, { ...review, edits: {} }])
    assert.equal(parseReview(bad), null)
})

describe('the server', async () => {
  const root = mkdtempSync(join(tmpdir(), 'axis-review-'))
  const dir = join(root, 'recordings', '录像 1')
  mkdirSync(dir, { recursive: true })
  mkdirSync(join(root, 'recordings', 'empty'))
  writeFileSync(join(dir, 'log.json'), JSON.stringify(log))
  writeFileSync(join(root, 'log.json'), JSON.stringify(log))
  const server = createAppServer({ wasmOnly: true, engineRoot: root })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  afterAll(() => {
    server.close()
    rmSync(root, { recursive: true })
  })
  const name = '?name=' + encodeURIComponent('录像 1')
  const post = (query: string, body: string, headers: Record<string, string> = {}) =>
    fetch(origin + '/recordings/review' + query, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body,
    })

  test('recordings are listed, corrected and read back with their corrections', async () => {
    const list = await (await fetch(origin + '/recordings.json')).json()
    assert.deepEqual(
      list.map((r) => [r.name, r.hits, r.doubts, r.edits]),
      [['录像 1', 6, 6, 0]],
    )
    assert.equal((await post(name, JSON.stringify(review))).status, 200)
    const { log: read, edits } = await (await fetch(origin + '/recordings/log.json' + name)).json()
    assert.deepEqual([read.hits.length, edits], [6, review.edits])
    assert(!existsSync(join(dir, 'review.json.tmp')))
    // Corrections of another run are about other hits.
    assert.equal((await post(name, JSON.stringify({ ...review, run: 2 }))).status, 200)
    assert.deepEqual((await (await fetch(origin + '/recordings/log.json' + name)).json()).edits, [])
  })

  test('only a known recording can be written, from this page, with valid corrections', async () => {
    const body = JSON.stringify(review)
    for (const other of [
      '',
      '?name=..',
      '?name=.',
      '?name=empty',
      '?name=' + encodeURIComponent('../recordings/录像 1'),
    ])
      assert.equal((await post(other, body)).status, 404, other)
    assert(!existsSync(join(root, 'review.json')))
    const saved = readFileSync(join(dir, 'review.json'), 'utf8')
    assert.equal((await post(name, '{')).status, 400)
    assert.equal((await post(name, JSON.stringify({ ...review, edits: [{ kind: 'x' }] }))).status, 400)
    assert.equal((await post(name, body, { 'Content-Type': 'text/plain' })).status, 415)
    assert.equal((await post(name, body, { Origin: 'http://example.com' })).status, 403)
    assert.equal(readFileSync(join(dir, 'review.json'), 'utf8'), saved)
  })

  test('the page may play a video picked from disk and nothing else new', async () => {
    const policy = (await fetch(origin + '/review.html')).headers.get('content-security-policy')
    assert.match(policy, /default-src 'self'.*media-src 'self' blob:/)
  })
})
