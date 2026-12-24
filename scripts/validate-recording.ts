// Local two-clip audit. Simulate first. HUD amounts never affect input,
// RNG, action timing, resource checks or the selection of the reference seed.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve, join } from 'node:path'
import catalog from '../public/catalog.json' with { type: 'json' }
import input from '../public/recording-team.json' with { type: 'json' }
import { prepare } from '../lib/config.ts'
import { parseSample } from '../lib/sample.ts'
import { axisExecutable, verifyRuntime } from '../lib/node/axis.ts'
import { outputDir } from './validation/output.ts'
import { offline, ablation, type Probe, type Observer } from './validation/probe.ts'
import { traceVideo } from './validate-video.ts'
import { abilityName } from '../shared/combat/ability-names.ts'
import { reactions, elementNames } from '../shared/labels.ts'

const dir = new URL('../examples/validation/recording/', import.meta.url)
const read = (file) => readFileSync(new URL(file, dir), 'utf8').trim()
const { team, base } = prepare(input)
const duration = 73.29,
  reported = 445519,
  total = 32651700,
  maxHit = 3433434,
  baseSeed = 1
const personal = [283622, 3530917, 28714980, 96204] // displayed integer subtotals in team slot order
export const config = base + read('axis.txt') + '\n'
const ids = [...team.map((c) => c.id), 'reaction']
const cast = new Map(team.map((c) => [c.id, c.name]))
cast.set('reaction', '剧变反应')
const sum = (xs) => xs.reduce((a, b) => a + b, 0)
const round = (x) => Number(x.toFixed(4))

const table = (name) =>
  read(name + '.tsv')
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t'))
const actions = table('actions').map(([round, frame, pts, t, name, action, source, , wait, simFrame, simTime]) => ({
  round: +round,
  videoFrame: +frame,
  pts: +pts,
  t: +t,
  name,
  action,
  source,
  wait: +wait,
  simFrame: +simFrame,
  simTime: +simTime,
}))
const hud = table('hud').map(([start, end, , , name, atk, cd]) => ({
  start: +start,
  end: +end,
  name,
  atk: +atk,
  cd: +cd,
}))
// Read the star icon at these specific log entries. The panel's damage
// bonus updates later than the icon, so never interpolate it between hits.
const iconLayers = new Map([
  [518, 6],
  [1368, 9],
  [1489, 7],
  [1588, 8],
  [1662, 8],
  [1683, 8],
  [1703, 4],
  [1717, 4],
  [1742, 4],
  [2166, 6],
  [2222, 6],
])

export function observations() {
  const rows: Record<string, any>[] = table('hits').map(([t, id, element, damage, frame, pts, row, ref, refRow]) => {
    return {
      t: +t,
      id,
      element,
      observed: +damage,
      videoFrame: +frame,
      pts: +pts,
      logRow: +row,
      referenceFrame: +ref,
      referenceRow: +refRow,
    }
  })
  for (const [i, r] of rows.entries()) {
    r.ordinal = i + 1
    if (
      !cast.has(r.id) ||
      !elementNames[r.element] ||
      !(r.observed > 0) ||
      !(r.t > 0 && r.t <= duration) ||
      r.t < rows[i - 1]?.t ||
      !(r.videoFrame >= 198 && r.videoFrame <= r.referenceFrame && r.referenceFrame <= 2410) ||
      !(r.logRow >= 1 && r.logRow <= 10)
    )
      throw Error('原片记录需要核对，第 ' + (i + 1) + ' 行')
  }
  return rows
}

// Align each owner's hits in chronological order, independently of damage,
// including simultaneous physical and elemental hits. Allow skips on either
// side rather than shifting all later hits after an extra tick.
export function pairs(video, sim) {
  const n = video.length,
    m = sim.length
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  const skip = 0.35
  for (let i = 0; i <= n; i++) cost[i][0] = skip * i
  for (let j = 0; j <= m; j++) cost[0][j] = skip * j
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const dt = Math.abs(video[i - 1].t - sim[j - 1].frame / 60)
      cost[i][j] = Math.min(cost[i - 1][j] + skip, cost[i][j - 1] + skip, cost[i - 1][j - 1] + dt)
    }
  const result = []
  for (let i = n, j = m; i || j; ) {
    if (!j || (i && cost[i][j] === cost[i - 1][j] + skip)) result.push([video[--i], null])
    else if (!i || cost[i][j] === cost[i][j - 1] + skip) result.push([null, sim[--j]])
    else result.push([video[--i], sim[--j]])
  }
  return result.reverse()
}

