import { avatar, esc, fmt, icon, options, reactions } from './ui.ts'
import { abilityName } from './ability-names.ts'
import { auraText } from './aura-log.ts'

const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const amount = (n) => (Number.isFinite(n) ? fmt(n) : '—')
const rate = (v, base) => (Number.isFinite(v) && base > 0 ? (v / base - 1) * 100 : null)
const difference = (r) => (r.status === 'matched' ? rate(r.compared, r.damage) : null)
const signed = (n, places) => (Number.isFinite(n) ? (n > 0 ? '+' : '') + n.toFixed(places) : '—')
const percent = (n) => (Number.isFinite(n) ? signed(n, 2) + '%' : '—')
const shift = (n) => (Number.isFinite(n) ? signed(n, 3) + ' s' : '—')
const seconds = (t) => (Number.isFinite(t) ? t.toFixed(2) + ' s' : '—')
function skill({ id, ability, t }) {
  if (id === 'anastasya' && ability === 'Unknown' && t === 99.9) return '裁灭同档额外一击（来源待确认）'
  if (!ability || ability === 'Unknown') return '技能待确认'
  const title = abilityName(id, ability)
  return (/^Normal \d/.test(ability) ? '普攻 · ' : '') + title
}
const name = (people, id) => esc(people.get(id)?.name ?? id)
const face = (people, id) => (people.has(id) ? avatar(people.get(id)) : '')
const skillKey = (r) => r.id + '/' + (r.ability ?? '')
const evidence = (r) => (r.crit == null || !['mark', 'tier'].includes(r.source) ? 'unknown' : r.source)
const sourceText = { mark: '原片标注', tier: '档位推断', unknown: '未确认' }
const statusText = { missing: '仅原片', extra: '仅模拟', matched: '已匹配' }
const uncertain = (r) => r.status !== 'matched' || Math.abs(difference(r)) >= 5
const isCommon = (r) => r.common ?? (r.status === 'matched' && Number.isFinite(r.before) && Number.isFinite(r.compared))
const deltaClass = (n) => (Math.abs(n) >= 5 ? 'warn' : '')
const modifiers = {
  'tom-2pc': '千岩牢固 · 两件套',
  'alyosha-a4': '阿罗夏 · 突破天赋 2',
  'danica-a4': '达妮卡 · 突破天赋 2',
  'furnace-2pc': '炉火融炼之心 · 两件套',
  'furnace-4pc-atk': '炉火融炼之心 · 四件套攻击力',
  'disenchantment-2pc': '影中沉凝的幻灭 · 两件套',
  'disenchantment-4pc-cr': '影中沉凝的幻灭 · 四件套暴击率',
  'finaleofthedeep-atk-boost': '海渊终曲 · 攻击力',
  'finaleofthedeep-bond-flatatk-boost': '海渊终曲 · 清除生命之契后加攻',
  'polestar-field-phys-shred': '极星辉域 · 物理减抗',
}

function byPlayer(data, people) {
  const entries = Object.entries<any>(data.byId ?? {}).sort((a, b) => b[1].actual - a[1].actual)
  return `<div class="audit-players">
    <div class="flex"><h2>全程命中与总伤</h2><span class="end hint">${data.duration} 秒 · 含未匹配命中</span></div>
    <div class="audit-player caption"><span>角色</span><span>已录 / 应有</span><span>匹配</span><span>原片</span><span>复跑</span></div>
    ${entries
      .map(
        ([id, p]) => `<div class="audit-player">
      <span class="flex">${face(people, id)}${name(people, id)}</span><span>${amount(p.count)} / ${amount(p.expected)}</span>
      <span>${amount(p.matched)}</span><b>${amount(p.actual)}</b><b>${amount(p.simulated)}</b>
    </div>`,
      )
      .join('')}
    <p class="hint">按判暴复跑，未配对的模拟命中保留自然判暴。</p>
  </div>`
}

