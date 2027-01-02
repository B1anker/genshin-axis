// 16–22 s: every hit of an archived recording, mirrored by the same hit in the simulation.
import { copy, data, pick } from './copy.ts'
import {
  W,
  clamp,
  clip,
  darkBackdrop,
  diamond,
  easeOut,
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
} from './draw.ts'

const { rows, duration } = data.audit
const peak = Math.max(...rows.map((row) => row.recorded ?? 0))
const reach = (damage: number) => 478 * Math.sqrt(damage / peak)
const [top, bottom] = [640, 1390]
const rowY = (seconds: number) => mix(top, bottom, seconds / duration)

export function proof(t: number) {
  darkBackdrop()
  headline(copy.checked[0], t, 16.1, stay, 330, pick(116, 130), '#fff')
  headline(copy.checked[1], t, 16.2, stay, pick(470, 456), pick(116, 130), goldLight)

  const swept = span(t, 16.6, 19.7)
  const now = swept * duration
  layer(
    () => {
      const label = { size: 46, weight: 700, font: 'Inter' } as const
      text(copy.recorded, 516, 596, { ...label, color: '#9be3f4', align: 'right' })
      text(copy.simulated, 564, 596, { ...label, color: goldLight })
      g.fillStyle = '#ffffff30'
      g.fillRect(539, top, 2, bottom - top)
      for (let second = 0; second < duration; second += 20) g.fillRect(528, rowY(second), 24, 2)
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
    const y = rowY(row.t) - 1.6
    if (row.recorded) {
      const length = reach(row.recorded) * grown
      g.fillStyle = `rgba(${mix(95, 230, flash)}, ${mix(200, 250, flash)}, ${mix(232, 255, flash)}, 0.9)`
      g.fillRect(536 - length, y, length, 3.2)
    }
    if (row.simulated) {
      g.fillStyle = `rgba(255, ${mix(205, 245, flash)}, ${mix(125, 220, flash)}, 0.92)`
      g.fillRect(544, y, reach(row.simulated) * grown, 3.2)
    }
  }

  if (swept < 1) {
    const y = rowY(now)
    g.fillStyle = gradient(0, y - 90, 0, y, [
      [0, '#f0b93c00'],
      [1, '#f0b93c44'],
    ])
    g.fillRect(0, y - 90, W, 90)
    g.fillStyle = playhead
    g.fillRect(0, y - 2.5, W, 5)
    diamond(540, y, 12)
  }

  layer(
    () => {
      const punch = t >= 20 ? 1 + 0.08 * Math.exp(-(t - 20) * 6) : 1
      g.translate(64, 1524)
      g.scale(punch, punch)
      const width = text(String(matched), 0, 0, { size: 150, color: goldLight, spacing: -3 })
      text(copy.matched, width + 24, -4, { size: 58, weight: 700, font: 'Inter', color: '#fff' })
    },
    span(t, 16.6, 16.8),
  )
  layer(() => {
    clip(0, 1550, W, 90)
    const rise = (1 - easeOut(span(t, 20, 20.5))) * 80
    text(copy.totals, 64, 1604 + rise, { size: 42, font: 'Inter', color: '#c3cde4' })
  })
  const small = { size: 30, weight: 500, font: 'Inter', color: '#8e9bbb' } as const
  text(copy.source, 64, 1660, { ...small, alpha: span(t, 20.3, 20.6) })
}
