import { existsSync } from 'node:fs'
import { readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { doubts, parseReview, type Log } from '../../lib/recording/review.ts'
import { engineDir } from '../../lib/node/axis.ts'
import { createRoutes, fail, jsonBody } from '../http.ts'
import type { ServerOptions } from '../options.ts'

/** Recordings read by `bun run read:log`, and the corrections made on the review page. */
export function recordingRoutes(options: ServerOptions) {
  const root = join(engineDir(options.engineRoot), 'recordings')

  /** Folders with a log. A name from a request must be one of these. */
  async function names() {
    const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
    return entries.filter((e) => e.isDirectory() && existsSync(join(root, e.name, 'log.json'))).map((e) => e.name)
  }
  const folder = async (name: string | undefined) => ((await names()).includes(name) ? join(root, name) : undefined)
  const json = async (file: string) => JSON.parse(await readFile(file, 'utf8'))
  const readReview = async (dir: string) => parseReview(await json(join(dir, 'review.json')).catch(() => null))

  const app = createRoutes()

  app.get('/recordings.json', async (c) => {
    const found = await Promise.all(
      (await names()).map(async (name) => {
        const dir = join(root, name)
        try {
          const log: Log = await json(join(dir, 'log.json'))
          const review = await readReview(dir)
          return {
            name,
            modified: (await stat(join(dir, 'log.json'))).mtimeMs,
            hits: log.hits.length,
            party: log.field?.party ?? [],
            doubts: doubts(log).length,
            edits: review?.run === log.run ? review.edits.length : 0,
          }
        } catch {
          return null // half written, or from something else
        }
      }),
    )
    return c.json(found.filter((r) => r).sort((a, b) => b.modified - a.modified))
  })

  app.get('/recordings/log.json', async (c) => {
    const dir = await folder(c.req.query('name'))
    if (!dir) return fail(c, 404, '没有找到这段录像的读取结果。')
    try {
      const log = await json(join(dir, 'log.json'))
      const review = await readReview(dir)
      // What to type to make the tables again.
      const path = relative(process.cwd(), dir)
      return c.json({ log, path, edits: review?.run === log.run ? review.edits : [] })
    } catch {
      return fail(c, 500, '读取结果已损坏，请重新运行 bun run read:log。')
    }
  })

  app.post('/recordings/review', ...jsonBody(2_000_000, '更正内容过大'), async (c) => {
    const dir = await folder(c.req.query('name'))
    if (!dir) return fail(c, 404, '没有找到这段录像的读取结果。')
    const body = await c.req.text()
    let review: ReturnType<typeof parseReview>
    try {
      review = parseReview(JSON.parse(body))
    } catch {
      review = null
    }
    if (!review) return fail(c, 400, '更正内容格式不对')
    // Never leave half a file behind.
    const file = join(dir, 'review.json')
    try {
      await writeFile(file + '.tmp', JSON.stringify(review, null, 1) + '\n')
      await rename(file + '.tmp', file)
    } catch {
      return fail(c, 500, '无法写入 review.json')
    }
    return c.json({ saved: review.edits.length })
  })

  return app
}
