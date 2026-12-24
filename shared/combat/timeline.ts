import { dec, fmt } from '../format.ts'
import { elementNames } from '../labels.ts'

const seq: Record<string, string> = {
  hold: '长按战技',
  attack: '普攻',
  skill: '战技',
  burst: '爆发',
  charge: '重击',
  aim: '瞄准',
  swap: '切人',
  dash: '冲刺',
  jump: '跳跃',
  high_plunge: '高空下落',
  low_plunge: '低空下落',
  special_skill: '特殊战技',
  walk: '移动',
  wait: '等待',
}
const code: Record<string, string> = {
  hold: '长E',
  attack: 'A',
  skill: 'E',
  burst: 'Q',
  charge: '重',
  aim: '瞄',
  swap: '切',
  dash: '冲',
  jump: '跳',
  high_plunge: '下落',
  low_plunge: '下落',
  special_skill: '特E',
  walk: '移',
  wait: '等',
}
seq.final = '终结劈'
code.final = '劈'
seq.danica_entry = '护持之志（切入自动开盾）'
code.danica_entry = '自动盾'
seq.danica_guard = '护持之志（E开盾）'
code.danica_guard = 'E开盾'
for (let slot = 1; slot <= 4; slot++) {
  seq['unseal' + slot] = '裁灭 · 第 ' + slot + ' 位'
  code['unseal' + slot] = '裁' + slot
}
const resistance = ['def', 'pyro', 'hydro', 'dendro', 'electro', 'cryo', 'anemo', 'geo', 'physical']
const clock = (f) => (f / 60).toFixed(2) + 's'
const pct = (v) => (v * 100).toFixed(1) + '%'
const visible = (e, start, end) => e.start < end && e.end > start

// The recorder stores a new value only when a panel changes. Never take a
// later value for an earlier frame, or interpolate between changes.
export function atFrame(series, frame) {
  let l = 0,
    r = series.length
  while (l < r) {
    const mid = (l + r) >>> 1
    if (series[mid].frame <= frame) l = mid + 1
    else r = mid
  }
  return series[l - 1]?.data
}

const actionKey = (a) => a.variant ?? a.action
export const actionTitle = (a, chars?) => {
  const k = actionKey(a)
  if (chars && /^unseal([1-4])$/.test(k)) {
    const who = chars[Number(k[6]) - 1]?.name
    if (who) return '裁灭 · ' + who
  }
  return seq[k] ?? a.action
}
const shortAction = (a) => code[actionKey(a)] ?? a.action

export function collapseActions(actions) {
  const moves = []
  for (const a of actions) {
    const tail = moves.at(-1)
    if (tail && actionKey(tail) === actionKey(a)) tail.frames.push(a.frame)
    else moves.push({ action: a.action, variant: a.variant, frames: [a.frame] })
  }
  return moves
}

export function turns(actions, total) {
  const groups = []
  for (const a of actions) {
    if (a.frame >= total) continue
    let g = groups.at(-1)
    if (!g || g.index !== a.index || a.action === 'swap') {
      if (g) g.end = a.frame
      g = { index: a.index, start: a.frame, end: total, actions: [] }
      groups.push(g)
    }
    if (a.action !== 'swap') g.actions.push(a)
  }
  return groups
}

export function turnLabel(turn, start = 0, end = Infinity) {
  const actions = turn.actions.filter((a) => a.frame >= start && a.frame < end)
  if (!actions.length) {
    const last = turn.actions.findLast((a) => a.frame < start)
    return last ? '续' + shortAction(last) : '切'
  }
  return collapseActions(actions)
    .map((m) => shortAction(m) + (m.frames.length > 1 ? '×' + m.frames.length : ''))
    .join(' ')
}

