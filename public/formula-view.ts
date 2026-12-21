import { esc } from './ui.ts'
import { damageFormula, number } from './hit-formula.ts'

const states = { match: '复算一致', mismatch: '存在差异', partial: '部分复算', missing: '记录不足' }
const display = (n) => (Number.isFinite(n) ? number(n) : '—')
const short = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const coeff = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4 })
const amount = (n) => (Number.isFinite(n) ? short.format(n) : '—')
const pct = (n) => number(n * 100) + '%'
const attributes = { hp: '生命上限', atk: '攻击力', def: '防御力', em: '元素精通', heal: '累计治疗量' }
const key = (index, label) => esc(index + '-' + label)
const signed = (n, percent) => (n > 0 ? '+' : '') + (percent ? pct(n) : number(n))
const factor = ({ op, operand }) => op + (op === '×' ? coeff : short).format(operand.value)

export function formulaPreview(hit, names, interactive = false) {
  const r = damageFormula(hit, names)
  const compact = r.stages
    .reduce((v, s) => (s.op === '+' ? '(' + v + ' ' + factor(s) + ')' : v + ' ' + factor(s)), '')
    .trim()
  const math = r.expression ? compact + ' ≈ ' + amount(r.value) : esc(r.limits.join(' '))
  const label = interactive ? '<button type="button" data-detail>查看公式 ›</button>' : '<b>点击展开公式</b>'
  return `<div class="formula-preview">${label}<span>${math}</span></div>`
}

// The same factor tree drives the readable expression, the links and the
// exact spreadsheet formula. Two equal values need not have the same source.
function inline(t, index) {
  if (t.parts) {
    const math = t.parts.map((p) => inline(p, index)).join(' ' + t.op + ' ')
    return t.op === '+' ? '(' + math + ')' : math
  }
  if (t.label === '1') return '1'
  return `<span class="formula-inline" data-ref="${key(index, t.label)}" title="${esc(t.label)}">${esc(t.text)}</span>`
}
function tokens(t, index) {
  if (t.parts) {
    const math = t.parts.map((p) => tokens(p, index)).join(`<i>${t.op}</i>`)
    return t.op === '+' ? `<i>(</i>${math}<i>)</i>` : math
  }
  if (t.label === '1') return '<i>1</i>'
  const value = t.percentage
    ? short.format(100 * t.value) + '%'
    : (Math.abs(t.value) < 10 ? coeff : short).format(t.value)
  return `<button type="button" class="formula-token" data-ref="${key(index, t.label)}" title="${esc(t.label + ' ' + t.text)}">
    <span>${esc(t.label)}</span><b>${t.value < 0 ? '(' + value + ')' : value}</b></button>`
}
function sourceMath(f) {
  if (!f) return ''
  const count =
    f.stacks == null ? '' : (f.unit === '精炼' ? '精' + number(f.stacks) : number(f.stacks) + ' 战意') + ' × '
  const rate = pct(f.rate)
  if (f.stat) return `${number(f.value)} ${attributes[f.stat]} × ${count}${rate}`
  const sum = count + rate + (f.extra ? ' + ' + pct(f.extra) : '')
  return f.factor === 1 ? sum : `(${sum}) × ${number(f.factor)}`
}
function sourceList(s) {
  const list = s.items
    .map(
      (item) => `<li>
    <span>${esc(item.who)}${item.formula ? `<small>${esc(sourceMath(item.formula))}</small>` : ''}</span>
    <b>${signed(item.value, s.percentage)}</b></li>`,
    )
    .join('')
  return `<ul class="formula-sources">${list}</ul>`
}
function stepHtml(s, index) {
  const note = s.lines.map((line) => `<div class="formula-note">${esc(line)}</div>`).join('')
  const title = `<div class="formula-line"><b>${esc(s.label)}</b><b>${esc(s.result)}</b></div>`
  const math = `<div class="formula-op">${esc(s.math)}</div>`
  const attrs = `class="formula-step" data-ref="${key(index, s.ref)}"`
  if (s.details)
    return `<details ${attrs}><summary>${title}</summary>${math}${note}
    ${s.details.map((d) => stepHtml({ ...d, ref: s.ref }, index)).join('')}</details>`
  return `<div ${attrs} tabindex="0">${title}${s.items ? sourceList(s) : math}${note}</div>`
}

function chart(r) {
  const peak = Math.max(...r.stages.map((s) => Math.abs(s.after))) || 1
  const added = r.stages.findIndex((s) => s.op === '+')
  const active = Math.max(
    0,
    r.stages.findIndex((s) => s.steps.some((t) => t.items || t.lines.length > 1 || t.details)),
  )
  const groups = [],
    bars = [],
    details = []
  r.stages.forEach(({ label, op, operand, after, steps }, i) => {
    const selected = i === active
    const width = (Math.abs(after) / peak) * 100
    const prefix = i === 0 && added > 0 ? '<i>(</i>' : op ? `<i>${op}</i>` : ''
    const suffix = i === added ? '<i>)</i>' : ''
    groups.push(
      `<div class="formula-group${selected ? ' is-current' : ''}" data-stage="${i}">${prefix}${tokens(operand, i)}${suffix}</div>`,
    )
    bars.push(`<button type="button" class="formula-bar" data-stage="${i}" aria-pressed="${selected}">
      <span>${esc(label)}</span><span>${op ? factor({ op, operand }) : ''}</span>
      <b title="${number(after)}">${amount(after)}</b>
      <span class="formula-track" aria-hidden="true"><span style="width:${width}%"></span></span>
    </button>`)
    const content = steps.map((s) => stepHtml(s, i)).join('')
    details.push(`<div class="formula-detail" data-stage="${i}" ${selected ? '' : 'hidden'}>
      <div class="formula-current"><b>${esc(label)}</b><span>${op ? number(r.stages[i - 1].after) + ' ' + op + ' ' : ''}${inline(operand, i)}${op || operand.parts ? ' = ' + number(after) : ''}</span></div>
      ${content || `<div class="formula-note">${esc(operand.label)}　${esc(operand.text)}</div>`}</div>`)
  })
  return `<div class="formula-chain">${groups.join('')}</div>
    <div class="formula-columns">
      <div class="formula-bars">
        <div class="formula-guide"><span>计算步骤</span><span>该步结算后</span></div>
        ${bars.join('')}
      </div>
      <div class="formula-breakdown">${details.join('')}</div>
    </div>`
}

