// Native single-target replays. The recording never supplies damage, crit or
// proc inputs to the engine. The frozen tier only selects which output to read.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { abilityName } from '../../shared/combat/ability-names.ts'
import { observeVideo, traceVideo } from '../validate-video.ts'
import { align } from './hit-replay.ts'
import { cases as ice } from './ice.ts'
import type { Observer } from './probe.ts'
import { p12 } from './swirl-p12.ts'

type Control = {
  id: string
  config: string
  source: string
  metrics: Record<string, number>
  details: string[]
  marks: Record<string, number>
}

const fixture = (path: string) => readFileSync(join(import.meta.dir, '../..', path), 'utf8')
const data = (name: string) => fixture('examples/validation/field-controls/' + name)
const seed = 730003
const actors = {
  odette: '奥黛塔',
  sandrone: '桑多涅',
  anastasya: '冰神',
  luminecryo: '冰荧',
  danica: '达妮卡',
  alyosha: '阿罗夏',
  vesna: '薇斯纳',
}
const pulses = [1, 6, 9, 8, 10, 9, 9, 10, 9, 8, 8, 10, 10, 9, 10, 9, 8, 6, 10, 9, 9, 7, 10]
const rounds = {
  cuts: [0, 24, 43, 62, 82, 101, 120],
  hits: [67, 57, 67, 57, 67, 52],
  bursts: [35.61, 72.96, 111.93],
  pinions: p12.pinions,
  swirls: p12.swirls,
  detonations: p12.detonations,
  damage: p12.bursts,
  counts: p12.counts,
}
function control(id, config, source, observations): Control {
  const hash = createHash('sha256').update(JSON.stringify(observations)).digest('hex')
  return { id, config, source: source + ' #' + hash, metrics: {}, details: [], marks: {} }
}

type Reading = {
  id: string
  t: number
  ability: string
  damage: number
  missed: number
  offsets: number[]
  compared?: number
}

const sum = (values: number[]) => values.reduce((s, v) => s + v, 0)
const error = (r: Reading) => (r.compared === undefined ? 0 : Math.abs(r.compared - r.damage))
const describe = (r: Reading) =>
  `${r.t.toFixed(2)} 秒 ${actors[r.id]} ${r.ability
    .split('|')
    .map((a) => abilityName(r.id, a))
    .join('、')}`
function score(c: Control, readings: Reading[], extras?: string[]) {
  for (const [id, rows] of Object.entries(Object.groupBy(readings, (r) => r.id))) {
    const missing = sum(rows.map((r) => r.missed))
    const timing = rows.flatMap((r) => r.offsets)
    const damage = rows.map(error)
    const m = c.metrics
    m[id + '.missing'] = missing
    // P1 labels only some contacts, so unmatched simulated hits tell us nothing there.
    if (extras) m[id + '.extra'] = extras.filter((x) => x === id).length
    m[id + '.frames'] = Math.round(sum(timing))
    m[id + '.maxFrames'] = Math.round(Math.max(0, ...timing))
    m[id + '.damage'] = Math.round(sum(damage))
    m[id + '.maxDamage'] = Math.round(Math.max(...damage))
    const count =
      `${actors[id]} ${timing.length}/${timing.length + missing} 击` + (extras ? `，额外 ${m[id + '.extra']}` : '')
    c.details.push(`${count}，同档绝对误差合计 ${m[id + '.damage']}，最大时差 ${m[id + '.maxFrames']} 帧`)
  }
  for (const [i, r] of readings.entries()) {
    const key = r.t.toFixed(2) + '/' + r.id + '/' + i
    // Reserve a full timing window and the full HUD value for a missing
    // contact, so resolving it does not turn a fake zero error into a regression.
    c.marks[key + '.miss'] = r.missed
    c.marks[key + '.frames'] = Math.round(sum(r.offsets)) + r.missed * (extras ? 60 : 120)
    c.marks[key + '.damage'] = r.missed ? r.damage : Math.round(error(r))
  }
  const outliers = readings.filter((r) => r.missed || error(r) > r.damage * 0.01 || r.offsets.some((f) => f > 6))
  c.metrics.outliers = outliers.length
  const first = outliers[0]
  if (first) {
    const diff = first.missed
      ? `缺 ${first.missed} 击`
      : `实测 ${first.damage}，模拟 ${Math.round(first.compared)}，最大时差 ${Math.max(...first.offsets).toFixed(1)} 帧`
    c.details.push(`最早缺击或偏差超 1% 或 6 帧的标注在 ${describe(first)}，${diff}`)
  }
}

