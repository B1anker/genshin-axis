// Cross-clip checks. Labels are read only for scoring, never as engine inputs.
// The P1 audit keeps its existing conditioned crit replay. Other controls
// run with natural crits and the existing seed and observation window.
import { readFileSync, writeFileSync } from 'node:fs'
import { outputDir } from './validation/output.ts'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { replay } from './validation/hit-replay.ts'
import { recorded } from './validation/recorded.ts'
import { observations } from './validation/observations.ts'
import { fields } from './validation/hud.ts'
import { cases as danica } from './validation/danica.ts'
import { cases as swirl } from './validation/swirl.ts'
import { observeVideo } from './validate-video.ts'
import {
  configs,
  calibration,
  withPreviousObserver,
  observations as personal,
  align,
  runSample,
} from './validate-recording.ts'
import { axisExecutable } from '../lib/node/axis.ts'

const load = (path) =>
  readFileSync(new URL(path, import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((l) => l.split('\t'))
const code = { i: 'anastasya', a: 'alyosha', o: 'odette', d: 'danica' }
const sum = (a, fn) => a.reduce((s, x, i) => s + fn(x, i), 0)
const round = (v) => Number(v.toFixed(5))
const anchor = (r) => r.ability === 'Skill (Coordinated)'
export const units = load('validation/ice-units.tsv')
  .slice(1)
  .map(([n, t, c, u, frame, row], i) => {
    const hit = observations[i]
    if (+n !== i + 1 || +t !== hit.t || code[c] !== hit.id || !['0', '1'].includes(u) || !(+frame >= 0 && +row > 0))
      throw Error('附着标注错位 ' + n)
    return { ordinal: +n, t: +t, id: code[c], applied: +u, videoFrame: +frame, logRow: +row }
  })
export const reactions = load('validation/ice-stellar.tsv').map(([frame, row, t, c]) => ({
  frame: +frame,
  row: +row,
  t: +t,
  id: code[c],
}))
const ownUnits = load('../examples/validation/recording/honor.tsv')
  .slice(1)
  .map(([n, t, u]) => ({ ordinal: +n, t: +t, applied: +u }))

// Independently count the visible applications in each *completed* window.
// Work in integer ms. A tied contact is attributed to the closing window.
export function windows(ms) {
  const first = Math.round(reactions[0].t * 1000)
  return fields({ logs: [] })
    .slice(1)
    .map(({ observed, videoFrame }, i) => {
      const end = first + ms * (i + 1)
      const count = units.filter(
        (r) => r.applied && Math.round(r.t * 1000) > end - ms && Math.round(r.t * 1000) <= end,
      ).length
      return { videoFrame, observed, count, predicted: Math.min(12, 1 + count) }
    })
}
function gaps(times) {
  return times.slice(1).map((t, i) => round(t - times[i]))
}
const events = load('../examples/validation/recording/reactions.tsv').slice(1)
const times = [...new Set(events.filter((r) => r[4] === '星超导').map((r) => Number(r[2])))]
const measured = personal()
const labels = load('../examples/validation/recording/units.tsv')
  .slice(1)
  .map(([n, t, id, applied, frame, row], i) => {
    if (+n !== i + 1 || +t !== measured[i].t || id !== measured[i].id || !['0', '1'].includes(applied))
      throw Error('原片标注错位 ' + n)
    return { ordinal: +n, t: +t, id, applied: +applied, videoFrame: +frame, logRow: +row }
  })
export function clipWindows(ms) {
  const first = Math.round(times[0] * 1000)
  return calibration.changes.slice(1).map(({ cycle, layers, frame }) => {
    const end = first + ms * cycle
    const count = labels.filter(
      (r) => r.applied && Math.round(r.t * 1000) > end - ms && Math.round(r.t * 1000) <= end,
    ).length
    return { frame, observed: layers, count, predicted: Math.min(12, 1 + count) }
  })
}
const previous = { honorTiming: false, applicationTimer: false, handoff: false }
function evaluateP1(precision: Record<string, any> = {}, experiment?: any): Record<string, any> {
  const { trace, pairs, extras, dps } = replay(precision, recorded, experiment)
  const casts = trace.decisions.filter((d) => d.cast)
  if (![0, 1, 3].every((i) => casts.filter((d) => d.index === i).length === 6)) throw Error('P1 大招未对齐')
  const apps = trace.logs.filter((l) => l.msg === 'application')
  const hits = observations.map((r, i) => {
    const h = pairs[i]
    const applied = h
      ? Number(apps.some((l) => l.frame === h.frame && l.char_index === h.index && l.logs.abil === h.ability))
      : null
    return {
      ordinal: i + 1,
      t: r.t,
      id: r.id,
      skill: r.ability,
      frame: h?.frame ?? null,
      observed: units[i].applied,
      applied,
    }
  })
  const same = (r) => r.applied === r.observed
  const paired = hits.filter((r) => r.frame != null)
  const normal = paired.filter((r) => r.id === 'anastasya' && /^Normal [134]$/.test(r.skill))
  const co = pairs.filter((h) => h && anchor(h))
  const marked = pairs.flatMap((h, i) =>
    h && observations[i].crit != null && observations[i].crit === h.crit
      ? [{ actual: observations[i].damage, sim: h.damage }]
      : [],
  )
  const n4 = paired.filter((h) => h.skill.startsWith('Normal 3'))
  return {
    dps: round(dps),
    casts: casts.length,
    paired: paired.length,
    extra: extras.length,
    n4Error: round(sum(n4, (h) => Math.abs(h.frame - h.t * 60)) / n4.length),
    wape: round((100 * sum(marked, (h) => Math.abs(h.actual - h.sim))) / sum(marked, (h) => h.actual)),
    matchedAnchors: co.length,
    extraAnchors: extras.filter(anchor).length,
    anchorErrorFrames: round(
      sum(
        hits.filter((r) => r.frame != null && r.skill === 'Skill (Coordinated)'),
        (h) => Math.abs(h.frame - h.t * 60),
      ) / co.length,
    ),
    applications: paired.filter(same).length,
    normals: normal.length,
    normalMatches: normal.filter(same).length,
    layerMatches: fields(trace).filter((r) => r.observed === r.simulated).length,
    hits,
  }
}
// Count log rows without interpreting two labels as two damaging hits.
export function freezeLabels() {
  return times
    .filter((t) => events.some((r) => +r[2] === t && r[3] === 'danica' && r[4] === '星超导'))
    .flatMap((t) => {
      const f = events
        .filter((r) => +r[2] < t && r[4] === '冻结')
        .map((r) => +r[2])
        .at(-1)
      if (!f || events.some((r) => +r[2] > f && +r[2] < t && ['碎冰', '星超导'].includes(r[4]))) return []
      const ice = labels.filter((r) => r.t > f && r.t < t && r.applied && ['odette', 'anastasya'].includes(r.id))
      return [
        {
          t,
          freeze: f,
          ice: ice.map((h) => h.t),
          lines: events.filter((r) => +r[2] === t && r[3] === 'danica' && r[4] === '星超导').length,
        },
      ]
    })
}
// Independent of the video tiers. Evaluate conditional crit expectation
// on each actual trajectory, retaining all misses, extras and proc effects.
export function critExpectation(hits) {
  const totals = { c6: 0, burst: 0, normal: 0, doom: 0, rest: 0 }
  for (const h of hits) {
    const { cr, cd } = h.calc ?? {}
    if (typeof h.crit !== 'boolean' || !Number.isFinite(cr) || !Number.isFinite(cd))
      throw Error('逐击双暴字段不完整 ' + h.frame)
    const base = h.damage / (h.crit ? 1 + cd : 1)
    let key = 'rest'
    if (h.id === 'anastasya' && h.ability.endsWith('(Stellar-Conduct)')) {
      if (h.ability.includes('(C6)')) key = 'c6'
      else if (h.ability.startsWith('The Evernight')) key = 'burst'
      else if (h.ability.startsWith('Normal')) key = 'normal'
      else if (h.ability.startsWith('Doom')) key = 'doom'
    }
    totals[key] += base * (1 + Math.max(0, Math.min(1, cr)) * cd)
  }
  return totals
}
function expectedRuns(binary) {
  const values = [],
    natural = []
  let byGroup
  for (let seed = 1; seed <= 160; seed++) {
    const { hits, dps } = runSample(seed, binary, configs.team)
    const groups = critExpectation(hits)
    byGroup ??= Object.fromEntries(Object.keys(groups).map((k) => [k, 0]))
    for (const [k, v] of Object.entries(groups)) byGroup[k] += v / 73.29 / 160
    values.push(round(sum(Object.values(groups), (v) => v) / 73.29))
    natural.push(round(dps))
  }
  return {
    mean: round(sum(values, (v) => v) / values.length),
    min: Math.min(...values),
    max: Math.max(...values),
    byGroup,
    seeds: natural,
  }
}
function checkOtherTeams(binary, full = false) {
  const clips = [...danica, ...swirl].map((c) => {
    const config = { ...c, seed: 730003 }
    const result = observeVideo(config, binary)
    const hits = result.hits.filter((h) => h.status === 'matched')
    return {
      id: c.id,
      observed: c.hits.length,
      paired: hits.length,
      wape: round((100 * sum(hits, (h) => Math.abs(h.compared - h.damage))) / sum(hits, (h) => h.damage)),
    }
  })
  const { hits, applications: logs, events, dps } = runSample(1, binary, configs.team)
  const rows = align(measured, hits, undefined, (v, h) => ({
    ...v,
    frame: h?.frame,
    ability: h?.ability,
    simT: h?.frame / 60,
  }))
  const normal = ownUnits.map(({ ordinal, t, applied }) => {
    const h = rows.find((r) => r.ordinal === ordinal)
    if (h?.t !== t || h.id !== 'anastasya') throw Error('自录普攻标注错位 ' + ordinal)
    const sim =
      h.frame == null
        ? null
        : Number(logs.some((l) => l.frame === h.frame && l.char_index === 2 && /^Normal [134]$/.test(l.logs.abil)))
    return { ordinal, t, frame: h.frame, observed: applied, applied: sim }
  })
  const checked = labels.map((r) => {
    const match = rows.find((h) => h.ordinal === r.ordinal)
    const applied =
      match.frame == null
        ? null
        : Number(
            logs.some(
              (l) =>
                l.frame === match.frame &&
                ['cryo', 'electro'].includes(l.logs.applied_ele) &&
                ['danica', 'odette', 'anastasya', 'vodyanitsa'][l.char_index] === r.id &&
                match.ability === l.logs.abil,
            ),
          )
    return { ...r, sim: applied }
  })
  const anchors = rows.filter((h) => anchor(h) && h.frame != null)
  const n4 = rows.filter((h) => h.ability?.startsWith('Normal 3') && h.t != null)
  const stats = {
    clips,
    dps: round(dps),
    matched: rows.filter((h) => h.ordinal && h.frame != null).length,
    anchors: anchors.filter((h) => h.ordinal).length,
    extraAnchors: anchors.filter((h) => !h.ordinal).length,
    n4Error: round(sum(n4, (h) => Math.abs(h.frame - h.t * 60)) / n4.length),
    pulses: events.pulses,
    normalMatches: normal.filter((h) => h.observed === h.applied).length,
  }
  return {
    ...stats,
    normal,
    checked,
    ...(full ? { expectation: expectedRuns(binary) } : ({} as { expectation?: ReturnType<typeof expectedRuns> })),
  }
}
export function cross() {
  const stages: Record<string, any> = {}
  for (const [name, options, patch] of [
    ['previous', previous],
    ['contact', { applicationTimer: false, handoff: false }],
    ['icd', { handoff: false }],
    ['current', {}],
    ...[6, 7, 26, 27].map((f) => ['handoff' + f, {}, { handoff: f }]),
    ['sevenSeconds', {}, { longField: true }],
    ['shortGate', {}, { shortGate: true }],
  ] as [string, Record<string, any>, any?][]) {
    const { hits, ...metrics } = evaluateP1(options, patch)
    if (['sevenSeconds', 'shortGate'].includes(name)) {
      const { checked: _checked, normal: _normal, ...others } = withPreviousObserver(checkOtherTeams, {}, patch)
      metrics.others = others
    }
    console.log(name, metrics.normalMatches, metrics.applications, metrics.matchedAnchors, metrics.extraAnchors)
    stages[name] = ['previous', 'current'].includes(name) ? { ...metrics, hits } : metrics
  }
  const old = withPreviousObserver((binary) => checkOtherTeams(binary, true))
  const current = checkOtherTeams(axisExecutable(), true)
  const cd = gaps(observations.filter(anchor).map((h) => h.t))
  return {
    stages,
    old,
    current,
    anchorIntervals: cd,
    shorterThan105: cd.filter((t) => t * 60 < 105).length,
    reactions: reactions.length,
    longestGap: Math.max(...gaps(reactions.map((r) => r.t))),
    personal: {
      freeze: freezeLabels(),
      ssc: times.length,
      records: events.filter((r) => r[4] === '星超导').length,
      longestGap: Math.max(...gaps(times)),
    },
    clocks: [3910, 3983, 4000].map((ms) => ({
      ms,
      matched: windows(ms).filter((r) => r.predicted === r.observed).length,
      personal: clipWindows(ms).filter((r) => r.predicted === r.observed).length,
    })),
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = join(outputDir(), 'recording-cross.json')
  writeFileSync(target, JSON.stringify(cross()) + '\n')
}
