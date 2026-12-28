/**
 * The party stage: cut-paper colour, thin rotating rings and small pieces of each element, drawn on canvas.
 * One loop drives every scene; a scene off screen is skipped, and reduced motion gets a single still frame.
 */

/** One floating piece in a −1…1 box, as a lit half and a shaded half. */
export type Motif = { lit: string; shade: string }
export const MOTIFS: Record<string, Motif> = {
  cryo: { lit: 'M0 -1L-0.42 -0.2L0 1Z', shade: 'M0 -1L0.42 -0.2L0 1Z' },
  electro: { lit: 'M0.3 -1L-0.55 0.14L0 0.1L0.14 -0.18Z', shade: 'M-0.3 1L0.55 -0.14L0 -0.1L-0.14 0.18Z' },
  hydro: {
    lit: 'M0 -1C-0.2 -0.5 -0.62 -0.1 -0.62 0.35A0.62 0.62 0 0 0 0 0.97Z',
    shade: 'M0 -1C0.2 -0.5 0.62 -0.1 0.62 0.35A0.62 0.62 0 0 1 0 0.97Z',
  },
  pyro: {
    lit: 'M0.1 -1C0.1 -0.45 -0.62 -0.1 -0.56 0.4C-0.5 0.82 -0.2 1 0 1Z',
    shade: 'M0.1 -1C0.3 -0.5 0.68 0 0.56 0.45C0.48 0.82 0.2 1 0 1Z',
  },
  anemo: {
    lit: 'M-0.95 0.1C-0.6 -0.75 0.4 -0.95 0.95 -0.35C0.4 -0.55 -0.35 -0.4 -0.95 0.1Z',
    shade: 'M-0.62 0.6C-0.25 -0.05 0.4 -0.2 0.82 0.12C0.35 0.02 -0.15 0.2 -0.62 0.6Z',
  },
  geo: { lit: 'M0 -0.9L-0.78 -0.45L0 0L0.78 -0.45Z', shade: 'M-0.78 -0.45L-0.78 0.45L0 0.9L0 0Z' },
  dendro: { lit: 'M0 -1C-0.72 -0.5 -0.62 0.5 0 1Z', shade: 'M0 -1C0.72 -0.5 0.62 0.5 0 1Z' },
}

const part = (v: number) => v - Math.floor(v)

/** How the colour slab's edge is cut for each element: an offset in −1…1 at height `y` (px) and time `t`. */
const EDGES: Record<string, (y: number, t: number) => number> = {
  cryo: (y) => Math.abs(part(y / 58) - 0.5) * 2 - 0.5,
  electro: (y, t) => {
    const k = part(y / 46 + Math.floor(t * 0.8) * 0.37)
    return k < 0.62 ? k / 0.62 - 0.5 : 0.5 - (k - 0.62) / 0.38
  },
  hydro: (y, t) => Math.sin(y / 17 + t * 1.5) * 0.6,
  pyro: (y, t) => part(y / 52 + t * 0.55) ** 1.8 * 1.3 - 0.5,
  anemo: (y, t) => Math.sin(y / 44 + t * 0.8) * 1.1,
  geo: (y) => (part(y / 54) < 0.5 ? 0.55 : -0.55),
  dendro: (y, t) => Math.abs(Math.sin(y / 23 + t * 0.35)) * 1.2 - 0.6,
}

/** Which way the pieces travel, in art heights a second. */
const DRIFT: Record<string, [number, number]> = {
  cryo: [0.004, 0.035],
  electro: [0.012, -0.022],
  hydro: [0, -0.04],
  pyro: [0.006, -0.065],
  anemo: [0.06, -0.008],
  geo: [0, -0.014],
  dendro: [0.014, 0.03],
}

type Palette = { ink: string; base: string; light: string; paper: string; paper2: string }
type Piece = { x: number; y: number; z: number; spin: number; vx?: number; vy?: number; life?: number }
type Burst = { at: number; fired: boolean }

const TAU = Math.PI * 2
/** Keeps a drifting piece within a box slightly larger than the art. */
const wrap = (v: number) => (v < -0.1 ? v + 1.2 : v > 1.1 ? v - 1.2 : v)
const SLANT = 0.3
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const easeOut = (v: number) => 1 - (1 - clamp(v)) ** 4