// Post-hoc diagnostic only. The dummy log does not mark individual crits.
// Do not classify if neither tier fits, or if both are plausible.
export function tier(observed, h) {
  if (!observed || !h?.damage || !h.calc?.cd || typeof h.crit !== 'boolean' || h.shared || h.id === 'reaction')
    return null
  const normal = h.damage / (h.crit ? 1 + h.calc.cd : 1)
  const candidates = [false, true].filter((crit) => {
    if (crit ? h.calc.cr <= 0 : h.calc.cr >= 1) return false
    return Math.abs((normal * (crit ? 1 + h.calc.cd : 1)) / observed - 1) <= 0.12
  })
  return candidates.length === 1 ? candidates[0] : null
}
function compare(v: any, h: any, marks?: any): Record<string, any> {
  const { id, element } = v ?? h
  const crit = marks ? (marks.get(v?.ordinal) ?? null) : tier(v?.observed, h)
  const comparable = crit != null && h?.calc?.cd != null && typeof h.crit === 'boolean' && !h.shared
  const compared = comparable ? (h.damage / (h.crit ? 1 + h.calc.cd : 1)) * (crit ? 1 + h.calc.cd : 1) : h?.damage
  const evidence: Record<string, any> = {}
  if (h?.calc?.cd > 0 && typeof h.crit === 'boolean' && !h.shared && h.id !== 'reaction') {
    const { cd, cr } = h.calc
    const normal = h.damage / (h.crit ? 1 + cd : 1)
    if (cr < 1) evidence.normal = round(normal)
    if (cr > 0) evidence.critical = round(normal * (1 + cd))
  }
  if (id === 'anastasya' && v?.logRow === 1 && iconLayers.has(v.videoFrame)) {
    const panel = hud.find((p) => p.start <= v.videoFrame && p.end >= v.videoFrame)
    evidence.videoLayers = iconLayers.get(v.videoFrame)
    evidence.videoAtk = panel.atk
    evidence.videoCd = panel.cd
    if (h?.calc?.total_scaling) evidence.simAtk = round(h.calc.total_scaling)
    const c = h?.calc
    if (
      crit != null &&
      c?.reaction_coefficient > 0 &&
      Math.abs(c.reaction_coefficient - (1.4 + 0.05 * c.polestar_stacks)) < 1e-8
    )
      evidence.fieldOnly = round((compared * (1.4 + 0.05 * evidence.videoLayers)) / c.reaction_coefficient)
  }
  return {
    ...v,
    ...evidence,
    id,
    name: cast.get(id),
    status: !h ? 'missing' : !v ? 'extra' : 'matched',
    simT: h ? round(h.frame / 60) : null,
    frame: h?.frame ?? null,
    raw: h ? round(h.damage) : null,
    skill: h ? abilityName(h.id, h.ability, h.tag) : null,
    crit,
    simCrit: h?.crit ?? null,
    compared: h ? round(compared) : null,
    element: elementNames[element],
    reaction: reactions[h?.reaction] ?? '',
    layers: h?.calc?.polestar_stacks ?? null,
    field: h?.calc?.reaction_coefficient ?? null,
  }
}
export function align(actual: any, hits: any, marks?: any, format: any = compare) {
  const group = (r) => r.id + '/' + r.element
  const v = Object.groupBy(actual, group),
    s = Object.groupBy(hits, group)
  return [...new Set([...Object.keys(v), ...Object.keys(s)])]
    .flatMap((k) => pairs(v[k] ?? [], s[k] ?? []).map(([v, h]) => format(v, h, marks)))
    .sort((a, b) => (a.t ?? a.simT) - (b.t ?? b.simT))
}
export function runSample(seed, binary, script = config) {
  const trace = traceVideo({ duration, config: script, seed }, binary)
  const { hits, actions } = parseSample(trace, team)
  const damage = hits.filter((h) => h.damage > 0 && h.frame >= 0 && h.frame <= duration * 60)
  const sums = Object.fromEntries(ids.map((id) => [id, 0]))
  for (const h of damage) {
    h.id = h.tag >= 17 && h.tag <= 29 ? 'reaction' : team[h.index].id
    sums[h.id] += h.damage
  }
  const events =
    seed === baseSeed
      ? {
          pulses: trace.logs
            .filter((l) => l.msg === 'Updating polestar field buff stacks')
            .map((l) => [l.frame, l.logs.new_stacks]),
          weapon: trace.logs.filter((l) => l.logs?.key === 'maelstrom-bonus').map((l) => l.frame),
          unseal: [...new Set(trace.logs.filter((l) => l.msg === 'swap unsealed').map((l) => l.frame))],
          shred: trace.logs
            .filter((l) => l.logs?.key === 'danica-a1-cryo' && l.frame > 2400 && l.frame < 3150)
            .map((l) => [l.frame, l.logs.expiry]),
          aura: trace.logs
            .filter((l) => l.msg === 'application' && l.frame >= 0 && l.frame <= duration * 60)
            .map((l) => ({
              frame: l.frame,
              owner: team[l.char_index]?.id,
              element: l.logs.applied_ele,
              from: l.logs.existing,
              to: l.logs.after,
            })),
          shatter: damage.filter((h) => h.ability === 'shatter').map((h) => h.frame),
          actions: actions.map((a) => [a.frame, a.index, a.action]),
        }
      : null
  return {
    applications: trace.logs.filter((l) => l.msg === 'application'),
    sums,
    hits: damage,
    dps: sum(Object.values(sums)) / duration,
    events,
    bursts: actions.filter((a) => a.action === 'burst' && a.frame <= duration * 60).map((a) => team[a.index].id),
  }
}

