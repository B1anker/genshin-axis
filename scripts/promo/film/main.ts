// Draws any moment of the film on one canvas, so a render is the same every time.
import { searchFrame, searching, timeline, timelineFrame } from './app.ts'
import { copy, footage, lang } from './copy.ts'
import { H, W, canvas, clamp, easeInOut, fillPlate, g, goldLight, layer, lean, loadArt, span, tones } from './draw.ts'
import { end } from './end.ts'
import { party } from './party.ts'
import { proof } from './proof.ts'

const scenes = [
  { from: 0, draw: party },
  { from: 8, draw: searching },
  { from: 12, draw: timeline },
  { from: 16, draw: proof },
  { from: 22, draw: end },
]
const wipeBefore = 0.26
const wipeAfter = 0.24

const cache = new Map<string, HTMLImageElement>()
async function shot(clip: 'search' | 'timeline', wanted: number) {
  const index = clamp(Math.round(wanted), 0, footage[clip] - 1)
  const src = `/work/${lang}/${clip}/${String(index).padStart(4, '0')}.jpg`
  if (!cache.has(src)) {
    const img = new Image()
    img.src = src
    await img.decode()
    if (cache.size > 6) cache.delete(cache.keys().next().value)
    cache.set(src, img)
  }
  return cache.get(src)
}

/** The next scene follows the slanted bars in from the left. */
function wipe(t: number, next: number, run: (scene: number) => void) {
  const from = scenes[next].from
  const slant = lean(H)
  const x = -slant - 420 + (W + slant + 460) * easeInOut(span(t, from - wipeBefore, from + wipeAfter), 3)
  run(next - 1)
  layer(() => {
    g.beginPath()
    g.moveTo(-3000, 0)
    g.lineTo(x + slant, 0)
    g.lineTo(x, H)
    g.lineTo(-3000, H)
    g.closePath()
    g.clip()
    run(next)
  })
  let at = x
  const bars: [number, string][] = [
    [26, goldLight],
    [150, tones.anemo[1]],
    [34, tones.anemo[2]],
    [170, tones.cryo[1]],
    [20, '#fff'],
  ]
  for (const [width, color] of bars) {
    fillPlate(color, at, 0, width, H)
    at += width
  }
}

async function draw(t: number) {
  const shots = {
    1: t > 7.5 && t < 12.5 && (await shot('search', searchFrame(t))),
    2: t > 11.5 && t < 16.5 && (await shot('timeline', timelineFrame(t))),
  }
  const run = (scene: number) => layer(() => scenes[scene].draw(t, shots[scene]))
  g.reset()
  const next = scenes.findIndex(({ from }) => from && t > from - wipeBefore && t < from + wipeAfter)
  if (next > 0) wipe(t, next, run)
  else run(scenes.findLastIndex(({ from }) => t >= from))
}

const ready = loadArt(Object.values(copy).flat().join('') + 'English 中文 한국어 日本語')

/** Called by render.ts: one frame as base64 JPEG. */
async function frame(t: number, quality = 0.96) {
  await ready
  await draw(t)
  const blob = await new Promise<Blob>((done) => canvas.toBlob(done, 'image/jpeg', quality))
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
Object.assign(window, { frame })