export function effectRows(effects, start, end) {
  const map = new Map()
  for (const e of effects) {
    if (!visible(e, start, end)) continue
    const key = [e.kind, e.source, e.label].join('/')
    if (!map.has(key)) map.set(key, { ...e, items: [], spans: [] })
    const row = map.get(key),
      last = row.spans.at(-1)
    row.items.push(e)
    // Merge only the visual coverage. Ownership and stack amounts still
    // come from the exact underlying interval when the pointer moves.
    const instant = e.end - e.start === 1
    if (last && !instant && !last.instant && e.start <= last.end) last.end = Math.max(e.end, last.end)
    else if (!instant || !last || last.start !== e.start) row.spans.push({ start: e.start, end: e.end, instant })
  }
  return [...map.values()].sort((a, b) => a.start - b.start)
}

// The hit that applies a shred can resolve before that debuff exists.
// Compare the actual hit log with the end-of-frame sample, even when
// several hits or different targets share the exact same frame.
export function resistanceNotes(trace, f, hits = []) {
  const notes = new Set()
  for (const hit of hits) {
    if (hit.frame !== f || !Number.isFinite(hit.calc?.res)) continue
    const slot = resistance.indexOf(hit.element)
    const series = trace?.enemies?.[hit.target]
    if (slot < 1 || !series) continue
    const last = atFrame(series, f)?.[slot]
    if (!Number.isFinite(last) || Math.abs(last - hit.calc.res) < 1e-7) continue
    const target = Object.keys(trace.enemies).length > 1 ? '目标 ' + hit.target + ' · ' : ''
    notes.add(
      target +
        elementNames[hit.element] +
        '抗在命中时为 ' +
        dec(hit.calc.res * 100) +
        '%，帧末为 ' +
        dec(last * 100) +
        '%。',
    )
  }
  return [...notes].join(' ')
}

// Observed damage in the displayed replay, not the marginal gain of an
// effect. In particular, one detonation can hit several enemies.
export function mechanicBreakdown(sample, chars, seconds) {
  const rows = []
  // Several party shields can coexist. Count the union of real windows
  // in this replay, never the sum of durations or a defensive stance.
  const shields = sample.effects.filter((e) => e.shield && e.start < seconds * 60).sort((a, b) => a.start - b.start)
  if (shields.length) {
    let covered = 0,
      until = 0
    for (const s of shields) {
      const end = Math.min(seconds * 60, s.end)
      covered += Math.max(0, end - Math.max(s.start, until))
      until = Math.max(until, end)
    }
    const frame = shields[0].start
    rows.push({ frame, label: '首次上盾 ' + clock(frame) + ' · 全场覆盖 ' + pct(covered / (seconds * 60)) })
  }
  const seals = new Set(sample.effects.filter((e) => e.key === 'anastasya-sealed').map((e) => e.start))
  if (seals.size) rows.push({ frame: [...seals][0], label: '封存 ' + seals.size + ' 次' })
  for (const [id, prefix, title] of [
    ['anastasya', 'Doom ', '裁灭'],
    ['anastasya', 'Triumph', '凯旋'],
    ['danica', 'Storm Anchor Normal', '强化普攻'],
    ['danica', 'Will to Purge', '荡除之志'],
    [null, 'Stellar Swirl Detonation', '风旋引爆'],
  ]) {
    const hits = sample.hits.filter(
      (h) => (!id || chars[h.index]?.id === id) && h.ability.startsWith(prefix) && h.frame < seconds * 60,
    )
    if (!hits.length) continue
    const count = id ? 0 : sample.effects.filter((e) => e.detonation).length
    const dps = hits.reduce((sum, h) => sum + h.damage, 0) / seconds
    const label = title + (count ? ' ' + count + ' 次' : '') + ' · ' + hits.length + ' 命中 · ' + fmt(dps) + ' DPS'
    rows.push({ frame: hits[0].frame, label })
  }
  return rows
}

// Separate close timestamps vertically without moving or merging any hit.
// Positions in xs are sorted, in CSS pixels relative to this page's ruler.
export function hitLevels(xs, spacing) {
  const ends = []
  const levels = xs.map((x) => {
    const free = ends.findIndex((end) => x >= end)
    const level = free < 0 ? ends.length : free
    ends[level] = x + spacing
    return level
  })
  return { depth: ends.length, levels }
}