// Condition on engine events, never on a timestamp, a high DPS or a
// damage threshold. If a Q fails the nearest Cryo hit can be a normal.
export function c6Pattern(hits) {
  return hits
    .filter((h) => h.id === 'anastasya' && h.ability === 'Doom 3 (C6) (Stellar-Conduct)')
    .map((h) => (h.crit === true ? '1' : h.crit === false ? '0' : '?'))
    .join('')
}

export function criticalSummary(samples) {
  const scores = samples
    .filter((s) => s.c6 === '111')
    .map((s) => s.dps)
    .sort((a, b) => a - b)
  const pct = (f) => scores[Math.round((scores.length - 1) * f)] ?? null
  return {
    count: scores.length,
    mean: scores.length ? round(sum(scores) / scores.length) : null,
    p10: pct(0.1),
    p90: pct(0.9),
    atOrAbove: scores.filter((x) => x >= reported).length,
  }
}

export function batch(iterations: number, binary: Observer, script = config, marks?: any, inspectRun?: any) {
  const revision = verifyRuntime().version
  const actual = observations()
  const runs = [],
    burstCounts = {}
  const extraSkill = actual
    .filter((r) => r.id === 'anastasya' && [10.68, 43.08, 67.5].includes(r.t))
    .map((r) => r.ordinal)
  const followUps = { ordinals: extraSkill, allMatched: 0, allCritical: 0 }
  let rows, events
  const averages = new Map()
  for (let i = 0; i < iterations; i++) {
    const run = runSample(baseSeed + i, binary, script)
    inspectRun?.(run)
    const { hits, dps, sums, bursts } = run
    const aligned = align(actual, hits, marks)
    if (i === 0) {
      rows = aligned
      events = run.events
    }
    const c6 = c6Pattern(hits)
    if (c6.length === 3) followUps.allMatched++
    if (c6 === '111') followUps.allCritical++
    for (const h of aligned) {
      if (h.status !== 'matched') continue
      const stat = averages.get(h.ordinal) ?? { sum: 0, n: 0, crits: 0, critSum: 0, groupSum: 0, groupCount: 0 }
      stat.n++
      stat.sum += h.raw
      if (c6 === '111') {
        stat.groupCount++
        stat.groupSum += h.raw
      }
      if (h.simCrit) {
        stat.crits++
        stat.critSum += h.raw
      }
      averages.set(h.ordinal, stat)
    }
    const key = bursts.join('/')
    burstCounts[key] = (burstCounts[key] ?? 0) + 1
    const iceBursts = hits
      .filter((h) => h.id === 'anastasya' && h.ability === 'The Evernight Yields to Dawn (Stellar-Conduct)')
      .map((h) => (h.crit ? '1' : '0'))
      .join('')
    runs.push({ dps, sums, key, c6, iceBursts })
  }
  for (const r of rows)
    if (r.ordinal) {
      const stat = averages.get(r.ordinal)
      r.avgCount = stat?.n ?? 0
      r.avg = stat ? round(stat.sum / stat.n) : null
      r.c6Count = stat?.groupCount ?? 0
      r.c6Mean = stat?.groupCount ? round(stat.groupSum / stat.groupCount) : null
      r.crits = stat?.crits ?? 0
      r.critMean = stat?.crits ? round(stat.critSum / stat.crits) : null
    }
  const critical = runs.filter((r) => r.c6 === '111')
  const samples = runs.map(({ dps, key, c6, iceBursts }, i) => ({
    seed: baseSeed + i,
    dps: round(dps),
    bursts: key,
    c6,
    iceBursts,
  }))
  const complete = runs.filter((s) => s.key === 'danica/anastasya/anastasya')
  const completeMean = complete.length ? round(sum(complete.map((s) => s.dps)) / complete.length) : null
  const matched = rows.filter((r) => r.status === 'matched')
  const scores = runs.map((s) => s.dps).sort((a, b) => a - b)
  const percentile = (p) => scores[Math.round((scores.length - 1) * p)]
  const actor = (id, i) => {
    const c = input.team[i]
    return {
      id,
      name: cast.get(id),
      level: c?.level,
      cons: c?.cons,
      refine: c?.refine,
      talents: c?.talents,
      weapon: catalog.weapons.find((w) => w.id === c?.weapon)?.name,
      set: catalog.sets.find((s) => s.id === c?.sets[0])?.name,
      observed: personal[i] ?? sum(actual.filter((h) => h.id === id).map((h) => h.observed)),
      meanDamage: round(sum(runs.map((s) => s.sums[id])) / iterations),
      c6Damage: critical.length ? round(sum(critical.map((s) => s.sums[id])) / critical.length) : null,
    }
  }
  return {
    duration,
    reported,
    total,
    maxHit,
    iterations,
    revision,
    baseSeed,
    seedDps: round(runs[0].dps),
    samples,
    critical: criticalSummary(samples),
    mean: round(sum(scores) / iterations),
    p10: round(percentile(0.1)),
    p90: round(percentile(0.9)),
    matchedDps: round(sum(rows.map((r) => r.compared ?? 0)) / duration),
    burstCounts,
    events,
    followUps,
    completeCount: complete.length,
    completeMean,
    actors: ids.map(actor),
    rows,
    actions,
    notes: [
      '第二段录像共 2,411 帧。第 198 帧（6.556 秒）起计，按木桩 73.29 秒截取。开头上一场结算不计入。原片帧号从 0 起，用显示时间戳定位。模拟每秒 60 帧。',
      `抄录 ${actual.length} 跳，逐项相加 ${sum(actual.map((r) => r.observed)).toLocaleString('en-US')}。木桩总伤只显示到 0.01 万，单击也有取整。四位角色按结算栏读数，未归人的碎冰和感电单列。`,
      '天赋录入基础等级，安娜丝塔夏命座生效后为 1/11/11。圣遗物保留单件显示值，面板有微小舍入差。单个 110 级可冻结木桩，全抗 10%，防御 100%，无掉球。全员零能量起手，估计切人延迟 6 帧、微粒飞行 60 帧。',
      `按图标、角色切换、特写和命中反推 ${actions.length} 个动作。固定先后和最早执行时间，仍受动作锁、能量和冷却限制。${complete.length}/${iterations} 场按顺序打出达妮卡一次、安娜丝塔夏两次大招。`,
      `按来源和元素分组，按时间顺序匹配，单击最多相差 0.70 秒。伤害值不参与匹配。配对 ${matched.length} 跳，固定采用修前种子 1 的判暴标准，只有暴击与未暴击两档中恰好一档在原片 ±12% 内时才做推断。修后配对中沿用 ${matched.filter((r) => r.crit != null).length} 跳。`,
      '辉域层数取相应帧的星形图标，面板攻击与暴伤可能延迟刷新。单独替换辉域层数的试算只用于查错，不参与任何 DPS 统计。',
    ],
  }
}

