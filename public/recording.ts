import { evidence, gapReport, crossReport } from './recording-events.ts'
import { $, esc, fmt, icon, elementNames, reactions } from './ui.ts'

const statusText = { matched: '已配对', missing: '缺失', extra: '模拟额外', beforeOnly: '仅修前额外' }
const finite = Number.isFinite
const number = (n) => (finite(n) ? fmt(n) : '—')
const seconds = (n, digits = 2) => (finite(n) ? n.toFixed(digits) + ' 秒' : '—')
const percent = (n) => (!finite(n) ? '—' : (n > 0 ? '+' : '') + n.toFixed(n && Math.abs(n) < 0.005 ? 4 : 2) + '%')
const relative = (value, base) => (finite(value) && base > 0 ? ((value - base) * 100) / base : null)
const subtract = (a, b) => (finite(a) && finite(b) ? +(a - b).toFixed(4) : null)
const signed = (n) =>
  finite(n) ? (n > 0 ? '+' : '') + (n || 0).toLocaleString('en-US', { maximumFractionDigits: 4 }) : '—'
const critText = (r) => (r.observed == null ? '无原片' : r.crit == null ? '未判断' : r.crit ? '推断暴击' : '推断未暴击')
const simCrit = (r) => (r?.simCrit == null ? '' : r.simCrit ? '暴击' : '未暴击')
const amount = (r) => r.observed ?? r.raw ?? r.before?.raw
const warn = (n) => (Math.abs(n) >= 5 ? 'deviation' : '')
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

function actorRow(a, before) {
  const diff = relative(a.meanDamage, a.observed)
  const avatar =
    a.id === 'reaction'
      ? ''
      : `<img width="36" height="36" alt="" src="/icons/characters/UI_AvatarIcon_${encodeURIComponent(a.id[0].toUpperCase() + a.id.slice(1))}.png">`
  const loadout = a.weapon
    ? `<span class="hint">${esc(a.level)} 级 · ${esc(a.cons)} 命 · 基础天赋 ${esc(a.talents.join('/'))}</span>
    <small>${esc(a.weapon)} 精 ${esc(a.refine)} · ${esc(a.set)}</small>`
    : ''
  return `<div class="actor-row">
    <div class="flex">${avatar}<div><b>${esc(a.name)}</b> ${loadout}</div></div>
    <span data-label="原片">${number(a.observed)}</span>
    ${before ? `<span data-label="修前均值">${number(before.meanDamage)}</span>` : ''}
    <b data-label="${before ? '修后' : '自然'}均值">${number(a.meanDamage)}<small class="${warn(diff)}">${percent(diff)}</small></b>
  </div>`
}

function errors(m) {
  if (!m) return ''
  function pair(label, count, from, to) {
    const pct = (n) => (finite(n) ? n.toFixed(2) + '%' : '—')
    return `<span>${label} ${number(count)} 跳　${pct(from)} → <b>${pct(to)}</b></span>`
  }
  return `<div class="errors flex"><b>逐击加权绝对误差</b>
    ${pair('两版均配对', m.count, m.beforeWape, m.wape)}
    ${pair('其中固定暴击档位', m.inferredCount, m.beforeInferredWape, m.inferredWape)}
    <small>修前 → 修后。各击诊断伤害与原片差值的绝对值之和 ÷ 同组原片伤害之和。</small>
  </div>`
}

