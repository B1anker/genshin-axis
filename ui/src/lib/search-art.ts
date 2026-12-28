/**
 * What the opened panel shows while a simulation runs: a dial with the party around it, drawn on canvas.
 * Every rotation the search measures flies in from its main damage dealer and leaves a bar as long as its DPS
 * is high. On top of that, each stage of the search has its own motion.
 */
import { MOTIFS } from './studio-art'

export type SearchMember = { id: string; element: string; src: string; emblem: string }
export type Trial = { driver: string; dps: number }
type Effect = 'lineup' | 'scan' | 'clock' | 'energy' | 'field' | 'finals' | 'film'

const EFFECTS: Record<string, Effect> = {
  initial: 'lineup',
  refine: 'lineup',
  observe: 'scan',
  timing: 'clock',
  adaptive: 'energy',
  policy: 'field',
  combine: 'lineup',
  retest: 'finals',
  sample: 'film',
}

type Seat = {
  element: string
  base: string
  light: string
  image: HTMLImageElement
  emblem: Path2D
  lit: Path2D
  shade: Path2D
  x: number
  y: number
  kick: number
}
type Bar = { seat: number; dps: number; size: number; flash: number; landed: boolean }
type Shot = { bar: number; t: number; best: boolean }
type Spark = { x: number; y: number; vx: number; vy: number; life: number; spin: number; size: number; seat: number }
type Wave = { x: number; y: number; t: number; size: number; color: string }

const TAU = Math.PI * 2
const TOP = -Math.PI / 2
const clamp = (v: number) => Math.min(1, Math.max(0, v))
const easeOut = (v: number) => 1 - (1 - clamp(v)) ** 4
const part = (v: number) => v - Math.floor(v)
/** Room for this many bars before they start to close up. */
const SLOTS = 60

export class SearchScene {
  private readonly g: CanvasRenderingContext2D
  private readonly seats: Seat[]
  private readonly ids: string[]
  private readonly weights = new Map<Effect, number>()
  private readonly cleanups: (() => void)[] = []
  private readonly effects: Record<Effect, (alpha: number) => void> = {
    lineup: (alpha) => this.lineup(alpha),
    scan: (alpha) => this.scan(alpha),
    clock: (alpha) => this.gears(alpha),
    energy: (alpha) => this.energy(alpha),
    field: (alpha) => this.field(alpha),
    finals: (alpha) => this.finals(alpha),
    film: (alpha) => this.film(alpha),
  }
  private bars: Bar[] = []
  private shots: Shot[] = []
  private sparks: Spark[] = []
  private waves: Wave[] = []
  private stage = ''
  private finalists = 0
  private stageDone = 0
  private percent = 0
  private shownPercent = 0
  private best = 0
  private slots = SLOTS
  private time = 0
  private open = false
  private idle = 0
  private frame = 0
  private last = 0
  private calm = false
  private w = 0
  private h = 0
  private cx = 0
  private cy = 0
  private r = 0

  constructor(
    private readonly canvas: HTMLCanvasElement,
    members: SearchMember[],
    /** One element per member that carries its colours. */
    swatches: ArrayLike<Element>,
  ) {
    this.g = canvas.getContext('2d')
    this.ids = members.map((m) => m.id)
    this.seats = members.map((m, i) => {
      const style = getComputedStyle(swatches[i])
      const image = new Image()
      image.addEventListener('load', () => this.wake())
      image.src = m.src
      const motif = MOTIFS[m.element] ?? MOTIFS.cryo
      return {
        element: m.element,
        base: style.getPropertyValue('--art').trim() || '#7a8a99',
        light: style.getPropertyValue('--art-light').trim() || '#d0dce8',
        image,
        emblem: new Path2D(m.emblem),
        lit: new Path2D(motif.lit),
        shade: new Path2D(motif.shade),
        x: 0,
        y: 0,
        kick: 0,
      }
    })
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => {
      this.calm = reduce.matches
      this.measure()
    }
    const resize = new ResizeObserver(sync)
    resize.observe(canvas)
    reduce.addEventListener('change', sync)
    this.cleanups.push(
      () => resize.disconnect(),
      () => reduce.removeEventListener('change', sync),
      () => cancelAnimationFrame(this.frame),
    )
    sync()
  }

