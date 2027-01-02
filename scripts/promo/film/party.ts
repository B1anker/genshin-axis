// 0–8 s: the party, then the same party playing two rotations.
import { copy, data, number, pick } from './copy.ts'
import {
  W,
  H,
  clamp,
  clip,
  darkBackdrop,
  diamond,
  easeInOut,
  easeOut,
  emblem,
  fillPlate,
  g,
  gearTile,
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
  playhead,
  shake,
  span,
  stay,
  team,
  text,
  textWidth,
  tones,
} from './draw.ts'

/** Cues on the beat of the 120 BPM soundtrack. */
const swap = 4
const resume = 4.65
const drop = 6

const shownSeconds = 16
const lastFrame = shownSeconds * 60
const left = 196
const right = 1046
const top = 872
const laneHeight = 190
const bottom = top + laneHeight * 4
const laneY = (member: number) => top + member * laneHeight
const frameX = (frame: number) => left + (frame / lastFrame) * (right - left)

/** Where the playhead is, as a battle frame: one sweep, back to the start, and a second sweep. */
function battleFrame(t: number) {
  if (t < swap) return span(t, 2.4, 3.25) * lastFrame
  if (t < 4.62) return (1 - easeInOut(span(t, swap, 4.4))) * lastFrame
  return span(t, resume, drop) * lastFrame
}

const named = (turns: typeof data.base.turns) => {
  const seen = [0, 0, 0, 0]
  return new Map(turns.map((turn) => [`${turn.member}-${seen[turn.member]++}`, turn]))
}
const [firstTurns, secondTurns] = [named(data.base.turns), named(data.best.turns)]

/** Each turn on the field, sliding from its place in the first rotation to its place in the second. */
function turnsAt(t: number) {
  return [...new Set([...firstTurns.keys(), ...secondTurns.keys()])].map((key) => {
    const [a, b] = [firstTurns.get(key), secondTurns.get(key)]
    const [from, to] = [a ?? b, b ?? a]
    const moved = easeInOut(span(t, swap + 0.02 + from.member * 0.06, swap + 0.52 + from.member * 0.06))
    return {
      member: from.member,
      from: mix(from.from, to.from, moved),
      to: mix(from.to, to.to, moved),
      label: (moved < 0.5 ? from : to).label,
      alpha: mix(a ? 1 : 0, b ? 1 : 0, moved),
      lift: Math.sin(moved * Math.PI) * 26,
    }
  })
}

/** Share of the damage dealt by `frame`, which turns the average DPS into a figure that grows with the hits. */
function dealt(hits: typeof data.base.hits, frame: number) {
  const shown = hits.filter((hit) => hit.frame <= lastFrame)
  const sum = (list: typeof hits) => list.reduce((total, hit) => total + hit.damage, 0)
  return sum(shown.filter((hit) => hit.frame <= frame)) / sum(shown)
}

function dpsAt(t: number, frame: number) {
  const { base, best } = data
  if (t < swap) return base.dps * dealt(base.hits, frame)
  if (t < resume) return base.dps * (1 - easeInOut(span(t, swap, 4.4)))
  return best.dps * dealt(best.hits, frame)
}

export function party(t: number) {
  const dark = t >= drop
  const color = dark ? '#fff' : ink
  const quiet = dark ? '#aab6d3' : muted
  const folded = easeInOut(span(t, 1.96, 2.5))
  const frame = battleFrame(t)
  const running = t > 2.4 && !(t >= swap && t < resume)
  const turns = turnsAt(t)

  layer(() => {
    shake(t, t - drop, 26, 9)
    if (dark) {
      darkBackdrop()
      layer(
        () => {
          const glow = g.createRadialGradient(540, 560, 0, 540, 560, 820)
          glow.addColorStop(0, '#dfba77aa')
          glow.addColorStop(1, '#dfba7700')
          g.fillStyle = glow
          g.fillRect(0, 0, W, H)
        },
        0.5 * Math.exp(-(t - drop) * 1.2) + 0.12,
      )
    } else lightBackdrop(t)

    headline(copy.team, t, -0.4, 1, 430, pick(180, 196))
    headline(copy.gear, t, 1, 2, 430, pick(180, 196))
    headline(copy.first, t, 2.06, swap, 330, pick(140, 112))
    headline(copy.second, t, swap, drop, 330, pick(140, 112), color)
    headline(copy.doubled, t, drop, stay, 330, pick(170, 150), goldLight)

    if (folded > 0) layer(() => ruler(dark, quiet), folded)
    if (t > 2.1) {
      layer(
        () => {
          for (const turn of turns) drawTurn(turn, t, frame, dark, running)
          drawHits(t, frame, dark, running)
        },
        span(t, 2.25, 2.55),
      )
      if (t > 2.4) layer(() => drawPlayhead(frameX(frame)), span(t, 2.4, 2.5))
      drawFigure(t, frame, color, quiet)
    }
    const active = running && t < drop && turns.find((turn) => frame >= turn.from && frame < turn.to)
    team.forEach((_, i) => drawMember(i, t, active && active.member === i))
    text(copy.conditions, 64, 1700, { size: 34, weight: 500, font: 'Inter', color: quiet, alpha: span(t, 2.6, 2.9) })
  })

  if (dark) {
    g.fillStyle = `rgba(255, 240, 205, ${(1 - span(t, drop, drop + 0.3)) ** 2 * 0.95})`
    g.fillRect(0, 0, W, H)
  }
}

