// Canvas helpers in the calculator's own style: slanted plates, halftone, element colours and a gold edge.
import { EMBLEMS } from '../../../ui/src/components/calculator/PartyArt.tsx'

import { shapes, type Shape } from '../shape.ts'

export const shape: Shape = new URLSearchParams(location.search).get('shape') === 'wide' ? 'wide' : 'tall'
/** Layout value for the vertical film or the 16:9 one. */
export function fit<A, B>(tall: [A, B], wide: [A, B]): [A, B]
export function fit<T>(tall: T, wide: T): T
export function fit(tall: unknown, wide: unknown) {
  return shape === 'wide' ? wide : tall
}

export const canvas = document.querySelector('canvas')
;[canvas.width, canvas.height] = shapes[shape]
export const g = canvas.getContext('2d')
export const W = canvas.width
export const H = canvas.height

export const ink = '#1b2333'
export const inkLight = '#36476a'
export const gold = '#dfba77'
export const goldLight = '#ffe09a'
export const playhead = '#eeb53b'
export const paper = '#f4f5f8'
export const muted = '#5c667d'
/** --art-dark, --art and --art-light of each element in ui/src/styles/lab.css. */
export const tones = {
  cryo: ['#17779c', '#3bafd6', '#9be3f4'],
  anemo: ['#0c7d63', '#24b490', '#97e6cd'],
  pyro: ['#b5291a', '#f0572a', '#ffb15a'],
  geo: ['#a96a06', '#eaa722', '#ffdc7c'],
}
type Element = keyof typeof tones

export const team: { portrait: string; element: Element; weapon: string; set: string }[] = [
  { portrait: 'Odette', element: 'cryo', weapon: 'Sword_Zephyrus', set: '15048' },
  { portrait: 'Kazuha', element: 'anemo', weapon: 'Sword_Pleroma', set: '15002' },
  { portrait: 'Sucrose', element: 'anemo', weapon: 'Catalyst_Fossil', set: '15002' },
  { portrait: 'Layla', element: 'cryo', weapon: 'Sword_Mechanic', set: '15017' },
]

export const clamp = (x: number, low = 0, high = 1) => Math.max(low, Math.min(high, x))
/** How far `t` has got from `a` to `b`, 0 to 1. */
export const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a))
export const mix = (a: number, b: number, k: number) => a + (b - a) * k
export const easeOut = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x))
export const easeInOut = (x: number, power = 4) =>
  x < 0.5 ? 2 ** (power - 1) * x ** power : 1 - (2 - 2 * x) ** power / 2
const overshoot = (x: number) => 1 + 2.9 * (x - 1) ** 3 + 1.9 * (x - 1) ** 2

/** Run `paint` without leaking canvas state. */
export function layer(paint: () => void, alpha = 1) {
  g.save()
  g.globalAlpha *= alpha
  paint()
  g.restore()
}

export function clip(x: number, y: number, w: number, h: number) {
  g.beginPath()
  g.rect(x, y, w, h)
  g.clip()
}

export function gradient(x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) {
  const fill = g.createLinearGradient(x0, y0, x1, y1)
  for (const [at, color] of stops) fill.addColorStop(at, color)
  return fill
}

const art = new Map<string, HTMLImageElement>()
const image = async (name: string, src: string) => {
  const img = new Image()
  img.src = src
  await img.decode()
  art.set(name, img)
}
export const picture = (name: string) => art.get(name)

let dots: CanvasPattern
export async function loadArt(words: string) {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 14
  const pen = tile.getContext('2d')
  pen.fillStyle = '#ffffff99'
  pen.beginPath()
  pen.arc(7, 7, 2.3, 0, 7)
  pen.fill()
  dots = g.createPattern(tile, 'repeat')
  const cjk = [500, 600, 700, 900].map((weight) => document.fonts.load(`${weight} 40px "Noto Sans SC Variable"`, words))
  await Promise.all([
    ...team.flatMap(({ portrait, weapon, set }) => [
      image(portrait, `/work/portraits/${portrait}.png`),
      image(weapon, `/icons/weapons/UI_EquipIcon_${weapon}.png`),
      image(set, `/icons/artifacts/UI_RelicIcon_${set}_4.png`),
    ]),
    image('Citlali', '/work/portraits/Citlali.png'),
    image('logo-dark', '/public/yuanzhou-dark.svg'),
    image('logo-light', '/public/yuanzhou-light.svg'),
    ...cjk,
    document.fonts.load('900 40px Figures'),
    document.fonts.load('600 40px Inter'),
    document.fonts.load('600 40px "Noto Sans KR Variable"', words),
  ])
}

interface TextStyle {
  size?: number
  weight?: number
  font?: 'Figures' | 'Inter'
  color?: string
  align?: CanvasTextAlign
  spacing?: number
  alpha?: number
}

function setFont({ size = 40, font = 'Figures', weight = font === 'Figures' ? 900 : 600, spacing = 0 }: TextStyle) {
  g.font = `${weight} ${size}px ${font}, "Noto Sans SC Variable", "Noto Sans KR Variable"`
  g.letterSpacing = spacing + 'px'
  g.wordSpacing = (font === 'Figures' ? size * 0.07 : 0) + 'px'
}

