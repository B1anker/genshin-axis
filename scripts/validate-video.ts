// Offline, paired replay. The clip annotations never enter the damage engine.
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSample } from '../lib/sample.ts'
import { abilityName } from '../shared/combat/ability-names.ts'
import { talentLevels } from '../shared/team/talents.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { verifyRuntime } from '../lib/node/axis.ts'
import { outputDir } from './validation/output.ts'
import { replayTrace, type Observer } from './validation/probe.ts'
import archived from '../examples/validation/results.json' with { type: 'json' }
import { measureConfig, observerBinary, seed } from './impact/run.ts'

const count = 160,
  maxOffset = 2
const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length
const errorPct = (value, reference) => (reference > 0 ? (value / reference - 1) * 100 : null)
const byId = (ids: string[], fn: (id: string, i: number) => any): Record<string, any> =>
  Object.fromEntries(ids.map((id, i) => [id, fn(id, i)]))
function percentile(sorted, p) {
  const i = p * (sorted.length - 1),
    lo = Math.floor(i),
    hi = Math.ceil(i)
  return sorted[lo] + (i - lo) * (sorted[hi] - sorted[lo])
}

function checkCase(c) {
  const present = (x) => Number.isFinite(x) && x > 0
  if (
    !c.id ||
    !c.url ||
    !c.config ||
    !present(c.duration) ||
    !present(c.total) ||
    !present(c.fps) ||
    !Number.isSafeInteger(c.warmupFrames) ||
    c.warmupFrames < 0 ||
    !Number.isSafeInteger(c.seed) ||
    c.seed < 0 ||
    (c.reportedDps !== undefined && !present(c.reportedDps)) ||
    !Array.isArray(c.hits) ||
    !c.actual ||
    Object.values(c.actual).some((x: any) => !Number.isFinite(x) || x < 0)
  )
    throw Error('视频资料不完整 ' + c.id)
  const unique = new Set()
  for (const h of c.hits) {
    const key = JSON.stringify([h.id, h.ability, h.ordinal])
    if (
      !h.id ||
      !h.ability ||
      !Number.isFinite(h.t) ||
      h.t < 0 ||
      h.t >= c.duration ||
      !present(h.damage) ||
      !Number.isSafeInteger(h.ordinal) ||
      h.ordinal < 1 ||
      unique.has(key) ||
      (h.crit !== undefined && typeof h.crit !== 'boolean')
    )
      throw Error('请核对命中记录 ' + c.id + ' ' + key)
    unique.add(key)
  }
}

function compareHit(observed, hits, ids, start) {
  const { id, ability, ordinal, crit } = observed
  const candidates = hits.filter((x) => ids[x.index] === id && x.ability === ability)
  const isolated = candidates.filter((x) => Math.abs((x.frame - start) / 60 - observed.t) <= maxOffset)
  const h = observed.byTime ? (isolated.length === 1 ? isolated[0] : null) : candidates[ordinal - 1]
  if (!h) return { ...observed, status: 'missing' }
  const simulatedTime = (h.frame - start) / 60
  const offset = simulatedTime - observed.t
  const result = {
    ...observed,
    frame: h.frame,
    simulatedTime,
    offset,
    raw: h.damage,
    simulatedCrit: h.crit,
    shared: !!h.shared,
    contributors: h.contributors?.map((p) => ({ ...p, id: ids[p.index] })),
    element: h.element,
    reaction: h.reaction,
    calc: h.calc,
  }
  // Never compare an attack from a different rotation. A once-per-round
  // Q can still match by time if an earlier Q was skipped.
  if (Math.abs(offset) > maxOffset) return { ...result, status: 'timing-mismatch' }
  let compared = h.damage
  if (crit !== undefined && !h.shared) {
    if (typeof h.crit !== 'boolean') return { ...result, status: 'unknown-crit' }
    if (crit !== h.crit) {
      const cd = h.calc?.cd
      if (!Number.isFinite(cd) || cd < 0) return { ...result, status: 'unknown-crit' }
      compared = (h.damage * (crit ? 1 + cd : 1)) / (h.crit ? 1 + cd : 1)
    }
  }
  return { ...result, status: 'matched', compared, errorPct: errorPct(compared, observed.damage) }
}

// Attribute order from pkg/core/attributes/stats.go. TraceStats has folded
// percentage bonuses into HP, ATK and DEF. ER/crit/DMG are fractions.
function panel({ stats: s, energy, hp }) {
  if (s.length !== 26 || !s.every(Number.isFinite)) throw Error('无法解析面板属性')
  return {
    hp: s[3],
    currentHp: hp,
    atk: s[5],
    def: s[2],
    er: s[7],
    em: s[8],
    cr: s[9],
    cd: s[10],
    energy,
    pyro: s[12],
    hydro: s[13],
    cryo: s[14],
    electro: s[15],
    anemo: s[16],
    geo: s[17],
    dendro: s[18],
    physical: s[19],
    dmg: s[21],
  }
}