export function formulaHtml(r) {
  const diff = r.differences
    .map(
      ({ label, value, logged }) =>
        `<div class="formula-warn">${esc(label)} · 复算 ${display(value)}，引擎 ${display(logged)}</div>`,
    )
    .join('')
  const warnings = r.limits.map((l) => `<div class="formula-warn">${esc(l)}</div>`).join('')
  const equal = r.status === 'match' || r.status === 'partial'
  const delta = equal && Math.abs(r.delta) < 1e-7 ? 0 : r.delta
  return `<section class="hit-formula ${r.status}">
    <div class="formula-top">
      <b>伤害公式 · ${esc(r.title)}</b>
      <span class="formula-status">${states[r.status]}</span>
      ${r.raw ? '<button type="button" class="copy-formula">复制算式</button>' : ''}
    </div>
    <div class="formula-total">
      <b title="逐项复算 ${display(r.value)}">${amount(r.value)}</b>
      <span>引擎记录 ${display(r.recorded)}　差值 ${display(delta)}</span>
      ${r.raw ? '<span>悬停或点选数字，查看对应步骤和来源</span>' : ''}
    </div>
    ${diff}${warnings}
    ${
      r.expression
        ? `${chart(r)}
      <details class="formula-raw"><summary>完整代入过程与未舍入算式</summary>
        <div>${esc(r.symbolic)}</div>
        <div class="formula-op">${r.stages.reduce((result, { op, operand }, i) => {
          const entry = `<span data-stage="${i}">${inline(operand, i)}</span>`
          if (!op) return entry
          return op === '+' ? '(' + result + ' + ' + entry + ')' : result + ' × ' + entry
        }, '')} = ${display(r.value)}</div>
        <textarea aria-label="完整数值算式" rows="3" readonly spellcheck="false">${esc(r.raw)}</textarea>
        <div>图中数字已简写，复算与复制使用未舍入的数值。可直接粘贴到表格。</div>
      </details>`
        : ''
    }
  </section>`
}

// Keep the selected step visible when moving from a number to its sources.
// Scope all links to this hit, including when multiple hit rows are expanded.
const aliases = {
  精通基数: '元素精通',
  元素精通: '精通加成',
  精通增幅: '精通加成',
  额外反应加成: '额外增幅加成',
  反应加成: '额外增幅加成',
  实际抗性: '抗性系数',
  抗性区系数: '抗性系数',
  暴伤: '暴击系数',
  暴击率: '暴击系数',
  暴击伤害: '暴击系数',
  附加伤害: '附加基础伤害',
  提升: '提升加成',
  防御区系数: '防御系数',
  无视防御: '防御系数',
  防御修正: '防御系数',
}
function linkTerms(panel, evidence) {
  const stages = panel.querySelectorAll('[data-stage]')
  const terms = panel.querySelectorAll('[data-ref]')
  const tokens = [...panel.querySelectorAll('.formula-token')]
  const clear = () => terms.forEach((t) => t.classList.remove('is-linked'))
  function select(e) {
    const label = e.target.closest('[data-operand]')?.dataset.operand
    const match = (name) => tokens.find((t) => t.dataset.ref.endsWith('-' + name))
    const target = label ? match(label) || match(aliases[label]) : e.target
    const entry = target?.closest('[data-stage]')
    if (!entry) return clear()
    const ref = target.closest('[data-ref]')?.dataset.ref
    for (const node of stages) {
      const same = node.dataset.stage === entry.dataset.stage
      if (node.matches('.formula-detail')) node.hidden = !same
      if (node.matches('.formula-bar')) node.setAttribute('aria-pressed', String(same))
      if (node.matches('.formula-group')) node.classList.toggle('is-current', same)
    }
    for (const node of terms) node.classList.toggle('is-linked', node.dataset.ref === ref)
    if (e.type === 'click' && e.detail === 0 && target.closest('button')) {
      const active = panel.querySelector('.formula-detail:not([hidden])')
      const linked = active?.querySelector('.formula-step.is-linked')
      const detail = linked?.matches('details') ? linked.querySelector('summary') : linked
      ;(detail ?? active?.querySelector('summary,[tabindex]'))?.focus()
    }
  }
  for (const region of [panel, evidence].filter(Boolean)) {
    for (const event of ['pointerover', 'focusin', 'click']) region.addEventListener(event, select)
    region.addEventListener('pointerleave', clear)
    region.addEventListener('focusout', clear)
  }
}

export function formulaPanel(hit, names, evidence) {
  const r = damageFormula(hit, names)
  const box = document.createElement('div')
  box.innerHTML = formulaHtml(r)
  const panel: any = box.firstElementChild
  linkTerms(panel, evidence)
  const button = panel.querySelector('.copy-formula')
  const input = panel.querySelector('textarea')
  if (input) input.onclick = () => input.select()
  if (button)
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(r.raw)
        button.textContent = '已复制'
        setTimeout(() => {
          button.textContent = '复制算式'
        }, 1500)
      } catch {
        input.closest('details').open = true
        input.focus()
        input.select()
        button.textContent = '请手动复制'
      }
    }
  return panel
}