const scenes = new Set<StudioScene>()
let frame = 0
let last = 0
let calm = false
function tick(ms: number) {
  frame = 0
  const now = ms / 1000
  const dt = Math.min(0.05, now - last)
  last = now
  for (const scene of scenes) if (scene.visible) scene.step(now, dt)
  if (scenes.size && !calm) frame = requestAnimationFrame(tick)
}
/** Starts the loop, or asks for one more frame when motion is reduced. */
const wake = () => {
  if (!frame) frame = requestAnimationFrame(tick)
}

export class StudioScene {
  visible = true
  private readonly back: CanvasRenderingContext2D
  private readonly front?: CanvasRenderingContext2D
  private readonly paths: { lit: Path2D; shade: Path2D; emblem: Path2D }
  private readonly cleanups: (() => void)[] = []
  private pieces: Piece[]
  private bursts: Burst[] = []
  private colors: Palette
  private halftone: HTMLCanvasElement | null = null
  private width = 0
  private height = 0
  private dpr = 1
  private born = -1
  private clock = 0
  private hover = 0
  private speed = 1
  private aim = { x: 0, y: 0, over: false }
  private lean = { x: 0, y: 0 }
  running = false
  private covered = 0

  constructor(
    back: HTMLCanvasElement,
    front: HTMLCanvasElement | null,
    private readonly host: HTMLElement,
    private readonly element: string,
    emblem: string,
    /** The control panel gets the same shapes, faint and off to one side. */
    private readonly quiet: boolean,
  ) {
    this.back = back.getContext('2d')
    this.front = front?.getContext('2d')
    const motif = MOTIFS[element]
    this.paths = { lit: new Path2D(motif.lit), shade: new Path2D(motif.shade), emblem: new Path2D(emblem) }
    this.pieces = Array.from({ length: quiet ? 5 : 15 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      z: ((i * 0.381) % 1) ** 1.6,
      spin: Math.random() * TAU,
    }))
    const stage: HTMLElement = host.closest('.lab-stage') ?? host
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => {
      calm = reduce.matches
      this.measure()
    }
    const resize = new ResizeObserver(sync)
    resize.observe(back)
    const theme = new MutationObserver(sync)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    const seen = new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting
    })
    seen.observe(back)
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const box = stage.getBoundingClientRect()
      this.aim.x = ((e.clientX - box.left) / box.width) * 2 - 1
      this.aim.y = ((e.clientY - box.top) / box.height) * 2 - 1
    }
    const rest = () => Object.assign(this.aim, { x: 0, y: 0 })
    const enter = (e: PointerEvent) => {
      this.aim.over = e.pointerType === 'mouse'
    }
    const leave = () => {
      this.aim.over = false
    }
    const press = () => this.burst()
    const listen = (target: EventTarget, type: string, run: (e: any) => void) => {
      target.addEventListener(type, run)
      this.cleanups.push(() => target.removeEventListener(type, run))
    }
    listen(stage, 'pointermove', move)
    listen(stage, 'pointerleave', rest)
    listen(host, 'pointerenter', enter)
    listen(host, 'pointerleave', leave)
    if (!quiet) listen(host, 'pointerdown', press)
    listen(reduce, 'change', sync)
    this.cleanups.push(
      () => resize.disconnect(),
      () => theme.disconnect(),
      () => seen.disconnect(),
    )
    scenes.add(this)
    sync()
  }

  destroy() {
    scenes.delete(this)
    for (const run of this.cleanups) run()
  }

  /** A ring, rays and a spray of pieces, as if the member had used a skill. */
  burst(delay = 0) {
    if (!calm) this.bursts.push({ at: this.clock + delay, fired: false })
  }

  private measure() {
    const { canvas } = this.back
    this.width = canvas.clientWidth
    this.height = canvas.clientHeight
    this.dpr = Math.min(2, devicePixelRatio || 1)
    for (const c of [canvas, this.front?.canvas]) {
      if (!c) continue
      c.width = Math.max(1, Math.round(this.width * this.dpr))
      c.height = Math.max(1, Math.round(this.height * this.dpr))
    }
    const style = getComputedStyle(canvas)
    const read = (name: string) => style.getPropertyValue(name).trim()
    this.colors = {
      ink: read('--art-dark'),
      base: read('--art'),
      light: read('--art-light'),
      paper: read('--stage-paper'),
      paper2: read('--stage-tint'),
    }
    this.halftone = null
    wake()
  }

  /** Paper-coloured dots that grow until they swallow the colour. Drawn once per size and theme. */
  private dots() {
    if (this.halftone) return this.halftone
    const { width: w, height: h, dpr } = this
    const canvas = document.createElement('canvas')
    canvas.width = this.back.canvas.width
    canvas.height = this.back.canvas.height
    const g = canvas.getContext('2d')
    g.scale(dpr, dpr)
    g.fillStyle = this.quiet ? this.colors.light : this.colors.paper
    const step = 7
    const reach = Math.hypot(w, h)
    g.beginPath()
    for (let u = -reach; u < reach; u += step) {
      for (let v = -reach; v < reach; v += step) {
        const x = w / 2 + u * 0.82 - v * 0.57
        const y = h / 2 + u * 0.57 + v * 0.82
        if (x < -step || y < -step || x > w + step || y > h + step) continue
        const k = this.quiet ? clamp((x / w) * 0.75 + (y / h) * 0.7 - 0.62) * 0.55 : clamp((y / h - 0.3) / 0.75)
        const r = k * step * 0.62
        if (r < 0.3) continue
        g.moveTo(x + r, y)
        g.arc(x, y, r, 0, TAU)
      }
    }
    g.fill()
    this.halftone = canvas
    return canvas
  }

  step(now: number, dt: number) {
    if (!this.width || !this.height) return
    // The opened panel hides the party during a run, so stop painting once it has.
    this.covered = this.running ? this.covered + dt : 0
    if (this.covered > 1.4) return
    if (this.born < 0) this.born = now
    this.speed += ((this.running ? 4.5 : this.aim.over ? 2.4 : 1) - this.speed) * Math.min(1, dt * 4)
    this.clock += dt
    const ease = Math.min(1, dt * 5)
    this.lean.x += (this.aim.x - this.lean.x) * ease
    this.lean.y += (this.aim.y - this.lean.y) * ease
    this.hover += ((this.aim.over ? 1 : 0) - this.hover) * Math.min(1, dt * 8)
    const slot = this.quiet ? 0 : Array.prototype.indexOf.call(this.host.parentElement?.children ?? [], this.host)
    const age = calm ? 9 : now - this.born - slot * 0.09
    this.host.style.setProperty('--px', this.lean.x.toFixed(3))
    this.host.style.setProperty('--py', this.lean.y.toFixed(3))
    this.advance(dt)
    this.drawBack(age)
    if (this.front) this.drawFront()
  }

  private spin = 0
  private advance(dt: number) {
    const [dx, dy] = DRIFT[this.element]
    this.spin += dt * this.speed
    for (const b of this.bursts) {
      if (b.fired || this.clock < b.at) continue
      b.fired = true
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * TAU + Math.random() * 0.3
        const v = 0.5 + Math.random() * 0.7
        this.pieces.push({
          // From a ring around the head, so the face stays clear
          x: 0.5 + (Math.sin(a) * 0.36 * this.height) / this.width,
          y: 0.45 - Math.cos(a) * 0.36,
          z: 0.2 + Math.random() * 0.7,
          spin: a,
          vx: Math.sin(a) * v,
          vy: -Math.cos(a) * v,
          life: 1,
        })
      }
    }
    this.bursts = this.bursts.filter((b) => this.clock - b.at < 1.6)
    const ratio = this.height / this.width
    for (const p of this.pieces) {
      p.spin += dt * (0.25 + p.z * 0.6) * this.speed
      if (p.life !== undefined) {
        p.x += p.vx * dt * ratio
        p.y += p.vy * dt
        p.vx *= 1 - dt * 2.2
        p.vy *= 1 - dt * 2.2
        p.life -= dt * 1.15
        continue
      }
      const v = (0.6 + p.z) * this.speed * dt
      p.x = wrap(p.x + (dx + Math.sin(this.clock * 0.6 + p.z * 9) * 0.006) * v * ratio)
      p.y = wrap(p.y + dy * v)
    }
    this.pieces = this.pieces.filter((p) => p.life === undefined || p.life > 0)
  }

  private piece(g: CanvasRenderingContext2D, p: Piece, depth: number) {
    const { width: w, height: h, colors } = this
    const size = h * (0.012 + 0.04 * p.z)
    const upright = this.element === 'hydro' || this.element === 'pyro'
    const turn = this.element === 'anemo' ? Math.sin(p.spin) * 0.4 : upright ? Math.sin(p.spin) * 0.25 : p.spin
    g.save()
    g.translate(p.x * w - this.lean.x * depth * p.z, p.y * h - this.lean.y * depth * 0.5 * p.z)
    g.rotate(turn)
    g.scale(size, size)
    g.globalAlpha *= p.life === undefined ? 1 : clamp(p.life * 1.6)
    g.fillStyle = colors.light
    g.fill(this.paths.lit)
    g.fillStyle = p.z > 0.5 ? colors.base : colors.ink
    g.fill(this.paths.shade)
    g.restore()
  }

  private drawBack(age: number) {
    const { back: g, width: w, height: h, dpr, colors, quiet } = this
    const cx = quiet ? w * 0.86 : w / 2
    const cy = quiet ? h * 0.34 : h * 0.47
    const unit = quiet ? Math.min(w, h) * 1.05 : h
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.globalAlpha = 1
    g.fillStyle = colors.paper
    g.fillRect(0, 0, w, h)
    if (quiet) {
      g.globalAlpha = 0.85 * clamp(age * 1.5)
      g.drawImage(this.dots(), 0, 0, w, h)
      g.globalAlpha = 1
    } else this.slab(g, cx, cy, age)
    this.rings(g, cx, cy, unit, age)

    g.save()
    g.beginPath()
    g.rect(0, 0, w, h)
    g.clip()
    g.globalAlpha = clamp(age * 1.6 - 0.5) * (quiet ? 0.5 : 1)
    for (const p of this.pieces) if (p.life === undefined && (quiet ? p.x > 0.74 : p.z < 0.62)) this.piece(g, p, 26)
    g.restore()

    // A band of light crossing now and then
    const sweep = ((this.clock * 0.13) % 1) * 3.2 - 1.1
    const x = sweep * w
    const light = g.createLinearGradient(x, 0, x + w * 0.3, h * 0.18)
    light.addColorStop(0, '#ffffff00')
    light.addColorStop(0.5, document.documentElement.classList.contains('dark') ? '#ffffff12' : '#ffffff4d')
    light.addColorStop(1, '#ffffff00')
    g.fillStyle = light
    if (!calm) g.fillRect(0, 0, w, h)

    for (const b of this.bursts) this.shock(g, cx, cy, h, this.clock - b.at)
  }

  /** The leaning field of colour behind the member, its edge cut to suit the element. */
  private slab(g: CanvasRenderingContext2D, cx: number, cy: number, age: number) {
    const { width: w, height: h, colors } = this
    const edge = EDGES[this.element]
    const kick = this.bursts.reduce((k, b) => (b.fired ? Math.max(k, Math.exp(-(this.clock - b.at) * 4)) : k), 0)
    const open = easeOut((age - 0.05) / 0.7)
    const half = w * (0.27 + 0.03 * this.hover + 0.06 * kick) * open
    const shift = -this.lean.x * 5
    const at = (y: number) => cx + shift - (y - cy) * SLANT
    const strip = (from: number, to: number, color: string, cut: number, grow: number) => {
      const reach = h * easeOut((age - grow) / 0.65)
      if (reach <= 0) return
      const cutAt = (y: number, side: number) => (cut ? edge(y + side * 40, this.spin) * cut : 0)
      g.fillStyle = color
      g.save()
      g.beginPath()
      g.rect(0, h - reach, w, reach)
      g.clip()
      g.beginPath()
      for (let y = 0; y <= h + 3; y += 3) g.lineTo(at(y) + to + cutAt(y, 1), y)
      for (let y = h + 3; y >= -3; y -= 3) g.lineTo(at(y) + from + cutAt(y, -1), y)
      g.closePath()
      g.fill()
      g.restore()
    }
    const cut = w * 0.032
    strip(-w * 0.5, -half + cut * 0.4, colors.paper2, 0, 0)
    strip(-half - w * 0.075, -half - w * 0.035, colors.light, cut, 0.16)
    strip(-half, half, colors.base, cut, 0)
    strip(half * 0.62, half, colors.ink, cut, 0.08)
    strip(half + w * 0.05, half + w * 0.062, colors.ink, 0, 0.24)
    g.globalAlpha = clamp(age * 1.4)
    g.drawImage(this.dots(), 0, 0, w, h)
    g.globalAlpha = 1
  }

  private rings(g: CanvasRenderingContext2D, cx: number, cy: number, unit: number, age: number) {
    const { colors, quiet, spin } = this
    const grow = easeOut((age - 0.25) / 0.9)
    if (grow <= 0) return
    g.save()
    g.translate(cx - this.lean.x * 9, cy - this.lean.y * 5)
    const arc = (r: number, line: number, color: string, turn: number, count: number, fill: number, alpha: number) => {
      g.strokeStyle = color
      g.lineWidth = line
      g.globalAlpha = alpha * (quiet ? 0.55 : 1)
      for (let i = 0; i < count; i++) {
        const a = turn + (i / count) * TAU
        g.beginPath()
        g.arc(0, 0, r * unit * (0.86 + 0.14 * grow), a, a + (TAU / count) * fill * grow)
        g.stroke()
      }
    }
    arc(0.43, 1.6, quiet ? colors.base : colors.paper, spin * 0.12, 2, 0.84, 0.95)
    arc(0.462, 0.9, quiet ? colors.ink : colors.light, -spin * 0.2, 4, 0.46, 1)
    arc(0.485, 4.5, colors.ink, spin * 0.32, 3, 0.05, 0.9)
    // Graduations, with a longer mark every sixth
    g.globalAlpha = quiet ? 0.4 : 0.75
    g.strokeStyle = quiet ? colors.ink : colors.paper
    g.lineWidth = 0.9
    g.beginPath()
    for (let i = 0; i < 72 * grow; i++) {
      const a = (i / 72) * TAU + spin * 0.05
      const [s, c] = [Math.sin(a), Math.cos(a)]
      const r = unit * 0.395
      const len = unit * (i % 6 ? 0.012 : 0.026)
      g.moveTo(s * r, c * r)
      g.lineTo(s * (r + len), c * (r + len))
    }
    g.stroke()
    // The emblem, traced in outline
    const scale = (unit * (quiet ? 0.66 : 0.98)) / 48
    g.rotate(Math.sin(spin * 0.09) * 0.16)
    g.scale(scale, scale)
    g.translate(-24, -24)
    g.globalAlpha = (quiet ? 0.5 : 0.42) * grow
    g.lineWidth = 1.1 / scale
    g.strokeStyle = quiet ? colors.base : colors.paper
    g.stroke(this.paths.emblem)
    g.restore()
  }

  private shock(g: CanvasRenderingContext2D, cx: number, cy: number, h: number, since: number) {
    if (since < 0) return
    const { colors } = this
    const fade = Math.exp(-since * 3)
    g.save()
    g.translate(cx, cy)
    g.globalAlpha = clamp(fade * 1.3)
    for (const [k, line, color] of [
      [1, 9, colors.paper],
      [0.82, 2, colors.ink],
    ] as const) {
      g.strokeStyle = color
      g.lineWidth = line * (0.35 + fade)
      g.beginPath()
      g.arc(0, 0, h * (0.2 + easeOut(since / 1.1) * 0.75) * k, 0, TAU)
      g.stroke()
    }
    g.fillStyle = colors.light
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU + (i % 3) * 0.12
      const near = h * (0.3 + since * 1.1)
      const far = near + h * (0.1 + (i % 4) * 0.06) * fade
      const w = 0.012 + (i % 3) * 0.008
      g.beginPath()
      g.moveTo(Math.sin(a) * far, Math.cos(a) * far)
      g.lineTo(Math.sin(a - w) * near, Math.cos(a - w) * near)
      g.lineTo(Math.sin(a + w) * near, Math.cos(a + w) * near)
      g.fill()
    }
    g.restore()
  }

  /** Large pieces pass in front of the portrait, which gives the banner its depth. */
  private drawFront() {
    const g = this.front
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    g.clearRect(0, 0, this.width, this.height)
    for (const p of this.pieces) {
      if (p.life === undefined && p.z < 0.62) continue
      // Kept to the sides, so faces stay clear
      const side = p.life === undefined ? clamp((Math.abs(p.x - 0.5) - 0.2) * 7) : 1
      if (!side) continue
      g.globalAlpha = side * 0.95
      this.piece(g, p, 60)
    }
    g.globalAlpha = 1
  }
}
