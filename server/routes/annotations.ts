import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { engineDir } from '../../lib/node/axis.ts'
import {
  describeClip,
  labelsSchema,
  storedLabelsSchema,
  validFrame,
  validLabels,
  type Clip,
  type Labels,
} from '../../lib/recording/annotation.ts'
import { resolveRecordingPython } from '../../scripts/recording/python.ts'
import { attachment, createRoutes, fail, jsonBody } from '../http.ts'
import type { ServerOptions } from '../options.ts'

const ml = new URL('../../scripts/recording/ml/', import.meta.url)
export function annotationRoutes(options: ServerOptions) {
  const root = join(engineDir(options.engineRoot), 'ml')
  const dir = join(root, 'obs_v4')
  const app = createRoutes()
  const clips = new Map<string, Clip>()
  const keyPattern = /^[a-f0-9]{20}$/
  function load(id: string) {
    if (!keyPattern.test(id)) return
    const file = join(dir, id, 'tracks.json')
    if (!existsSync(file)) return
    if (!clips.has(id)) {
      const clip: Clip = JSON.parse(readFileSync(file, 'utf8'))
      if (clip.id !== id) return
      clips.set(id, clip)
    }
    return clips.get(id)
  }
  function labels(clip: Clip): Labels {
    const file = join(dir, clip.id, 'labels.json')
    if (!existsSync(file))
      return { revision: 0, split: parseInt(clip.id[0], 16) < 3 ? 'val' : 'train', marks: [], frames: [] }
    const result = storedLabelsSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
    if (!validLabels(result, clip)) throw new Error('标注文件与录像不匹配')
    return result
  }
  function all() {
    const found = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []
    return found.flatMap((d) => {
      const clip = d.isDirectory() && load(d.name)
      return clip ? [{ clip, labels: labels(clip) }] : []
    })
  }

  app.get('/annotations', (c) =>
    c.json(
      all()
        .map(({ clip, labels }) => describeClip(clip, labels))
        .sort((a, b) => Number(b.report) - Number(a.report) || a.name.localeCompare(b.name)),
    ),
  )
  app.get('/annotations/clip/:id', (c) => {
    const clip = load(c.req.param('id'))
    if (!clip) return fail(c, 404, '录像不存在')
    const file = join(dir, clip.id, 'detections.json')
    const detections = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
    if (detections && detections.length !== clip.times.length) return fail(c, 500, '检测帧与录像不匹配')
    return c.json({ clip: { ...clip, detections }, labels: labels(clip) })
  })
  app.get('/annotations/clip/:id/:frame', (c) => {
    const clip = load(c.req.param('id'))
    const frame = Number(c.req.param('frame'))
    if (!clip || !validFrame(frame, clip)) return fail(c, 404, '画面不存在')
    const file = join(dir, clip.id, frame + '.jpg')
    if (!existsSync(file)) return fail(c, 404, '画面文件缺失')
    c.header('Cache-Control', 'private, max-age=3600')
    return c.body(Bun.file(file))
  })
  app.post('/annotations/clip/:id', ...jsonBody(4_000_000, '标注文件太大'), async (c) => {
    const clip = load(c.req.param('id'))
    if (!clip) return fail(c, 404, '录像不存在')
    const input = labelsSchema.safeParse(await c.req.json().catch(() => null))
    if (!input.success || !validLabels(input.data, clip)) return fail(c, 400, '标注内容无效')
    const next = input.data
    if (labels(clip).revision !== next.revision) return fail(c, 409, '标注已更改')
    next.revision++
    const file = join(dir, clip.id, 'labels.json')
    writeFileSync(file + '.tmp', JSON.stringify(next))
    renameSync(file + '.tmp', file)
    return c.json(next)
  })

  let exporting = false
  app.post('/annotations/export', ...jsonBody(64, '请求太大'), async (c) => {
    if (exporting) return fail(c, 409, '已有导出任务')
    const snapshot = all()
      .filter((r) => r.labels.frames.length || r.labels.marks.some((m) => m.kind !== 'skip'))
      .map(({ clip, labels }) => ({ id: clip.id, ...labels }))
    if (!snapshot.length) return fail(c, 400, '还没有确认标注')
    exporting = true
    try {
      const child = Bun.spawn([resolveRecordingPython(), fileURLToPath(new URL('export_v4.py', ml)), root], {
        stdin: new Blob([JSON.stringify(snapshot)]),
        stdout: 'pipe',
        stderr: 'inherit',
      })
      const result = await new Response(child.stdout).text()
      if (await child.exited) return fail(c, 500, '导出失败，请检查终端日志')
      return c.json(JSON.parse(result))
    } finally {
      exporting = false
    }
  })
  app.get('/annotations/dataset_v4.zip', (c) => {
    const file = join(root, 'dataset_v4.zip')
    if (!existsSync(file)) return fail(c, 404, '尚未导出')
    attachment(c, 'dataset_v4.zip')
    return c.body(Bun.file(file))
  })
  app.get('/annotations/colab_train_v4.ipynb', (c) => {
    attachment(c, 'colab_train_v4.ipynb')
    return c.body(Bun.file(new URL('colab_train_v4.ipynb', ml)))
  })
  return app
}
