// The real calculator in a browser whose clock only moves when told to, so 60 fps footage has no dropped frames.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { translate } from '../../ui/src/lib/i18n/core.ts'
import '../../ui/src/lib/locales/analysis.ts'
import '../../ui/src/lib/locales/compare.ts'
import '../../ui/src/lib/locales/dialogs.ts'
import { preset } from './data.ts'
import { chromium, fonts, footageOf, work, type Lang, type Shape } from './site.ts'

export const port = 4390
export const url = `http://127.0.0.1:${port}/?preset=${encodeURIComponent(preset)}`
const locales = { en: 'en', zh: 'zh-CN' } as const
const screens = {
  tall: { viewport: { width: 430, height: 932 }, deviceScaleFactor: 2.7 },
  wide: { viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1.8 },
}
export type Chunk = [ms: number, text: string]

/** Keep the response stream of one real search, so every take replays the same run. */
export async function recordSearch(): Promise<Chunk[]> {
  const browser = await chromium().launch()
  const page = await browser.newPage()
  await page.addInitScript(() => {
    const send = window.fetch
    Object.assign(window, { chunks: [] })
    window.fetch = (async (...args: Parameters<typeof fetch>) => {
      const response = await send(...args)
      if (!String(args[0]).includes('/simulate')) return response
      const started = performance.now()
      const [page, copy] = response.body.tee()
      const decoder = new TextDecoder()
      void (async () => {
        for await (const chunk of copy as any)
          (window as any).chunks.push([performance.now() - started, decoder.decode(chunk, { stream: true })])
        Object.assign(window, { finished: true })
      })()
      return new Response(page, { headers: response.headers })
    }) as typeof fetch
  })
  await page.goto(url)
  await page.waitForFunction(() => (window as any).finished)
  const chunks: Chunk[] = await page.evaluate(() => (window as any).chunks)
  await browser.close()
  return chunks
}

/** Open the calculator with the recorded run and a paused clock. `step` advances timers, canvases and CSS together. */
export async function open(lang: Lang, shape: Shape, chunks: Chunk[]) {
  const browser = await chromium().launch()
  const context = await browser.newContext({
    ...screens[shape],
    locale: locales[lang],
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => console.error(error.message))
  // The app uses the system's Chinese font. Serve one, because a server may have none.
  await page.route('**/promo-fonts/**', (route) =>
    route.fulfill({
      path: resolve(fonts, 'noto-sans-sc/files', route.request().url().split('/').at(-1)),
      contentType: 'font/woff2',
    }),
  )
  await page.clock.install({ time: new Date('2027-01-01T10:00:00') })
  await page.addInitScript(
    ({ chunks, locale }) => {
      localStorage.setItem('teyvat.v1.locale', locale)
      const send = window.fetch
      const encoder = new TextEncoder()
      const replay = (chunks: [number, string][], headers: HeadersInit, onChunk?: (text: string) => void) =>
        new Response(
          new ReadableStream({
            start(stream) {
              for (const [ms, text] of chunks)
                setTimeout(() => {
                  stream.enqueue(encoder.encode(text))
                  onChunk?.(text)
                }, ms)
              setTimeout(() => stream.close(), chunks.at(-1)[0] + 1)
            },
          }),
          { headers },
        )
      // `pending` holds the clock while the server works. `pace` is how long each new simulation takes on screen.
      const state: any = Object.assign(window, { pending: 0, pace: 0, progress: null })
      window.fetch = (async (...args: Parameters<typeof fetch>) => {
        const [path] = args.map(String)
        const simulation = path.includes('/simulate')
        if (simulation && !state.pace) {
          // The page also searches on load. Its last event must not leak into the recorded run.
          state.progress = null
          return replay(chunks, { 'content-type': 'text/event-stream' }, (text) => {
            const last = [...text.matchAll(/event: progress\ndata: (.*)/g)].at(-1)
            if (last) state.progress = JSON.parse(last[1])
          })
        }
        state.pending++
        let slow = 0
        try {
          const response = await send(...args)
          if (!simulation) {
            if (path.includes('/evaluate')) slow = state.pace
            return response
          }
          const events = (await response.text()).split(/(?<=\n\n)/)
          const timed = events.map((text, i): [number, string] => [(state.pace * (i + 1)) / events.length, text])
          return replay(timed, response.headers)
        } finally {
          state.pending--
          if (slow) await new Promise((done) => setTimeout(done, slow))
        }
      }) as typeof fetch
      const known = new WeakSet<Animation>()
      const advance = (ms: number) => {
        for (const animation of document.getAnimations()) {
          if (!known.has(animation)) {
            known.add(animation)
            animation.pause()
          }
          const time = (Number(animation.currentTime) || 0) + ms
          if (time >= Number(animation.effect?.getComputedTiming().endTime ?? Infinity)) animation.finish()
          else animation.currentTime = time
        }
      }
      Object.assign(window, { advance })
    },
    { chunks, locale: locales[lang] },
  )
  await page.goto(url)
  await page.waitForTimeout(800)
  // Skipping ahead also plays the recorded search that the page starts on load.
  await page.clock.pauseAt(new Date('2027-01-01T10:00:20'))

  const step = async (ms: number) => {
    await page.evaluate((ms) => (window as any).advance(ms), ms)
    await page.clock.runFor(ms)
    while (await page.evaluate(() => (window as any).pending)) await page.waitForTimeout(10)
  }
  /** Let loads and layout finish, which takes real time as well. */
  const settle = async (steps: number) => {
    for (let i = 0; i < steps; i++) {
      await step(50)
      await page.waitForTimeout(20)
    }
  }
  const loadFonts = async () => {
    if (lang !== 'zh') return
    await page.evaluate(async () => {
      const words = document.body.innerText + '整体进度'
      await Promise.all([400, 500, 600, 700, 800].map((w) => document.fonts.load(`${w} 16px "PingFang SC"`, words)))
    })
    await settle(3)
  }

  await settle(40)
  const css = await readFile(resolve(fonts, 'noto-sans-sc/wght.css'), 'utf8')
  await page.addStyleTag({
    content: css
      .replace(/url\(\.\/files\//g, 'url(/promo-fonts/')
      .replace(/font-family: '[^']+'/g, "font-family: 'PingFang SC'"),
  })
  await loadFonts()
  // Room to scroll any part of the page to the top.
  await page.addStyleTag({ content: 'body { padding-bottom: 900px !important }' })

  /** Save part of the page, in CSS pixels, as frame `n` of a clip. */
  const shoot = (clip: string, n: number, area: { x?: number; y: number; width?: number; height: number }) =>
    page.screenshot({
      path: resolve(work, footageOf(lang, shape), clip, String(n).padStart(4, '0') + '.jpg'),
      quality: 93,
      clip: { x: 0, width: screens[shape].viewport.width, ...area },
    })
  /** The app's own label for something, to find it on the page. */
  const label = (key: string, vars = {}) => translate(locales[lang], key, vars)
  return { browser, page, shape, step, settle, loadFonts, shoot, label }
}

export type Stage = Awaited<ReturnType<typeof open>>
