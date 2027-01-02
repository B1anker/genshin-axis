// 8–16 s: footage of the real calculator, recorded by capture.ts at 430 CSS px wide.
import { copy, footage, pick } from './copy.ts'
import {
  W,
  H,
  clip,
  easeInOut,
  easeOut,
  fillPlate,
  g,
  gold,
  goldLight,
  gradient,
  halftone,
  headline,
  layer,
  lightBackdrop,
  mix,
  muted,
  picture,
  shake,
  span,
  stay,
  text,
} from './draw.ts'

const scale = W / 430
/** Draw the part of a frame between two CSS offsets across the full width. */
function strip(shot: HTMLImageElement, from: number, height: number, y: number) {
  const ratio = shot.width / 430
  g.drawImage(shot, 0, from * ratio, shot.width, height * ratio, 0, y, W, height * scale)
}

/** The search is recorded at twice its speed. Its opening curtain falls behind the wipe. */
export const searchFrame = (t: number) => (t - 7.6) * 60
/** The biggest hit lands on the beat at 14 s. */
export const timelineFrame = (t: number) => footage.hit + (t - 14) * 60

export function searching(t: number, shot: HTMLImageElement) {
  const backdrop = '#151d32'
  g.fillStyle = backdrop
  g.fillRect(0, 0, W, H)
  halftone(0, 0, W, 540, 0.1)

  layer(() => {
    const zoom = 1 + 0.05 * span(t, 8, 12)
    const half = (411 * scale) / 2
    g.translate(540, 1125 + (1 - easeOut(span(t, 7.9, 8.5))) * 120)
    g.scale(zoom, zoom)
    g.translate(-540, 0)
    strip(shot, 3, 411, -half)
    for (const side of [-1, 1]) {
      const edge = side * (half + 2)
      g.fillStyle = gradient(0, edge, 0, edge - side * 90, [
        [0, backdrop],
        [1, backdrop + '00'],
      ])
      g.fillRect(0, side < 0 ? edge : edge - 90, W, 90)
    }
  })

  const drawn = easeOut(span(t, 8, 8.5))
  const edge = 64 + 346.5 * drawn
  layer(() => {
    clip(0, 150, edge + 10, 220)
    g.drawImage(picture('logo-dark'), 64, 176, 330, (330 * 632) / 1178)
  })
  if (drawn < 1) {
    g.fillStyle = '#ffb647'
    g.fillRect(edge + 6, 160, 7, 210)
  }
  headline(copy.finds, t, 8.25, stay, pick(474, 468), pick(118, 130), '#fff')
  layer(
    () => {
      const tried = footage.tried[Math.max(0, Math.min(footage.tried.length - 1, Math.floor(searchFrame(t))))]
      const width = text(String(tried), 64, 556, { size: 72, color: goldLight })
      text(copy.tested, 82 + width, 554, { size: 44, font: 'Inter', color: '#c3cde4' })
    },
    span(t, 8.5, 8.7),
  )
}

export function timeline(t: number, shot: HTMLImageElement) {
  // The Chinese legend fits on one line, so its card is shorter.
  const y = pick(540, 500)
  const height = pick(1010, 1108)
  lightBackdrop(t, 'anemo')
  layer(() => {
    clip(0, y, W, height)
    const [x0, y0] = [234 * scale, y + 100 * scale]
    const zoom =
      mix(1, 1.34, easeInOut(span(t, 13.72, 14)) * (1 - easeInOut(span(t, 15, 15.5)))) + 0.01 * span(t, 12, 16)
    g.translate(x0, y0 + (1 - easeOut(span(t, 11.9, 12.5))) * 200)
    shake(t, t - 14, 14, 10)
    g.scale(zoom, zoom)
    g.translate(-x0, -y0)
    strip(shot, 102, pick(402, 441), y)
  })
  g.fillStyle = '#d5dae5'
  g.fillRect(0, y - 3, W, 3)
  g.fillStyle = gold
  g.fillRect(0, y + height, W, 5)

  headline(copy.everyHit, t, 12.1, stay, 400, pick(124, 126))
  fillPlate('#26324f', 66, 222, 42, 46)
  fillPlate(gold, 122, 222, 18, 46)
  text(copy.hitKinds, 164, 262, { size: 44, font: 'Inter', color: muted, alpha: span(t, 12.4, 12.6) })
}
