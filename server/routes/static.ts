import { readFile } from 'node:fs/promises'
import { immutable, securityHeaders, type Route } from '../http.ts'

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

const fileName = (path: string) => (path === '/' ? 'index.html' : path.slice(1))

/** Only the engine worker may compile WebAssembly. */
const engineWorker: Route = async ({ path, res, respond }) => {
  const file = fileName(path)
  if (!/^ui-asset-axis-worker-[a-zA-Z0-9_-]+\.mjs$/.test(file)) return false
  try {
    const data = await readFile(new URL(file, directory))
    res.writeHead(200, {
      ...securityHeaders,
      'Content-Type': 'text/javascript',
      'Cache-Control': immutable,
      'Content-Security-Policy': securityHeaders['Content-Security-Policy'] + "; script-src 'self' 'wasm-unsafe-eval'",
    })
    res.end(data)
  } catch {
    respond(404, { error: '请重新构建前端。' })
  }
}

const publicFile: Route = async ({ path, respond }) => {
  const file = fileName(path)
  if (!/^[a-z0-9_-]+\.(html|css|mjs|json|svg|png|webp|woff2)$/.test(file)) return false
  let data: Buffer
  try {
    data = await readFile(new URL(file, directory))
  } catch {
    return false
  }
  respond(200, data, mime[file.split('.')[1]])
}

/** Pages, bundles and data in public/. There is no directory listing. */
export const staticRoutes: Route[] = [engineWorker, publicFile]