function ruler(dark: boolean, quiet: string) {
  g.fillStyle = dark ? '#141b2b' : '#fff'
  g.fillRect(0, 800, W, bottom - 800)
  g.fillStyle = dark ? '#ffffff1c' : '#dde1ea'
  g.fillRect(0, 798, W, 3)
  g.fillRect(0, bottom, W, 3)
  g.fillStyle = dark ? '#ffffff08' : '#f6f7fa'
  for (const member of [1, 3]) g.fillRect(0, laneY(member), W, laneHeight)
  for (let second = 0; second <= shownSeconds; second++) {
    const x = frameX(second * 60)
    const major = second % 5 === 0
    g.fillStyle = dark ? '#ffffff44' : '#aab1c2'
    g.fillRect(x - 1, major ? 846 : 856, 2, major ? 26 : 16)
    if (!major) continue
    const align = second ? 'center' : 'left'
    text(second + 's', x + (second ? 0 : 4), 836, { size: 32, font: 'Inter', color: quiet, align })
    layer(() => g.fillRect(x - 1, top, 2, bottom - top), 0.5)
  }
}

function drawTurn(turn: ReturnType<typeof turnsAt>[number], t: number, frame: number, dark: boolean, running: boolean) {
  const x = frameX(turn.from)
  if (x > right) return
  const y = laneY(turn.member) + 28 - turn.lift
  const w = Math.max(20, Math.min(frameX(turn.to), right + 40) - x - lean(62))
  const [deep, main, light] = tones[team[turn.member].element]
  const moving = t >= swap && t < resume
  const played = running && turn.from < frame
  const shown = easeOut(span(t, 2.2 + turn.from / 2600, 2.6 + turn.from / 2600))
  layer(() => {
    g.translate(0, (1 - shown) * 40)
    clip(0, 0, right + 14, H)
    if (!played && !moving) g.globalAlpha *= 0.55
    fillPlate(moving ? main : dark ? deep : light, x, y, w, 62)
    if (played)
      layer(() => {
        plate(x, y, w, 62)
        g.clip()
        g.fillStyle = main
        g.fillRect(x, y, (w + 20) * clamp((frame - turn.from) / (turn.to - turn.from)), 62)
      })
    fillPlate(deep, x - lean(8), y + 56, w, 8)
    const label = turn.label.replaceAll(' ', '  ')
    const natural = textWidth(label, { size: 36, weight: 800, font: 'Inter' })
    text(label, x + w / 2 + lean(31), y + 43, {
      size: natural > w - 6 ? Math.max(23, (36 * (w - 6)) / natural) : 36,
      weight: 800,
      font: 'Inter',
      color: played || moving || dark ? '#fff' : deep,
      align: 'center',
    })
  }, turn.alpha * shown)
}

function drawHits(t: number, frame: number, dark: boolean, running: boolean) {
  const alpha = t < swap ? 1 : t < 4.3 ? 1 - span(t, swap, 4.15) : span(t, 4.5, 4.7)
  for (const hit of (t < 4.3 ? data.base : data.best).hits) {
    const x = frameX(hit.frame)
    if (x > right) continue
    const [deep, main, light] = tones[team[hit.member].element]
    const landed = running && hit.frame <= frame
    const since = (frame - hit.frame) / 60
    layer(
      () => {
        g.translate(x, laneY(hit.member) + 138)
        const pop = landed && since < 1.2 && t < drop ? 1.5 - since / 2.4 : 1
        g.scale(pop, pop)
        g.beginPath()
        g.roundRect(-8, -20, 16, 40, 8)
        if (hit.crit) {
          g.fillStyle = dark ? light : main
          g.fill()
        } else {
          g.lineWidth = 3
          g.strokeStyle = main
          g.stroke()
        }
        if (!landed || since >= 2 || hit.damage <= 9000 || t >= drop + 0.05) return
        g.globalAlpha = 1 - since / 2
        g.strokeStyle = deep
        g.lineWidth = 4
        g.beginPath()
        g.arc(0, 0, 20 + 70 * easeOut(since / 2), 0, 7)
        g.stroke()
      },
      alpha * (landed ? 1 : 0.38),
    )
  }
}