  destroy() {
    for (const run of this.cleanups) run()
  }

  /** Clears the last run and starts moving. */
  start() {
    this.bars = []
    this.shots = []
    this.sparks = []
    this.waves = []
    this.weights.clear()
    this.stage = ''
    this.percent = this.shownPercent = this.best = this.time = 0
    this.slots = SLOTS
    this.open = true
    this.wake()
  }

  /** The panel is closing. A finished run gets one last flourish. */
  stop(finished: boolean) {
    if (!this.open) return
    this.open = false
    this.idle = 0
    if (finished && !this.calm) {
      this.percent = 1
      for (const [i, seat] of this.seats.entries()) {
        seat.kick = 1
        this.waves.push({ x: this.cx, y: this.cy, t: -i * 0.07, size: this.h * 0.95, color: seat.light })
        this.spray(i, this.cx, this.cy, 14, this.r * 3)
      }
    }
    this.wake()
  }

  update(progress: { stage: string; done: number; total: number; trials?: Trial[] }, percent: number) {
    this.percent = percent / 100
    this.stage = progress.stage
    this.stageDone = progress.done
    if (progress.stage === 'retest') this.finalists = progress.total
    const trials = progress.trials ?? []
    for (let i = this.bars.length; i < trials.length; i++) {
      const best = trials[i].dps > this.best
      if (best) this.best = trials[i].dps
      const seat = Math.max(0, this.ids.indexOf(trials[i].driver))
      this.bars.push({ seat, dps: trials[i].dps, size: 0, flash: 0, landed: this.calm })
      if (!this.calm) this.shots.push({ bar: i, t: 0, best })
    }
    this.wake()
  }

  private wake() {
    if (!this.frame) this.frame = requestAnimationFrame(this.tick)
  }

  private readonly tick = (ms: number) => {
    this.frame = 0
    const now = ms / 1000
    const dt = Math.min(0.05, now - this.last)
    this.last = now
    if (!this.open) this.idle += dt
    if (this.w && this.h) {
      this.advance(this.calm ? 1 : dt)
      this.draw()
    }
    if (!this.calm && (this.open || this.idle < 1.8)) this.wake()
  }

  private measure() {
    const { canvas } = this
    const dpr = Math.min(2, devicePixelRatio || 1)
    this.w = canvas.clientWidth
    this.h = canvas.clientHeight
    canvas.width = Math.max(1, Math.round(this.w * dpr))
    canvas.height = Math.max(1, Math.round(this.h * dpr))
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.cx = this.w / 2
    this.cy = this.h / 2
    this.r = Math.min(this.h * 0.36, this.w * 0.29)
    // Two members on each side, in party order from the top left
    const dx = Math.min(this.w / 2 - this.portrait - 10, this.r * 2.15)
    const dy = this.w < 560 ? this.h / 2 - this.portrait - 12 : this.h * 0.235
    for (const [i, seat] of this.seats.entries()) {
      seat.x = this.cx + (i % 3 ? 1 : -1) * dx
      seat.y = this.cy + (i < 2 ? -1 : 1) * dy
    }
    this.wake()
  }

  private get portrait() {
    return Math.min(this.h * 0.105, this.w * 0.1)
  }

  private angle(slot: number) {
    return TOP + ((slot + 0.5) / this.slots) * TAU
  }