function iceControl(binary: Observer) {
  const input = ice[0]
  const c = control('ice-p1', input.config, input.url, [input.hits, input.seed, input.duration])
  const rows = observeVideo(input, binary)
    .hits.toSorted((a, b) => a.t - b.t)
    .map((h) => ({
      ...h,
      missed: h.status === 'matched' ? 0 : 1,
      offsets: h.status === 'matched' ? [Math.abs(h.offset * 60)] : [],
    }))
  score(c, rows)
  const missing = rows.filter((r) => r.missed)
  c.details.push(
    'P1 ' +
      (rows.length - missing.length) +
      '/' +
      rows.length +
      ' 条固定标注匹配' +
      (missing.length ? '，未匹配 ' + missing.map((r) => r.t + ' 秒').join('、') : ''),
  )
  return c
}

// A single HUD delta may contain several contacts. Split before alignment
// and reassemble afterwards. Never redistribute an aggregate by prediction.
function support(c: Control, table: string, hits: any[], roster: string[], board: Record<string, number>) {
  const groups = table
    .trimEnd()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => {
      const [time, id, ability, value, tier] = line.split('\t')
      const parts = ability.split('|')
      if (!(id in board) || !(+value > 0) || !(+time >= 0) || !/^[01?]+$/.test(tier) || tier.length !== parts.length)
        throw Error('请核对实机标注 ' + line)
      return { id, t: +time, ability, damage: +value, tier, parts }
    })
  const rows = groups.flatMap((g) => g.parts.map((ability) => ({ t: g.t, id: g.id, ability })))
  for (const [id, total] of Object.entries(board)) {
    const gap = total - sum(groups.filter((g) => g.id === id).map((g) => g.damage))
    if (gap < 0 || gap >= rows.filter((h) => h.id === id).length)
      throw Error('实机分段之和与计分板不符 ' + c.id + ' ' + id)
  }
  const { pairs, extras } = align(
    rows,
    hits.filter((h) => roster[h.index] in board),
    60,
    roster,
  )
  let i = 0
  const readings = groups.map((g) => {
    const linked = pairs.slice(i, i + g.parts.length)
    i += g.parts.length
    const matched = linked.filter(Boolean)
    const missed = linked.length - matched.length
    const compared =
      missed || g.tier.includes('?')
        ? undefined
        : sum(linked.map((h, j) => (g.tier[j] === '1' ? h.logs.dmg_if_crit : h.logs.pre_crit_dmg)))
    return { ...g, missed, compared, offsets: matched.map((h) => Math.abs(h.frame - g.t * 60)) }
  })
  score(
    c,
    readings,
    extras.map((h) => roster[h.index]),
  )
  const missing = readings.find((r) => r.missed)
  if (missing) c.details.push(`首次缺击 ${describe(missing)}，实测 ${missing.damage}`)
  return readings
}

function polestar(c: Control, logs: any[]) {
  // HUD icon readings are available only through pulse 22. Matching by
  // time keeps a lost update from shifting every subsequent comparison.
  const updates = logs.filter((e) => e.msg === 'Updating polestar field buff stacks')
  const gaps: string[] = []
  c.metrics.stackError = 0
  for (const [i, observed] of pulses.entries()) {
    const time = 2.46 + 3.91 * i
    const found = updates.filter((e) => Math.abs(e.frame - time * 60) <= 6)
    const stacks = found.length === 1 ? found[0].logs.new_stacks : null
    const delta = stacks === null ? observed : Math.abs(observed - stacks)
    c.marks['pulse.' + i + '.frames'] = found.length === 1 ? Math.round(Math.abs(found[0].frame - time * 60)) : 6
    c.marks['pulse.' + i + '.count'] = Math.abs(found.length - 1)
    c.marks['pulse.' + i + '.error'] = delta
    c.metrics.stackError += delta
    if (delta) gaps.push('#' + i + ' ' + time.toFixed(2) + ' 秒 ' + observed + '→' + (stacks ?? '未对齐'))
  }
  c.metrics.stackWindows = gaps.length
  c.details.push(
    '辉域 ' + (pulses.length - gaps.length) + '/' + pulses.length + ' 窗吻合，实测→模拟 ' + gaps.join('、'),
  )
}