function stages(data) {
  const diff = data.total - data.observedTotal
  const latest = data.stages?.at(-1)
  const line = (label, n, total, dps, base = false) => `<div class="audit-stage">
    <span>${esc(label)}</span><span>${amount(n)} 跳</span><span>${amount(total)}</span><b>${amount(dps)}</b>
    <span>${base ? '基准' : percent(rate(dps, data.measuredDps))}</span>
  </div>`
  return `<details class="audit-stages">
    <summary>全程 DPS 对照 · 原片战报 ${amount(data.measuredDps)} DPS${latest ? ` · ${esc(latest.label)} ${amount(latest.dps)} DPS（${percent(rate(latest.dps, data.measuredDps))}）` : ''}</summary>
    <div class="audit-stage caption"><span>阶段</span><span>命中</span><span>总伤</span><span>DPS</span><span>较战报</span></div>
    ${line('原片战报', data.expectedHits, data.total, data.measuredDps, true)}
    ${(data.stages ?? []).map((s) => line(s.label, s.count, s.total, s.dps)).join('')}
    <p class="hint">原片已录 ${data.observedCount} 跳整数伤害合计 ${amount(data.observedTotal)}，与战报相差 ${amount(Math.abs(diff))} 点。${data.observedCount === data.expectedHits ? '逐跳显示会舍去小数。' : '尚有未录入命中，逐跳显示也会舍去小数。'}复跑覆盖全程，仍可能有判暴、动作时机与增益差异。</p>
  </details>`
}

function burstPanels(bursts) {
  if (!bursts?.length) return ''
  const display = (n) => (Number.isFinite(n) ? number.format(n) : '—')
  const pair = (sim, video) => display(sim) + ' → ' + display(video)
  return `<details class="audit-stages audit-bursts">
    <summary>冰神${bursts.length === 6 ? '六次' : ''} Q · 面板复核</summary>
    <p class="hint">箭头从模拟值指向原片读数。极星辉域层数由增伤栏推算。图标和面板可能分帧刷新。代入原片面板独立复核，只用于排查差异，不改动复跑结果。</p>
    <table aria-label="冰神 Q 伤害和面板对照">
      <thead><tr><th>桩计时</th><th>实机伤害</th><th>引擎伤害</th><th>攻击力（模拟 → 原片）</th><th>辉域层数（模拟 → 原片）</th><th>复核伤害</th></tr></thead>
      ${bursts
        .map(
          (b) => `<tbody>
        <tr class="audit-burst">
          <th scope="row">${seconds(b.t)}${b.videoFrame != null ? `<small>面板证据帧 ${b.videoFrame}</small>` : ''}</th>
          <td data-label="实机伤害">${amount(b.damage)}</td>
          <td data-label="引擎伤害">${amount(b.compared)}</td>
          <td data-label="攻击力">${pair(b.attack, b.hudAttack)}</td>
          <td data-label="辉域层数">${pair(b.stacks, b.hudStacks)}</td>
          <td data-label="复核伤害">${amount(b.verified)}</td>
        </tr>
        ${b.detail ? `<tr><td class="hint" colspan="6">${esc(b.detail)}</td></tr>` : ''}
      </tbody>`,
        )
        .join('')}
    </table>
  </details>`
}

function fieldTable(samples) {
  if (!samples?.length) return ''
  const same = samples.filter((p) => p.observed === p.simulated).length
  return `<details class="audit-stages"><summary>极星辉域 · ${same} / ${samples.length} 个周期层数相同</summary>
    <p class="hint">按第几次刷新配对。原片为 30 帧/秒，模拟为 60 帧/秒。相邻两次层数不变时只列取样帧。增伤栏可晚于图标刷新，不能直接当作生效时刻。</p>
    <div class="audit-stage caption"><span>原片图标帧</span><span>增伤栏帧</span><span>模拟帧</span><span>原片层数</span><span>模拟层数</span></div>
    ${samples.map((s) => `<div class="audit-stage"><span>${s.videoFrame}${s.transition ? '' : '（取样）'}</span><span>${s.statFrame ?? '—'}</span><span>${s.frame ?? '—'}</span><b>${s.observed}</b><b class="${s.observed === s.simulated ? '' : 'warn'}">${s.simulated ?? '—'}</b></div>`).join('')}
  </details>`
}

