// Record the real calculator on a clock that only moves when told to, so 60 fps footage has no dropped frames.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { analysisBundle } from '../../ui/src/lib/locales/analysis.ts'
import { en } from '../../ui/src/lib/locales/en.ts'
import { zhCN } from '../../ui/src/lib/locales/zh-CN.ts'
import { preset, writeData, type FilmData } from './data.ts'
import { chromium, fonts, langs, root, work, type Lang } from './site.ts'

const port = 4390
const url = `http://127.0.0.1:${port}/?preset=${encodeURIComponent(preset)}`
const locales = {
  en: { id: 'en', button: en, timeline: analysisBundle.en },
  zh: { id: 'zh-CN', button: zhCN, timeline: analysisBundle['zh-CN'] },
}
const viewport = { width: 430, height: 932 }
/** Battle time per frame, twice as fast as the 60 fps film. */
const STEP = 33
const shards = [0, 1]

type Chunk = [ms: number, text: string]

/** Keep the response stream of one real search, so every take replays the same run. */
async function recordSearch(): Promise<Chunk[]> {
  const browser = await chromium().launch()
  const page = await browser.newPage({ viewport })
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
async function open(lang: Lang, chunks: Chunk[]) {
  const browser = await chromium().launch()
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2.7,
    locale: locales[lang].id,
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
      window.fetch = ((...args: Parameters<typeof fetch>) => {
        if (!String(args[0]).includes('/simulate')) return send(...args)
        // The page also searches on load. Its last event must not leak into the recorded run.
        Object.assign(window, { progress: null })
        const encoder = new TextEncoder()
        const body = new ReadableStream({
          start(stream) {
            for (const [ms, text] of chunks)
              setTimeout(() => {
                stream.enqueue(encoder.encode(text))
                const last = [...text.matchAll(/event: progress\ndata: (.*)/g)].at(-1)
                if (last) Object.assign(window, { progress: JSON.parse(last[1]) })
              }, ms)
            setTimeout(() => stream.close(), chunks.at(-1)[0] + 1)
          },
        })
        return Promise.resolve(new Response(body, { headers: { 'content-type': 'text/event-stream' } }))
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
    { chunks, locale: locales[lang].id },
  )
  await page.goto(url)
  await page.waitForTimeout(800)
  // Skipping ahead also plays the recorded search that the page starts on load.
  await page.clock.pauseAt(new Date('2027-01-01T10:00:20'))

  const step = async (ms: number) => {
    await page.evaluate((ms) => (window as any).advance(ms), ms)
    await page.clock.runFor(ms)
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
  return { browser, page, step, settle, loadFonts }
}

type Stage = Awaited<ReturnType<typeof open>>
const file = (lang: Lang, clip: string, n: number) => resolve(work, lang, clip, String(n).padStart(4, '0') + '.jpg')

const searchFrames = 262
async function takeSearch(lang: Lang, shard: number, { page, step }: Stage) {
  // The button would cover Kazuha's portrait.
  await page.addStyleTag({ content: '.lab-theatre-hide { visibility: hidden !important }' })
  await page.getByRole('button', { name: locales[lang].button['cmd.runAgain'] }).first().click()
  const progress = []
  for (let n = 0; n < searchFrames; n++) {
    await step(STEP)
    const y = await page.evaluate(() => document.querySelector('.lab-theatre').getBoundingClientRect().y)
    if (n % shards.length === shard)
      await page.screenshot({
        path: file(lang, 'search', n),
        quality: 93,
        clip: { x: 0, y: Math.max(0, y), width: 430, height: 440 },
      })
    progress.push(await page.evaluate(() => (window as any).progress))
  }
  return progress
}

const timelineFrames = 250
async function takeTimeline(lang: Lang, shard: number, { page, step, settle, loadFonts }: Stage) {
  const { button, timeline } = locales[lang]
  await page.getByRole('button', { name: button['report.tabTimeline'], exact: true }).last().click()
  await settle(30)
  await loadFonts()
  await page.evaluate((title) => {
    const heading = [...document.querySelectorAll('*')].find((node) => node.textContent.trim() === title)
    window.scrollTo(0, heading.getBoundingClientRect().top + scrollY - 170)
  }, timeline['timeline.header.title'])
  await step(50)
  await page.locator('.hud-play').first().click()
  for (let i = 0; i < 100; i++) await step(STEP)
  const frames: number[] = []
  for (let n = 0; n < timelineFrames; n++) {
    await step(STEP)
    if (n % shards.length === shard)
      await page.screenshot({
        path: file(lang, 'timeline', n),
        quality: 93,
        clip: { x: 0, y: 48, width: 430, height: 560 },
      })
    frames.push(
      Number(
        (await page.locator('.hud-clock').first().innerText())
          .match(/F\s*(\d+)|(\d+)\s*帧/)
          ?.slice(1)
          .find(Boolean),
      ),
    )
  }
  return frames
}

/** Rotations tried so far. Diagnosis and retests replay rotations that were already counted. */
function tried(progress: any[], chunks: Chunk[]) {
  const before = new Map<string, number>()
  let total = 0
  for (const [, text] of chunks)
    for (const [, json] of text.matchAll(/event: progress\ndata: (.*)/g)) {
      const event = JSON.parse(json)
      if (before.has(event.stage)) continue
      before.set(event.stage, total)
      if (!['observe', 'retest', 'sample'].includes(event.stage)) total += event.total
    }
  let most = 0
  const counts = progress.map((event) => {
    const replayed = !event || ['observe', 'retest', 'sample'].includes(event.stage)
    if (event) most = Math.max(most, before.get(event.stage) + (replayed ? 0 : event.done))
    return most
  })
  return { counts, total }
}

async function capture(data: FilmData) {
  const chunks = await recordSearch()
  const biggest = data.best.hits.reduce((a, b) => (b.damage > a.damage ? b : a))
  for (const lang of langs) {
    for (const clip of ['search', 'timeline']) {
      await rm(resolve(work, lang, clip), { recursive: true, force: true })
      await mkdir(resolve(work, lang, clip), { recursive: true })
    }
    const take = async <T>(shoot: (lang: Lang, shard: number, stage: Stage) => Promise<T>, shard: number) => {
      const stage = await open(lang, chunks)
      try {
        return await shoot(lang, shard, stage)
      } finally {
        await stage.browser.close()
      }
    }
    const [searches, timelines] = await Promise.all([
      Promise.all(shards.map((shard) => take(takeSearch, shard))),
      Promise.all(shards.map((shard) => take(takeTimeline, shard))),
    ])
    const { counts, total } = tried(searches[0], chunks)
    if (counts[0] !== 0 || total !== data.rotations || counts.at(-1) !== total)
      throw Error(
        `The footage counts ${counts[0]} to ${counts.at(-1)} of ${total} rotations, the engine ${data.rotations}`,
      )
    const hit = timelines[0].findIndex((frame) => frame >= biggest.frame)
    if (hit < 0) throw Error(`The ${lang} timeline never reaches the hit at frame ${biggest.frame}`)
    const footage = { tried: counts, search: searchFrames, timeline: timelineFrames, hit }
    await writeFile(resolve(work, lang, 'footage.json'), JSON.stringify(footage))
    console.log(lang, `${total} rotations, biggest hit ${biggest.damage} in frame ${hit}`)
  }
}

const data = await writeData()
console.log(`${Math.round(data.base.dps)} → ${Math.round(data.best.dps)} DPS`)
const server = Bun.spawn(['bun', 'server.ts'], {
  cwd: root,
  env: { ...process.env, PORT: String(port) },
  stdout: 'ignore',
  stderr: 'inherit',
})
try {
  for (let i = 0; !(await fetch(url).catch(() => null))?.ok; i++) {
    if (i > 50) throw Error('The calculator did not start')
    await Bun.sleep(200)
  }
  await capture(data)
} finally {
  server.kill()
}