  private spray(seat: number, x: number, y: number, count: number, speed: number) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU
      const v = speed * (0.3 + Math.random() * 0.7)
      const size = 3 + Math.random() * 7
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, spin: a, size, seat })
    }
  }

  private advance(dt: number) {
    const ease = (rate: number) => Math.min(1, dt * rate)
    this.time += this.calm ? 0 : dt
    this.shownPercent += (this.percent - this.shownPercent) * ease(5)
    this.slots += (Math.max(SLOTS, this.bars.length) - this.slots) * ease(4)
    const current = EFFECTS[this.stage]
    if (current && !this.weights.has(current)) this.weights.set(current, 0)
    for (const [effect, weight] of this.weights)
      this.weights.set(effect, weight + ((effect === current ? 1 : 0) - weight) * ease(4))

    for (const shot of this.shots) {
      shot.t += dt / 0.55
      if (shot.t < 1) continue
      const bar = this.bars[shot.bar]
      const seat = this.seats[bar.seat]
      const a = this.angle(shot.bar)
      const [x, y] = [this.cx + Math.cos(a) * this.r * 0.8, this.cy + Math.sin(a) * this.r * 0.8]
      bar.landed = true
      bar.flash = 1
      this.waves.push({ x, y, t: 0, size: this.r * 0.35, color: seat.light })
      this.spray(bar.seat, x, y, 5, this.r)
      if (!shot.best) continue
      seat.kick = 1
      this.waves.push({ x: this.cx, y: this.cy, t: 0, size: this.r * 2.3, color: '#ffffff' })
      this.spray(bar.seat, x, y, 16, this.r * 2.4)
    }
    this.shots = this.shots.filter((shot) => shot.t < 1)

    const landed = this.bars.filter((bar) => bar.landed)
    const low = Math.min(...landed.map((bar) => bar.dps))
    const span = Math.max(1, this.best - low)
    for (const bar of landed) {
      bar.size += (0.22 + 0.78 * clamp((bar.dps - low) / span) - bar.size) * ease(7)
      bar.flash = Math.max(0, bar.flash - dt * 1.8)
    }
    for (const seat of this.seats) seat.kick = Math.max(0, seat.kick - dt * 1.6)
    for (const wave of this.waves) wave.t += dt / 0.9
    this.waves = this.waves.filter((wave) => wave.t < 1)
    for (const s of this.sparks) {
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.vx *= 1 - dt * 2.6
      s.vy *= 1 - dt * 2.6
      s.spin += dt * 4
      s.life -= dt * 1.3
    }
    this.sparks = this.sparks.filter((s) => s.life > 0)
  }

  private draw() {
    const { g, w, h } = this
    g.clearRect(0, 0, w, h)
    g.lineCap = 'butt'
    this.backdrop()
    for (const [effect, weight] of this.weights) {
      if (weight < 0.01) continue
      g.save()
      g.globalAlpha = weight
      this.effects[effect](weight)
      g.restore()
    }
    this.dial()
    this.drawBars()
    for (const wave of this.waves) this.ring(wave.x, wave.y, easeOut(wave.t) * wave.size, 1 - clamp(wave.t), wave.color)
    for (const shot of this.shots) this.drawShot(shot)
    for (const [i] of this.seats.entries()) this.drawSeat(i)
    for (const s of this.sparks) this.shard(this.seats[s.seat], s.x, s.y, s.size, s.spin, s.life)
  }

  /** Two faint counter-turning rings and light streaming inwards. */
  private backdrop() {
    const { g, cx, cy, r, time } = this
    g.save()
    g.translate(cx, cy)
    g.strokeStyle = '#ffffff'
    for (const [k, turn, count, fill] of [
      [1.32, 0.09, 6, 0.7],
      [1.5, -0.06, 3, 0.86],
      [1.95, 0.04, 8, 0.4],
    ]) {
      g.globalAlpha = 0.13
      g.lineWidth = 1
      for (let i = 0; i < count; i++) {
        const a = time * turn * 3 + (i / count) * TAU
        g.beginPath()
        g.arc(0, 0, r * k, a, a + (TAU / count) * fill)
        g.stroke()
      }
    }
    for (let i = 0; i < 46; i++) {
      const seed = part(i * 0.618)
      const near = 1 - part(time * (0.25 + seed * 0.35) + seed * 7)
      const a = i * 2.4
      const from = r * (1.25 + near * 2.2)
      g.globalAlpha = 0.3 * (1 - near) * clamp(near * 6)
      g.lineWidth = 1 + seed
      g.beginPath()
      g.moveTo(Math.cos(a) * from, Math.sin(a) * from)
      g.lineTo(Math.cos(a) * (from + r * 0.22), Math.sin(a) * (from + r * 0.22))
      g.stroke()
    }
    g.restore()
  }

  /** The progress ring: one stretch of colour per member, and a diamond at its head. */
  private dial() {
    const { g, cx, cy, r } = this
    const done = this.shownPercent
    g.save()
    g.translate(cx, cy)
    g.fillStyle = '#0b0f19d9'
    g.beginPath()
    g.arc(0, 0, r * 1.09, 0, TAU)
    g.fill()
    g.lineWidth = r * 0.05
    g.strokeStyle = '#ffffff24'
    g.beginPath()
    g.arc(0, 0, r * 1.09, 0, TAU)
    g.stroke()
    const share = 1 / this.seats.length
    for (const [i, seat] of this.seats.entries()) {
      const to = Math.min(done, (i + 1) * share)
      if (to <= i * share) break
      g.strokeStyle = seat.base
      g.beginPath()
      g.arc(0, 0, r * 1.09, TOP + i * share * TAU, TOP + to * TAU)
      g.stroke()
    }
    const a = TOP + done * TAU
    const head = this.seats[Math.min(this.seats.length - 1, Math.floor(done * this.seats.length))]
    const [x, y] = [Math.cos(a) * r * 1.09, Math.sin(a) * r * 1.09]
    const pulse = 0.85 + 0.15 * Math.sin(this.time * 6)
    const halo = g.createRadialGradient(x, y, 0, x, y, r * 0.3 * pulse)
    halo.addColorStop(0, head.light)
    halo.addColorStop(1, head.light.slice(0, 7) + '00')
    g.fillStyle = halo
    g.fillRect(x - r * 0.3, y - r * 0.3, r * 0.6, r * 0.6)
    this.diamond(x, y, r * 0.07, '#ffffff')
    g.restore()
  }

  private drawBars() {
    const { g, cx, cy, r, slots } = this
    const finals = this.weights.get('finals') ?? 0
    const film = this.weights.get('film') ?? 0
    const cut = finals + film > 0.01 ? this.cutoff() : 0
    const width = Math.min(r * 0.075, ((TAU * r * 0.56) / slots) * 0.62)
    g.save()
    g.translate(cx, cy)
    g.strokeStyle = '#ffffff1f'
    g.lineWidth = 1
    g.beginPath()
    g.arc(0, 0, r * 0.54, 0, TAU)
    g.stroke()
    for (const [i, bar] of this.bars.entries()) {
      if (!bar.landed) continue
      const best = bar.dps === this.best
      const out = bar.dps < cut
      const beat = finals * (out ? 0 : 0.5 + 0.5 * Math.sin(this.time * 9 - i))
      const a = this.angle(i)
      const from = r * 0.56
      const to = from + r * (0.42 * bar.size + 0.05 * bar.flash + 0.03 * beat)
      const seat = this.seats[bar.seat]
      g.globalAlpha = out ? 1 - 0.82 * Math.max(finals, film) : 1
      g.lineWidth = width
      g.strokeStyle = best || bar.flash > 0.5 ? '#ffffff' : bar.flash > 0 || beat > 0.6 ? seat.light : seat.base
      g.beginPath()
      g.moveTo(Math.cos(a) * from, Math.sin(a) * from)
      g.lineTo(Math.cos(a) * to, Math.sin(a) * to)
      g.stroke()
    }
    g.restore()
  }

  /** The DPS a bar needs to be among those that are measured again. */
  private cutoff() {
    const sorted = this.bars.map((bar) => bar.dps).sort((a, b) => b - a)
    return sorted[Math.min(sorted.length, Math.max(1, this.finalists)) - 1] ?? 0
  }

  /** A rotation on its way from its main damage dealer to its place on the dial. */
  private drawShot(shot: Shot) {
    const { g, cx, cy, r } = this
    const bar = this.bars[shot.bar]
    const seat = this.seats[bar.seat]
    const a = this.angle(shot.bar)
    const [tx, ty] = [cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8]
    // Bends outwards, away from the line between the two ends
    const [mx, my] = [(seat.x + tx) / 2 + (ty - seat.y) * 0.45, (seat.y + ty) / 2 - (tx - seat.x) * 0.45]
    const at = (t: number) => {
      const k = clamp(t) ** 1.7
      return [
        (1 - k) ** 2 * seat.x + 2 * k * (1 - k) * mx + k * k * tx,
        (1 - k) ** 2 * seat.y + 2 * k * (1 - k) * my + k * k * ty,
      ]
    }
    g.save()
    g.lineCap = 'round'
    for (let i = 0; i < 12; i++) {
      const [x0, y0] = at(shot.t - i * 0.028)
      const [x1, y1] = at(shot.t - (i + 1) * 0.028)
      g.globalAlpha = (1 - i / 12) * 0.9
      g.lineWidth = (shot.best ? 9 : 6) * (1 - i / 12)
      g.strokeStyle = i < 2 ? '#ffffff' : i < 6 ? seat.light : seat.base
      g.beginPath()
      g.moveTo(x0, y0)
      g.lineTo(x1, y1)
      g.stroke()
    }
    g.restore()
    const [x, y] = at(shot.t)
    this.shard(seat, x, y, shot.best ? 15 : 10, shot.t * 9, 1)
  }

  private drawSeat(i: number) {
    const { g, time } = this
    const seat = this.seats[i]
    const size = this.portrait * (1 + 0.18 * easeOut(seat.kick) + 0.08 * this.focus(i))
    g.save()
    g.translate(seat.x, seat.y)
    g.fillStyle = seat.base
    g.beginPath()
    g.arc(0, 0, size, 0, TAU)
    g.fill()
    g.save()
    g.clip()
    if (seat.image.complete && seat.image.naturalWidth) g.drawImage(seat.image, -size, -size, size * 2, size * 2)
    else {
      g.scale(size / 30, size / 30)
      g.translate(-24, -24)
      g.fillStyle = '#ffffff'
      g.fill(seat.emblem, 'evenodd')
    }
    g.restore()
    g.lineWidth = 3
    g.strokeStyle = seat.kick > 0.4 ? '#ffffff' : seat.light
    g.beginPath()
    g.arc(0, 0, size + 3, 0, TAU)
    g.stroke()
    g.lineWidth = 1.5
    g.globalAlpha = 0.7
    for (let k = 0; k < 2; k++) {
      g.beginPath()
      g.arc(0, 0, size + 9, time * 0.8 + k * Math.PI, time * 0.8 + k * Math.PI + 1.9)
      g.stroke()
    }
    g.restore()
  }

  /** Which member has the field in the stages that pass it around, as 0…1. */
  private focus(i: number) {
    const pass = Math.max(this.weights.get('lineup') ?? 0, this.weights.get('field') ?? 0)
    const speed = (this.weights.get('field') ?? 0) > 0.5 ? 0.9 : 2.4
    const turn = part((this.time * speed) / this.seats.length) * this.seats.length
    return Math.floor(turn) === i ? pass * Math.sin(part(turn) * Math.PI) : 0
  }

  /** Comparing rotations: the field is handed from member to member, as in a rotation. */
  private lineup(alpha: number) {
    const { g, seats, time } = this
    const turn = part((time * 2.4) / seats.length) * seats.length
    const from = seats[Math.floor(turn) % seats.length]
    const to = seats[(Math.floor(turn) + 1) % seats.length]
    g.strokeStyle = '#ffffff'
    g.globalAlpha = 0.16 * alpha
    g.lineWidth = 1
    g.setLineDash([3, 7])
    g.beginPath()
    for (const seat of seats) g.lineTo(seat.x, seat.y)
    g.closePath()
    g.stroke()
    g.setLineDash([])
    const k = easeOut(part(turn))
    const trail = g.createLinearGradient(from.x, from.y, to.x, to.y)
    trail.addColorStop(0, from.base.slice(0, 7) + '00')
    trail.addColorStop(1, to.light)
    g.globalAlpha = alpha * (1 - part(turn) ** 3)
    g.strokeStyle = trail
    g.lineWidth = 5
    g.beginPath()
    g.moveTo(from.x, from.y)
    g.lineTo(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k)
    g.stroke()
  }

  /** Frame-by-frame diagnosis: a radar beam that lights up each member it passes. */
  private scan(alpha: number) {
    const { g, cx, cy, r, time } = this
    const a = time * 2.6
    const reach = Math.hypot(this.w, this.h) / 2
    for (let i = 0; i < 26; i++) {
      g.globalAlpha = alpha * 0.17 * (1 - i / 26) ** 2
      g.fillStyle = '#7fe0ff'
      g.beginPath()
      g.moveTo(cx, cy)
      g.arc(cx, cy, reach, a - (i + 1) * 0.035, a - i * 0.035)
      g.fill()
    }
    g.globalAlpha = alpha * 0.9
    g.strokeStyle = '#c9f4ff'
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(cx, cy)
    g.lineTo(cx + Math.cos(a) * reach, cy + Math.sin(a) * reach)
    g.stroke()
    for (const seat of this.seats) {
      const behind = part((a - Math.atan2(seat.y - cy, seat.x - cx)) / TAU)
      const lit = clamp(1 - behind * 2.2)
      const size = this.portrait * (1.35 + behind * 0.9)
      g.globalAlpha = alpha * lit
      g.strokeStyle = seat.light
      g.lineWidth = 2.5
      // Corner brackets around what was found
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        g.beginPath()
        g.moveTo(seat.x + sx * size, seat.y + sy * size * 0.6)
        g.lineTo(seat.x + sx * size, seat.y + sy * size)
        g.lineTo(seat.x + sx * size * 0.6, seat.y + sy * size)
        g.stroke()
      }
    }
    this.ring(cx, cy, r * (1.1 + part(time * 0.7) * 1.6), (1 - part(time * 0.7)) * alpha, '#7fe0ff')
  }

  /** Time that advances in quarter-second ticks. */
  private ticks(k: number) {
    const beat = this.time * 4
    return (Math.floor(beat) + easeOut(part(beat) * 1.6)) * k
  }
  private hand(angle: number, from: number, to: number, line: number, color: string) {
    const { g, cx, cy } = this
    g.strokeStyle = color
    g.lineWidth = line
    g.beginPath()
    g.moveTo(cx + Math.cos(angle) * from, cy + Math.sin(angle) * from)
    g.lineTo(cx + Math.cos(angle) * to, cy + Math.sin(angle) * to)
    g.stroke()
  }
  /** Timing: gears that turn tick by tick, and clock hands beyond the dial. */
  private gears(alpha: number) {
    const { r } = this
    const tick = this.ticks(TAU / 60)
    this.gear(this.cx, this.cy, r * 1.42, 60, tick, 0.34 * alpha, '#ffd98a')
    this.gear(this.cx - r * 2.05, this.cy, r * 0.5, 21, -tick * 2.86, 0.26 * alpha, '#ffd98a')
    this.gear(this.cx + r * 2.05, this.cy, r * 0.5, 21, -tick * 2.86 + 0.15, 0.26 * alpha, '#ffd98a')
    this.g.globalAlpha = alpha
    this.hand(TOP + tick, r * 1.14, r * 1.62, 4, '#ffffff')
    this.hand(TOP + tick / 12, r * 1.14, r * 1.4, 8, '#ffd98a')
    const beat = part(this.time * 4)
    this.ring(this.cx, this.cy, r * (1.42 + beat * 0.12), (1 - beat) * 0.7 * alpha, '#ffd98a')
  }

  private gear(x: number, y: number, radius: number, teeth: number, turn: number, alpha: number, color: string) {
    const { g } = this
    const depth = (radius * TAU) / teeth / 2
    g.save()
    g.translate(x, y)
    g.rotate(turn)
    g.globalAlpha = alpha
    g.strokeStyle = color
    g.lineWidth = 2
    g.beginPath()
    for (let i = 0; i < teeth; i++) {
      for (const [k, out] of [
        [0, 0],
        [0.2, 1],
        [0.5, 1],
        [0.7, 0],
      ]) {
        const a = ((i + k) / teeth) * TAU
        const d = radius + out * depth
        g.lineTo(Math.cos(a) * d, Math.sin(a) * d)
      }
    }
    g.closePath()
    g.stroke()
    g.beginPath()
    g.arc(0, 0, radius * 0.86, 0, TAU)
    g.stroke()
    g.restore()
  }

  /** Energy: particles pass between members and fill the ring around whoever catches them. */
  private energy(alpha: number) {
    const { g, seats, time, cx, cy } = this
    for (const [i, seat] of seats.entries()) {
      const to = seats[(i + 1 + Math.floor(time / 1.6)) % seats.length]
      if (to !== seat) {
        const [mx, my] = [cx + ((seat.x + to.x) / 2 - cx) * 1.5, cy + ((seat.y + to.y) / 2 - cy) * 1.9]
        for (let n = 0; n < 7; n++) {
          const k = part(time / 1.6) * 1.5 - n * 0.075
          if (k <= 0 || k >= 1) continue
          const x = (1 - k) ** 2 * seat.x + 2 * k * (1 - k) * mx + k * k * to.x
          const y = (1 - k) ** 2 * seat.y + 2 * k * (1 - k) * my + k * k * to.y
          g.globalAlpha = alpha * (1 - n / 9)
          this.shard(seat, x, y, 15 - n * 1.4, time * 5 + n, alpha)
        }
      }
      g.globalAlpha = alpha
      g.strokeStyle = seat.light
      g.lineWidth = 5
      g.beginPath()
      g.arc(seat.x, seat.y, this.portrait + 15, TOP, TOP + part(time * 0.31 + i * 0.27) * TAU)
      g.stroke()
    }
  }

  /** Openers and field time: one member at a time holds the field while their time runs down. */
  private field(alpha: number) {
    const { g, cx, cy, r, seats, time } = this
    const turn = part((time * 0.9) / seats.length) * seats.length
    const seat = seats[Math.floor(turn) % seats.length]
    const left = 1 - part(turn)
    const side = Math.atan2(seat.y - cy, seat.x - cx)
    const beam = g.createLinearGradient(cx, cy, seat.x, seat.y)
    beam.addColorStop(0, seat.base.slice(0, 7) + '00')
    beam.addColorStop(1, seat.base.slice(0, 7) + 'b3')
    g.fillStyle = beam
    g.globalAlpha = alpha * clamp(left * 4)
    g.beginPath()
    g.moveTo(cx, cy)
    g.arc(cx, cy, Math.hypot(seat.x - cx, seat.y - cy) + this.portrait * 1.6, side - 0.24, side + 0.24)
    g.fill()
    g.strokeStyle = '#ffffff'
    g.lineWidth = 6
    g.beginPath()
    g.arc(seat.x, seat.y, this.portrait + 16, TOP, TOP + left * TAU)
    g.stroke()
    g.strokeStyle = seat.light
    g.lineWidth = 3
    g.beginPath()
    g.arc(cx, cy, r * 1.24, TOP, TOP + left * TAU)
    g.stroke()
  }

  /** The finals: the field closes in on the few bars that are measured again. */
  private finals(alpha: number) {
    const { g, cx, cy, r, time } = this
    const pulse = part(time * 1.4)
    g.strokeStyle = '#ffffff'
    for (const [k, turn, line] of [
      [1.28, time * 1.3, 5],
      [1.44, -time * 0.9, 2.5],
    ]) {
      g.lineWidth = line
      g.globalAlpha = alpha * 0.85
      for (let i = 0; i < 4; i++) {
        g.beginPath()
        g.arc(cx, cy, r * k, turn + (i / 4) * TAU, turn + (i / 4) * TAU + 0.5)
        g.stroke()
      }
    }
    this.ring(cx, cy, r * (2.1 - 0.9 * easeOut(pulse)), pulse * (1 - pulse) * 3 * alpha, '#ffffff')
    const cut = this.cutoff()
    let n = 0
    for (const [i, bar] of this.bars.entries()) {
      if (bar.dps < cut) continue
      const a = this.angle(i)
      const color = n++ < this.stageDone ? '#ffffff' : this.seats[bar.seat].light
      g.globalAlpha = alpha
      this.diamond(cx + Math.cos(a) * r * 1.19, cy + Math.sin(a) * r * 1.19, r * 0.035, color)
    }
  }

  /** The timeline: one lane per member is written from left to right behind the dial. */
  private film(alpha: number) {
    const { g, w, cy, h, seats, time } = this
    const head = part(time * 0.55) * (w + 80)
    const lane = h * 0.085
    for (const [i, seat] of seats.entries()) {
      const y = cy + (i - (seats.length - 1) / 2) * lane * 1.5
      let x = -part(i * 0.37) * 40
      for (let n = 0; x < head; n++) {
        const width = 14 + part(n * 0.618 + i * 0.29) * 70
        if (n % 3 !== i % 3) {
          g.globalAlpha = alpha * (0.25 + 0.6 * clamp(1 - (head - x) / (w * 0.7)))
          g.fillStyle = n % 2 ? seat.base : seat.light
          g.fillRect(x, y - lane / 2, Math.min(width, head - x), lane)
        }
        x += width + 5
      }
    }
    g.globalAlpha = alpha
    g.fillStyle = '#ffffff'
    g.fillRect(head, 0, 3, h)
  }

  private ring(x: number, y: number, radius: number, alpha: number, color: string) {
    if (radius <= 0 || alpha <= 0) return
    const { g } = this
    g.save()
    g.globalAlpha = clamp(alpha)
    g.strokeStyle = color
    g.lineWidth = 1 + 5 * alpha
    g.beginPath()
    g.arc(x, y, radius, 0, TAU)
    g.stroke()
    g.restore()
  }

  private diamond(x: number, y: number, size: number, color: string) {
    const { g } = this
    g.fillStyle = color
    g.beginPath()
    g.moveTo(x, y - size)
    g.lineTo(x + size, y)
    g.lineTo(x, y + size)
    g.lineTo(x - size, y)
    g.fill()
  }

  /** A small piece of a member's element. */
  private shard(seat: Seat, x: number, y: number, size: number, turn: number, alpha: number) {
    const { g } = this
    g.save()
    g.translate(x, y)
    g.rotate(turn)
    g.scale(size, size)
    g.globalAlpha *= clamp(alpha * 1.5)
    g.fillStyle = '#ffffff'
    g.fill(seat.lit)
    g.fillStyle = seat.light
    g.fill(seat.shade)
    g.restore()
  }
}