function sensitivity(items) {
  if (!items?.length) return ''
  return `<details class="audit-stages">
    <summary>各项机制修正对逐击绝对误差的影响</summary>
    <p class="hint">每次只撤销一项修正，在判暴一致的共同命中上比较。各项相互影响，差值不能直接相加。</p>
    ${items
      .map(
        (x) => `<div class="audit-impact"><b>${esc(x.label)}</b><span>${amount(x.count)} 跳</span>
      <span>撤销 ${x.without.toFixed(2)}%</span><span>保留 ${x.with.toFixed(2)}%</span></div>`,
      )
      .join('')}
  </details>`
}

export function auditOverview(data, people) {
  const { beforeTotal, comparedTotal, matchedTotal, matchedCount, observedCount, expectedHits, extraCount } = data
  const comparedCount = data.comparedCount ?? data.rows.filter(isCommon).length
  const max = Math.max(1, beforeTotal, comparedTotal, matchedTotal)
  const line = (label, value, kind) => `<div class="audit-line">
    <span>${label}</span><div class="track ${kind}"><i style="width:${(100 * (value ?? 0)) / max}%"></i></div>
    <b>${amount(value)}</b><span>${kind === 'real' ? '基准' : percent(rate(value, matchedTotal))}</span>
  </div>`
  const delta = rate(comparedTotal, matchedTotal)
  const absolute = Number.isFinite(data.wape)
  return `<section class="panel audit-overview">
    <div class="audit-grid">
      <div>
        <div class="flex"><h2>原片逐击核验</h2><span class="end hint">同手法 · ${amount(comparedCount)} 跳可比</span></div>
        <div class="audit-errors">
          ${absolute ? `<div><span>修正后逐击绝对误差</span><strong class="${deltaClass(data.wape)}">${data.wape.toFixed(2)}%</strong>${Number.isFinite(data.beforeWape) ? '<small>修正前 ' + data.beforeWape.toFixed(2) + '%</small>' : ''}</div>` : ''}
          <div><span>修正后总伤偏差</span><strong class="${deltaClass(delta)}">${percent(delta)}</strong></div>
        </div>
        ${line('原片', matchedTotal, 'real')}${line('修正前', beforeTotal, 'old')}${line('修正后', comparedTotal, 'now')}
        <p class="hint">只比较同判暴且修正前后都能配对的命中。${absolute ? '逐击绝对误差为各击伤害差的绝对值之和除以可比原片总伤。总伤偏差会抵消正负差值。' : ''}</p>
      </div>
      ${byPlayer(data, people)}
    </div>
    <div class="audit-coverage">
      <span>原片已录 <b>${observedCount} / ${expectedHits}</b></span>
      <span>已匹配 <b>${matchedCount}</b></span>
      <span>仅原片 <b>${observedCount - matchedCount}</b></span>
      <span>仅模拟 <b>${extraCount}</b></span>
    </div>
    <p class="hint audit-start">仅本次原片核验按片头读数复原了开场前台角色身上残留的两层阿罗夏攻击力加成。</p>
    ${burstPanels(data.bursts)}
    ${fieldTable(data.fieldReadings)}
    ${sensitivity(data.sensitivity)}
    ${stages(data)}
  </section>`
}

const states = {
  common: ['前后可比', isCommon],
  outliers: ['偏差 ≥ 5% 或未匹配', uncertain],
  timing: ['时差 ≥ 0.1 秒', (r) => Math.abs(r.offset) >= 0.1],
  missing: ['仅原片', (r) => r.status === 'missing'],
  extra: ['仅模拟', (r) => r.status === 'extra'],
}
export function selectAuditRows(rows: any[], { id, ability, source, category, state }: Record<string, any> = {}) {
  return rows.filter(
    (r) =>
      (!id || r.id === id) &&
      (!ability || skillKey(r) === ability) &&
      (!source || (r.status !== 'extra' && source === evidence(r))) &&
      (!category || r.category === category) &&
      (!state || states[state][1](r)),
  )
}

function critLabel(r) {
  if (r.status === 'extra') return '自然判暴'
  const src = evidence(r)
  return src === 'unknown' ? '未确认' : (r.crit ? '暴击' : '未暴击') + '<small>' + sourceText[src] + '</small>'
}