export function comparison(data) {
  const { duration, reported, total, maxHit, mean, iterations, p10, p90, actors, notes, before, rows } = data
  const peak = Math.max(reported, mean, before?.mean ?? 0, 1)
  const after = before ? '修后' : ''
  function bar(label, value, type) {
    const diff = relative(value, reported)
    return `<div class="dps-bar ${type}"><span>${label}</span>
      <span class="track"><i style="width:${(100 * value) / peak}%"></i></span><b>${number(value)}</b>
      <span class="${warn(diff)}">${type === 'video' ? '基准' : percent(diff)}</span></div>`
  }
  function diagnostic(d, label) {
    return `<div>${label} <b>${number(d.matchedDps)}</b> ${percent(relative(d.matchedDps, reported))}</div>`
  }
  const delta = relative(mean, reported)
  const paired = rows.filter((r) => r.status === 'matched')
  const inferred = paired.filter((r) => r.crit != null)
  const observed = rows.filter((r) => r.observed != null).length
  const beforePaired = rows.filter((r) => r.observed != null && finite(r.before?.compared)).length
  const extra = rows.filter((r) => r.status === 'extra').length
  const beforeExtra = rows.filter((r) => r.observed == null && finite(r.before?.compared)).length
  return `<section class="panel">
    <div class="flex"><h2>全队 DPS</h2><span class="end hint">${seconds(duration)} · ${before ? '每版 ' : ''}${number(iterations)} 次模拟</span></div>
    <div class="headline flex"><strong>${number(mean)}</strong><b class="${warn(delta)}">${after}均值较原片 ${percent(delta)}</b></div>
    ${bar('原片读数', reported, 'video')}
    ${before ? bar('修前自然均值', before.mean, 'previous') : ''}
    ${bar(after + '自然均值', mean, 'natural')}
    <div class="interval">${after}自然模拟 P10 – P90 <b>${number(p10)} – ${number(p90)}</b></div>
    <p class="hint">${after} ${iterations} 场中有 ${data.samples.filter((s) => s.dps >= reported).length} 场达到或超过原片 DPS。</p>
    <p class="hint">原片总伤约 ${number(total)} · 最高单击 ${number(maxHit)}</p>
  </section>
  <section class="panel actors${before ? '' : ' single'}">
    <h2>各来源总伤害</h2>
    <div class="actor-row hint"><span>配装</span><span>原片</span>${before ? '<span>修前均值</span>' : ''}<span>${after || '自然'}均值</span></div>
    ${actors
      .map((a) =>
        actorRow(
          a,
          before?.actors?.find((b) => b.id === a.id),
        ),
      )
      .join('')}
  </section>
  <aside>
    <div class="diagnostic flex"><b>单场档位诊断 DPS</b>${before ? diagnostic(before, '修前') : ''}${diagnostic(data, after)}</div>
    <p>原片未标注每击是否暴击。按来源、元素和时间配对后，${before ? '两版共用修前推断的暴击档位。未能判断的命中保留各自的自然单场值。' : '根据伤害档位推断暴击，未判断时保留自然单场值。'}诊断只用于查差，计入模拟额外命中，不补入缺失伤害。</p>
    <p><b>逐击对照</b>　原片 ${observed} 跳。${before ? `修前配对 ${beforePaired}，缺失 ${observed - beforePaired}，额外 ${beforeExtra}。` : ''}${after}配对 ${paired.length}，缺失 ${observed - paired.length}，额外 ${extra}。其中 ${inferred.length} 跳可推断是否暴击，${paired.length - inferred.length} 跳未判断。</p>
    ${errors(data.metrics)}
    <p><b>大招次数</b>　${after} ${data.completeCount} / ${iterations} 场与录像一致，这些场次平均 ${number(data.completeMean)} DPS。自然均值保留所有场次。</p>
    ${notes?.length ? `<details><summary>核验说明与限制</summary><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></details>` : ''}
  </aside>`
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

function detailLine(s, observed, label) {
  if (!s || (s.frame == null && !finite(s.avg))) return `<div class="flex">${label}没有匹配命中</div>`
  return `<div class="flex"><b>${label}</b>
    ${
      s.frame == null
        ? '<span>单场缺失</span>'
        : `<span>${seconds(s.simT, 3)} · 帧 ${number(s.frame)} · ${esc(s.skill ?? '')}</span>
      <span>自然单场 <b>${number(s.raw)}</b> ${simCrit(s)}</span>
      <span>档位诊断 <b>${number(s.compared)}</b>${observed == null ? '' : ' · 较原片 ' + signed(subtract(s.compared, observed))}</span>`
    }
    ${finite(s.normal) || finite(s.critical) ? `<span>试算　未暴击 <b>${number(s.normal)}</b> · 暴击 <b>${number(s.critical)}</b></span>` : ''}
    ${finite(s.avg) ? `<span>配对 ${number(s.avgCount)} 场 · 自然均值 <b>${number(s.avg)}</b>${finite(s.critMean) ? ` · 其中 ${s.crits} 次暴击，均值 ${number(s.critMean)}` : ''}</span>` : ''}
    ${finite(s.c6Mean) ? `<span>三击全暴组 <b>${number(s.c6Mean)}</b> · 配对 ${s.c6Count} 场</span>` : ''}
    ${s.layers == null ? '' : `<span>极星辉域 <b>${number(s.layers)} 层</b></span>`}
    ${s.field == null ? '' : `<span>反应系数 <b>×${esc(s.field)}</b></span>`}
    ${s.simAtk == null ? '' : `<span>攻击 <b>${s.simAtk.toFixed(2)}</b></span>`}</div>`
}

function damageCell(label, n, observed) {
  const diff = relative(n, observed)
  return `<span data-label="${label}">${number(n)}${diff == null ? '' : `<small class="${warn(diff)}">${percent(diff)}</small>`}</span>`
}

function hit(r, basis, hasBefore) {
  // There is no multi-run denominator for a simulated extra hit.
  if (r.observed == null) basis = 'tier'
  const skill = r.skill ?? r.before?.skill
  const extraReaction = skill?.includes(reaction(r)) ? '' : reaction(r)
  const detail = [skill, extraReaction, element(r)].filter(Boolean).join(' · ')
  const delta = gap(r, basis)
  const status = result(r, basis)
  const previous = hasBefore ? value(r.before, basis) : r.raw
  const proof =
    r.videoFrame == null
      ? '无对应原片记录'
      : `原片日志 <b>${seconds(r.pts, 3)}</b> · 帧 ${number(r.videoFrame)}${r.logRow ? ' · 第 ' + number(r.logRow) + ' 行' : ''}`
  const countKey = basis === 'c6' ? 'c6Count' : 'avgCount'
  const counts = [hasBefore ? number(r.before?.[countKey] ?? 0) : '', number(r[countKey] ?? 0)]
    .filter(Boolean)
    .join(' → ')
  return `<details class="entry">
    <summary class="hitgrid">
      <span class="when">${r.t == null ? '模拟 ' + seconds(r.simT ?? r.before?.simT) : seconds(r.t)}</span>
      <span class="source"><b>${esc(r.name)}</b> <small>${esc(detail)}</small></span>
      <b data-label="原片伤害">${number(r.observed)}</b>
      ${damageCell(hasBefore ? '修前' : '自然单场', previous, r.observed)}
      ${damageCell(hasBefore ? '修后' : '档位诊断', value(r, basis), r.observed)}
      <span data-label="${hasBefore ? '修后' : '诊断'}减原片" class="${status === 'matched' ? warn(rate(r, basis)) : 'deviation'}">${delta == null ? statusText[status] : signed(Math.round(delta))}</span>
      <span class="inference">${basis !== 'tier' && r.observed != null ? '配对 ' + counts + ' 场' : critText(r)} ${icon('next', 13)}</span>
    </summary>
    <div class="evidence">
      <div class="flex"><span>${proof}</span><span>${critText(r)}</span>
        ${
          r.videoLayers == null
            ? ''
            : `<span>原片图标 <b>${number(r.videoLayers)} 层</b></span>
        <span>画面攻击 <b>${r.videoAtk?.toFixed(2) ?? '—'}</b> · 暴伤 <b>${r.videoCd?.toFixed(2) ?? '—'}%</b></span>`
        }</div>
      ${hasBefore ? detailLine(r.before, r.observed, '修前') : ''}
      ${detailLine(r, r.observed, hasBefore ? '修后' : '模拟')}
      ${
        [r.normal, r.critical, r.before?.normal, r.before?.critical].some(finite)
          ? `<p class="hint">${r.crit == null && r.observed != null ? '此击未判断暴击，诊断保留自然单场值。' : ''}按模拟暴伤试算的两档仅供定位，空白档位不可用，不能据此确认原片暴击。</p>`
          : ''
      }
      ${r.fieldOnly == null || r.layers === r.videoLayers ? '' : `<div>${r.crit == null ? '按自然单场' : '按推断暴击档'}，仅换原片层数　${number(r.compared)} × ${(1.4 + 0.05 * r.videoLayers).toFixed(2)} ÷ ${r.field.toFixed(2)} ≈ <b>${number(r.fieldOnly)}</b>（未计入统计）</div>`}
    </div>
  </details>`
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

function downloadCsv(csv, filename) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.href = url
  a.download = filename + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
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

export function cohortInfo(data) {
  const { critical: g, iterations, reported, samples } = data
  if (!g?.count) return ''
  const doubleMiss = samples.filter((s) => s.c6 === '111' && s.iceBursts === '00')
  const mean = doubleMiss.reduce((n, s) => n + s.dps, 0) / doubleMiss.length
  return `<div class="flex"><h2>三次六命追击都暴击</h2>
      <span class="hint">${g.count} / ${iterations} 场</span>
      <button class="end border" id="cohort-csv">导出这 ${g.count} 场</button></div>
    <div class="cohort-figures">
      <div>组内平均 DPS<strong>${number(g.mean)}</strong></div>
      <div>较原片 ${number(reported)}<strong>${percent(relative(g.mean, reported))}</strong></div>
      <div>第 10 至 90 百分位<strong>${number(g.p10)} – ${number(g.p90)}</strong></div>
      <div>达到或超过原片<strong>${g.atOrAbove} / ${g.count} 场</strong></div>
    </div>
    <p>按引擎记录的三次六命追击逐场筛选，其他命中照常判暴。原片两次冰神大招都接近未暴击档。${
      doubleMiss.length
        ? `本组里两次大招也都未暴击的仅 ${doubleMiss.length} 场，均值 ${number(mean)} DPS（${percent(relative(mean, reported))}）。样本很少，仅供对照。`
        : ''
    }</p>`
}

function findings(rows, hasBefore) {
  const keyRows = rows.filter((r) => r.videoLayers != null)
  $('key-hits').textContent = '查看 ' + keyRows.length + ' 处画面对照'
  const largest = keyRows.toSorted((a, b) => b.observed - a.observed)
  const unresolved = largest.find((r) => r.crit == null)
  const picked = unresolved ? [unresolved, ...largest.filter((r) => r !== unresolved)] : largest
  $('findings').innerHTML = picked
    .slice(0, 4)
    .sort(byTime)
    .map(
      (r) =>
        `<article><b>${seconds(r.t)} · ${esc(r.skill?.replace(' · 星超导', '') ?? '未配对')}</b>
      <div>原片 <strong>${number(r.observed)}</strong></div>
      <div>${hasBefore ? `修前 ${number(r.before?.compared)} → 修后` : '模拟'} <b>${number(r.compared)}</b></div>
      <div class="hint">辉域　原片 ${number(r.videoLayers)} 层 · 模拟 ${hasBefore ? number(r.before?.layers) + ' → ' : ''}${number(r.layers)} 层</div>
      <small>${r.crit == null ? '未判暴，保留自然单场值' : critText(r) + ' · 较原片 ' + percent(rate(r))}</small>
    </article>`,
    )
    .join('')
  const changed = (r, s) => r.crit != null && s?.field > 0 && s.layers != null && s.layers !== r.videoLayers
  const sample = largest.find((r) => changed(r, r.before) || changed(r, r))
  $('field-proof').hidden = !sample
  if (sample) {
    const s = changed(sample, sample.before) ? sample.before : sample
    const label = s === sample.before ? '修前' : hasBefore ? '修后' : '模拟'
    const target = 1.4 + 0.05 * sample.videoLayers
    const estimate = (s.compared * target) / s.field
    $('field-example').textContent =
      `${seconds(sample.t)}这次命中，原片图标为 ${sample.videoLayers} 层，${label}为 ${s.layers} 层。保持推断的暴击档，只替换辉域倍率，${number(s.compared)} × ${target.toFixed(2)} ÷ ${s.field.toFixed(2)} ≈ ${number(estimate)}，与原片 ${number(sample.observed)} 相差约 ${number(Math.abs(estimate - sample.observed))} 点。试算不计入 DPS。`
  }
}

function render(data: any, scenario?: string) {
  const { actions, rows, actors, seedDps, baseSeed, before, iterations } = data
  const both = Boolean(before)
  $('critical').innerHTML = cohortInfo(data)
  $('critical').hidden = !data.critical?.count
  if ($('cohort-csv')) $('cohort-csv').onclick = () => downloadCsv(cohortCsv(data), scenario + '-三击全暴场次')
  $('comparison').innerHTML = comparison(data)
  findings(rows, both)
  $('event-evidence').innerHTML = evidence(data)
  $('rotation').hidden = !actions.length
  $('action-count').textContent = actions.length + ' 个动作'
  $('actions').innerHTML = actions
    .map(
      (a) => `<div>
    <span>${seconds(a.t)}</span><b>${esc(a.name)}</b> ${esc(a.action)}
    <span class="hint">原片帧 ${number(a.videoFrame)}</span>
    <small>模拟 ${seconds(a.simTime)} · ${esc(a.source)}</small></div>`,
    )
    .join('')
  $('person').innerHTML =
    '<option value="">全部来源</option>' +
    actors.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')
  let basis = 'tier'
  $('basis').hidden = !rows.some((r) => finite(r.avg))
  for (const option of document.querySelectorAll<HTMLElement>('[data-before]')) option.hidden = !both
  function refresh() {
    const average = basis !== 'tier'
    $('tier').setAttribute('aria-pressed', String(!average))
    $('avg').setAttribute('aria-pressed', String(basis === 'avg'))
    $('c6').setAttribute('aria-pressed', String(basis === 'c6'))
    const reading =
      basis === 'c6'
        ? `只统计各版三次六命追击全暴的场次。修前 ${before.critical.count} 场、修后 ${data.critical.count} 场，入选种子可能不同。每击按配对场次求均值，额外命中仅列种子 1。`
        : average
          ? `每击仅统计 ${iterations} 场中与原片配对成功的场次，分母逐击变化，不能相加还原全队均值。额外命中仍按单场列出。`
          : `自然单场取种子 ${baseSeed}，${both ? '修前 ' + number(before.seedDps) + '、修后 ' : ''}${number(seedDps)} DPS。表内按${both ? '同一' : '伤害'}档位诊断，未判断时保留自然单场值。`
    $('legend').textContent =
      reading +
      `偏差以原片为基准，${both ? '筛选与排序默认看修后，' : ''}最低伤害优先取原片。展开可看原片日志出现的帧，帧号从 0 起，不能视为起手帧。`
    $('columns').innerHTML = [
      '木桩时间',
      '角色与模拟技能',
      '原片伤害',
      both ? '修前' : '自然单场',
      both ? '修后' : '档位诊断',
      both ? '修后减原片' : '诊断减原片',
      average ? '配对场次' : '暴击推断',
    ]
      .map((label) => `<span>${label}</span>`)
      .join('')
    const selected = filterRows(rows, {
      id: $('person').value,
      difference: $('difference').value,
      minimum: $('minimum').valueAsNumber || 0,
      sort: $('sort').value,
      basis,
    })
    const count = (key) => selected.filter((r) => result(r, basis) === key).length
    const unresolved = selected.filter((r) => r.status === 'matched' && r.crit == null).length
    $('count').innerHTML = `<b>显示 ${selected.length} / ${rows.length} 条</b>
      <span>${both ? '修后' : ''}配对 ${count('matched')}${average ? '' : '（未判断暴击 ' + unresolved + '）'} · 缺失 ${count('missing')} · 模拟额外 ${count('extra')}${count('beforeOnly') ? ' · 仅修前额外 ' + count('beforeOnly') : ''}</span>`
    $('entries').innerHTML = selected.length
      ? selected.map((r) => hit(r, basis, both)).join('')
      : '<p class="empty">没有符合条件的命中，可重置筛选。</p>'
    $('csv').disabled = !selected.length
    $('csv').onclick = () => downloadCsv(rowsCsv(selected, scenario), '原片逐击对照-' + scenario)
  }
  for (const mode of ['tier', 'avg', 'c6'])
    $(mode).onclick = () => {
      basis = mode
      refresh()
    }
  $('key-hits').onclick = () => {
    $('filters').reset()
    $('difference').value = 'hud'
    basis = 'tier'
    refresh()
    $('hits-heading').scrollIntoView({ block: 'start' })
  }
  $('filters').oninput = refresh
  $('filters').onsubmit = (event) => event.preventDefault()
  $('reset-filters').onclick = () => {
    $('filters').reset()
    refresh()
  }
  refresh()
  $('overview-note').hidden = true
  $('report').hidden = false
}

function start(data) {
  if (!data.calibrated || !data.revised) return render(data)
  const options = [
    {
      name: '严格复现',
      key: 'team',
      result: data,
      duration: '4 秒',
      note: '保留原始手法和 4 秒辉域计时，用于核对相同输入下的机制修正。',
    },
    {
      name: '校准辉域',
      key: 'calibrated',
      result: data.calibrated,
      duration: '3,910 毫秒',
      note: '保持严格版的动作与时机，仅把辉域计时改为录像测得的 3,910 毫秒。',
    },
    {
      name: '复核手法',
      key: 'revised',
      result: data.revised,
      duration: '3,910 毫秒',
      note: '沿用校准后的辉域计时，补记一次第五段普攻起手取消，另有 5 处输入时机各校正 4 个模拟帧。差异包含手法变化。',
    },
    ...(data.legacy
      ? [
          {
            name: '交叉验证前',
            key: 'team',
            result: data.legacy,
            duration: '4 秒',
            note: '保留上次的原轴与旧引擎结果，便于复核当时三击全暴的 38 场。下载的配置与严格复现相同。',
          },
        ]
      : []),
  ]
  const group: HTMLElement = $('scenario-options')
  group.innerHTML = options
    .map(
      ({ name, result, duration }) => `<button type="button" aria-pressed="false">
    <span>${name} <small>${result.actions.length} 步 · 辉域 ${duration}</small></span>
    <span>自然均值 <b>${number(result.mean)}</b> DPS <small>较原片 ${percent(relative(result.mean, result.reported))}</small></span>
  </button>`,
    )
    .join('')
  function select(index) {
    const { name, key, result, note } = options[index]
    for (const [i, button] of Array.from(group.children).entries())
      button.setAttribute('aria-pressed', String(i === index))
    $('scenario-note').textContent = note + ' 各口径均与同一版修前结果对照。'
    $('config-download').href = '/recording-' + key + '.txt'
    $('config-download').textContent = name + '配置'
    $('filters').reset()
    render({ ...result, before: data.before, calibration: data.calibration }, name)
  }
  for (const [i, button] of (Array.from(group.children) as HTMLElement[]).entries()) button.onclick = () => select(i)
  $('scenarios').hidden = false
  select(0)
}

if (typeof document !== 'undefined' && document.getElementById('overview-note')) {
  const source = fetch('/recording.json').then((response) => {
    if (!response.ok) throw new Error('核验数据不可用')
    return response.json()
  })
  Promise.all([source, fetch('/recording-cross.json').then((r) => r.json())])
    .then(([base, cross]) => {
      $('cross').innerHTML = crossReport(base, cross)
      $('cross').hidden = false
    })
    .catch((err) => console.warn('未载入交叉验证', err))
  Promise.all([source, fetch('/recording-checks.json').then((r) => r.json())])
    .then(([base, data]) => {
      $('gap-results').innerHTML = gapReport(data, base.legacy ?? base)
      $('gap-csv').onclick = () => downloadCsv(probeCsv((base.legacy ?? base).rows, data), '原片与独立实验逐击对照')
      $('gaps').hidden = false
    })
    .catch((err) => console.warn('未载入独立实验', err))
  source.then(start).catch((error) => {
    console.error(error)
    $('overview-note').textContent = '无法读取本地核验数据，请确认报告已生成后刷新。'
  })
}