// Use only the first four intervals to estimate the recording's clock.
// Cycle numbers skip occluded transitions and consecutive identical counts.
const frames = table('frames')
const changes = [
  [0, 279, 1],
  [1, 396, 4],
  [2, 513, 6],
  [3, 631, 9],
  [4, 748, 8],
  [6, 983, 5],
  [8, 1217, 6],
  [10, 1451, 7],
  [11, 1568, 8],
  [12, 1685, 4],
  [13, 1803, 5],
  [14, 1920, 4],
  [15, 2037, 5],
  [18, 2389, 8],
].map(([cycle, frame, layers]) => ({ cycle, frame, layers, time: +frames[frame][2] }))
const period = Math.round(((changes[4].time - changes[0].time) * 1000) / 4)
export const calibration = {
  period,
  changes: changes.map((c) => ({ ...c, residualMs: round((c.time - changes[0].time) * 1000 - c.cycle * period) })),
}

const shifted = new Set([292, 559, 1740, 2504, 3444])
const atFrame = (frame) => ({ videoFrame: frame, pts: +frames[frame][1], t: round(+frames[frame][2]) })
const revisedActions = actions.flatMap((a) => {
  if (!shifted.has(a.wait)) return [a]
  const adjusted = {
    ...a,
    ...atFrame(a.videoFrame + 2),
    wait: a.wait + 4,
    source:
      a.wait === 559 || a.wait === 2504
        ? '以技能图标完成切换定位，较最初变暗后移两帧'
        : '根据三次命中前摇估计，较原标注后移两帧',
  }
  if (a.wait !== 2504) return [adjusted]
  return [
    {
      ...a,
      ...atFrame(1442),
      wait: 2488,
      action: '普攻第5段起手，六命战技取消',
      source: '按动作起手及封存解除估计，首击前取消，不补伤害',
    },
    adjusted,
  ]
})
const calibrated = config.replace('options ', `options polestar_ms=${period} `)
export const configs = {
  team: config,
  calibrated,
  revised: calibrated.replace(/wait\((\d+) - f\(\)\);/g, (text, f) => {
    if (!shifted.has(+f)) return text
    const cancel = +f === 2504 ? 'wait(2488 - f()); anastasya attack[cut=0];\n' : ''
    return cancel + `wait(${+f + 4} - f());`
  }),
}