export function auditRow(r, people, index) {
  const err = difference(r)
  const extra = r.status === 'extra'
  const when = extra && r.t == null && Number.isFinite(r.frame) ? r.frame / 60 : r.t
  return `<details class="shot audit-shot ${uncertain(r) ? 'flag' : ''}" data-row="${index}">
    <summary class="hitgrid">
      <span class="stamp">${seconds(when)}${r.status !== 'matched' ? '<small>' + statusText[r.status] + '</small>' : ''}</span>
      <span class="flex caster">${face(people, r.id)}<span>${name(people, r.id)}<small>${esc(skill(r))}</small></span></span>
      <span class="crit">${critLabel(r)}</span>
      <span data-label="原片">${extra ? '—' : amount(r.damage)}</span><span data-label="修正前">${amount(r.before)}</span>
      <b data-label="修正后">${r.status === 'missing' ? '—' : amount(r.compared)}</b>
      <strong data-label="偏差" class="${deltaClass(err)}">${percent(err)}</strong><span class="shift">${shift(r.offset)}</span>
      ${icon('next', 13)}
    </summary>
  </details>`
}

const evidenceNotes = {
  mark: '结合原片跳字与已有标注判断',
  tier: '根据同一招的伤害档位推断，可能受增益变化影响',
  unknown: '原片不足以确认本击是否暴击',
}
function math(r) {
  const c = r.calc ?? {}
  const fields = []
  const value = (label, v, format = number.format) => {
    if (Number.isFinite(v)) fields.push(`<span>${label} <b>${format(v)}</b></span>`)
  }
  const pct = (v) => number.format(v * 100) + '%'
  value('攻击力', c.total_scaling)
  value('技能倍率', c.talent, pct)
  value('元素精通', c.em)
  value('暴击率', c.cr, pct)
  value('暴击伤害', c.cd, pct)
  value('伤害加成', c.bonus_dmg, pct)
  value('反应加成', c.react_bonus, pct)
  value('精通加成', c.em_bonus, pct)
  value('目标抗性', c.res, pct)
  value('抗性区系数', c.res_mod, (v) => '×' + Number(v.toFixed(4)))
  value('无视防御', c.ignore_def, pct)
  value('防御区系数', c.def_mod, (v) => '×' + Number(v.toFixed(4)))
  value('极星辉域层数', r.stacks)
  const reaction = reactions[r.reaction] ?? r.reaction ?? (/Stellar[ -]Conduct/.test(r.ability) ? '星超导' : '')
  if (reaction) fields.push('<span>关联反应 <b>' + esc(reaction) + '</b></span>')
  if (Array.isArray(r.aura)) fields.push('<span>命中前元素底 <b>' + esc(auraText(r.aura)) + '</b></span>')
  if (Array.isArray(r.triggers))
    fields.push(
      '<span>本击触发 <b>' + (r.triggers.map((x) => esc(reactions[x] ?? x)).join('、') || '无') + '</b></span>',
    )
  return fields.length ? `<div class="audit-math">${fields.join('')}</div>` : ''
}

export function auditDetail(r) {
  const src = evidence(r)
  const why = r.status === 'extra' ? '原片未配对，模拟保留自然判暴' : evidenceNotes[src]
  const frames = [
    r.videoFrame != null && '原片证据帧 ' + r.videoFrame + '（30 帧/秒，日志可能延后显示）',
    r.frame != null && '模拟第 ' + r.frame + ' 帧（' + seconds(r.frame / 60) + '）',
    Number.isFinite(r.offset) && '时差 ' + shift(r.offset),
    Number.isFinite(r.raw) && '自然判暴伤害 ' + amount(r.raw),
  ].filter(Boolean)
  return `<div class="audit-detail">
    <div><b>${esc(r.category ?? statusText[r.status])}</b>　${esc(r.detail ?? '')}${isCommon(r) ? '' : ' 本击未计入顶部可比总伤。'}</div>
    <div>${frames.join(' · ')}</div>
    <div>判暴依据　${why}。${r.simCrit == null ? '' : '复跑本击' + (r.simCrit ? '暴击' : '未暴击') + '。'}</div>
    ${math(r)}
    ${r.mods?.length ? `<div class="audit-mods">模拟增益　${r.mods.map((m) => esc(modifiers[m] ?? m)).join('、')}</div>` : ''}
    ${r.ability && r.ability !== 'Unknown' ? `<div class="hint">技能记录　${esc(skill(r))}</div>` : ''}
  </div>`
}

