// 16–22 s: every hit of an archived recording, mirrored by the same hit in the simulation.
import { copy, data, pick } from './copy.ts'
import {
  W,
  clamp,
  clip,
  darkBackdrop,
  diamond,
  easeOut,
  fit,
  g,
  goldLight,
  gradient,
  headline,
  layer,
  mix,
  playhead,
  span,
  stay,
  text,
  textWidth,
} from './draw.ts'

const { rows, duration } = data.audit
const peak = Math.max(...rows.map((row) => row.recorded ?? 0))
const reach = (damage: number) => fit(478, 290) * Math.sqrt(damage / peak)
/** Time runs down the vertical film and across the 16:9 one. */
const [first, last] = fit([640, 1390], [330, 1850])
const at = (seconds: number) => mix(first, last, seconds / duration)
const middle = fit(540, 548)
/** A bar at a moment of the fight, `from` and `length` measured away from the middle line. */
function bar(along: number, thick: number, from: number, length: number) {
  if (fit(true, false)) g.fillRect(middle + from, along, length, thick)
  else g.fillRect(along, middle + from, thick, length)
}

export function proof(t: number) {
  darkBackdrop()
  headline(copy.checked[0], t, 16.1, stay, fit(330, 130), fit(pick(116, 130), 100), '#fff')
  const size = fit(pick(116, 130), 100)
  const beside = 64 + textWidth(copy.checked[0], { size }) + 28
  headline(copy.checked[1], t, 16.2, stay, fit(pick(470, 456), 130), size, goldLight, fit(64, beside))

  const swept = span(t, 16.6, 19.7)
  const now = swept * duration
  layer(
    () => {
      const label = { size: 46, weight: 700, font: 'Inter' } as const
      const align = fit('right', 'left') as CanvasTextAlign
      text(copy.recorded, fit(516, 64), fit(596, middle - 24), { ...label, color: '#9be3f4', align })
      text(copy.simulated, fit(564, 64), fit(596, middle + 62), { ...label, color: goldLight })
      g.fillStyle = '#ffffff30'
      if (fit(true, false)) g.fillRect(middle - 1, first, 2, last - first)
      else g.fillRect(first, middle - 1, last - first, 2)
      for (let second = 0; second < duration; second += 20) bar(at(second), 2, -12, 24)
    },
    span(t, 16.35, 16.6),
  )
  if (!swept) return

  let matched = 0
  for (const row of rows) {
    if (row.t > now) continue
    if (row.matched) matched++
    const age = ((now - row.t) / duration) * 3.1
    const grown = easeOut(clamp(age / 0.28))
    const flash = Math.exp(-age * 5)
    const along = at(row.t) - 1.6
    if (row.recorded) {
      const length = reach(row.recorded) * grown
      g.fillStyle = `rgba(${mix(95, 230, flash)}, ${mix(200, 250, flash)}, ${mix(232, 255, flash)}, 0.9)`
      bar(along, fit(3.2, 4), -4 - length, length)
    }
    if (row.simulated) {
      g.fillStyle = `rgba(255, ${mix(205, 245, flash)}, ${mix(125, 220, flash)}, 0.92)`
      bar(along, fit(3.2, 4), 4, reach(row.simulated) * grown)
    }
  }

  if (swept < 1) {
    const along = at(now)
    const fade: [number, string][] = [
      [0, '#f0b93c00'],
      [1, '#f0b93c44'],
    ]
    const [from, length] = fit([-middle, W], [-300, 600])
    g.fillStyle = fit(gradient(0, along - 90, 0, along, fade), gradient(along - 90, 0, along, 0, fade))
    bar(along - 90, 90, from, length)
    g.fillStyle = playhead
    bar(along - 2.5, 5, from, length)
    diamond(...fit([middle, along], [along, middle]), 12)
  }

  layer(
    () => {
      const punch = t >= 20 ? 1 + 0.08 * Math.exp(-(t - 20) * 6) : 1
      g.translate(64, fit(1524, 1010))
      g.scale(punch, punch)
      const width = text(String(matched), 0, 0, { size: 150, color: goldLight, spacing: -3 })
      text(copy.matched, width + 24, -4, { size: 58, weight: 700, font: 'Inter', color: '#fff' })
    },
    span(t, 16.6, 16.8),
  )
  layer(() => {
    const [x, y] = fit([64, 1604], [940, 962])
    clip(0, y - 54, W, 90)
    const rise = (1 - easeOut(span(t, 20, 20.5))) * 80
    text(copy.totals, x, y + rise, { size: 42, font: 'Inter', color: '#c3cde4' })
  })
  const small = { size: 30, weight: 500, font: 'Inter', color: '#8e9bbb' } as const
  text(copy.source, ...fit([64, 1660], [940, 1016]), { ...small, alpha: span(t, 20.3, 20.6) })
}