function drawPlayhead(x: number) {
  g.fillStyle = gradient(x, 0, x + 90, 0, [
    [0, '#f0b93c66'],
    [1, '#f0b93c00'],
  ])
  g.fillRect(x, top, Math.min(90, W - x), bottom - top)
  g.fillStyle = playhead
  g.fillRect(x - 3, top - 12, 6, bottom - top + 12)
  diamond(x, top - 10, 11)
}

function drawFigure(t: number, frame: number, color: string, quiet: string) {
  const { base, best } = data
  const landed = t >= drop ? Math.exp(-(t - drop) * 7) : t >= 3.25 && t < swap ? Math.exp(-(t - 3.25) * 9) / 4 : 0
  const small = { size: 46, font: 'Inter', color: quiet } as const
  layer(
    () => {
      g.translate(64, 620)
      g.scale(1 + landed * 0.22, 1 + landed * 0.22)
      text(number(dpsAt(t, frame)), 0, 0, { size: 270, color: t >= drop ? goldLight : color, spacing: -6 })
    },
    easeOut(span(t, 2.2, 2.5)),
  )
  text(copy.dps, 68, 716, { ...small, weight: 700, alpha: span(t, 2.3, 2.6) })
  if (t < drop) text(copy.before, 340, 716, { ...small, alpha: span(t, 4.15, 4.35) })
  else {
    text(number(base.dps), 652, 703, { ...small, size: 34, weight: 700 })
    fillPlate('#7c89a8', 340, 686, 300 * easeOut(span(t, drop + 0.05, drop + 0.5)), 15)
    fillPlate(goldLight, 340, 709, ((300 * best.dps) / base.dps) * easeOut(span(t, drop + 0.18, drop + 0.75)), 15)
  }
}

/** A full-width banner that folds into the portrait at the head of its lane. */
function drawMember(i: number, t: number, active: boolean) {
  const member = team[i]
  const [deep, main, light] = tones[member.element]
  const arrived = easeOut(span(t, i * 0.07 - 0.22, i * 0.07 + 0.42))
  const folded = easeInOut(span(t, 1.94 + i * 0.03, 2.44 + i * 0.03))
  const open = 1 - folded
  const x = (1 - arrived) * (i % 2 ? 1200 : -1200)
  const y = mix(548 + i * 296, laneY(i) + 1, folded)
  const w = mix(W + 80, 168, folded)
  const h = mix(280, laneHeight - 2, folded)

  layer(() => {
    plate(x - (lean(h) + 30) * open, y, w + 60 * open, h, lean(h) * open)
    g.clip()
    g.fillStyle = gradient(x, y, x + w, y + h, [
      [0, light],
      [0.38, main],
      [1, deep],
    ])
    g.fillRect(x - 100, y, w + 200, h)
    halftone(x - 100, y, w + 200, h, 0.5 * open)
    g.globalAlpha = open
    fillPlate('#ffffff33', x + 300, y, 46, h)
    fillPlate('#ffffff55', x + 372, y, 14, h)
    fillPlate('#ffffff18', x + 940, y, 70, h)
    emblem(member.element, x + 600, y + h / 2, 330, '#fff', 0.13, t * 0.3)
  })
  layer(() => {
    g.fillStyle = deep
    g.fillRect(x, y + h - 7, w, 7)
  }, open)

  layer(() => {
    // Odette's art touches the top of its frame, so only the others reach over the banner's edge.
    const over = i ? 44 * open : 0
    clip(x - 10, y - over, mix(W, 168, folded), h + over)
    g.shadowColor = '#0008'
    g.shadowBlur = 18 * open
    g.shadowOffsetX = 10 * open
    const size = mix(410, 166, folded)
    const center = mix(x + 200 + Math.sin(t * 1.3 + i) * 4, 84, folded)
    g.drawImage(picture(member.portrait), center - size / 2, mix(y - 40, y + 10, folded), size, size)
  })

  layer(
    () => {
      layer(() => {
        g.shadowColor = '#0a2a3a88'
        g.shadowBlur = 14
        text(copy.names[i], x + 402, y + 176, { size: pick(96, 106), color: '#fff', spacing: pick(2, -1) })
      })
      gearTile(member.weapon, 768, y + 78, 120, false, span(t, 1 + i * 0.06, 1.3 + i * 0.06))
      gearTile(member.set, 904, y + 78, 120, true, span(t, 1.1 + i * 0.06, 1.4 + i * 0.06))
    },
    1 - span(folded, 0, 0.35),
  )

  if (!active) return
  g.strokeStyle = playhead
  g.lineWidth = 7
  g.strokeRect(3.5, laneY(i) + 4, 162, laneHeight - 8)
}
