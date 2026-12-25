import { elementNames, reactions } from '../labels.ts'
import { fmt } from '../format.ts'

const statusText = { matched: '已配对', missing: '缺失', extra: '模拟额外', beforeOnly: '仅修前额外' }
const finite = Number.isFinite
const relative = (value, base) => (finite(value) && base > 0 ? ((value - base) * 100) / base : null)
const subtract = (a, b) => (finite(a) && finite(b) ? +(a - b).toFixed(4) : null)
const critText = (r) => (r.observed == null ? '无原片' : r.crit == null ? '未判断' : r.crit ? '推断暴击' : '推断未暴击')
const simCrit = (r) => (r?.simCrit == null ? '' : r.simCrit ? '暴击' : '未暴击')
const amount = (r) => r.observed ?? r.raw ?? r.before?.raw
const element = (r) => elementNames[r.element] ?? r.element
const reaction = (r) => reactions[r.reaction] ?? r.reaction

// Use the same video hit as the denominator for both versions. Missing
// samples are never zero damage, and extra hits have no video baseline.
const value = (r, basis) => (basis === 'c6' ? r?.c6Mean : basis === 'avg' ? r?.avg : r?.compared)
const gap = (r, basis) => subtract(value(r, basis), r.observed)
const rate = (r: any, basis?: string) => relative(value(r, basis), r.observed)
const impact = (r, basis) => subtract(value(r, basis), value(r.before, basis))
function result(r, basis) {
  if (r.observed == null) return r.status
  return finite(value(r, basis)) ? 'matched' : 'missing'
}
function shift(r, basis) {
  if (r.observed == null || !('before' in r)) return null
  const previous = value(r.before, basis)
  if (!finite(previous)) return finite(value(r, basis)) ? 'fixed' : null
  const delta = gap(r, basis)
  if (delta == null) return 'lost'
  const change = subtract(Math.abs(delta), Math.abs(subtract(previous, r.observed)))
  return change < 0 ? 'improved' : change > 0 ? 'worse' : null
}

const byTime = (a, b) => (a.t ?? a.simT ?? a.before?.simT) - (b.t ?? b.simT ?? b.before?.simT)
const magnitude = (n) => (n == null ? -1 : Math.abs(n))
export function filterRows(rows: any[], { id, difference, minimum, sort, basis }: any) {
  const selected = rows.filter((r) => {
    if ((id && id !== r.id) || amount(r) < minimum) return false
    switch (difference) {
      case 'all':
        return true
      case 'hud':
        return r.videoLayers != null
      case 'paired':
      case 'inferred':
        return r.status === 'matched' && finite(r.before?.compared) && (difference === 'paired' || r.crit != null)
      case 'flagged':
        return result(r, basis) !== 'matched' || Math.abs(rate(r, basis)) >= 5
      case 'low':
        return rate(r, basis) <= -5
      case 'high':
        return rate(r, basis) >= 5
      case 'unresolved':
        return r.status === 'matched' && r.crit == null
      case 'changed':
        return r.crit != null && r.simCrit != null && r.crit !== r.simCrit
      case 'fixed':
      case 'lost':
      case 'improved':
      case 'worse':
        return shift(r, basis) === difference
      default:
        return result(r, basis) === difference
    }
  })
  const key = { damage: amount, gap, rate, impact }[sort]
  return selected.sort(key ? (a, b) => magnitude(key(b, basis)) - magnitude(key(a, basis)) || byTime(a, b) : byTime)
}

