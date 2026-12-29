import { hitKind, hitSourceLabel } from '@shared/combat/hit-labels.ts'
import { fmt } from '@shared/format.ts'
import { gameText, getLocale, localizeElement, translate } from '@/lib/i18n'
import '@/lib/locales/analysis'

// The legend and the Pixi plot use the same outlines, centred on (0, 0) in a 16-unit box.
export const reactionPaths = {
  star: 'M0 -8.7 C1.9 -3.6 3.6 -1.9 8.7 0 C3.6 1.9 1.9 3.6 0 8.7 C-1.9 3.6 -3.6 1.9 -8.7 0 C-3.6 -1.9 -1.9 -3.6 0 -8.7Z',
  moon: 'M2.2 -7.85 C-1.9 -5.15 -2.15 -.85 .9 1.2 C3.15 2.74 6.22 2.05 8.1 -.65 C7.56 4.62 4.13 8.04 -.5 7.9 C-5.12 7.77 -8.55 3.54 -7.9 -1.12 C-7.19 -6.26 -2.43 -9.03 2.2 -7.85Z',
  swirl:
    'M7 3 C4.5 9.5 -6.8 9.5 -7.4 0.5 C-8 -9.5 6.6 -10.3 7 -1.7 C7.4 4.8 -2.6 6.1 -3.1 0 C-3.3 -3.6 1.9 -4.7 2 -1 C2 .1 .6 1 -.1 .1 C-1.2 -1.2 -1.5 1.7 .7 1.7 C5.4 1.6 3.95 -5.53 -.57 -4.84 C-7.26 -3.83 -5.51 7.06 3.4 4.91 Q5.66 4.3 7 3Z',
  bloom: 'M0 -8 Q1.6 -5.7 4.45 -2.25 C8.2 2.52 5.5 7.55 0 7.55 C-5.5 7.55 -8.2 2.52 -4.45 -2.25 Q-1.6 -5.7 0 -8Z',
  hyperbloom:
    'M-1.05 -4.28 Q3.8 -6.32 8.1 -7.1 Q7.35 -2.01 5.54 1.54 C3.7 5.25 -.12 5.74 -2.75 3.27 C-5.22 .78 -4.95 -2.68 -1.05 -4.28Z',
  burgeon:
    'M0 -7.65 Q3.3 -3.6 3.9 -.75 Q6.1 -3.18 8 -3.8 Q7.9 6.9 0 7.6 Q-7.9 6.9 -8 -3.8 Q-6.1 -3.18 -3.9 -.75 Q-3.3 -3.6 0 -7.65Z',
}

export type HitShape = keyof typeof reactionPaths | 'bar' | 'physical' | 'dot'
export type CritState = boolean | 'neutral'

// Approximate damage-number colours, not the element icons. See the game's
// damage row at https://wikiwiki.jp/genshinwiki/アーカイブ/基準色関係
type Stops = { offset: number; color: string }[]
type Paint = { fill: string | Stops; edge: string; tint?: string; tip?: Stops }

export const damageColors = {
  pyro: { fill: '#ff9b00', edge: '#bc5307' },
  hydro: { fill: '#33ccff', edge: '#0669b9' },
  cryo: { fill: '#5ce0ec', edge: '#1099b2', tint: '#54d8ed' },
  electro: { fill: '#e19bff', edge: '#9241cc' },
  dendro: { fill: '#00ea53', edge: '#218d39', tint: '#55cf74' },
  anemo: { fill: '#66ffcc', edge: '#079779' },
  geo: { fill: '#ffcc66', edge: '#b37a0c' },
  physical: { fill: '#ffffff', edge: '#707e92', tint: '#707e92' },
}

const overload = { fill: '#ff819c', edge: '#d84861' }
const superconduct = { fill: '#aca9ff', edge: '#706ace' }
const electrocharged = { fill: '#da90f7', edge: '#a953d8' }
const core = { fill: '#43d252', edge: '#269c43' }
const swirl = { fill: '#1bd6a5', edge: '#099d86' }