export function traceVideo(c: any, binary: Observer, marks?: Record<string, boolean>) {
  const trace = replayTrace(binary, c.config, c.seed, marks)
  const start = c.warmupFrames ?? 0
  if ((trace.frames - start) / 60 < c.duration) throw Error('记录器未覆盖视频窗口 ' + c.id)
  return trace
}

export function observeVideo(c, binary) {
  return summarizeTrace(c, traceVideo(c, binary))
}
export function summarizeTrace(c, trace) {
  const start = c.warmupFrames ?? 0
  const ids = trace.players.map((_, i) =>
    trace.logs
      .find((e) => e.frame === 0 && e.char_index === i && e.msg?.startsWith('stat calc done for '))
      ?.msg.slice('stat calc done for '.length),
  )
  if (
    ids.some((id) => !id) ||
    new Set(ids).size !== ids.length ||
    [...Object.keys(c.actual), ...c.hits.map((h) => h.id)].some((id) => !ids.includes(id))
  )
    throw Error('视频角色与引擎编号不一致 ' + c.id + ' ' + ids)
  const visible = ({ frame }) => frame >= start && (frame - start) / 60 < c.duration
  const sample = parseSample(trace)
  const hits = sample.hits.filter(visible)
  const actions = sample.actions
    .filter(visible)
    .map(({ frame, index, action }) => ({ frame, t: (frame - start) / 60, id: ids[index], action }))
  const panels = (f) => byId(ids, (_, i) => panel(trace.players[i].findLast((x) => x.frame <= f).data))
  const compared = c.hits.map((h) => {
    const result = compareHit(h, hits, ids, start)
    if (h.byTime && result.status === 'missing') {
      const failures = trace.decisions.filter(
        (d) =>
          d.cast === false &&
          !d.ready &&
          ids[d.index] === h.id &&
          visible(d) &&
          (d.frame - start) / 60 >= h.t - 3 &&
          (d.frame - start) / 60 < h.t,
      )
      if (failures.length) result.failedChecks = failures.map((d) => ({ ...d, t: (d.frame - start) / 60 }))
    }
    return result
  })
  return {
    seed: c.seed,
    initial: panels(0),
    windowStart: start ? panels(start) : undefined,
    dps: hits.reduce((sum, h) => sum + h.damage, 0) / c.duration,
    actions,
    hits: compared,
  }
}

async function runVersion(name, c) {
  const rows = await measureConfig(name, c.config, count, { startFrame: c.warmupFrames, seconds: c.duration })
  const trace = observeVideo(c, observerBinary(name))
  const same = rows.find((r) => r.seed === trace.seed)
  if (same && Math.abs(trace.dps - same.dps) > 1e-4)
    throw Error('逐帧记录和批量仿真不一致 ' + c.id + ' ' + name + ' ' + trace.dps + ' / ' + same.dps)
  const ids = Object.keys(trace.initial)
  const dps = rows.map((r) => r.dps).sort((a, b) => a - b)
  const meanDps = mean(dps)
  const errors = trace.hits
    .filter((h) => h.status === 'matched')
    .map((h) => Math.abs(h.errorPct))
    .sort((a, b) => a - b)
  const characters = byId(ids, (id) => {
    const damage = mean(rows.map((r) => r[id] ?? 0)) * c.duration
    const groups = Object.groupBy(rows, (r) => r[id + '.Q'] ?? 0)
    const bursts = Object.entries(groups).map(([n, group]) => ({
      n: Number(n),
      count: group.length,
      meanDps: mean(group.map((r) => r.dps)),
    }))
    return { damage, errorPct: errorPct(damage, c.actual[id]), meanQ: mean(rows.map((r) => r[id + '.Q'] ?? 0)), bursts }
  })
  return {
    meanDps,
    damage: meanDps * c.duration,
    errorPct: errorPct(meanDps, c.reportedDps ?? c.total / c.duration),
    sd: Math.sqrt(dps.reduce((s, d) => s + (d - meanDps) ** 2, 0) / (count - 1)),
    p10: percentile(dps, 0.1),
    p90: percentile(dps, 0.9),
    characters,
    medianAbsoluteErrorPct: errors.length ? percentile(errors, 0.5) : null,
    trace,
  }
}