function swirl(c: Control, hits: any[], roster: string[]) {
  for (const [id, n] of Object.entries(rounds.counts)) {
    c.metrics[id + '.countError'] = Math.abs(hits.filter((h) => roster[h.index] === id).length - n)
  }
  const carry = hits.filter((h) => roster[h.index] === 'vesna')
  const damage: string[] = []
  c.metrics.roundGaps = 0
  for (const [i, n] of rounds.hits.entries()) {
    const window = carry.filter((h) => h.frame >= rounds.cuts[i] * 60 && h.frame < rounds.cuts[i + 1] * 60)
    const count = (name: string) => window.filter((h) => h.ability === name).length
    const burst = window.filter((h) => h.ability === 'Burst (Stellar Swirl)')
    const key = 'round' + (i + 1) + '.'
    const gaps = {
      hits: Math.abs(n - window.length),
      pinions: Math.abs(count('Wind Pinion') - rounds.pinions[i]),
      swirls: Math.abs(count('Stellar Swirl') - rounds.swirls[i]),
      detonations: Math.abs(count('Stellar Swirl Detonation') - rounds.detonations[i]),
      bursts: Math.abs(burst.length - (i % 2)),
    }
    for (const [name, diff] of Object.entries(gaps)) c.marks[key + name] = diff
    c.metrics.roundGaps += sum(Object.values(gaps))
    if (i % 2) {
      const j = (i - 1) / 2
      const value = Math.round(burst[0]?.logs.dmg_if_crit ?? 0)
      c.metrics[key + 'damage'] = Math.abs(value - rounds.damage[j])
      c.metrics[key + 'frames'] = Math.round(Math.abs((burst[0]?.frame ?? 0) - rounds.bursts[j] * 60))
      damage.push(rounds.damage[j] + '→' + value)
    }
  }
  c.details.push(
    '薇斯纳 6 轮总击数、风羽、扩散、引爆与大招次数分项绝对误差合计 ' +
      c.metrics.roundGaps +
      '，大招实测→模拟 ' +
      damage.join('、'),
  )
}

export function fieldControls(binary: Observer): Control[] {
  const native = typeof binary === 'string' ? resolve(binary) : binary
  const cases = [
    {
      id: 'sandrone-field',
      config: fixture('rust/fixtures/regressions/sandrone-field.txt'),
      source: '原神 2026-12-22 23-06-19.mp4',
      duration: 92.76,
      board: { odette: 5858599, anastasya: 10837277, sandrone: 21918324 },
      warmupFrames: 0,
      focus: 72.75,
    },
    {
      id: 'vesna-c2',
      config: data('vesna-c2.txt'),
      source: '原神 2026-12-22 23-04-15.mp4',
      duration: 70.71,
      board: { odette: 4205617, anastasya: 3878594 },
      warmupFrames: 0,
      focus: 46.77,
    },
    {
      id: 'vesna-p12',
      config: p12.config,
      source: p12.url,
      duration: p12.duration,
      board: { odette: p12.actual.odette, luminecryo: p12.actual.luminecryo },
      warmupFrames: p12.warmupFrames,
      focus: 119.04,
    },
  ]
  const controls = cases.map((input) => {
    const { id, config, duration, warmupFrames: start, focus, board } = input
    const table = data(id + '.tsv').replaceAll('\r\n', '\n')
    const c = control(id, config, input.source, [
      table,
      seed,
      start,
      duration,
      board,
      id === 'sandrone-field' ? pulses : id === 'vesna-p12' ? rounds : null,
    ])
    const { logs } = traceVideo({ ...input, seed }, native)
    const roster = [...config.matchAll(/^(\w+) char lvl=/gm)].map((m) => m[1])
    for (const [i, actor] of roster.entries())
      if (!logs.some((e) => e.frame === 0 && e.char_index === i && e.msg === 'stat calc done for ' + actor))
        throw Error('角色槽位不符 ' + actor)
    // Sandrone's 204th hit is labeled at the clip endpoint. Include the
    // nearest frame for the contact audit only, leaving the DPS window intact.
    const end = start + duration * 60
    const hits = logs
      .filter(
        (e) =>
          e.event === 'calc' &&
          e.logs.damage > 0 &&
          e.frame >= start &&
          (roster[e.char_index] === 'sandrone' ? e.frame <= Math.round(end) : e.frame < end),
      )
      .map((e) => ({ index: e.char_index, ability: e.msg, frame: e.frame - start, logs: e.logs }))
    const readings = support(c, table, hits, roster, board)
    if (id === 'sandrone-field') polestar(c, logs)
    if (id === 'vesna-p12') swirl(c, hits, roster)
    const landmark = readings.find((r) => r.t === focus)
    c.metrics.landmark = Math.round(Math.abs(landmark.damage - (landmark.compared ?? 0)))
    c.details.push(
      focus +
        ' 秒 ' +
        actors[landmark.id] +
        ' 实测 ' +
        landmark.damage +
        '，同档模拟 ' +
        (landmark.missed ? '缺击' : Math.round(landmark.compared)),
    )
    return c
  })
  return [...controls, iceControl(native)]
}
