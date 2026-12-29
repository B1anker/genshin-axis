import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  describeClip,
  editMark,
  labelsSchema,
  reviewFrame,
  storedLabelsSchema,
  validLabels,
  type Clip,
  type Labels,
  type Mark,
} from '../lib/recording/annotation.ts'
import { createApp } from '../server/app.ts'
import { ocrPythonPath } from '../scripts/recording/python.ts'

const clip: Clip = {
  id: 'f'.repeat(20),
  name: 'sample.mp4',
  width: 160,
  height: 90,
  stride: 8,
  times: [0, 0.133],
  report: false,
  tracks: [
    {
      id: '1',
      peak: 8,
      element: 'hydro',
      text: '1738',
      style: 'normal',
      votes: { hydro: 3, anemo: 2 },
      flags: ['conflict'],
      score: 0.84,
      samples: [{ frame: 8, box: [1, 3, 44, 20], text: '1738', element: 'hydro' }],
    },
  ],
}
const draft: Labels = { revision: 0, marks: [], frames: [], split: 'train' }
const first: Mark = {
  id: '1',
  frame: 8,
  box: [1, 3, 44, 20],
  text: '1738',
  element: 'anemo',
  style: 'normal',
  kind: 'damage',
}
const timer: Mark = { ...first, id: 'm-' + crypto.randomUUID(), text: '', box: [70, 10, 108, 29], kind: 'reject' }

const predictions = [
  { kind: 'damage' as const, box: first.box, score: 0.91 },
  { kind: 'reject' as const, box: timer.box, score: 0.78 },
]

test('frame review accepts all detector classes independently of OCR, undo and skips', () => {
  const frameOnly = reviewFrame(draft, 8, predictions)
  expect(frameOnly.frames[0].boxes).toEqual([
    { kind: 'damage', box: first.box },
    { kind: 'reject', box: timer.box },
  ])
  expect(validLabels(frameOnly, clip)).toBe(true)
  expect(describeClip(clip, frameOnly)).toMatchObject({ frames: 1, sampled: 2, confirmed: 0 })
  const both = editMark(frameOnly, first.id, first)
  expect(editMark(both, first.id)).toEqual(frameOnly)
  expect(editMark(both, first.id, { ...first, frame: 0 }).frames).toEqual(frameOnly.frames)
  const changed = reviewFrame(both, 8, [predictions[1]])
  expect(changed.frames).toHaveLength(1)
  expect(reviewFrame(changed, 8)).toEqual(editMark(draft, first.id, first))
  const skipped = editMark(both, first.id, { ...first, kind: 'skip' })
  expect(describeClip(clip, skipped)).toMatchObject({ reviewed: 1, confirmed: 0, frames: 1 })
  expect(validLabels(reviewFrame(frameOnly, 0, []), clip)).toBe(true)
})

test('legacy checkbox labels keep their exact boxes and never auto-confirm predictions', () => {
  const original = { revision: 7, split: 'val', marks: [first, timer], complete: [8] }
  const migrated = storedLabelsSchema.parse(original)
  expect(migrated).toEqual({ ...reviewFrame(draft, 8, predictions), revision: 7, split: 'val', marks: [first, timer] })
  expect(storedLabelsSchema.parse({ ...original, complete: [] }).frames).toEqual([])
  expect(labelsSchema.safeParse(original).success).toBe(false)
})

test('invalid, duplicate and out-of-frame labels cannot be exported', () => {
  for (const mark of [
    { ...first, frame: 1 },
    { ...first, frame: 16 },
    { ...first, text: '00' },
    { ...first, box: [0, 0, 161, 32] as Mark['box'] },
    { ...first, id: '2' },
  ]) {
    expect(validLabels({ ...draft, marks: [mark] }, clip)).toBe(false)
  }
  expect(validLabels(reviewFrame(draft, 1, predictions), clip)).toBe(false)
  expect(validLabels(reviewFrame(draft, 8, [...predictions, ...predictions]), clip)).toBe(false)
  expect(validLabels(reviewFrame(draft, 8, [{ kind: 'damage', box: [20, 20, 170, 60] }]), clip)).toBe(false)
  expect(
    validLabels(
      {
        ...draft,
        frames: [
          { frame: 8, boxes: [] },
          { frame: 8, boxes: [] },
        ],
      },
      clip,
    ),
  ).toBe(false)
  expect(validLabels({ ...draft, marks: [first, { ...timer, box: first.box }] }, clip)).toBe(false)
  expect(labelsSchema.safeParse({ ...draft, marks: [{ ...timer, id: '../../test' }] }).success).toBe(false)
  expect(labelsSchema.safeParse({ ...draft, marks: [{ ...first, element: 'unknown' }] }).success).toBe(false)
})

test('OBS labels survive reload, reject stale revisions and do not expose arbitrary files', async () => {
  const engineRoot = mkdtempSync(join(tmpdir(), 'axis-obs-'))
  try {
    const dir = join(engineRoot, 'ml/obs_v4', clip.id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'tracks.json'), JSON.stringify(clip))
    writeFileSync(join(dir, '8.jpg'), 'frame')
    const app = createApp({ engineRoot, wasmOnly: true })
    const path = '/annotations/clip/' + clip.id
    const get = (url: string, body?: unknown) =>
      app.request(
        url,
        {
          method: body ? 'POST' : 'GET',
          headers: { host: '127.0.0.1:1', 'content-type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
        },
        { port: 1 },
      )
    expect((await get('/annotations/export', {})).status).toBe(400)
    expect(await (await get(path + '/8')).text()).toEqual('frame')
    expect((await get(path + '/1')).status).toBe(404)
    expect((await get(path + '/tracks.json')).status).toBe(404)
    expect((await get('/annotations/clip/invalid')).status).toBe(404)
    expect((await (await get(path)).json()).clip.detections).toBeUndefined()
    writeFileSync(join(dir, 'detections.json'), JSON.stringify([[], predictions]))
    expect((await (await get(path)).json()).clip.detections).toEqual([[], predictions])
    const saved = reviewFrame(draft, 8, predictions)
    expect((await get(path, saved)).status).toBe(200)
    expect((await get(path, draft)).status).toBe(409)
    expect((await get(path, { ...saved, revision: 1, frames: [{ frame: 1, boxes: [] }] })).status).toBe(400)
    expect((await (await get(path)).json()).labels).toEqual({ ...saved, revision: 1 })
    expect(await (await get('/annotations')).json()).toEqual([describeClip(clip, saved)])
  } finally {
    rmSync(engineRoot, { recursive: true, force: true })
  }
})

test.skipIf(!existsSync(ocrPythonPath()))(
  'v4 ZIP contains aligned crops, explicit YOLO frames and disjoint OBS clips',
  () => {
    const result = Bun.spawnSync([ocrPythonPath(), 'test/obs_dataset.py'])
    if (result.exitCode !== 0) throw new Error(result.stderr.toString())
  },
)
