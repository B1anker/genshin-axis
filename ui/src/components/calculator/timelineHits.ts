import { hitKind } from '@public/bonuses.ts'

// The legend and the Pixi plot use the same outlines, centred on (0, 0) in a 16-unit box.
export const reactionPaths = {
  star: 'M0 -8 L2.5 -2.5 L8 0 L2.5 2.5 L0 8 L-2.5 2.5 L-8 0 L-2.5 -2.5 Z',
  moon: 'M1 -7.5 C-3 -5 -3.3 0 0 2 C2.5 3.6 5.7 3.2 7.6 0 C7 5.4 3.5 7.7 -0.6 7.5 C-10.5 6.9 -9.7 -8.2 1 -7.5 Z',
  swirl:
    'M7 3 C4.5 9.5 -6.8 9.5 -7.4 0.5 C-8 -9.5 6.6 -10.3 7 -1.7 C7.4 4.8 -2.6 6.1 -3.1 0 C-3.3 -3.6 1.9 -4.7 2 -1 C1 -2.4 -0.8 -1.5 -0.6 0 C-0.3 2.2 4.3 1.8 4 -1.7 C3.6 -6.3 -4.7 -6 -4.4 0.3 C-4.1 6.3 3.6 7 7 3 Z',
}

export type HitShape = keyof typeof reactionPaths | 'bar' | 'physical' | 'dot'

type Hit = {
  index: number
  tag?: number
  reaction?: string
  transformReaction?: string
  element?: string
  damage: number
  crit?: boolean
  shared?: boolean
}

export function hitShape(hit: Hit): HitShape {
  switch (hitKind(hit)) {
    case 'stellar':
      return 'star'
    case 'lunar':
      return 'moon'
    case 'transform':
      // An electro swirl can also trigger aggravate. Keep the underlying damage type.
      return (hit.transformReaction || hit.reaction)?.startsWith('swirl-') ? 'swirl' : 'dot'
    default:
      return hit.element === 'physical' ? 'physical' : 'bar'
  }
}

// A shared reaction aggregates contributors with separate crit rolls.
export function isCritical(hit: Hit) {
  return !hit.shared && hit.crit === true
}

type Marker = {
  frame: number
  seg: number
  hit: Hit
  lane: number
  cx: number
  shape: HitShape
  active: boolean
  clusterCount: number
  clusterDamage: number
}

export function layoutHitRows(
  frames: { frame: number; data: Hit[] }[],
  start: number,
  span: number,
  width: number,
  characterCount: number,
  selected?: Hit,
  highlighted?: Set<Hit>,
) {
  // Each character owns two independent baselines. The last one is for shared reactions.
  const rows: Marker[][] = Array.from({ length: characterCount * 2 + 1 }, () => [])
  if (width <= 0 || span <= 0) return rows
  for (const { frame, data } of frames) {
    if (frame < start || frame >= start + span) continue
    const cx = ((frame - start) / span) * width
    for (let seg = 0; seg < data.length; seg++) {
      const hit = data[seg]
      const lane = hit.shared ? characterCount : hit.index
      if (!hit.shared && !(lane >= 0 && lane < characterCount)) continue
      const shape = hitShape(hit)
      const direct = shape === 'bar' || shape === 'physical'
      const row = lane * 2 + (direct || hit.shared ? 0 : 1)
      rows[row].push({
        frame,
        seg,
        hit,
        lane,
        cx,
        shape,
        active: hit === selected,
        clusterCount: 1,
        clusterDamage: hit.damage,
      })
    }
  }

  return rows.map((row, i) => {
    if (row.length < 2) return row
    const spacing = i % 2 === 0 && i < characterCount * 2 ? 8 : 14
    // Place selected and highlighted hits first. Compare actual centres across bin edges
    // so choosing a different representative never moves a glyph away from its frame.
    row.sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        Number(highlighted?.has(b.hit) ?? false) - Number(highlighted?.has(a.hit) ?? false) ||
        b.hit.damage - a.hit.damage,
    )
    const bins = new Map<number, Marker>()
    for (const item of row) {
      const bin = Math.floor(item.cx / spacing)
      let near: Marker | undefined
      let distance = spacing
      for (let j = bin - 1; j <= bin + 1; j++) {
        const other = bins.get(j)
        if (other && Math.abs(other.cx - item.cx) < distance) {
          distance = Math.abs(other.cx - item.cx)
          near = other
        }
      }
      if (near) {
        near.clusterCount++
        near.clusterDamage += item.hit.damage
      } else {
        bins.set(bin, item)
      }
    }
    return Array.from(bins.values())
  })
}