// The highlights run in opposite directions. Keep the stops stable so Pixi
// can reuse the same gradient texture across hits, zoom changes and frames.
// Reference: examples/validation/recording/reactions.jpg and https://wiki.biligame.com/ys/元素反应
function gradient(top: string, bottom: string, edge: string): Paint {
  const star = top === '#ffffff'
  return {
    fill: [
      { offset: 0.16, color: top },
      { offset: 0.84, color: bottom },
    ],
    edge,
    tint: star ? bottom : top,
    tip: [
      { offset: 0.16, color: edge + (star ? '80' : '00') },
      { offset: 0.84, color: edge + (star ? '00' : '80') },
    ],
  }
}

const stellarColors: Record<string, Paint> = {
  cryo: gradient('#ffffff', '#74eaff', '#327bcc'),
  electro: gradient('#ffffff', '#aa87ff', '#6645cd'),
  anemo: gradient('#ffffff', '#54efc4', '#008c81'),
}
const lunarColors: Record<string, Paint> = {
  electro: gradient('#bd69ff', '#fcfaff', '#9740d7'),
  dendro: gradient('#73d833', '#fcfff6', '#5d9c17'),
  geo: gradient('#ffae30', '#fffef7', '#d07712'),
}

export function hitPaint(shape: HitShape, element: string, reaction?: string): Paint {
  const base = damageColors[element as keyof typeof damageColors] ?? damageColors.physical
  if (shape === 'star') return stellarColors[element] ?? base
  if (shape === 'moon') return lunarColors[element] ?? base
  if (shape === 'bloom' || shape === 'hyperbloom' || shape === 'burgeon') return core
  if (shape === 'swirl' && element === 'anemo') return swirl
  if (shape === 'dot' && reaction === 'overload') return overload
  if (shape === 'dot' && reaction === 'superconduct') return superconduct
  if (shape === 'dot' && reaction === 'electrocharged') return electrocharged
  return base
}

// Marker size only follows the space between tracks. Fill conveys the crit result.
export function hitMetrics(shape: HitShape, pitch = 20, scale = 1) {
  const h = Math.min(16 * scale, Math.max(12 * scale, pitch - 2 * scale))
  if (shape === 'bar' || shape === 'physical') return { h: h * 0.97, w: h * 0.46 }
  const size = shape === 'dot' ? h * 0.68 : h
  return { h: size, w: size }
}

type Detail = { path: string; color: string; width: number }
type HitStyle = { fill: string | Stops; edge: string | Stops; stroke: number; accent: string; details: Detail[] }

