import { readFile } from 'node:fs/promises'
import { contentPolicy, createRoutes, fail, immutable, sendFile } from '../http.ts'

const directory = new URL('../../public/', import.meta.url)
const mime = {
  html: 'text/html',
  css: 'text/css',
  mjs: 'text/javascript',
  json: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  webp: 'image/webp',
  woff2: 'font/woff2',
}

const read = (file: string) => readFile(new URL(file, directory))

/** Pages, bundles and data in public/. There is no directory listing. */
export function staticRoutes() {
  const app = createRoutes()

  app.get('/:file{ui-asset-axis-worker-[a-zA-Z0-9_-]+\\.mjs}', async (c) => {
    let bytes: Buffer
    try {
      bytes = await read(c.req.param('file'))
    } catch {
      return fail(c, 404, '请重新构建前端。')
    }
    // Only the engine worker may compile WebAssembly.
    c.header('Content-Security-Policy', contentPolicy + "; script-src 'self' 'wasm-unsafe-eval'")
    c.header('Cache-Control', immutable)
    return sendFile(c, bytes, mime.mjs)
  })

  app.get('/:file?', async (c, next) => {
    const file = c.req.param('file') ?? 'index.html'
    if (!/^[a-z0-9_-]+\.(html|css|mjs|json|svg|png|webp|woff2)$/.test(file)) return next()
    let bytes: Buffer
    try {
      bytes = await read(file)
    } catch {
      return next()
    }
    return sendFile(c, bytes, mime[file.split('.')[1]])
  })

  return app
}
