// The long cut's extra scenes. Each takes the time since its own start, and its footage from tour.ts one folder up.
import { copy, data, footage, number, pick } from './copy.ts'
import {
  H,
  W,
  clamp,
  clip,
  darkBackdrop,
  easeInOut,
  easeOut,
  emblem,
  fillPlate,
  fit,
  g,
  gold,
  goldLight,
  gradient,
  halftone,
  headline,
  ink,
  layer,
  lean,
  lightBackdrop,
  mix,
  muted,
  picture,
  plate,
  shake,
  shape,
  span,
  stay,
  text,
  textWidth,
  tones,
} from './draw.ts'

type Shot = HTMLImageElement | undefined
type Tone = keyof typeof tones

const pale = '#c3cde4'
const wash = (tone: Tone, x: number, y: number, w: number, h: number) => {
  const [deep, main, light] = tones[tone]
  return gradient(x, y, x + w, y + h, [
    [0, light],
    [0.4, main],
    [1, deep],
  ])
}

/** Top of the footage under a headline of one or two lines. */
const footageTop = (tall: number) => fit(tall, 270)

/** Two headline lines that share their timing: stacked when tall, side by side when wide. */
function title(lines: string[], t: number, from: number, to: number, size: number, colors: string[]) {
  if (shape === 'wide') {
    const beside = 64 + textWidth(lines[0], { size: 104 }) + 28
    lines.forEach((line, i) => headline(line, t, from + i * 0.1, to, 140, 104, colors[i], i ? beside : 64))
  } else lines.forEach((line, i) => headline(line, t, from + i * 0.1, to, 250 + i * size * 1.12, size, colors[i]))
}

/** The small line under a headline, behind the app's own section mark. */
function note(words: string, tallY: number, color: string, alpha: number) {
  const y = fit(tallY, 222)
  layer(() => {
    fillPlate(color === muted ? '#26324f' : '#ffffffcc', 66, y - 38, 38, 42)
    fillPlate(gold, 116, y - 38, 16, 42)
    text(words, 154, y, { size: 42, font: 'Inter', color })
  }, alpha)
}

/** A clip across the full width, rising into place. */
function card(shot: Shot, y: number, entered: number, paint?: () => void) {
  if (!shot) return
  const height = Math.min(H - y, (shot.height / shot.width) * W)
  layer(() => {
    g.translate(0, (1 - easeOut(entered)) * 260)
    clip(0, y, W, height)
    g.drawImage(shot, 0, y, W, (shot.height / shot.width) * W)
    paint?.()
  })
  layer(() => {
    g.fillStyle = gold
    g.fillRect(0, y - 5, W * easeOut(entered), 5)
  })
}

// 10 s: the hardest hit, taken apart and multiplied back together.
const { hardest } = data
const factorAt = [2.5, 3.5, 4.5, 5.5, 7]
const totals = Object.values(hardest.factors).reduce<number[]>(
  (list, factor) => [...list, (list.at(-1) ?? 1) * factor],
  [],
)

