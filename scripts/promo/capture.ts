// Record the calculator for the film. Each clip is a folder of frames that film/app.ts places on the timeline.
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { writeData, type FilmData } from './data.ts'
import { footageOf, langs, root, work, type Lang, type Shape } from './site.ts'
import { open, port, recordSearch, url, type Chunk, type Stage } from './stage.ts'
import { tour } from './tour.ts'

/** Battle time per frame, twice as fast as the 60 fps film. */
const STEP = 33
const shards = [0, 1]

const searchFrames = 262
async function takeSearch(shard: number, { page, shape, step, shoot, label }: Stage) {
  // The button would cover Kazuha's portrait.
  await page.addStyleTag({ content: '.lab-theatre-hide { visibility: hidden !important }' })
  await page
    .getByRole('button', { name: label('cmd.runAgain') })
    .first()
    .click()
  const progress = []
  for (let n = 0; n < searchFrames; n++) {
    await step(STEP)
    const y = await page.evaluate(() => document.querySelector('.lab-theatre').getBoundingClientRect().y)
    if (n % shards.length === shard)
      await shoot('search', n, { y: Math.max(0, y), height: shape === 'wide' ? 469 : 440 })
    progress.push(await page.evaluate(() => (window as any).progress))
  }
  return progress
}

const timelineFrames = 250
async function takeTimeline(shard: number, { page, shape, step, settle, loadFonts, shoot, label }: Stage) {
  await page
    .getByRole('button', { name: label('report.tabTimeline'), exact: true })
    .last()
    .click()
  await settle(30)
  await loadFonts()
  await page.evaluate((title) => {
    const heading = [...document.querySelectorAll('*')].find((node) => node.textContent.trim() === title)
    window.scrollTo(0, heading.getBoundingClientRect().top + scrollY - 170)
  }, label('timeline.header.title'))
  await step(50)
  await page.locator('.hud-play').first().click()
  for (let i = 0; i < 100; i++) await step(STEP)
  const frames: number[] = []
  for (let n = 0; n < timelineFrames; n++) {
    await step(STEP)
    if (n % shards.length === shard)
      await shoot('timeline', n, shape === 'wide' ? { y: 145, height: 520 } : { y: 48, height: 560 })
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

async function inBrowser<T>(lang: Lang, shape: Shape, chunks: Chunk[], use: (stage: Stage) => Promise<T>) {
  const stage = await open(lang, shape, chunks)
  try {
    return await use(stage)
  } finally {
    await stage.browser.close()
  }
}

async function emptyFolder(lang: Lang, shape: Shape, clip: string) {
  await rm(resolve(work, footageOf(lang, shape), clip), { recursive: true, force: true })
  await mkdir(resolve(work, footageOf(lang, shape), clip), { recursive: true })
}

/** The search and the timeline, which both cuts of the film use. */
async function captureMain(lang: Lang, shape: Shape, chunks: Chunk[], data: FilmData) {
  const biggest = data.best.hits.reduce((a, b) => (b.damage > a.damage ? b : a))
  for (const clip of ['search', 'timeline']) await emptyFolder(lang, shape, clip)
  const [searches, timelines] = await Promise.all([
    Promise.all(shards.map((shard) => inBrowser(lang, shape, chunks, (stage) => takeSearch(shard, stage)))),
    Promise.all(shards.map((shard) => inBrowser(lang, shape, chunks, (stage) => takeTimeline(shard, stage)))),
  ])
  const { counts, total } = tried(searches[0], chunks)
  if (counts[0] !== 0 || total !== data.rotations || counts.at(-1) !== total)
    throw Error(
      `The footage counts ${counts[0]} to ${counts.at(-1)} of ${total} rotations, the engine ${data.rotations}`,
    )
  const hit = timelines[0].findIndex((frame) => frame >= biggest.frame)
  if (hit < 0) throw Error(`The ${lang} timeline never reaches the hit at frame ${biggest.frame}`)
  console.log(lang, shape, `${total} rotations, biggest hit ${biggest.damage} in frame ${hit}`)
  return { tried: counts, search: { frames: searchFrames }, timeline: { frames: timelineFrames, cue: hit } }
}

async function capture(data: FilmData, shape: Shape, wanted: (clip: string) => boolean) {
  const chunks = await recordSearch()
  for (const lang of langs.filter((lang) => !values.lang || lang === values.lang)) {
    const path = resolve(work, footageOf(lang, shape), 'footage.json')
    const footage = existsSync(path) ? JSON.parse(await readFile(path, 'utf8')) : {}
    // Saved after every clip, so that one failure does not cost the others.
    const keep = (found: object) => writeFile(path, JSON.stringify(Object.assign(footage, found)))

    if (wanted('main')) await keep(await captureMain(lang, shape, chunks, data))
    const queue = Object.keys(tour).filter(wanted)
    const worker = async () => {
      for (let name = queue.shift(); name; name = queue.shift()) {
        await emptyFolder(lang, shape, name)
        const clip = await inBrowser(lang, shape, chunks, (stage) => tour[name](stage))
        await keep({ [name]: clip })
        console.log(lang, shape, name, JSON.stringify(clip))
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()])
  }
}

// `--wide` records the desktop layout. `--clips main,swap` and `--lang zh` record only part of it again.
const { values } = parseArgs({
  options: { clips: { type: 'string' }, lang: { type: 'string' }, wide: { type: 'boolean' } },
})
const only = values.clips?.split(',')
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
  await capture(data, values.wide ? 'wide' : 'tall', (clip) => !only || only.includes(clip))
} finally {
  server.kill()
}
