// Draws any moment of the film on one canvas, so a render is the same every time.
import { searchFrame, searching, timeline, timelineFrame } from './app.ts'
import { clips, copy, footage } from './copy.ts'
import { H, W, canvas, clamp, easeInOut, fillPlate, g, goldLight, layer, lean, loadArt, span, tones } from './draw.ts'
import { end } from './end.ts'
import { party } from './party.ts'
import { proof } from './proof.ts'
import * as tour from './tour.ts'
import type { Cut } from '../site.ts'

interface Scene {
  from: number
  draw: (t: number, shot?: HTMLImageElement) => void
  /** Footage for a moment of the scene: clip name and frame. */
  shot?: (t: number) => [clip: string, frame: number]
  /** Scenes of the short cut are written in its time. This is when they start there. */
  written?: number
}

const shared: Scene[] = [
  { from: 0, draw: party },
  { from: 8, draw: searching, shot: (t) => ['search', searchFrame(t)], written: 8 },
  { from: 12, draw: timeline, shot: (t) => ['timeline', timelineFrame(t)], written: 12 },
]
const cuts: Record<Cut, Scene[]> = {
  short: [...shared, { from: 16, draw: proof, written: 16 }, { from: 22, draw: end, written: 22 }],
  long: [
    ...shared,
    { from: 16, draw: tour.hardestHit },
    { from: 26, draw: tour.energy, shot: (t) => ['energy', tour.energyFrame(t)] },
    { from: 34, draw: tour.swap, shot: (t) => ['swap', tour.swapFrame(t)] },
    { from: 44, draw: tour.upgrades, shot: (t) => ['upgrades', tour.upgradesFrame(t)] },
    { from: 54, draw: tour.yours, shot: (t) => [tour.yoursClip(t), tour.yoursFrame(t)] },
    { from: 62, draw: proof, written: 16 },
    { from: 68, draw: end, written: 22 },
  ],
}
const scenes = cuts[(new URLSearchParams(location.search).get('cut') ?? 'short') as Cut]
const wipeBefore = 0.26
const wipeAfter = 0.24

const cache = new Map<string, HTMLImageElement>()
async function load(clip: string, wanted: number) {
  const index = clamp(Math.round(wanted), 0, footage[clip].frames - 1)
  const src = `${clips}/${clip}/${String(index).padStart(4, '0')}.jpg`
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
  const next = scenes.findIndex(({ from }) => from && t > from - wipeBefore && t < from + wipeAfter)
  const visible = next > 0 ? [next - 1, next] : [scenes.findLastIndex(({ from }) => t >= from)]
  const local = (scene: number) => t - scenes[scene].from + (scenes[scene].written ?? 0)
  const shots = new Map<number, HTMLImageElement>()
  for (const scene of visible) {
    const { shot } = scenes[scene]
    if (shot) shots.set(scene, await load(...shot(local(scene))))
  }
  const run = (scene: number) => layer(() => scenes[scene].draw(local(scene), shots.get(scene)))
  g.reset()
  if (next > 0) wipe(t, next, run)
  else run(visible[0])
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