export function textWidth(words: string, style: TextStyle) {
  g.save()
  setFont(style)
  const { width } = g.measureText(words)
  g.restore()
  return width
}

/** Draw a line of text and return its width. */
export function text(words: string, x: number, y: number, style: TextStyle = {}) {
  layer(() => {
    setFont(style)
    g.textAlign = style.align ?? 'left'
    g.fillStyle = style.color ?? ink
    g.fillText(words, x, y)
  }, style.alpha)
  return textWidth(words, style)
}

/** `to` for a headline that stays until the scene ends. */
export const stay = 1e6

/** A headline that rises through a mask at `from` and leaves upward at `to`. */
export function headline(
  words: string,
  t: number,
  from: number,
  to: number,
  y: number,
  size: number,
  color = ink,
  x = 64,
) {
  const gone = easeInOut(span(t, to - 0.16, to + 0.06), 3)
  if (t < from || gone >= 1) return
  const offset = 1 - easeOut(span(t, from, from + 0.5)) - gone
  layer(() => {
    clip(0, y - size * 0.95, W, size * 1.28)
    text(words, x, y + offset * size * 1.25, { size, color })
  })
}

/** Horizontal run of the slanted cut over a given height. */
export const lean = (height: number) => height * Math.tan((14 * Math.PI) / 180)

export function plate(x: number, y: number, w: number, h: number, slant = lean(h)) {
  g.beginPath()
  g.moveTo(x + slant, y)
  g.lineTo(x + w + slant, y)
  g.lineTo(x + w, y + h)
  g.lineTo(x, y + h)
  g.closePath()
}

export function fillPlate(color: string | CanvasGradient, x: number, y: number, w: number, h: number) {
  plate(x, y, w, h)
  g.fillStyle = color
  g.fill()
}

export function halftone(x: number, y: number, w: number, h: number, alpha: number) {
  layer(() => {
    g.fillStyle = dots
    g.fillRect(x, y, w, h)
  }, alpha)
}

const emblems = Object.fromEntries(Object.keys(tones).map((element) => [element, new Path2D(EMBLEMS[element])]))
export function emblem(element: Element, x: number, y: number, size: number, color: string, alpha: number, turn = 0) {
  layer(() => {
    g.translate(x, y)
    g.rotate(turn)
    g.scale(size / 48, size / 48)
    g.translate(-24, -24)
    g.fillStyle = color
    g.fill(emblems[element], 'evenodd')
  }, alpha)
}

/** Weapon or artifact icon on its rarity colour, popping in with `grown`. */
export function gearTile(name: string, x: number, y: number, size: number, five: boolean, grown: number) {
  if (grown <= 0) return
  layer(
    () => {
      g.translate(x + size / 2, y + size / 2)
      g.scale(overshoot(grown), overshoot(grown))
      g.beginPath()
      g.roundRect(-size / 2, -size / 2, size, size, 18)
      const [top, bottom] = five ? ['#a5682f', '#e0ab5c'] : ['#6b5796', '#a98bd0']
      g.fillStyle = gradient(0, -size / 2, 0, size / 2, [
        [0, top],
        [1, bottom],
      ])
      g.fill()
      g.strokeStyle = '#ffffffb0'
      g.lineWidth = 4
      g.stroke()
      g.drawImage(picture(name), -size / 2 + 6, -size / 2 + 6, size - 12, size - 12)
    },
    clamp(grown * 3),
  )
}

/** The gold diamond at the end of the playhead. */
export function diamond(x: number, y: number, r: number) {
  layer(() => {
    g.fillStyle = playhead
    g.translate(x, y)
    g.rotate(Math.PI / 4)
    g.fillRect(-r, -r, 2 * r, 2 * r)
  })
}

export function lightBackdrop(t: number, element: Element = 'cryo') {
  const [cx, cy] = fit([960, 250], [1660, 220])
  g.fillStyle = paper
  g.fillRect(0, 0, W, H)
  emblem(element, cx, cy, 760, '#3bafd6', 0.1, t * 0.12)
  layer(() => {
    g.strokeStyle = '#3bafd6'
    g.lineWidth = 3
    g.beginPath()
    g.arc(cx, cy, 470, t * 0.3, t * 0.3 + 4.6)
    g.stroke()
    g.lineWidth = 2
    for (let i = 0; i < 60; i++) {
      const angle = (i * Math.PI) / 30 - t * 0.1
      const end = i % 5 ? 442 : 456
      g.beginPath()
      g.moveTo(cx + 430 * Math.cos(angle), cy + 430 * Math.sin(angle))
      g.lineTo(cx + end * Math.cos(angle), cy + end * Math.sin(angle))
      g.stroke()
    }
  }, 0.22)
}

export function darkBackdrop() {
  g.fillStyle = gradient(0, 0, W, H, [
    [0, '#111726'],
    [1, '#1f2b47'],
  ])
  g.fillRect(0, 0, W, H)
  halftone(0, 0, W, H, 0.16)
}

/** Offset the scene by a shake of `size` pixels that dies away after `since` seconds. */
export function shake(t: number, since: number, size: number, decay: number) {
  if (since < 0) return
  const reach = size * Math.exp(-since * decay)
  g.translate(Math.sin(t * 97) * reach, Math.cos(t * 83) * reach)
}
