// Paths the promo scripts share, and the local server the film page loads from.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../../', import.meta.url))
const here = fileURLToPath(new URL('.', import.meta.url))
export const work = resolve(root, '.engine/promo')
export const fonts = resolve(here, 'node_modules/@fontsource-variable')

/** Length of each cut in seconds. */
export const cuts = { short: 26, long: 74 }
export type Cut = keyof typeof cuts

export { shapes, type Shape } from './shape.ts'
import type { Shape } from './shape.ts'
/** Folder of the recorded clips, below `work`. */
export const footageOf = (lang: Lang, shape: Shape) => (shape === 'wide' ? `${lang}-wide` : lang)

export type Lang = 'en' | 'zh'
export const langs: Lang[] = ['en', 'zh']

/** Playwright is not a dependency of this repo. Install it globally or put it on NODE_PATH. */
export function chromium() {
  try {
    return createRequire(import.meta.url)('playwright').chromium
  } catch {
    throw Error('Playwright is missing. Run: npm install -g playwright && npx playwright install chromium')
  }
}

const roots: Record<string, string> = {
  work,
  fonts,
  figures: resolve(root, 'node_modules/@fontsource/alegreya-sans/files'),
  icons: resolve(root, 'data/icons'),
  public: resolve(root, 'public'),
}

export async function serveFilm() {
  const built = await Bun.build({ entrypoints: [resolve(here, 'film/main.ts')], target: 'browser' })
  if (!built.success) throw Error(built.logs.join('\n'))
  const script = await built.outputs[0].text()
  return Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname)
      if (path === '/') return new Response(Bun.file(resolve(here, 'film/index.html')))
      if (path === '/main.js') return new Response(script, { headers: { 'content-type': 'text/javascript' } })
      const [, name, ...rest] = path.split('/')
      const base = roots[name]
      const file = base && resolve(base, rest.join('/'))
      if (!file?.startsWith(base + '/') || !(await Bun.file(file).exists())) return new Response(null, { status: 404 })
      return new Response(Bun.file(file))
    },
  })
}