// Read just the fixed layout of our three fixtures. No user scripts are
// accepted here and the display values are never fed back into the engine.
export function fixtureBuilds(config: string): Record<string, any> {
  const builds = []
  for (const [, id, level, cons, base] of config.matchAll(/^(\w+) char lvl=(\d+)\/\d+ cons=(\d+) talent=([\d,]+)/gm)) {
    const lines = config
      .split('\n')
      .filter((line) => line.startsWith(id + ' add '))
      .join('\n')
    const [, weapon, refine, weaponLevel] = lines.match(/weapon="(\w+)" refine=(\d+) lvl=(\d+)/) ?? []
    const [, set] = lines.match(/set="(\w+)" count=4/) ?? []
    if (!set || !weapon) throw Error('缺少录像配装 ' + id)
    builds.push({
      id,
      level: +level,
      cons: +cons,
      talents: base.split(',').map(Number),
      weapon,
      refine: +refine,
      weaponLevel: +weaponLevel,
      set,
    })
  }
  if (builds.length !== 4) throw Error('请核对录像队伍')
  return Object.fromEntries(builds.map((b, i) => [b.id, { ...b, effective: talentLevels(builds, i) }]))
}

export async function compareVideo(input) {
  const c = { seed: seed + 2, warmupFrames: 0, ...input }
  checkCase(c)
  const previous = archived.cases.find((r) => r.id === c.id)
  if (
    previous?.configSha256 !== createHash('sha256').update(c.config).digest('hex') ||
    previous.duration !== c.duration ||
    previous.seed !== c.seed ||
    previous.warmupFrames !== c.warmupFrames ||
    archived.seed !== seed ||
    archived.count !== count
  )
    throw Error('录像与历史对照条件不一致 ' + c.id)
  const after = previous.video
  const video = await runVersion('axis', c)
  const { hits: _hits, config, ...metadata } = c
  return {
    ...metadata,
    builds: fixtureBuilds(config),
    configSha256: createHash('sha256').update(config).digest('hex'),
    measuredDps: c.reportedDps ?? c.total / c.duration,
    derivedDps: c.total / c.duration,
    after,
    video,
  }
}

const fmt = (n) => Math.round(n).toLocaleString('en-US')
const pct = (n) => (n > 0 ? '+' : '') + n.toFixed(2) + '%'
const character = (id) => catalog.characters.find((c) => c.id === id)?.name ?? id
const title = (id) => ({ ice: '冰神', danica: '达妮卡', swirl: '星扩散' })[id] ?? id
const skill = (h) => abilityName(h.id, h.ability) ?? h.ability

function caseTables(c) {
  const { after: a, video: b } = c
  const lines = [
    '',
    '## [' + title(c.id) + '](' + c.url + ')',
    '',
    '实测总伤 ' +
      fmt(c.total) +
      '，计时 ' +
      c.duration +
      ' 秒。' +
      (c.reportedDps != null
        ? '视频显示 ' + fmt(c.reportedDps) + ' DPS，按总伤和显示时长反算约 ' + fmt(c.derivedDps) + ' DPS。'
        : ''),
    '',
    '| 角色 | 实测总伤 | 历史录像组总伤 | Axis 总伤 | Axis 误差 | 平均 Q 次数（历史 → Axis） |',
    '|---|---:|---:|---:|---:|---:|',
  ]
  for (const [id, now] of Object.entries<any>(b.characters)) {
    const old = a.characters[id]
    lines.push(
      '| ' +
        character(id) +
        ' | ' +
        (c.actual[id] == null ? '—' : fmt(c.actual[id])) +
        ' | ' +
        fmt(old.damage) +
        ' | ' +
        fmt(now.damage) +
        ' | ' +
        (now.errorPct == null ? '—' : pct(now.errorPct)) +
        ' | ' +
        old.meanQ.toFixed(2) +
        ' → ' +
        now.meanQ.toFixed(2) +
        ' |',
    )
  }
  for (const [id, { bursts }] of Object.entries<any>(b.characters)) {
    if (bursts.length > 1)
      lines.push(
        '',
        character(id) +
          '按开 Q 次数分组后的全队均值为 ' +
          bursts.map((g) => g.n + ' 次 ' + fmt(g.meanDps) + ' DPS（' + g.count + ' 组）').join('，') +
          '。',
      )
  }
  if (!b.trace.hits.length) return [...lines, '', '未标注可核对的单击。']
  lines.push(
    '',
    '诊断种子 ' + c.seed + '。帧差按视频的 ' + c.fps + ' 帧/秒四舍五入，正数表示 Axis 命中较晚。',
    '',
    '| 桩计时（秒） | 角色 · 技能 | 视频判暴 | 实测 | 历史录像组 | Axis | Axis 误差 | 帧差 |',
    '|---:|---|---|---:|---:|---:|---:|---:|',
  )
  const result = (h) =>
    h.status === 'matched'
      ? fmt(h.compared)
      : h.status === 'missing'
        ? '缺失'
        : h.status === 'timing-mismatch'
          ? '错位'
          : '判暴不明'
  for (const [i, h] of b.trace.hits.entries()) {
    const frames = Math.round(h.offset * c.fps)
    const diff = Number.isFinite(frames) ? (frames > 0 ? '+' : '') + frames : '—'
    const crit = h.shared ? '共享' : h.crit == null ? '未知' : h.crit ? '暴击' : '未暴击'
    lines.push(
      '| ' +
        h.t.toFixed(2) +
        ' | ' +
        character(h.id) +
        ' · ' +
        skill(h) +
        ' | ' +
        crit +
        ' | ' +
        fmt(h.damage) +
        ' | ' +
        result(a.trace.hits[i]) +
        ' | ' +
        result(h) +
        ' | ' +
        (h.errorPct == null ? '—' : pct(h.errorPct)) +
        ' | ' +
        diff +
        ' |',
    )
  }
  for (const h of b.trace.hits.filter((x) => x.failedChecks)) {
    const last = h.failedChecks.at(-1)
    lines.push(
      '',
      character(h.id) +
        '在 ' +
        h.failedChecks[0].t.toFixed(2) +
        '–' +
        last.t.toFixed(2) +
        ' 秒检查 Q 共 ' +
        h.failedChecks.length +
        ' 次，末次能量 ' +
        last.value.toFixed(2) +
        ' / ' +
        last.need +
        '。该次重放没能打出实机 ' +
        h.t.toFixed(2) +
        ' 秒的伤害。',
    )
  }
  return lines
}