function actionTimes(cues, events) {
  let i = 0
  const moves = cues.map((a) => {
    const [simFrame, index, code] = events.actions[i++]
    if (team[index].name !== a.name || a.action.startsWith('切入') !== (code === 'swap'))
      throw Error('种子 1 动作错位，等待帧 ' + a.wait)
    if (a.action.includes('触发入场战技')) {
      const [time, actor, skill] = events.actions[i++]
      if (time !== simFrame || actor !== index || skill !== 'skill') throw Error('未识别入场战技')
    }
    return { ...a, simFrame, simTime: round(simFrame / 60) }
  })
  if (i !== events.actions.length) throw Error('种子 1 出现未标注动作')
  return moves
}

function wape(rows, before) {
  return rows.length
    ? round(
        (100 * sum(rows.map((r) => Math.abs((before ? r.before : r).compared - r.observed)))) /
          sum(rows.map((r) => r.observed)),
      )
    : null
}
export function assemble(before: any, strict: any, pulse: any, replay: any, legacy?: any) {
  const { rows: prior, ...summary } = before
  const byNumber = new Map(prior.filter((r) => r.ordinal).map((r) => [r.ordinal, r]))
  function merge(data, cues) {
    const actions = actionTimes(cues, data.events)
    const rows = data.rows.map((r) => (r.ordinal ? { ...r, before: byNumber.get(r.ordinal) } : r))
    // Extras have no video identity. Never align them with an unrelated
    // extra on the other side just because both have similar amounts.
    for (const r of prior)
      if (!r.ordinal)
        rows.push({ id: r.id, name: r.name, element: r.element, status: 'beforeOnly', crit: null, before: r })
    const common = rows.filter((r) => r.status === 'matched' && r.before.status === 'matched')
    const inferred = common.filter((r) => r.crit != null)
    const metrics = {
      count: common.length,
      beforeWape: wape(common, true),
      wape: wape(common, false),
      inferredCount: inferred.length,
      beforeInferredWape: wape(inferred, true),
      inferredWape: wape(inferred, false),
    }
    const notes = data.notes.map((s) => s.replace(/反推 \d+ 个动作/, `反推 ${actions.length} 个动作`))
    if (data === legacy) notes.push('交叉验证前的历史对照，第四段普攻按第 12、20、30 帧命中。')
    if (data === pulse || data === replay)
      notes.push(
        `前四个图标间隔估计周期 ${period} 毫秒，其余可见跳变核对节拍。相同层数、图标遮挡时无法直接读取刷新帧，战斗中可能出现辉域中断。`,
      )
    if (data === replay)
      notes.push('第二轮第五段普攻起手取消及五次输入时间是依画面反推的估计。动作修订与引擎修正分别比较。')
    return { ...data, rows, metrics, actions, notes }
  }
  return {
    ...merge(strict, actions),
    before: summary,
    calibration,
    calibrated: merge(pulse, actions),
    revised: merge(replay, revisedActions),
    legacy: legacy ? merge(legacy, actions) : undefined,
  }
}

