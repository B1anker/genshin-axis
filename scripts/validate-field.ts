// Default CI blocks regressions, --strict additionally rejects known gaps.
// Neither path rewrites the manually reviewed limits.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { engineDir } from '../lib/node/axis.ts'
import { verifiedRust } from './rust-build.ts'
import { clockCheck, stressClock } from './validation/danica-clock.ts'
import { bounds, recordings, score, seed, sweep, tolerance } from './validation/danica-triggers.ts'
import { dec24Baseline, replayDec24 } from './validation/dec24.ts'
import { regressionErrors, replayField, type Baseline } from './validation/field.ts'

export function validateField() {
  const build = verifiedRust()
  const cases = recordings()
  const { limits, clips, controls } = replayField(build.path, cases)
  const baseline: Baseline = JSON.parse(
    readFileSync(join(import.meta.dir, '../examples/validation/field/baseline.json'), 'utf8'),
  )
  const december = replayDec24(build.path)
  const regressions = [
    ...regressionErrors(baseline, limits),
    ...regressionErrors(dec24Baseline(december.limits), december.limits),
  ]
  const clock = clockCheck(cases)
  const external = stressClock(clock.period)
  const thresholds = sweep(cases)
  const fixed = [90, 100, 105].map((f) => score(cases, f))
  const unresolved =
    december.clips.some(
      (c) =>
        c.within !== c.observed ||
        c.extra > 0 ||
        c.inversions.length > 0 ||
        c.harmony.possible !== c.harmony.observed ||
        c.harmony.emitted !== c.harmony.observed,
    ) ||
    clips.some((c) => c.incidents.length) ||
    controls.some((c) =>
      Object.entries(c.metrics).some(
        ([k, v]) => v > 0 && /^(outliers|stackWindows|roundGaps)$|\.(extra|missing|countError)$/.test(k),
      ),
    )
  return {
    build,
    december,
    seed,
    tolerance,
    clips,
    controls,
    regressions,
    unresolved,
    limits,
    thresholds,
    constraints: { hit: bounds(cases, 'hit'), response: bounds(cases, 'response') },
    fixed,
    clock,
    external,
  }
}
type Report = ReturnType<typeof validateField>
export function exitStatus(data: Pick<Report, 'regressions' | 'unresolved'>, strict: boolean) {
  return data.regressions.length ? 1 : strict && data.unresolved ? 2 : 0
}
function describe(data: Report) {
  const { clips, regressions, controls, clock, external } = data
  const lines = [
    '# 实机逐击验证',
    '',
    'Rust 构建 `' + data.build.binary + '`，种子 ' + seed + '。协同按战报时间前后 ' + tolerance + ' 帧一对一配对。',
    '',
    regressions.length ? '**出现 ' + regressions.length + ' 项回归或输入变更。**' : '**相对冻结基线没有退步。**',
    data.unresolved ? '仍有未解释的实机差异。' : '本批样本在检查范围内通过。',
    '',
    '## 12 月 24 日原轴',
    '',
    '| 录像 | 种子 | 非共算配对 | 伤害误差 <1% | ≥5% | 多击 | 相邻逆序 | 共算触发对齐 | 独立可比 | 可达 <1% |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...data.december.clips.map(
      ({ id, seed, matched, observed, within, large, extra, inversions, harmony: h }) =>
        `| ${id} | ${seed} | ${matched}/${observed} | ${within} | ${large} | ${extra} | ${inversions.length} | ${h.aligned}/${h.observed} | ${h.singles} | ${h.possible} |`,
    ),
    '',
    '逐角色、招式在前后 30 帧内保序配对。相邻逆序按非共算累计入账顺序统计，包含同一木桩时刻。共算按触发组次、归属、时点和波次核对，枚举可达暴击档只用于检验单笔的可能性。',
    '',
    '## 原生回放',
    '',
    '| 录像 | 分组 | 配对 | 漏击 | 多击 | 首次未配对 | 105 帧模型首次判断错 |',
    '| --- | --- | ---: | ---: | ---: | --- | --- |',
  ]
  for (const c of clips) {
    const first = c.incidents[0]
    const error = c.decisions.find((d) => d.predicted !== (d.response !== null))
    const incident = first
      ? 'trigger' in first
        ? '多算 ' +
          first.seconds.toFixed(2) +
          ' 秒，触发 F' +
          first.trigger +
          (first.previousExpiry === null ? '' : '，上次到期 F' + first.previousExpiry)
        : '漏 ' + first.seconds.toFixed(2) + ' 秒'
      : '无'
    const local = error ? (error.hit / 100).toFixed(2) + ' 秒 ' + error.attack : '无'
    lines.push(
      '| ' +
        [
          c.id,
          c.split === 'fit' ? '分析' : '复验',
          c.matched + '/' + c.matches.length,
          c.matches.length - c.matched,
          c.extras.length,
          incident,
          local,
        ].join(' | ') +
        ' |',
    )
  }
  const observed = clips.flatMap((c) => c.matches),
    matched = observed.filter((m) => m.actual).length
  lines.push(
    '',
    '合计配对 ' +
      matched +
      '/' +
      observed.length +
      '，漏 ' +
      (observed.length - matched) +
      ' 次，多 ' +
      clips.flatMap((c) => c.extras).length +
      ' 次。',
    '操作轴由录像重建。首次未配对按落伤算，触发条件另用实机前台命中重判，两种偏差可能起于不同位置。',
    '',
    '## 触发判断与时钟假设',
    '',
  )
  const ds = clips.flatMap((c) => c.decisions)
  const n = (status: string) => ds.filter((d) => d.status === status).length
  lines.push(
    '共 ' +
      ds.length +
      ' 次前台命中。105 帧连续预测错 ' +
      (n('history') + n('local')) +
      ' 次。若每次只用之前实测的触发候选校正历史，' +
      n('history') +
      ' 次恢复，' +
      n('local') +
      ' 次仍错，另暴露 ' +
      n('exposed') +
      ' 次。校正结果只用于排查。',
    '',
  )
  for (const r of data.thresholds)
    lines.push(
      '- 从上次' +
        (r.best.anchor === 'hit' ? '前台命中' : '协同落伤') +
        '起算，分析集选出 ' +
        r.best.frames +
        ' 帧，复验集错 ' +
        r.check.errors +
        ' 次。',
    )
  lines.push('', '如果所有候选都合格，即使每个时点允许 ±15 毫秒读数误差，固定间隔也必须同时满足下列上下限。', '')
  for (const [anchor, limits] of Object.entries(data.constraints)) {
    const interval = (r: typeof limits.longestSkip) =>
      r.id + ' ' + (r.from / 100).toFixed(2) + ' → ' + (r.to / 100).toFixed(2) + ' 秒'
    lines.push(
      `- 从上次${anchor === 'hit' ? '命中' : '协同落伤'}起算。${interval(limits.longestSkip)} 没触发，间隔须大于 ${limits.lowerExclusiveMs} 毫秒。${interval(limits.shortestSuccess)} 触发，间隔须不超过 ${limits.upperInclusiveMs} 毫秒。`,
    )
  }
  const check = clock.evaluations.filter((c) => c.split === 'check')
  lines.push(
    '',
    '### 首次触发判断偏差附近的引擎记录',
    '',
    '只列同角色前后 6 帧内最近的伤害，若有并列则留空。此列帮助回查前台状态与冷却，不参与配对计分。',
    '',
    '| 录像 | 实机命中秒 | 实机协同秒 | 模拟命中帧 | 上次冷却到期帧 | 模拟协同帧 |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
  )
  for (const c of clips) {
    const start = c.decisions.findIndex((d) => d.predicted !== (d.response !== null))
    if (start < 0) continue
    const radius = c.decisions
      .slice(start)
      .filter((d) => d.status !== 'ok')
      .slice(0, 3)
    for (const d of radius)
      lines.push(
        '| ' +
          [
            c.id,
            (d.hit / 100).toFixed(2),
            d.response === null ? '无' : (d.response / 100).toFixed(2),
            d.nearby?.frame ?? '',
            d.nearby?.previousExpiry ?? '',
            d.nearby?.release ?? '',
          ].join(' | ') +
          ' |',
      )
  }
  lines.push('', '### 周期检查的复验')
  const checkFixed = data.thresholds[0].reference
  lines.push(
    '',
    '复验集共 ' +
      clips.filter((c) => c.split === 'check').flatMap((c) => c.decisions).length +
      ' 次前台命中。用已观测历史逐击重判，105 帧模型错 ' +
      checkFixed.local +
      ' 次。',
  )
  lines.push(
    '',
    '假设每次触发后满 1.5 秒再等下一次检查，分析集局部搜索得到 ' +
      clock.period / 10 +
      ' 毫秒。假设战报时刻各有 ±15 毫秒读数误差，起始相位未知。' +
      '全片事后可行 ' +
      clock.evaluations.filter((c) => c.phases).length +
      '/' +
      clips.length +
      '。复验时每次只看此前观察，以条件概率过半判定，错 ' +
      check.reduce((n, c) => n + c.errors, 0) +
      ' 次，未能继续判断 ' +
      check.flatMap((c) => c.predictions).filter((p) => p.wrong === null).length +
      ' 次。',
    '',
    '桑多涅七段扫射与射线各从首次协同起算，' +
      external.sandrone.variants +
      ' 种候选组合中 ' +
      external.sandrone.feasible +
      ' 种可共用一个相位。把第一段向前扩展至 6.00 秒冰神点按，能和第三段共用相位的组合剩 ' +
      external.sandrone.withTapAndThirdRound +
      ' 种。',
  )
  for (const r of external.p1)
    lines.push(
      '冰神 P1 按 ' +
        r.lo +
        '–' +
        r.hi +
        ' 帧响应窗，整片共用相位剩 ' +
        r.common +
        ' 个，每次入场或施放按固定偏移重置剩 ' +
        r.relative +
        ' 个。',
    )
  lines.push('', '## 其他配队', '', '以下为逐击或同一条合并读数的核对。部分暴击档从伤害推得，只能比较同档伤害。')
  for (const c of controls) lines.push('', '### ' + c.id, '', ...c.details.map((d) => '- ' + d))
  if (regressions.length) lines.push('', '## 新退步或输入变动', '', ...regressions.map((s) => '- ' + s))
  return lines.join('\n') + '\n'
}
function events(data: Report) {
  const lines = [
    'clip,split,hit_s,attack,hud_coord_s,previous_predicted_s,previous_observed_s,fixed105,corrected_history,classification,poll_probability,nearby_native_frame,previous_expiry_frame,release_frame',
  ]
  const time = (t: number | null) => (t === null ? '' : (t / 100).toFixed(2))
  for (const c of data.clips) {
    const predictions = data.clock.evaluations.find((x) => x.id === c.id).predictions
    c.decisions.forEach((d, i) =>
      lines.push(
        [
          c.id,
          c.split,
          time(d.hit),
          d.attack,
          time(d.response),
          time(d.previousPredicted),
          time(d.previousObserved),
          +d.predicted,
          +d.conditioned,
          d.status,
          predictions[i].p?.toFixed(6),
          d.nearby?.frame,
          d.nearby?.previousExpiry,
          d.nearby?.release,
        ].join(','),
      ),
    )
  }
  return lines.join('\n') + '\n'
}
if (import.meta.main) {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { strict: { type: 'boolean', default: false }, out: { type: 'string' } },
  })
  const dir = values.out ? resolve(values.out) : join(engineDir(), 'validation', 'field')
  const data = validateField()
  mkdirSync(dir, { recursive: true })
  const report = describe(data)
  writeFileSync(join(dir, 'field-report.md'), report)
  writeFileSync(join(dir, 'field-report.json'), JSON.stringify(data, null, 2) + '\n')
  writeFileSync(join(dir, 'field-decisions.csv'), events(data))
  console.log(report)
  console.log('输出目录', dir)
  process.exitCode = exitStatus(data, values.strict)
}
