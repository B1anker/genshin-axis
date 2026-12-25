import type { FillGradient, Graphics } from 'pixi.js'
import { uiScale } from '@/lib/ui-scale'

export const SEAL_STAR_MIN_WIDTH = 16

export const SEAL_STAR_RADIUS = 7

// Keep the prism anchored to time. Only the snowflake moves to the middle
// of the visible piece. A missing release star must have no click target.
export function frostLayout(
  seal: { start: number; end: number },
  { start, span, total, width }: { start: number; span: number; total: number; width: number },
) {
  const openEnd = seal.end >= total
  const scale = uiScale()
  const x0 = ((seal.start - start) * width) / span
  const x1 = ((Math.min(seal.end, total) - start) * width) / span
  const visibleLeft = Math.max(0, x0)
  const visibleWidth = Math.max(0, Math.min(width, x1) - visibleLeft)
  return {
    x0,
    x1,
    openEnd,
    visibleWidth,
    snowflakeX: visibleWidth >= 24 * scale ? visibleLeft + visibleWidth / 2 : null,
    releaseX: !openEnd && x1 <= width && visibleWidth >= SEAL_STAR_MIN_WIDTH * scale ? x1 : null,
  }
}

// A six-branched ice crystal in the action band leaves the lower hit markers clear.
export function drawSnowflake(gfx: Graphics, cx: number, cy: number, r: number, dark: boolean) {
  for (const halo of [true, false]) {
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * i) / 3
      const dx = r * Math.sin(angle)
      const dy = r * Math.cos(angle)
      gfx.moveTo(cx, cy).lineTo(cx + dx, cy + dy)
      for (const dir of [-1, 1]) {
        gfx
          .moveTo(cx + dx * 0.54, cy + dy * 0.54)
          .lineTo(cx + dx * 0.78 + dir * dy * 0.26, cy + dy * 0.78 - dir * dx * 0.26)
      }
    }
    gfx.stroke({
      width: halo ? 3 : 1.4,
      color: dark !== halo ? 0xf0ffff : 0x246da0,
      alpha: halo ? 0.72 : 0.95,
      cap: 'round',
    })
  }
}