export function hardestHit(t: number) {
  const landed = factorAt.filter((at) => t >= at).length
  const last = factorAt.length - 1
  darkBackdrop()
  layer(() => {
    if (t < 2) shake(t, t - 0.25, 24, 9)
    else shake(t, t - factorAt[last], 28, 8)

    // The portrait opens at full size, then folds into the corner to make room for the factors.
    // A wide frame has room for both from the start.
    const folded = fit(easeInOut(span(t, 1.95, 2.45)), 1)
    const x = mix(-400, fit(490, 1030), folded)
    const h = mix(1010, fit(452, H + 20), folded)
    layer(() => {
      plate(x, 0, 1700, h, fit(lean(h), 130))
      g.clip()
      g.fillStyle = wash('cryo', x, 0, mix(1500, 640, folded), h)
      g.fillRect(x, 0, 1900, h)
      halftone(0, 0, W, h, 0.5)
      emblem('cryo', mix(540, fit(860, 1500), folded), h / 2, mix(1100, fit(560, 1000), folded), '#fff', 0.15, t * 0.2)
      g.shadowColor = '#0008'
      g.shadowBlur = 24
      const size = mix(1120, fit(600, 1120), folded)
      const left = mix(-20, fit(560, 940), folded) + (1 - easeOut(span(t, -0.1, 0.5))) * 500
      g.drawImage(picture('Odette'), left, mix(-70, fit(-60, -12), folded) + Math.sin(t) * 4, size, size)
    })
    if (shape === 'tall') fillPlate(gold, x - lean(8), h, 1700, 8)

    headline(copy.hardest[0], t, 0, 2, fit(1190, 150), fit(pick(150, 160), 120), '#fff')
    headline(copy.hardest[1], t, 2.1, stay, fit(300, 150), fit(pick(88, 84), 120), '#fff')

    // The total counts down to nothing, then grows with every factor.
    const grown = (i: number) => easeInOut(span(t, factorAt[i], factorAt[i] + 0.3), 3)
    const total =
      t < 2.05
        ? hardest.damage * easeOut(span(t, 0, 0.3))
        : landed
          ? mix(totals[landed - 2] ?? 0, totals[landed - 1], grown(landed - 1))
          : hardest.damage * (1 - easeInOut(span(t, 2.05, 2.4)))
    const hit = landed ? factorAt[landed - 1] : 0.25
    const punch = t >= hit ? Math.exp(-(t - hit) * 8) * (landed === factorAt.length || !landed ? 0.2 : 0.06) : 0
    layer(() => {
      g.translate(64, mix(1470, fit(690, 372), folded))
      g.scale(1 + punch, 1 + punch)
      const color = landed === factorAt.length || t < 2.05 ? goldLight : '#fff'
      text(number(total), 0, 0, { size: fit(262, 230), color, spacing: -6 })
    })
    text(copy.hardestName, 68, mix(1560, fit(772, 446), folded), {
      size: 44,
      font: 'Inter',
      color: pale,
      alpha: span(t, 0.4, 0.6),
    })

    const bar = mix(1620, fit(806, 472), folded)
    g.fillStyle = '#ffffff1c'
    g.fillRect(64, bar, 952, 10)
    fillPlate(goldLight, 64, bar, Math.max(0, (952 * total) / hardest.damage), 10)

    Object.values(hardest.factors).forEach((factor, i) => {
      const shown = easeOut(span(t, factorAt[i], factorAt[i] + 0.4))
      if (!shown) return
      const y = fit(862 + i * 156, 502 + i * 100)
      const high = fit(132, 88)
      const fresh = Math.exp(-(t - factorAt[i]) * 3)
      const crit = i === last
      layer(
        () => {
          g.translate((1 - shown) * -260, 0)
          fillPlate(
            crit ? '#6b4a1e' : `rgba(${mix(40, 90, fresh)}, ${mix(54, 110, fresh)}, ${mix(90, 160, fresh)}, 1)`,
            50,
            y,
            940,
            high,
          )
          fillPlate(crit ? goldLight : tones.cryo[1], 50, y, 14, high)
          const [name, detail] = copy.factors[i]
          text(name, 116, y + high * 0.47, { size: fit(50, 38), weight: 700, font: 'Inter', color: '#fff' })
          text(detail, 104, y + high * 0.84, { size: fit(33, 26), weight: 500, font: 'Inter', color: pale })
          const figure = i ? `×${factor.toFixed(2)}` : number(factor)
          text(figure, 980, y + high * 0.7, { size: fit(92, 70), align: 'right', color: crit ? goldLight : '#fff' })
        },
        clamp(shown * 2),
      )
    })
    text(copy.openHits, 64, fit(1712, 1046), {
      size: fit(42, 32),
      font: 'Inter',
      color: pale,
      alpha: span(t, 7.8, 8.1),
    })
  })
  const flash = t >= factorAt[last] ? (1 - span(t, factorAt[last], factorAt[last] + 0.25)) ** 2 * 0.8 : 0
  g.fillStyle = `rgba(255, 240, 205, ${flash})`
  g.fillRect(0, 0, W, H)
}

// 8 s: energy and bursts.
export const energyFrame = (t: number) => (t + 0.2) * 60
export function energy(t: number, shot: Shot) {
  lightBackdrop(t, 'anemo')
  title(copy.energy, t, 0.1, stay, pick(124, 126), [ink, tones.cryo[0]])
  note(copy.energyNote, 490, muted, span(t, 0.5, 0.7))
  const y = footageTop(560)
  const near = easeInOut(span(t, 2.4, 3.3))
  if (shape === 'tall' || !near || !shot) return card(shot, y, span(t, -0.1, 0.5))
  // The whole chart fits on a desktop page, so the camera moves in and follows it instead of the page scrolling.
  const zoom = 1 + 0.5 * near
  const height = (shot.height / shot.width) * W
  const view = (pan: number) => {
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.translate(-pan * (zoom - 1) * W, y - 0.12 * near * height * zoom)
    g.scale(zoom, zoom)
    g.drawImage(shot, 0, 0, W, height)
  }
  layer(() => {
    clip(0, y, W, H - y)
    view(easeInOut(span(t, 3.5, 7.5)))
    // The names stay in place, as they do when the page scrolls on a phone.
    g.setTransform(1, 0, 0, 1, 0, 0)
    clip(0, y, 0.155 * W * zoom, H - y)
    view(0)
  })
  g.fillStyle = gold
  g.fillRect(0, y - 5, W, 5)
}