const abilities = (rows, id, people) =>
  options({
    '': '全部技能',
    ...Object.fromEntries(
      rows
        .filter((r) => r.ability && (!id || r.id === id))
        .map((r) => [skillKey(r), (id ? '' : (people.get(r.id)?.name ?? r.id) + ' · ') + skill(r)]),
    ),
  })

export function mountHitAudit(root, data, people) {
  if (data?.id !== 'ice' || !data.rows?.length) {
    root.innerHTML = '<p class="panel audit-overview dirty">原片逐击数据暂不可用。下方旧版手法实验仍可单独查看。</p>'
    return
  }
  const { rows } = data
  const ids = Object.fromEntries(rows.map((r) => [r.id, people.get(r.id)?.name ?? r.id]))
  const categories = Object.fromEntries(rows.filter((r) => r.category).map((r) => [r.category, r.category]))
  const filters = Object.fromEntries(Object.entries(states).map(([id, [label]]) => [id, label]))
  const count = (src) => rows.filter((r) => r.status !== 'extra' && evidence(r) === src).length
  root.innerHTML =
    auditOverview(data, people) +
    `
    <section class="panel lower audit-table">
      <div class="audit-title flex"><h2>逐击明细</h2><span class="hint">判暴依据　已标注 ${count('mark')} 跳 · 档位推断 ${count('tier')} 跳 · 未知 ${count('unknown')} 跳</span></div>
      <div class="audit-filters">
        <select name="id" aria-label="核验角色">${options({ '': '全部角色', ...ids })}</select>
        <select name="ability" aria-label="核验技能">${abilities(rows, '', people)}</select>
        <select name="source" aria-label="判暴依据">${options({ '': '全部判暴依据', ...sourceText })}</select>
        <select name="category" aria-label="差异归因">${options({ '': '全部归因', ...categories })}</select>
        <select name="state" aria-label="命中状态">${options({ '': '全部命中', ...filters })}</select>
        <button type="button">重置</button>
      </div>
      <div class="audit-title flex hint"><b aria-live="polite"></b><span>正时差表示模拟较晚。展开可查原片证据帧、模拟倍率和增益。</span></div>
      <div class="audit-scroll" role="region" aria-label="逐击记录" tabindex="0">
        <div class="hitgrid caption"><span>桩计时</span><span>角色与技能</span><span>判暴依据</span><span>原片</span><span>修正前</span><span>修正后</span><span>偏差</span><span>时差</span></div>
        <div class="audit-list"></div>
      </div>
    </section>`
  const controls = root.querySelector('.audit-filters')
  const list = root.querySelector('.audit-list')
  const stats = root.querySelector('.audit-title b')
  const selects = [...controls.querySelectorAll('select')]
  let selected
  function render() {
    selected = selectAuditRows(rows, Object.fromEntries(selects.map((el) => [el.name, el.value])))
    const errors = selected
      .map(difference)
      .filter(Number.isFinite)
      .map(Math.abs)
      .sort((a, b) => a - b)
    const mid = errors.length / 2
    const median = errors.length ? ((errors[Math.floor(mid)] + errors[Math.ceil(mid) - 1]) / 2).toFixed(2) + '%' : '—'
    stats.textContent = `显示 ${selected.length} / ${rows.length} 条 · 匹配命中绝对偏差中位数 ${median}`
    list.innerHTML =
      selected.map((r, i) => auditRow(r, people, i)).join('') || '<p class="empty">没有符合条件的记录</p>'
    list.parentElement.scrollTop = 0
  }
  // Keep all timestamps searchable without mounting hundreds of hidden calculations.
  list.addEventListener(
    'toggle',
    (e) => {
      const node = e.target
      if (node.open && node.childElementCount === 1)
        node.insertAdjacentHTML('beforeend', auditDetail(selected[+node.dataset.row]))
    },
    true,
  )
  const setSkills = (id) => {
    controls.querySelector('[name="ability"]').innerHTML = abilities(rows, id, people)
  }
  controls.onchange = (e) => {
    if (e.target.name === 'id') setSkills(e.target.value)
    render()
  }
  controls.querySelector('button').onclick = () => {
    for (const el of selects) el.value = ''
    setSkills('')
    render()
  }
  render()
}