function csvField(value) {
  if (value == null) return ''
  if (typeof value === 'number') return String(value)
  const safe = /^\s*[=+@-]/.test(value) ? "'" + value : String(value)
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function rowsCsv(rows: any[], scenario?: string) {
  const header = [
    '配对结果',
    '伤害来源',
    '木桩时间（秒）',
    '原片日志证据帧',
    '原片证据时间（秒）',
    '原片日志行',
    '复核帧',
    '复核日志行',
    '原片伤害',
    '元素',
    '模拟反应',
    '档位推断（未经逐击确认）',
    '原片图标层数',
    '原片面板攻击',
    '原片面板暴伤（%）',
    '仅替换层数试算',
  ]
  const version = [
    '模拟命中时间（秒）',
    '模拟帧',
    '技能',
    '极星辉域层数',
    '反应系数',
    '攻击',
    '自然单场伤害',
    '自然单场暴击',
    '未暴击试算',
    '暴击试算',
    '档位诊断伤害',
    '诊断减原片',
    '诊断偏差（%）',
    '逐击均值',
    '配对场次',
    '均值减原片',
    '均值偏差（%）',
    '暴击次数',
    '暴击均值',
    '三击全暴组配对场次',
    '三击全暴组均值',
  ]
  const both = Boolean(scenario) || rows.some((r) => 'before' in r)
  function fields(s, observed) {
    return [
      s?.simT,
      s?.frame,
      s?.skill,
      s?.layers,
      s?.field,
      s?.simAtk,
      s?.raw,
      simCrit(s),
      s?.normal,
      s?.critical,
      s?.compared,
      subtract(s?.compared, observed),
      relative(s?.compared, observed),
      s?.avg,
      s?.avgCount,
      subtract(s?.avg, observed),
      relative(s?.avg, observed),
      s?.crits,
      s?.critMean,
      s?.c6Count,
      s?.c6Mean,
    ]
  }
  for (const label of both ? ['修前', '修后'] : ['']) header.push(...version.map((col) => label + col))
  if (scenario) header.unshift('模拟口径')
  return (
    '\uFEFF' +
    [
      header,
      ...rows.map((r) => [
        ...(scenario ? [scenario] : []),
        statusText[r.status],
        r.name,
        r.t,
        r.videoFrame,
        r.pts,
        r.logRow,
        r.referenceFrame,
        r.referenceRow,
        r.observed,
        element(r),
        reaction(r),
        critText(r),
        r.videoLayers,
        r.videoAtk,
        r.videoCd,
        r.fieldOnly,
        ...(both ? fields(r.before, r.observed) : []),
        ...fields(r, r.observed),
      ]),
    ]
      .map((line) => line.map(csvField).join(','))
      .join('\r\n')
  )
}

// Keep the original ordinal even for simultaneous hits. Report both
// damage tiers rather than inferring additional crits from the trial.
export function probeCsv(rows, { timingHypothesis, oneFrame }) {
  const variants = [timingHypothesis, oneFrame]
  const header = ['序号', '原片日志帧', '木桩秒数', '角色', '元素', '原片伤害', '原轴种子1命中帧', '原轴种子1伤害']
  for (const name of ['合并实验', '一帧试验'])
    header.push(
      ...[
        '技能',
        '种子1命中帧',
        '时间差（毫秒）',
        '种子1伤害',
        '未暴击试算',
        '暴击试算',
        '逐击均值',
        '配对场次',
        '全暴组均值',
        '全暴组配对场次',
        '原片普攻挂冰',
        '模拟普攻挂冰',
      ].map((s) => name + s),
    )
  const fields = rows
    .filter((r) => r.ordinal)
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((r) => [
      r.ordinal,
      r.videoFrame,
      r.t,
      r.name,
      r.element,
      r.observed,
      r.frame,
      r.raw,
      ...variants.flatMap((v) => {
        const h = v.hits.find((a) => a.ordinal === r.ordinal)
        const ice = v.honor.find((a) => a.ordinal === r.ordinal)
        return [
          h?.skill,
          h?.frame,
          h?.frame == null ? null : Math.round((h.frame / 60 - r.t) * 1000),
          h?.raw,
          h?.normal,
          h?.critical,
          h?.avg,
          h?.avgCount,
          h?.c6Mean,
          h?.c6Count,
          ice?.units,
          ice?.applied,
        ]
      }),
    ])
  return '\uFEFF' + [header, ...fields].map((row) => row.map(csvField).join(',')).join('\r\n')
}

export function cohortCsv(data) {
  const lines = data.samples
    .filter((s) => s.c6 === '111')
    .map((s) => [
      s.seed,
      s.dps,
      data.reported,
      subtract(s.dps, data.reported),
      relative(s.dps, data.reported).toFixed(4),
      '暴击',
      '暴击',
      '暴击',
      ...[0, 1].map((i) => (s.iceBursts?.[i] == null ? '未命中' : s.iceBursts[i] === '1' ? '暴击' : '未暴击')),
    ])
  return (
    '\uFEFF' +
    [
      [
        '随机种子',
        '全队 DPS',
        '原片 DPS',
        '差值',
        '偏差（%）',
        '追击一',
        '追击二',
        '追击三',
        '冰神大招一',
        '冰神大招二',
      ],
      ...lines,
    ]
      .map((row) => row.map(csvField).join(','))
      .join('\r\n')
  )
}

// Compare like-for-like seeds, without discarding rotations that missed a burst.
export function timingCsv(base, timing) {
  const variants = [base, base.calibrated, timing.fixed, timing.motion]
  const bySeed = variants.map((v) => new Map<any, any>(v.samples.map((s) => [s.seed, s])))
  const header = [
    '随机种子',
    '实机 DPS',
    ...['原轴', '只校辉域', '校时原轴', '校时补第五段'].flatMap((name) => [
      name + ' DPS',
      name + ' 大招次数',
      name + ' 追击暴击顺序（1暴击）',
    ]),
    '校时原轴双暴期望',
    '校时补第五段双暴期望',
  ]
  const rows = base.samples.map(({ seed }) => [
    seed,
    base.reported,
    ...bySeed.flatMap((samples) => {
      const s = samples.get(seed)
      return [s.dps, s.bursts.split('/').filter(Boolean).length, s.c6.split('').join(' / ')]
    }),
    bySeed[2].get(seed).expected,
    bySeed[3].get(seed).expected,
  ])
  return '\uFEFF' + [header, ...rows].map((row) => row.map(csvField).join(',')).join('\r\n')
}

export function timingHitCsv({ controls, fixed, motion, early }) {
  const variants = [controls.original, controls.clock, controls.cancel, controls.both, fixed, motion, early]
  const header = [
    '战报秒数',
    '原片日志帧',
    '命中序号',
    '原片伤害',
    ...['原轴', '只校辉域', '只补第五段', '校辉域补第五段', '校时原轴', '校时补第五段', '提前四帧试算'].flatMap(
      (name) => ['命中帧', '辉域层数', '攻击力', '精通', '暴伤比例', '非暴击档', '暴击档'].map((k) => name + ' ' + k),
    ),
  ]
  const rows = motion.read.map(({ t, videoFrame, ordinal, observed }) => [
    t,
    videoFrame,
    ordinal,
    observed,
    ...variants.flatMap((v) => {
      const h = v.read.find((hit) => hit.ordinal === ordinal)
      return [h.frame, h.layers, h.atk, h.em, h.cd, h.normal, h.critical]
    }),
  ])
  return '\uFEFF' + [header, ...rows].map((row) => row.map(csvField).join(',')).join('\r\n')
}