// 10 s: a 5-star for a 4-star, and what it does to the team.
const verdictAt = 4
export const swapFrame = (t: number) => (t - verdictAt) * 60
export function swap(t: number, shot: Shot) {
  if (t >= verdictAt) {
    lightBackdrop(t)
    layer(() => {
      shake(t, t - verdictAt, 20, 9)
      headline(copy.worse, t, verdictAt, stay, fit(290, 140), fit(pick(138, 122), 108), '#b3402f')
      note(copy.worseNote, 400, muted, span(t, 4.3, 4.5))
      card(shot, footageTop(480), span(t, verdictAt - 0.1, verdictAt + 0.4))
    })
    return
  }
  darkBackdrop()
  headline(copy.swap, t, 0.1, stay, fit(320, 140), fit(pick(160, 138), 108), '#fff')
  note(copy.swapNote, 430, pale, span(t, 0.5, 0.7))
  layer(() => {
    shake(t, t - 2, 22, 9)
    rival(
      'Layla',
      copy.swapNames[0],
      4,
      fit([0, 560], [0, 300]),
      easeOut(span(t, 0.2, 0.7)),
      -1,
      1 - 0.6 * span(t, 2, 2.2),
    )
    layer(
      () => {
        const [x, y] = fit([70, 1160], [1050, 360])
        plate(x, y, fit(880, 720), 440, lean(440) * 0.5)
        g.setLineDash([26, 20])
        g.lineDashOffset = -t * 60
        g.lineWidth = 5
        g.strokeStyle = '#ffffff66'
        g.stroke()
        text('?', x + fit(495, 415), y + 306, { size: 260, color: '#ffffff88', align: 'center' })
      },
      span(t, 0.7, 0.95) * (1 - span(t, 1.9, 2)),
    )
    rival('Citlali', copy.swapNames[1], 5, fit([0, 1130], [960, 300]), easeOut(span(t, 1.85, 2.15)), 1, 1)
  })
}

function rival(
  art: string,
  name: string,
  stars: number,
  [x, y]: [number, number],
  arrived: number,
  side: number,
  alpha: number,
) {
  if (!arrived) return
  const [w, h] = fit([W, 500], [W / 2, 640])
  const size = fit(640, 720)
  layer(() => {
    g.translate(x + (1 - arrived) * side * 1200, 0)
    const outline = () => plate(-60, y, w + fit(60, 20), h, fit(lean(h) * 0.5, 80))
    outline()
    g.clip()
    g.fillStyle = wash('cryo', 0, y, w, h)
    g.fillRect(-60, y, w + 260, h)
    halftone(-60, y, w + 260, h, 0.5)
    fillPlate('#ffffff2a', fit(420, 400), y, 60, h)
    emblem('cryo', fit(660, 620), y + h / 2, 560, '#fff', 0.13, side * 0.3)
    g.shadowColor = '#0008'
    g.shadowBlur = 24
    g.drawImage(picture(art), fit(-40, -90), y - 60, size, size)
    g.shadowBlur = 14
    text(name, 560, y + h / 2, { size: fit(pick(112, 132), pick(92, 112)), color: '#fff' })
    for (let i = 0; i < stars; i++) star(594 + i * fit(76, 66), y + h / 2 + 82, fit(34, 30))
    g.fillStyle = `rgba(17, 23, 38, ${1 - alpha})`
    g.fillRect(-60, y - 2, w + 260, h + 4)
  })
}

function star(x: number, y: number, r: number) {
  g.beginPath()
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5 - Math.PI / 2
    const reach = i % 2 ? r * 0.45 : r
    g.lineTo(x + reach * Math.cos(angle), y + reach * Math.sin(angle))
  }
  g.closePath()
  g.fillStyle = goldLight
  g.fill()
}

