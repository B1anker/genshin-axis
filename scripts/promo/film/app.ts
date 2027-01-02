// 8–16 s: footage of the real calculator, recorded by capture.ts at 430 CSS px wide.
import { copy, footage, pick } from './copy.ts'
import {
  W,
  H,
  clip,
  easeInOut,
  easeOut,
  fillPlate,
  fit,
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

/** Width of the recorded page in CSS pixels. */
const page = fit(430, 1200)
const scale = W / page
/** Draw the part of a frame between two CSS offsets across the full width. */
export function strip(shot: HTMLImageElement, from: number, height: number, y: number) {
  const ratio = shot.width / page
  g.drawImage(shot, 0, from * ratio, shot.width, height * ratio, 0, y, W, height * scale)
}

/** The search is recorded at twice its speed. Its opening curtain falls behind the wipe. */
export const searchFrame = (t: number) => (t - 7.6) * 60
/** The biggest hit lands on the beat at 14 s. */
export const timelineFrame = (t: number) => footage.timeline.cue + (t - 14) * 60

export function searching(t: number, shot: HTMLImageElement) {
  const backdrop = '#151d32'
  g.fillStyle = backdrop
  g.fillRect(0, 0, W, H)
  halftone(0, 0, W, fit(540, 300), 0.1)

  layer(() => {
    const zoom = 1 + 0.05 * span(t, 8, 12)
    const half = (fit(411, 469) * scale) / 2
    g.translate(W / 2, fit(1125, 700) + (1 - easeOut(span(t, 7.9, 8.5))) * 120)
    g.scale(zoom, zoom)
    g.translate(-W / 2, 0)
    strip(shot, ...fit([3, 411], [0, 469]), -half)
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
  const [logoTop, logoWidth] = fit([176, 330], [72, 300])
  const edge = 64 + logoWidth * 1.05 * drawn
  layer(() => {
    clip(0, logoTop - 26, edge + 10, 220)
    g.drawImage(picture('logo-dark'), 64, logoTop, logoWidth, (logoWidth * 632) / 1178)
  })
  if (drawn < 1) {
    g.fillStyle = '#ffb647'
    g.fillRect(edge + 6, logoTop - 16, 7, 210)
  }
  headline(copy.finds, t, 8.25, stay, fit(pick(474, 468), 160), fit(pick(118, 130), 120), '#fff', fit(64, 420))
  layer(
    () => {
      const [x, y] = fit([64, 556], [420, 246])
      const tried = footage.tried[Math.max(0, Math.min(footage.tried.length - 1, Math.floor(searchFrame(t))))]
      const width = text(String(tried), x, y, { size: 72, color: goldLight })
      text(copy.tested, x + 18 + width, y - 2, { size: 44, font: 'Inter', color: '#c3cde4' })
    },
    span(t, 8.5, 8.7),
  )
}

export function timeline(t: number, shot: HTMLImageElement) {
  // The Chinese legend fits on one line, so its card is shorter.
  const y = fit(pick(540, 500), 270)
  const height = fit(pick(1010, 1108), H - 270)
  lightBackdrop(t, 'anemo')
  layer(() => {
    clip(0, y, W, height)
    const [x0, y0] = [fit(234, 566) * scale, y + fit(100, 113) * scale]
    const zoom =
      mix(1, 1.34, easeInOut(span(t, 13.72, 14)) * (1 - easeInOut(span(t, 15, 15.5)))) + 0.01 * span(t, 12, 16)
    g.translate(x0, y0 + (1 - easeOut(span(t, 11.9, 12.5))) * 200)
    shake(t, t - 14, 14, 10)
    g.scale(zoom, zoom)
    g.translate(-x0, -y0)
    strip(shot, ...fit([102, pick(402, 441)], [0, 506]), y)
  })
  g.fillStyle = '#d5dae5'
  g.fillRect(0, y - 3, W, 3)
  g.fillStyle = gold
  g.fillRect(0, y + height, W, 5)

  headline(copy.everyHit, t, 12.1, stay, fit(400, 140), fit(pick(124, 126), 108))
  const noteY = fit(222, 180)
  fillPlate('#26324f', 66, noteY, 42, 46)
  fillPlate(gold, 122, noteY, 18, 46)
  text(copy.hitKinds, 164, noteY + 40, { size: 44, font: 'Inter', color: muted, alpha: span(t, 12.4, 12.6) })
}
