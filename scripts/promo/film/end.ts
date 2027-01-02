// 22–26 s: logo, address and the party.
import { copy, pick } from './copy.ts'
import {
  H,
  clip,
  easeInOut,
  easeOut,
  emblem,
  fillPlate,
  fit,
  g,
  gold,
  gradient,
  halftone,
  headline,
  ink,
  inkLight,
  layer,
  lean,
  lightBackdrop,
  muted,
  picture,
  plate,
  playhead,
  span,
  stay,
  team,
  text,
  tones,
} from './draw.ts'

export function end(t: number) {
  lightBackdrop(t)

  const drawn = easeInOut(span(t, 21.95, 22.55), 3)
  const [logoTop, logoWidth] = fit([190, 640], [84, 440])
  const logoHeight = (logoWidth * 632) / 1178
  const edge = 64 + (logoWidth + 20) * drawn
  layer(() => {
    clip(0, logoTop - 40, edge, logoHeight + 80)
    g.drawImage(picture('logo-light'), 48, logoTop, logoWidth, logoHeight)
  })
  if (drawn > 0 && drawn < 1) {
    g.fillStyle = playhead
    g.fillRect(edge, logoTop - 20, 8, logoHeight + 40)
  }

  headline(copy.closing[0], t, 22.3, stay, fit(720, 470), fit(pick(118, 132), 112))
  headline(copy.closing[1], t, 22.42, stay, fit(pick(862, 852), pick(602, 588)), fit(pick(118, 132), 112))

  // The rest is placed for the vertical film and moves up as one block in the other.
  const lift = fit(0, -260)
  layer(() => {
    g.translate(0, lift)
    clip(0, 900, easeOut(span(t, 22.75, 23.3)) * 1064, 220)
    const fill = gradient(56, 0, 950, 0, [
      [0, ink],
      [1, inkLight],
    ])
    fillPlate(fill, 56, 934, 900, 118)
    layer(() => {
      plate(56, 934, 900, 118)
      g.clip()
      halftone(520, 934, 460, 118, 0.45)
      fillPlate('#ffffff40', -200 + 1300 * span(t, 23.9, 24.5), 934, 110, 118)
    })
    fillPlate(gold, 56 - lean(9), 1052, 900, 9)
    text('github.com/B1anker/genshin-axis', 104, 1009, { size: 49, weight: 700, font: 'Inter', color: '#fff' })
  })
  layer(
    () => {
      g.translate(0, lift)
      text(copy.local, 64, 1130, { size: 46, font: 'Inter' })
      text('English  ·  中文  ·  한국어  ·  日本語', 64, 1200, { size: 40, font: 'Inter', color: muted })
      text(copy.unofficial, 64, 1266, { size: 31, weight: 500, font: 'Inter', color: muted })
    },
    span(t, 23.05, 23.35),
  )
  team.forEach((_, i) => slat(i, t))
}

function slat(i: number, t: number) {
  const member = team[i]
  const [deep, main, light] = tones[member.element]
  const below = (1 - easeOut(span(t, 21.85 + i * 0.07, 22.5 + i * 0.07))) * 640
  const [x, y, w, h] = fit([i * 270, 1340 + below, 270, 620], [1050 + i * 222, 330 + below * 2, 222, H])
  const slant = fit(lean(h) * 0.35, -60)
  layer(() => {
    g.beginPath()
    g.moveTo(x + (i || fit(false, true) ? slant : -80), y - i * 10)
    g.lineTo(x + w + slant - 10 + fit(0, i === 3 ? 120 : 0), y - (i + 1) * 10)
    g.lineTo(x + w - 10 + (i === 3 ? 90 : 0), H + 10)
    g.lineTo(x - (i ? 0 : fit(80, 0)), H + 10)
    g.closePath()
    g.clip()
    g.fillStyle = gradient(x, y, x + w, y + h, [
      [0, light],
      [0.4, main],
      [1, deep],
    ])
    g.fillRect(x - 90, y - 60, w + 300, h + 80)
    halftone(x - 90, y - 60, w + 300, h + 80, 0.5)
    emblem(member.element, x + 160, y + 360, 420, '#fff', 0.14, t * 0.25)
    g.shadowColor = '#0007'
    g.shadowBlur = 20
    g.shadowOffsetX = 10
    const sway = Math.sin(t * 1.6 + i * 0.9) * 5
    g.drawImage(
      picture(member.portrait),
      x + w / 2 - fit(306, 400),
      H - fit(632, 800) + below + sway,
      fit(640, 800),
      fit(640, 800),
    )
  })
}