// 10 s: which upgrade helps most. The winner is crowned on the beat.
export const crownAt = 6
export const upgradesFrame = (t: number) => footage.upgrades.cue + (t - crownAt) * 60
export function upgrades(t: number, shot: Shot) {
  lightBackdrop(t)
  layer(() => {
    shake(t, t - crownAt, 16, 9)
    const size = pick(146, 126)
    title(copy.upgrades, t, 0.1, crownAt, size, [ink, ink])
    title(copy.weapon, t, crownAt, stay, pick(128, 126), [ink, tones.geo[0]])
    note(copy.upgradesNote, 500, muted, span(t, 0.5, 0.7) * (1 - span(t, crownAt - 0.15, crownAt)))
    note(copy.weaponNote, 500, muted, span(t, crownAt + 0.2, crownAt + 0.4))
    const y = footageTop(570)
    card(shot, y, span(t, -0.1, 0.5), () => {
      // The crown marks the biggest gain. This marks the headline's: the most for each 5-star.
      const shown = easeOut(span(t, crownAt + 2.5, crownAt + 2.75))
      if (!shown) return
      const { best } = footage.upgrades
      const height = (shot.height / shot.width) * W
      const grow = (1 - shown) * 40
      const high = fit(84, 60)
      g.globalAlpha = shown
      g.beginPath()
      g.roundRect(
        best.x * W - grow,
        y + (best.y + best.h / 2) * height - high / 2 - grow,
        best.w * W + 2 * grow - 4,
        high + 2 * grow,
        14,
      )
      g.fillStyle = '#f0b93c2e'
      g.fill()
      g.strokeStyle = gold
      g.lineWidth = 7
      g.stroke()
    })
  })
}

// 8 s: four ways to set up your own team, two seconds each.
const setup: { clip: string; tone: Tone; skip: number }[] = [
  { clip: 'picker', tone: 'pyro', skip: 15 },
  { clip: 'constellations', tone: 'cryo', skip: 15 },
  { clip: 'weapons', tone: 'geo', skip: 0 },
  { clip: 'importing', tone: 'anemo', skip: 0 },
]
const setupStep = (t: number) => clamp(Math.floor(t / 2), 0, 3)
export const yoursClip = (t: number) => setup[setupStep(t)].clip
export const yoursFrame = (t: number) => setup[setupStep(t)].skip + (t - 2 * setupStep(t)) * 60

export function yours(t: number, shot: Shot) {
  const step = setupStep(t)
  const since = t - step * 2
  const { tone } = setup[step]
  g.fillStyle = wash(tone, 0, 0, W, H)
  g.fillRect(0, 0, W, H)
  halftone(0, 0, W, H, 0.45)
  fillPlate('#ffffff22', fit(760, 560) - since * 60, 0, 130, fit(620, H))
  fillPlate('#ffffff33', fit(930, 730) - since * 60, 0, 34, fit(620, H))
  const shown = easeOut(span(since, step ? 0 : 0.2, 0.35))
  layer(() => {
    g.shadowColor = '#0005'
    g.shadowBlur = 24
    headline(copy.yours, t, 0.05, stay, fit(290, 250), fit(pick(146, 136), pick(96, 92)), '#fff')
    const words = copy.steps[step]
    const style = { weight: 700, font: 'Inter', color: '#fff', alpha: shown } as const
    if (shape === 'tall') text(words, 64 + (1 - shown) * 120, 400, { ...style, size: pick(60, 54) })
    // The desktop film lists the steps beside the dialog.
    else
      copy.steps.forEach((words, i) => {
        const now = i === step
        const y = 420 + i * 130
        if (now) fillPlate('#ffffff38', 30, y - 62, 640 * shown, 96)
        text(words, 72 + (now ? shown * 24 : 0), y, {
          ...style,
          size: pick(40, 33),
          alpha: now ? 1 : i < step ? 0.75 : 0.45,
        })
      })
  })
  if (shape === 'tall') {
    for (let i = 0; i < 4; i++) fillPlate(i <= step ? '#fff' : '#ffffff55', 70 + i * 110, 440, 92, 14)
    card(shot, 510, span(since, step ? -0.02 : -0.1, 0.35))
  } else if (shot) {
    const scale = Math.min(1120 / shot.width, 960 / shot.height)
    const [w, h] = [shot.width * scale, shot.height * scale]
    layer(() => {
      g.translate(1290 - w / 2, (H - h) / 2 + (1 - shown) * 220)
      g.beginPath()
      g.roundRect(0, 0, w, h, 20)
      g.shadowColor = '#0009'
      g.shadowBlur = 60
      g.shadowOffsetY = 20
      g.fill()
      g.clip()
      g.drawImage(shot, 0, 0, w, h)
    })
  }
}
