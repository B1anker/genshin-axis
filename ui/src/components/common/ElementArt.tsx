import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Backdrops for the party stage, one per element, drawn on a 320 × 360 field with the portrait's head near (160, 170).
 * Colours come from the element classes: --art-deep, --art-dark, --art (the field itself), --art-light and --art-pale.
 */
const cx = 160
const cy = 170

type Point = [number, number]
const at = (r: number, deg: number, x = cx, y = cy): Point => {
  const a = (deg * Math.PI) / 180
  return [x + r * Math.sin(a), y - r * Math.cos(a)]
}
const text = ([x, y]: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`
const poly = (...points: Point[]) => `M${points.map(text).join('L')}Z`
const turns = (count: number, draw: (deg: number, i: number) => string, from = 0) =>
  Array.from({ length: count }, (_, i) => draw(from + (i * 360) / count, i)).join('')

/** A kite split down its axis, so two tones read as the facets of a cut stone. */
const kite = (deg: number, near: number, wide: number, far: number, spread: number) => {
  const [a, b] = [at(near, deg), at(far, deg)]
  return { lit: poly(a, at(wide, deg - spread), b), shade: poly(a, at(wide, deg + spread), b) }
}

/** A shard standing on the lower edge: foot x, half width, tip offset and height. */
const shard = (x: number, half: number, lean: number, height: number) => {
  const tip: Point = [x + lean, 360 - height]
  const ridge: Point = [x + half * 0.25, 360]
  const left: Point = [x - half + lean * 0.8, 360 - height * 0.78]
  const right: Point = [x + half + lean * 0.8, 360 - height * 0.7]
  const crest: Point = [x + half * 0.25 + lean * 0.8, 360 - height * 0.66]
  return {
    lit: poly([x - half, 360], left, tip, crest, ridge),
    shade: poly([x + half, 360], right, tip, crest, ridge),
  }
}

const ring = (r: number, x = cx, y = cy) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`

/** A band that winds outwards and thins at both ends. */
const ribbon = (start: number, from: number, to: number, sweep: number, width: number) => {
  const steps = 28
  const outer: Point[] = []
  const inner: Point[] = []
  for (let i = 0; i <= steps; i++) {
    const k = i / steps
    const r = from * (to / from) ** k
    const half = (width * Math.sin(Math.PI * k) ** 0.8 * (0.35 + k)) / 2
    outer.push(at(r + half, start + sweep * k))
    inner.unshift(at(r - half, start + sweep * k))
  }
  return poly(...outer, ...inner)
}

const leaf = (x: number, y: number, deg: number, length: number, width: number) => {
  const tip = at(length, deg, x, y)
  const side = (s: number, k: number, w: number): Point => {
    const [px, py] = at(length * k, deg, x, y)
    const [dx, dy] = at(w, deg + 90 * s, 0, 0)
    return [px + dx, py + dy]
  }
  const half = (s: number) =>
    `M${x.toFixed(1)} ${y.toFixed(1)}C${text(side(s, 0.18, width))} ${text(side(s, 0.7, width))} ${text(tip)}Z`
  return { lit: half(-1), shade: half(1) }
}

/** Joins several two-tone pieces into one path per tone. */
const both = (pieces: { lit: string; shade: string }[]) => ({
  lit: pieces.map((p) => p.lit).join(''),
  shade: pieces.map((p) => p.shade).join(''),
})
const six = [0, 60, 120, 180, 240, 300]

function Facets({
  of,
  lit = 'pale',
  shade = 'light',
}: {
  of: { lit: string; shade: string }
  lit?: Tone
  shade?: Tone
}) {
  return (
    <>
      <path d={of.lit} fill={tone[lit]} />
      <path d={of.shade} fill={tone[shade]} />
    </>
  )
}

type Tone = 'deep' | 'dark' | 'base' | 'light' | 'pale'
const tone: Record<Tone, string> = {
  deep: 'var(--art-deep)',
  dark: 'var(--art-dark)',
  base: 'var(--art)',
  light: 'var(--art-light)',
  pale: 'var(--art-pale)',
}

const Cryo = () => {
  const arms = both(six.map((a) => kite(a, 30, 96, 214, 9)))
  const barbs = both(
    six.flatMap((a) =>
      [-1, 1].map((s) => {
        const root = at(112, a)
        const tip = at(168, a + s * 21)
        const mid = at(146, a + s * 6)
        const low = at(128, a + s * 17)
        return { lit: poly(root, mid, tip), shade: poly(root, low, tip) }
      }),
    ),
  )
  const between = both(six.map((a) => kite(a + 30, 26, 60, 104, 14)))
  return (
    <>
      <path d={poly(...six.map((a) => at(190, a + 30)))} fill={tone.dark} opacity=".34" />
      <path d={poly(...six.map((a) => at(122, a)))} fill={tone.dark} opacity=".5" />
      <Facets of={between} lit="light" shade="base" />
      <Facets of={barbs} />
      <Facets of={arms} />
      <Facets of={both([shard(18, 30, -10, 150), shard(300, 34, 14, 178)])} lit="light" shade="dark" />
      <Facets of={both([shard(62, 22, -12, 92), shard(256, 20, 12, 104)])} />
    </>
  )
}

const hook = (deg: number, r: number) =>
  `M${text(at(r * 0.34, deg - 40))}C${text(at(r * 0.62, deg - 44))} ${text(at(r * 0.98, deg - 30))} ${text(at(r, deg + 8))}` +
  `C${text(at(r * 0.9, deg - 4))} ${text(at(r * 0.78, deg - 4))} ${text(at(r * 0.74, deg + 10))}` +
  `C${text(at(r * 0.86, deg + 24))} ${text(at(r * 0.98, deg + 36))} ${text(at(r * 1.04, deg + 62))}` +
  `C${text(at(r * 0.74, deg + 56))} ${text(at(r * 0.46, deg + 38))} ${text(at(r * 0.4, deg + 6))}Z`
const bolt = (x: number, y: number, s: number, flip = 1) =>
  poly(
    ...(
      [
        [0, 0],
        [26, 0],
        [14, 46],
        [34, 40],
        [6, 128],
        [14, 72],
        [-8, 80],
      ] as Point[]
    ).map(([px, py]): Point => [x + px * s * flip, y + py * s]),
  )

const Electro = () => (
  <>
    <path d={`${ring(178)}${ring(150)}`} fillRule="evenodd" fill={tone.dark} opacity=".45" />
    <path d={turns(3, (a) => hook(a, 206), 34)} fill={tone.dark} />
    <path d={turns(3, (a) => hook(a, 176), 14)} fill={tone.light} />
    <path d={turns(3, (a) => hook(a, 112), 44)} fill={tone.pale} />
    <path d={bolt(18, -14, 1.5) + bolt(304, 40, 1.25, -1)} fill={tone.pale} />
    <Facets of={both([shard(26, 24, -18, 120), shard(296, 26, 20, 132)])} lit="light" shade="dark" />
    <Facets of={both([shard(68, 15, -10, 70), shard(254, 15, 12, 76)])} />
  </>
)

/** One row of rolling crests across the field. */
const swell = (y: number, step: number, height: number, shift: number) => {
  let d = `M${shift - step} 360V${y}`
  for (let x = shift - step; x < 330; x += step) {
    d +=
      `C${x + step * 0.42} ${y} ${x + step * 0.42} ${y - height} ${x + step * 0.8} ${y - height}` +
      `C${x + step * 1.12} ${y - height} ${x + step * 1.16} ${y - height * 0.3} ${x + step * 0.92} ${y - height * 0.34}` +
      `C${x + step * 0.98} ${y - height * 0.66} ${x + step * 0.7} ${y - height * 0.6} ${x + step * 0.74} ${y - height * 0.24}` +
      `C${x + step * 0.78} ${y - height * 0.02} ${x + step * 0.9} ${y} ${x + step} ${y}`
  }
  return `${d}V360Z`
}
const drop = (x: number, y: number, r: number) =>
  `M${x} ${y - r * 2.1}C${x + r * 0.5} ${y - r * 1.2} ${x + r} ${y - r * 0.7} ${x + r} ${y}A${r} ${r} 0 0 1 ${x - r} ${y}` +
  `C${x - r} ${y - r * 0.7} ${x - r * 0.5} ${y - r * 1.2} ${x} ${y - r * 2.1}Z`

const Hydro = () => (
  <>
    <path d={ring(176) + ring(148)} fillRule="evenodd" fill={tone.dark} opacity=".5" />
    <path d={ring(130) + ring(112)} fillRule="evenodd" fill={tone.light} />
    <path d={ring(96)} fill={tone.pale} />
    <path d={drop(44, 92, 15) + drop(276, 62, 20) + drop(292, 148, 9)} fill={tone.pale} />
    <path d={drop(22, 46, 8) + drop(238, 24, 9)} fill={tone.light} />
    <path d={swell(250, 150, 84, -40)} fill={tone.dark} />
    <path d={swell(292, 126, 66, -96)} fill={tone.light} />
    <path d={swell(330, 104, 48, -30)} fill={tone.pale} />
  </>
)

const tongue = (x: number, half: number, height: number, lean: number) => {
  const top = 372 - height
  return (
    `M${x - half} 372C${x - half * 1.25} ${372 - height * 0.42} ${x + lean * 0.2 - half * 0.1} ${372 - height * 0.56} ${x + lean} ${top}` +
    `C${x + lean + half * 0.5} ${372 - height * 0.66} ${x + half * 1.3} ${372 - height * 0.5} ${x + half} 372Z`
  )
}

const Pyro = () => (
  <>
    <path d={turns(16, (a, i) => poly(at(124, a - 5), at(i % 2 ? 158 : 196, a), at(124, a + 5)))} fill={tone.light} />
    <path d={ring(112)} fill={tone.light} />
    <path d={ring(92)} fill={tone.pale} />
    <path
      d={tongue(24, 62, 270, 10) + tongue(104, 48, 178, -22) + tongue(214, 48, 190, 20) + tongue(300, 64, 290, -12)}
      fill={tone.dark}
    />
    <path
      d={tongue(8, 48, 186, 12) + tongue(66, 40, 146, -8) + tongue(254, 42, 162, 10) + tongue(314, 46, 200, -10)}
      fill={tone.light}
    />
    <path
      d={tongue(28, 24, 92, 6) + tongue(92, 22, 72, -6) + tongue(232, 22, 78, 8) + tongue(292, 26, 104, -8)}
      fill={tone.pale}
    />
    <path
      d={[
        [48, 54, 5],
        [82, 24, 3],
        [250, 36, 4],
        [284, 70, 6],
        [30, 96, 3],
      ]
        .map(([x, y, r]) => poly([x, y - r * 1.6], [x + r, y], [x, y + r * 1.6], [x - r, y]))
        .join('')}
      fill={tone.pale}
    />
  </>
)

/** A dandelion seed: filaments, a stalk and the seed itself. */
const seed = (x: number, y: number, size: number, tilt: number) => {
  const root = at(size, tilt + 180, x, y)
  const hairs = [-64, -42, -21, 0, 21, 42, 64].map((a) => `M${text([x, y])}L${text(at(size * 0.72, tilt + a, x, y))}`)
  return `${hairs.join('')}M${text([x, y])}L${text(root)}`
}
const seeds: [number, number, number, number][] = [
  [44, 78, 34, -24],
  [282, 54, 28, 26],
  [292, 158, 20, 38],
  [24, 184, 20, -40],
]

const Anemo = () => (
  <>
    <path d={turns(3, (a) => ribbon(a, 70, 250, 190, 62), 40)} fill={tone.dark} opacity=".75" />
    <path d={turns(3, (a) => ribbon(a, 58, 220, 200, 40), 92)} fill={tone.light} />
    <path d={turns(3, (a) => ribbon(a, 64, 190, 170, 20), 4)} fill={tone.pale} />
    <g stroke={tone.pale} strokeWidth="1.8" strokeLinecap="round" fill="none">
      {seeds.map((s) => (
        <path key={s[0]} d={seed(...s)} />
      ))}
    </g>
    <path d={seeds.map(([x, y, size, tilt]) => leafSeed(at(size, tilt + 180, x, y), tilt)).join('')} fill={tone.pale} />
  </>
)
const leafSeed = ([x, y]: Point, tilt: number) => {
  const { lit, shade } = leaf(x, y, tilt + 180, 13, 4)
  return lit + shade
}

const diamond = (r: number, wide = 0.78): Point[] => [
  [cx, cy - r],
  [cx + r * wide, cy],
  [cx, cy + r],
  [cx - r * wide, cy],
]
const frame = (r: number, inner: number) => poly(...diamond(r)) + poly(...diamond(inner))
/** Basalt columns: x, width, height. */
const column = (x: number, w: number, h: number) => ({
  top: poly([x, 360 - h], [x + w * 0.4, 348 - h], [x + w, 354 - h], [x + w * 0.62, 368 - h]),
  lit: poly([x, 360], [x, 360 - h], [x + w * 0.62, 368 - h], [x + w * 0.62, 360]),
  shade: poly([x + w * 0.62, 360], [x + w * 0.62, 368 - h], [x + w, 354 - h], [x + w, 360]),
})

const Geo = () => {
  const columns = [
    column(-8, 40, 150),
    column(290, 42, 176),
    column(30, 36, 92),
    column(258, 34, 112),
    column(62, 30, 52),
    column(232, 28, 58),
  ]
  return (
    <>
      <path d={frame(262, 214)} fillRule="evenodd" fill={tone.dark} opacity=".55" />
      <path d={frame(196, 168)} fillRule="evenodd" fill={tone.light} />
      <path d={poly(...diamond(150))} fill={tone.dark} />
      <path d={poly([cx, cy - 136], [cx - 106, cy], [cx, cy])} fill={tone.pale} />
      <path d={poly([cx, cy - 136], [cx + 106, cy], [cx, cy])} fill={tone.light} />
      <path d={poly([cx, cy + 136], [cx - 106, cy], [cx, cy])} fill={tone.light} />
      <path d={poly([cx, cy + 136], [cx + 106, cy], [cx, cy])} fill={tone.base} />
      {columns.map((c) => (
        <g key={c.top}>
          <path d={c.lit} fill={tone.light} />
          <path d={c.shade} fill={tone.dark} />
          <path d={c.top} fill={tone.pale} />
        </g>
      ))}
    </>
  )
}

/** A frond: leaflets shrinking along a curved stem. */
const frond = (x: number, y: number, deg: number, length: number, bend: number) => {
  const pieces = []
  let [px, py] = [x, y]
  for (let i = 0; i < 9; i++) {
    const a = deg + bend * (i / 8) ** 1.4
    const size = length * 0.36 * (1 - i / 11)
    pieces.push(leaf(px, py, a - 58, size, size * 0.24), leaf(px, py, a + 58, size, size * 0.24))
    ;[px, py] = at(length / 9, a, px, py)
  }
  pieces.push(leaf(px, py, deg + bend, length * 0.16, length * 0.03))
  return both(pieces)
}

const Dendro = () => {
  const back = both(Array.from({ length: 10 }, (_, i) => leaf(cx, cy, i * 36 + 18, 220, 40)))
  const front = both(Array.from({ length: 10 }, (_, i) => leaf(cx, cy, i * 36, 172, 32)))
  return (
    <>
      <g opacity=".6">
        <Facets of={back} lit="dark" shade="dark" />
      </g>
      <Facets of={front} />
      <Facets of={both([frond(-6, 372, 4, 210, 30), frond(326, 372, -4, 236, -30)])} lit="dark" shade="deep" />
      <Facets of={both([frond(48, 380, -14, 130, -22), frond(272, 380, 14, 140, 22)])} />
    </>
  )
}

const scenes: Record<string, () => ReactNode> = {
  cryo: Cryo,
  electro: Electro,
  hydro: Hydro,
  pyro: Pyro,
  anemo: Anemo,
  geo: Geo,
  dendro: Dendro,
}

export function ElementArt({ element, className }: { element?: string; className?: string }) {
  if (!element || !Object.hasOwn(scenes, element)) return null
  const Scene = scenes[element]
  return (
    <svg
      viewBox="0 0 320 360"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      className={cn('element-art', element, className)}
    >
      <Scene />
    </svg>
  )
}