export function report(cases) {
  const lines = [
    '# 实机打桩对照',
    '',
    '历史录像组沿用 examples/validation/results.json 中的 video 样本，早于迁移前的生产版本。每组均使用相同的 ' +
      count +
      ' 个种子（' +
      seed +
      '–' +
      (seed + count - 1) +
      '）。实机 DPS 优先采用视频读数，缺少读数时按总伤害除以打桩秒数计算。视频时长和伤害显示取整可能造成少量差异。误差以实机为基准。',
    '',
    '| 视频 | 秒数 | 实机 DPS | 历史录像组 | 误差 | Axis | 误差 | Axis P10–P90 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
  ]
  for (const c of cases) {
    const { after: a, video: b } = c
    lines.push(
      '| [' +
        title(c.id) +
        '](' +
        c.url +
        ') | ' +
        c.duration +
        ' | ' +
        fmt(c.measuredDps) +
        (c.reportedDps == null ? '（反算）' : '（视频）') +
        ' | ' +
        fmt(a.meanDps) +
        ' | ' +
        pct(a.errorPct) +
        ' | ' +
        fmt(b.meanDps) +
        ' | ' +
        pct(b.errorPct) +
        ' | ' +
        fmt(b.p10) +
        '–' +
        fmt(b.p90) +
        ' |',
    )
  }
  lines.push(
    '',
    '| 视频 | 已匹配 / 标注 | 单击绝对误差中位数 | 缺失 | 时间偏移超过 ±' + maxOffset + ' 秒 | 暴击状态不明 |',
    '|---|---:|---:|---:|---:|---:|',
  )
  for (const c of cases) {
    const hits = c.video.trace.hits
    const n = (status) => hits.filter((h) => h.status === status).length
    const err = c.video.medianAbsoluteErrorPct
    lines.push(
      '| ' +
        title(c.id) +
        ' | ' +
        n('matched') +
        ' / ' +
        hits.length +
        ' | ' +
        (err == null ? '—' : err.toFixed(3) + '%') +
        ' | ' +
        n('missing') +
        ' | ' +
        n('timing-mismatch') +
        ' | ' +
        n('unknown-crit') +
        ' |',
    )
  }
  lines.push(
    '',
    '匹配数量和单击绝对误差中位数取自 Axis 重放。逐击表按相同种子、角色、技能和序号对应，冰神 Q 按前后 2 秒内唯一的同技能命中对应，仅对明确标注暴击状态的非共享伤害换算单击。总伤和 DPS 均保留模拟原值。详见 [results.json](./results.json)。',
  )
  return [...lines, ...cases.flatMap(caseTables), ''].join('\n')
}

async function main() {
  const cases = []
  for (const id of ['ice', 'danica', 'swirl']) {
    const source = await import('./validation/' + id + '.ts')
    if (!source.cases?.length) throw Error('缺少实测样本 ' + id)
    for (const c of source.cases) {
      if (cases.some((x) => x.id === c.id)) throw Error('重复样本 ' + c.id)
      const result = await compareVideo(c)
      cases.push(result)
      console.log(c.id, fmt(result.measuredDps), fmt(result.after.meanDps), fmt(result.video.meanDps))
    }
  }
  const out = outputDir()
  const data = {
    revision: verifyRuntime().version,
    seed,
    count,
    maxOffset,
    versions: { after: 'archived video ' + archived.revision, video: 'axis' },
    cases,
  }
  writeFileSync(join(out, 'results.json'), JSON.stringify(data, null, 2) + '\n')
  writeFileSync(join(out, 'results.md'), report(cases))
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
