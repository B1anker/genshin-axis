// Draw the film frame by frame and encode it with its soundtrack.
//   bun scripts/promo/render.ts                  both languages → .engine/promo/genshin-axis-promo-<lang>.mp4
//   bun scripts/promo/render.ts --cut long       the 74-second tour → genshin-axis-tour-<lang>.mp4
//   bun scripts/promo/render.ts --cut long --wide  the same in 16:9, from the desktop layout → …-wide.mp4
//   bun scripts/promo/render.ts --lang zh        one language
//   bun scripts/promo/render.ts --still 7,21     single frames as JPEG, to check a change quickly
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium, cuts, langs, root, footageOf, serveFilm, work, type Cut, type Lang } from './site.ts'

const fps = 60
const workers = 4

const { values } = parseArgs({
  options: {
    lang: { type: 'string' },
    still: { type: 'string' },
    cut: { type: 'string', default: 'short' },
    wide: { type: 'boolean' },
  },
})
const cut = values.cut as Cut
const shape = values.wide ? 'wide' : 'tall'
const suffix = values.wide ? '-wide' : ''
const seconds = cuts[cut]
if (!seconds) throw Error(`--cut takes ${Object.keys(cuts).join(' or ')}`)
const chosen = langs.filter((lang) => !values.lang || lang === values.lang)
if (!chosen.length) throw Error(`--lang takes ${langs.join(' or ')}`)

async function run(
  command: string[],
  { cwd = root, input }: { cwd?: string; input?: (sink: Bun.FileSink) => Promise<void> } = {},
) {
  const child = Bun.spawn(command, {
    cwd,
    stdin: input ? 'pipe' : 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
  })
  if (input) {
    await input(child.stdin as Bun.FileSink)
    await (child.stdin as Bun.FileSink).end()
  }
  if (await child.exited) throw Error(`${command[0]} exited with ${child.exitCode}`)
}
/** `options` are split at spaces. Paths go in `output`. */
const ffmpeg = (options: string, output: string) => ['ffmpeg', '-v', 'error', '-y', ...options.split(' '), output]

const sharpen = 'format=rgba,scale=640:640:flags=lanczos,unsharp=5:5:0.5:5:5:0'
const draft =
  '-c:v libx264 -preset veryfast -crf 8 -threads 1 -pix_fmt yuv420p -vf scale=out_color_matrix=bt709:out_range=tv'
const final =
  '-c:v libx264 -preset fast -crf 17 -maxrate 18M -bufsize 30M -pix_fmt yuv420p ' +
  '-color_primaries bt709 -color_trc bt709 -colorspace bt709 ' +
  '-af volume=-2dB -c:a aac -b:a 256k -movflags +faststart -shortest'

/** The avatars are 256 px. Enlarge them once, sharply. */
async function enlargePortraits() {
  await mkdir(resolve(work, 'portraits'), { recursive: true })
  await Promise.all(
    ['Odette', 'Kazuha', 'Sucrose', 'Layla', 'Citlali'].map((name) =>
      run(
        ffmpeg(
          `-i data/icons/characters/UI_AvatarIcon_${name}.png -vf ${sharpen}`,
          resolve(work, `portraits/${name}.png`),
        ),
      ),
    ),
  )
}

async function withFilm<T>(lang: Lang, use: (frame: (t: number) => Promise<Buffer>) => Promise<T>) {
  const browser = await chromium().launch()
  try {
    const page = await browser.newPage()
    page.on('pageerror', (error) => console.error(error.message))
    await page.goto(`${site.url}?lang=${lang}&cut=${cut}&shape=${shape}`)
    await page.waitForFunction(() => 'frame' in window)
    return await use(async (t) => Buffer.from(await page.evaluate((t) => (window as any).frame(t), t), 'base64'))
  } finally {
    await browser.close()
  }
}

async function renderPart(lang: Lang, part: number, to: string) {
  const total = fps * seconds
  const range = [part, part + 1].map((n) => Math.floor((total * n) / workers))
  await withFilm(lang, (frame) =>
    run(ffmpeg(`-f image2pipe -c:v mjpeg -r ${fps} -i - ${draft}`, to), {
      input: async (sink) => {
        for (let i = range[0]; i < range[1]; i++) {
          sink.write(await frame(i / fps))
          await sink.flush()
        }
      },
    }),
  )
}

async function render(lang: Lang) {
  const folder = footageOf(lang, shape)
  await run(['python3', 'scripts/promo/soundtrack.py', resolve(work, folder), cut])
  const parts = Array.from({ length: workers }, (_, part) => `part${part}.mp4`)
  await Promise.all(parts.map((name, part) => renderPart(lang, part, resolve(work, folder, name))))
  await writeFile(resolve(work, folder, 'parts.txt'), parts.map((name) => `file ${name}\n`).join(''))
  const output = resolve(work, `genshin-axis-${cut === 'long' ? 'tour' : 'promo'}-${lang}${suffix}.mp4`)
  await run(ffmpeg(`-f concat -i ${folder}/parts.txt -i ${folder}/soundtrack.wav ${final}`, output), { cwd: work })
  console.log(output)
}

const site = await serveFilm()
try {
  await enlargePortraits()
  if (values.still) {
    for (const lang of chosen)
      await withFilm(lang, async (frame) => {
        for (const t of values.still.split(',').map(Number)) {
          const output = resolve(work, `still-${lang}${suffix}-${t.toFixed(2)}.jpg`)
          await writeFile(output, await frame(t))
          console.log(output)
        }
      })
  } else {
    for (const lang of chosen) await render(lang)
  }
} finally {
  await site.stop(true)
}