// The original recording experiments must remain reproducible even
// when a measured timing graduates to the production roster.
export function withPreviousObserver(
  fn: any,
  options: Record<string, any> = { precision: { honorTiming: false, applicationTimer: false, handoff: false } },
  experiment?: Probe,
) {
  const probe =
    options.timing === false
      ? { oldTiming: true, oldICD: true, oldHonor: true, oldAnchor: true }
      : ablation(options.precision ?? {})
  return fn(
    offline({
      oldHorn: true,
      oldPlume: true,
      oldAnchorContact: true,
      oldHonorHits: true,
      oldHonorSwap: true,
      ...probe,
      ...experiment,
    }),
  )
}

export function audit(iterations = 160) {
  const current = axisExecutable()
  const before = withPreviousObserver((binary) => batch(iterations, binary), { timing: false })
  const marks = new Map(before.rows.filter((r) => r.ordinal).map((r) => [r.ordinal, r.crit]))
  const live = Object.values(configs).map((c) => batch(iterations, current, c, marks)) as [any, any, any]
  const legacy = withPreviousObserver((binary) => batch(iterations, binary, configs.team, marks))
  return assemble(before, ...live, legacy)
}

export function publish(data: any, outDir = outputDir()) {
  mkdirSync(outDir, { recursive: true })
  for (const [name, script] of Object.entries(configs)) writeFileSync(join(outDir, name + '.txt'), script)
  writeFileSync(join(outDir, 'recording.json'), JSON.stringify(data) + '\n')
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = audit()
  publish(data)
  for (const sample of [data.before, data.legacy, data, data.calibrated, data.revised]) {
    const { mean, p10, p90, matchedDps, metrics, completeCount } = sample
    console.log({ mean, p10, p90, matchedDps, metrics, completeCount })
  }
}