export function drawFrostPrism(
  gfx: Graphics,
  layout: ReturnType<typeof frostLayout>,
  y0: number,
  y1: number,
  opts: { ice: FillGradient; glint: FillGradient; width: number; dark: boolean; active: boolean; hovered: boolean },
) {
  const { x0, x1, openEnd, visibleWidth, snowflakeX, releaseX } = layout
  const w = x1 - x0
  const h = y1 - y0
  if (w <= 0 || h <= 0) return
  const cy = (y0 + y1) / 2
  const tip = Math.min(h * 0.45, w * 0.16)
  const left = x0 + tip
  const right = openEnd ? x1 : x1 - tip
  const innerW = right - left
  const rim = opts.dark ? 0x80e6ff : 0x52afe3
  const strength = opts.hovered ? 1 : opts.active ? 0.94 : 0.68
  const outline = [left, y0, right, y0, x1, cy, right, y1, left, y1, x0, cy]
  const facet = (points: number[], color: number, alpha: number) =>
    gfx.poly(points).fill({ color, alpha: alpha * strength })
  const glint = (points: number[], alpha = 1) => gfx.poly(points).fill({ fill: opts.glint, alpha: alpha * strength })

  // The empty track needs a little of the reflected blue that the portrait supplies.
  facet(outline, 0x60c5fb, opts.dark ? 0.17 : 0.22)
  gfx.poly(outline).fill({ fill: opts.ice, alpha: strength })
  if (w >= 32) {
    // Narrow bevels at the ends leave the lower hit strip clear.
    for (const sign of [1, -1]) {
      if (sign < 0 && openEnd) continue
      const x = sign > 0 ? left : right
      const t = tip * sign
      const apex = x - t
      glint([apex, cy, x, y0, x + t * 0.78, y0, x - t * 0.16, y0 + h * 0.21, x - t * 0.28, cy])
      facet([apex, cy, x - t * 0.23, cy - h * 0.13, x, y1], 0x59b8ef, 0.28)
      glint([x - t * 0.62, cy + h * 0.2, x + t * 0.28, y1 - h * 0.16, x + t * 1.1, y1, x, y1])
      facet([x, y0, x - t * 0.28, y0 + h * 0.26, x - t * 0.1, cy], 0xf5ffff, 0.85)
    }
  }

  // Keep reflections at crystal scale even when a seal spans several screens.
  if (innerW >= 48) {
    const count = Math.max(1, Math.round(innerW / (h * 5.3)))
    const step = innerW / count
    for (let i = 0; i < count; i++) {
      const x = left + step * i
      if (x > opts.width || x + step < 0) continue
      const a = x + step * (i % 2 ? 0.24 : 0.08)
      const d = Math.min(h * (i % 2 ? 0.75 : 0.55), step * 0.3)
      const b = x + step * (i % 2 ? 0.9 : 0.8)
      facet([a, y0, a + d * 1.24, y0, a + d * 0.63, y0 + h * 0.19, a + d, y1], 0x54b5f2, 0.35)
      glint([a, y0, a + d * 0.8, y0, a + d * 0.46, y0 + h * 0.18, a + d * 1.14, y1, a + d * 0.23, cy])
      facet([a, y0, a + d * 0.16, y0, a + d * 0.34, cy, a + d * 1.14, y1, a + d * 0.23, cy], 0xffffff, 0.78)
      facet([b - d * 0.7, y0, b + d * 0.6, y0, b + d * 0.19, y0 + h * 0.21, b + d * 0.57, y1], 0x58b0ec, 0.35)
      glint([b - d * 0.65, y0, b + d * 0.16, y0, b - d * 0.17, y0 + h * 0.2, b + d * 0.49, y1, b - d * 0.43, cy], 0.72)
      glint([b - d * 1.65, y1, b, y1 - h * 0.16, b - d * 0.46, y1])
      gfx.circle(a + d * 0.81, y0 + h * 0.25, 1.25).fill({ color: 0xffffff, alpha: strength })
      gfx.circle(b - d * 0.65, y0 + h * 0.39, 1).fill({ color: 0xffffff, alpha: strength })
    }
  }

  if (snowflakeX != null) {
    const r = Math.min(10 * uiScale(), h * 0.19, visibleWidth * 0.21)
    drawSnowflake(gfx, snowflakeX, y0 + h * 0.34, r, opts.dark)
  }

  // Soft cyan rim with a bright white core. Reserve the large star for release.
  gfx.poly(outline).stroke({ width: opts.hovered ? 6 : 5, color: rim, alpha: strength * 0.29, join: 'round' })
  gfx.poly(outline).stroke({ width: 3.5, color: rim, alpha: strength * 0.6, join: 'round' })
  gfx.poly(outline).stroke({ width: 1.7, color: 0xf4ffff, alpha: 0.98, join: 'round' })
  if (w > 60) {
    facet(starPoly(left, y0 + 2, 5, 1.4), 0xffffff, 1)
    if (!openEnd) facet(starPoly(right, y1 - 2, 4, 1.3), 0xffffff, 0.98)
  }
  if (releaseX != null) {
    const scale = uiScale()
    const r = (opts.hovered ? SEAL_STAR_RADIUS + 1 : SEAL_STAR_RADIUS) * scale
    gfx.poly(starPoly(releaseX, cy, r + 2 * scale, 4 * scale)).fill({ color: rim, alpha: 0.4 })
    gfx
      .poly(starPoly(releaseX, cy, r, 2.4 * scale))
      .fill(0xffffff)
      .stroke({ width: 1.15 * scale, color: opts.dark ? rim : 0x3884b4 })
  }
}

export function starPoly(cx: number, cy: number, outer: number, inner: number) {
  const pts: number[] = []
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outer : inner
    const a = (i * Math.PI) / 4 - Math.PI / 2
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
  }
  return pts
}
