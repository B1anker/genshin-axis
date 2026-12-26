import { existsSync } from 'node:fs'
import { readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { doubts, parseReview, type Log } from '../../lib/recording/review.ts'
import { engineDir } from '../../lib/node/axis.ts'
import { readBody, type Route } from '../http.ts'
import type { ServerOptions } from '../options.ts'

/** Recordings read by `bun run read:log`, and the corrections made on the review page. */
export function recordingRoutes(options: ServerOptions): { pages: Route[]; save: Route } {
  const root = join(engineDir(options.engineRoot), 'recordings')

  /** Folders with a log. A name from a request must be one of these. */
  async function names() {
    const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
    return entries.filter((e) => e.isDirectory() && existsSync(join(root, e.name, 'log.json'))).map((e) => e.name)
  }
  const folder = async (name: string | null) => ((await names()).includes(name) ? join(root, name) : undefined)
  const json = async (file: string) => JSON.parse(await readFile(file, 'utf8'))
  const readReview = async (dir: string) => parseReview(await json(join(dir, 'review.json')).catch(() => null))

  const list: Route = async ({ path, respond }) => {
    if (path !== '/recordings.json') return false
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
    respond(
      200,
      found.filter((r) => r).sort((a, b) => b.modified - a.modified),
    )
  }

  const open: Route = async ({ path, url, respond }) => {
    if (path !== '/recordings/log.json') return false
    const dir = await folder(url.searchParams.get('name'))
    if (!dir) return respond(404, { error: '没有找到这段录像的读取结果。' })
    try {
      const log = await json(join(dir, 'log.json'))
      const review = await readReview(dir)
      // What to type to make the tables again.
      const path = relative(process.cwd(), dir)
      respond(200, { log, path, edits: review?.run === log.run ? review.edits : [] })
    } catch {
      respond(500, { error: '读取结果已损坏，请重新运行 bun run read:log。' })
    }
  }

  const save: Route = async ({ req, path, url, respond }) => {
    if (req.method !== 'POST' || path !== '/recordings/review') return false
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return respond(415, { error: '请提交 JSON' })
    const dir = await folder(url.searchParams.get('name'))
    if (!dir) return respond(404, { error: '没有找到这段录像的读取结果。' })
    const body = await readBody(req, 2_000_000)
    if (body === undefined) return respond(413, { error: '更正内容过大' })
    let review: ReturnType<typeof parseReview>
    try {
      review = parseReview(JSON.parse(body))
    } catch {
      review = null
    }
    if (!review) return respond(400, { error: '更正内容格式不对' })
    // Never leave half a file behind.
    const file = join(dir, 'review.json')
    try {
      await writeFile(file + '.tmp', JSON.stringify(review, null, 1) + '\n')
      await rename(file + '.tmp', file)
    } catch {
      return respond(500, { error: '无法写入 review.json' })
    }
    respond(200, { saved: review.edits.length })
  }

  return { pages: [list, open], save }
}