// Opaque sRGB mix keeps the tint constant over highlighted rows, grid lines and frost.
function tint(color: string, base: string, fraction: number) {
  const value = Number.parseInt(color.slice(1), 16)
  const bg = Number.parseInt(base.slice(1), 16)
  const channel = (shift: number) =>
    Math.round(((value >> shift) & 255) * fraction + ((bg >> shift) & 255) * (1 - fraction))
  return '#' + ((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, '0')
}

export function hitStyle(
  shape: HitShape,
  element: string,
  reaction: string | undefined,
  state: CritState,
  dark: boolean,
): HitStyle {
  const paint: Paint = hitPaint(shape, element, reaction)
  const paper = dark ? '#1b202d' : '#fffdfb'
  const neutral = state === 'neutral'
  const white = paint.fill === '#ffffff'
  const base = typeof paint.fill === 'string' ? paint.fill : paint.tint
  const fill =
    state === false
      ? tint(paint.tint ?? base, dark ? paper : '#ffffff', 0.18)
      : neutral && !paint.tip
        ? tint(base, paper, 0.76)
        : paint.fill
  const edge =
    state === false ? (dark ? tint(paint.edge, '#ffffff', 0.65) : paint.edge) + 'bf' : (paint.tip ?? paint.edge)
  const stroke = state === false ? 1.1 : paint.tip ? 0.8 : white ? 1 : 0
  const details: Detail[] = []
  if (shape === 'bloom') details.push({ path: 'M-2.8 .3 Q-4.05 3.25 -1.4 4.5', color: paper, width: 1.2 })
  if (shape === 'hyperbloom')
    details.push({
      path: 'M-4.7 3.45 L-8 6.2 M-2.8 5.8 L-4.7 7.4',
      color: state === false ? paint.edge : base,
      width: 1.45,
    })
  if (shape === 'burgeon') details.push({ path: 'M-3.3 .5 Q-2.4 3.2 0 6 Q2.4 3.2 3.3 .5', color: paper, width: 1.05 })
  return { fill, edge, stroke, accent: paint.edge, details }
}

type Hit = {
  index: number
  tag?: number
  reaction?: string
  transformReaction?: string
  element?: string
  damage: number
  crit?: boolean
  calc?: { cr?: number }
  shared?: boolean
}

export function hitShape(hit: Hit): HitShape {
  switch (hitKind(hit)) {
    case 'stellar':
      return 'star'
    case 'lunar':
      return 'moon'
    case 'transform': {
      // An electro swirl can also trigger aggravate. Keep the underlying damage type.
      const reaction = hit.transformReaction || hit.reaction
      if (reaction === 'bloom' || reaction === 'bountifulcore') return 'bloom'
      if (reaction === 'hyperbloom' || reaction === 'burgeon') return reaction
      return reaction?.startsWith('swirl-') ? 'swirl' : 'dot'
    }
    default:
      return hit.element === 'physical' ? 'physical' : 'bar'
  }
}

export function critState(hit: Hit): CritState {
  if (hit.shared || hit.crit == null) return 'neutral'
  // Transformative damage normally records false with zero CR. Some passives
  // enable crits for the same reaction, so check this particular hit's snapshot.
  if (!hit.crit && hitKind(hit) === 'transform' && !(hit.calc?.cr > 0)) return 'neutral'
  return hit.crit
}

function sharedHitNote(hit: Hit) {
  if (!hit.shared) return ''
  const locale = getLocale()
  if (hit.reaction === 'lunarcharged' || hit.tag === 30) return translate(locale, 'timeline.hit.sharedLunarCharged')
  if (hit.reaction === 'lunarcrystallize' || hit.tag === 31)
    return translate(locale, 'timeline.hit.sharedLunarCrystallize')
  if (hit.reaction === 'stellar-swirl' || hit.tag === 35) return translate(locale, 'timeline.hit.sharedStellarSwirl')
  return translate(locale, 'analysis.shared')
}

export function timelineHitLabel(hit: Hit, char: { id: string }) {
  const locale = getLocale()
  const element = hitKind(hit) === 'stellar' && hit.element ? localizeElement(hit.element, locale) : ''
  const label = gameText(
    element + (locale === 'en' || locale === 'ko' ? ' ' : '') + hitSourceLabel(hit, char),
    locale,
  ).trim()
  const state = critState(hit)
  const crit =
    state === 'neutral' ? sharedHitNote(hit) : translate(locale, state ? 'analysis.crit' : 'analysis.nonCrit')
  return [label, fmt(hit.damage), crit].filter(Boolean).join(' · ')
}

type HitPoint = {
  frame: number
  seg: number
  hit: Hit
  lane: number
  cx: number
  shape: HitShape
  state: CritState
  active: boolean
  dimmed: boolean
}

type Marker = HitPoint & {
  behind: HitPoint[]
  sameFrame: boolean
  clusterCount: number
  clusterDamage: number
}

// The front glyph stays on the event's exact x. Back cards are a visual cue
// for additional hits, so their offsets never change the underlying frames.
export function stackHitRow(row: Marker[], center: number, pitch: number, width: number, scale = 1) {
  const items = row.map((cluster) => {
    const { w, h } = hitMetrics(cluster.shape, pitch, scale)
    const half = w / 2 + (cluster.shape === 'physical' ? h * 0.16 : 0)
    return {
      ...cluster,
      cluster,
      w,
      h,
      y: center - h / 2,
      left: cluster.cx - half,
      right: cluster.cx + half,
      cards: [] as { cx: number; alpha: number; point: HitPoint }[],
    }
  })
  items.sort((a, b) => a.cx - b.cx)
  for (const [i, item] of items.entries()) {
    if (!item.behind.length) continue
    const left = item.left - (items[i - 1]?.right ?? 0)
    const right = (items[i + 1]?.left ?? width) - item.right
    const offset = item.w * 0.46
    // Prefer fanning to the right. Flip at the viewport edge or in a tight gap.
    const direction = right < offset + 1 && left > right ? -1 : 1
    const room = (direction > 0 ? right : left) - 1
    const count = Math.min(item.behind.length, Math.floor(room / (item.w * 0.22)))
    if (count < 1) continue
    const step = direction * Math.min(offset, room / count)
    for (let j = 0; j < count; j++) {
      item.cards.push({ cx: item.cx + step * (j + 1), alpha: j === 0 ? 0.56 : 0.28, point: item.behind[j] })
    }
    item.left += Math.min(0, step * count)
    item.right += Math.max(0, step * count)
  }
  return items
}

export function pickHit(items: ReturnType<typeof stackHitRow>, lane: number, x: number, y: number, scale = 1) {
  let best: (typeof items)[number] | undefined
  let bestDist = Infinity
  for (const item of items) {
    if (item.lane !== lane || y < item.y - 3 * scale || y > item.y + item.h + 3 * scale) continue
    const dx = Math.max(0, item.left - x, x - item.right)
    if (dx > Math.max(2 * scale, 8 * scale - item.w / 2)) continue
    const dist = dx + Math.abs(item.y + item.h / 2 - y)
    if (dist < bestDist) {
      bestDist = dist
      best = item
    }
  }
  if (!best) return
  // The front face owns the overlap. Only the exposed portion of a card
  // should pick the hit beneath, even when all hits share a timestamp.
  const { cards, w, cx } = best
  const side = cards[0]?.cx < cx ? -1 : 1
  const edge = (x - cx) * side - w / 2
  const folded = edge > 0 ? (cards.find((card) => (card.cx - cx) * side >= edge) ?? cards.at(-1))?.point : undefined
  return { item: best, folded, openFrame: !!folded && best.sameFrame && best.clusterCount > 2 }
}

export function layoutHitRows(
  frames: { frame: number; data: Hit[] }[],
  start: number,
  span: number,
  width: number,
  characterCount: number,
  selected?: Hit,
  highlighted?: Set<Hit>,
  critFocus: CritState | null = null,
  scale = 1,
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
      const state = critState(hit)
      const direct = shape === 'bar' || shape === 'physical'
      const row = lane * 2 + (direct || hit.shared ? 0 : 1)
      rows[row].push({
        frame,
        seg,
        hit,
        lane,
        cx,
        shape,
        state,
        active: hit === selected,
        dimmed: critFocus != null && state !== critFocus,
        behind: [],
        sameFrame: true,
        clusterCount: 1,
        clusterDamage: hit.damage,
      })
    }
  }

  return rows.map((row, i) => {
    if (row.length < 2) return row
    const spacing = (i % 2 === 0 && i < characterCount * 2 ? 10 : 19) * scale
    // Keep matching hits visible when overlapping hits have different crit results.
    row.sort(
      (a, b) =>
        Number(a.dimmed) - Number(b.dimmed) ||
        Number(b.active) - Number(a.active) ||
        Number(highlighted?.has(b.hit) ?? false) - Number(highlighted?.has(a.hit) ?? false) ||
        b.hit.damage - a.hit.damage,
    )
    const bins = new Map<number, Marker>()
    const nearest = (item: Marker) => {
      const bin = Math.floor(item.cx / spacing)
      let near = item
      let distance = spacing
      for (let j = bin - 1; j <= bin + 1; j++) {
        const other = bins.get(j)
        if (other && Math.abs(other.cx - item.cx) < distance) {
          distance = Math.abs(other.cx - item.cx)
          near = other
        }
      }
      return near
    }
    // Determine all anchors first so each extra hit joins the nearest column.
    for (const item of row) {
      if (nearest(item) === item) bins.set(Math.floor(item.cx / spacing), item)
    }
    for (const item of row) {
      const near = nearest(item)
      if (near === item) continue
      near.clusterCount++
      near.clusterDamage += item.hit.damage
      near.sameFrame &&= near.frame === item.frame
      // Keep same-frame hits closest to the front without overriding the filters.
      const behind = near.behind
      const slot =
        item.frame === near.frame
          ? behind.findIndex(
              (other) =>
                other.frame !== near.frame &&
                !other.active &&
                item.dimmed === other.dimmed &&
                !highlighted?.has(other.hit),
            )
          : -1
      if (slot >= 0) {
        behind.splice(slot, 0, item)
        if (behind.length > 2) behind.pop()
      } else if (behind.length < 2) behind.push(item)
    }
    return Array.from(bins.values())
  })
}
