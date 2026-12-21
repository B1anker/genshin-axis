import { abilityName } from './ability-names.ts'
import { auraText } from './aura-log.ts'
import { bonusHtml } from './bonuses.ts'
import { formulaPanel, formulaPreview } from './formula-view.ts'
import { elementNames, reactions } from './ui.ts'

const numeric = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const attackTypes = ['', '普攻', '重击', '下落攻击', '战技', '长按战技', '爆发', '圣遗物', '武器']
const secondsAt = (hit) => Number((hit.frame / 60).toFixed(2))
const percent = (n) => numeric.format(n * 100) + '%'
const factor = (n) => '×' + Number(n.toFixed(4))
const reactionName = (r) => reactions[r] || (r ? '其他反应' : '—')

function el(tag: any, cls?: string, text?: any): any {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text != null) node.textContent = text
  return node
}

function sharedDetails(hit, names) {
  const group = el('div', 'hit-participants')
  if (!hit.contributors?.length) {
    group.append(el('p', '', '这次反应按多人的贡献结算，日志不足以核实各自的数值。'))
    return group
  }
  group.append(el('p', '', '伤害记在' + names[hit.index] + '名下。各自判定暴击，按下列权重合计后再计算抗性。'))
  for (const p of hit.contributors) {
    const row = el('div')
    row.dataset.operand = names[p.index]
    const title = names[p.index] + (p.level ? ' ' + p.level + ' 级' : '')
    const stats = ['精通 ' + numeric.format(p.em), '暴击率 ' + percent(p.cr), '暴伤 ' + percent(p.cd)]
    row.append(
      el('strong', '', title),
      el('span', '', stats.join(' · ')),
      el('b', '', (p.crit ? '暴击 ' : '') + numeric.format(p.damage) + ' × ' + percent(p.mult)),
    )
    group.append(row)
  }
  return group
}

function detailsFor(hit, names) {
  const panel = el('div')
  const evidence = el('details', 'hit-evidence')
  evidence.innerHTML = bonusHtml(hit, names)
  evidence.prepend(el('summary', '', '命中时的增益、属性与元素附着'))
  panel.append(evidence)
  if (hit.shared) evidence.append(sharedDetails(hit, names))
  const d = el('dl', 'hit-math')
  evidence.append(d)
  function row(label, value, format = numeric.format) {
    if (value == null) return
    const pair = el('div')
    pair.dataset.operand = label
    pair.append(el('dt', '', label), el('dd', '', format(value)))
    d.append(pair)
  }
  row('命中帧', hit.frame)
  row('来源帧', hit.sourceFrame)
  row('目标编号', hit.target)
  if (hit.aura) {
    const { before, after, applied, attempted, triggers } = hit.aura
    row('处理前元素底', auraText(before), String)
    if (hit.element !== 'physical' && attempted > 0)
      row('本击附着量', applied ? numeric.format(applied / 25) + 'U' : '未通过附着冷却', String)
    row('处理后元素底', auraText(after), String)
    if (triggers.length) row('本击触发', names[hit.index] + ' · ' + triggers.map(reactionName).join('、'), String)
  }
  const c = hit.calc
  panel.prepend(formulaPanel(hit, names, evidence))
  if (!c) return panel
  row('角色等级', c.char_lvl)
  row('目标等级', c.target_lvl)
  row('元素精通', c.em)
  if (c.talent) {
    row('技能倍率', c.talent, percent)
    row(c.use_def ? '防御力' : c.use_hp ? '生命上限' : c.use_em ? '精通基数' : '攻击力', c.total_scaling)
  }
  if (c.flat_dmg) row('附加基础伤害', c.flat_dmg)
  row(hit.shared ? '加权基础伤害' : '基础伤害', c.base_dmg)
  row('暴击率', c.cr, percent)
  row('暴击伤害', c.cd, percent)
  row('无视防御', c.ignore_def, percent)
  if (!(c.ignore_def >= 1)) row('防御修正', c.def_adj, percent)
  row('防御区系数', c.def_mod, factor)
  row('实际抗性', c.res, percent)
  row('抗性区系数', c.res_mod, factor)
  if (c.amp_mult_total) {
    row('基础反应倍率', c.react_mult, factor)
    row('精通增幅', c.em_bonus, percent)
    row('额外反应加成', c.react_bonus, percent)
    row('总增幅倍率', c.amp_mult_total, factor)
  }
  if (c.elevation_bonus) row('提升加成', c.elevation_bonus, percent)
  if (c.damage_grp_mult !== 1) row('伤害组系数', c.damage_grp_mult, factor)
  row('本次伤害', hit.damage)
  return panel
}

// Keep the preview attached to its row so filtering, closing the dialog or
// replacing a simulation also removes the popover. Touch uses native details.
function preview(item, summary, hit, names) {
  let tip
  function show(e) {
    if (item.open || e.pointerType === 'touch' || !summary.showPopover) return
    if (!tip) {
      tip = el('div', 'hit-tip')
      tip.popover = 'manual'
      tip.innerHTML = formulaPreview(hit, names) + bonusHtml(hit, names)
      summary.append(tip)
    }
    if (!tip.matches(':popover-open')) tip.showPopover()
    const row = summary.getBoundingClientRect()
    const x = e.clientX ?? row.left
    const above = row.top > innerHeight - row.bottom
    tip.classList.toggle('truncated', tip.scrollHeight > tip.clientHeight)
    tip.style.left = Math.max(6, Math.min(x - 24, innerWidth - tip.offsetWidth - 6)) + 'px'
    tip.style.top = Math.max(6, above ? row.top - tip.offsetHeight - 6 : row.bottom + 6) + 'px'
  }
  function hide() {
    if (tip?.matches(':popover-open')) tip.hidePopover()
  }
  summary.addEventListener('pointerenter', show)
  summary.addEventListener('focus', (e) => {
    if (summary.matches(':focus-visible')) show(e)
  })
  summary.addEventListener('pointerleave', hide)
  summary.addEventListener('blur', hide)
  summary.addEventListener('click', hide)
  summary.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide()
  })
}

export function hitRow(hit, names, id) {
  const item = el('details', 'hit-row')
  const summary = el('summary')
  const time = secondsAt(hit).toFixed(2) + '秒'
  const element = elementNames[hit.element] || '其他'
  const dmg = el('strong', '', Math.round(hit.damage).toLocaleString('zh-CN'))
  if (hit.crit) dmg.prepend(el('span', 'hit-crit', '暴击'))
  if (hit.shared) dmg.prepend(el('span', 'hit-shared', '共算'))
  const type = attackTypes[hit.tag]
  const title = reactions[hit.ability] || abilityName(id, hit.ability, hit.tag)
  const ability = type && !title.startsWith(type) && title !== '元素' + type ? type + ' · ' + title : title
  summary.append(
    el('time', '', time),
    el('span', '', names[hit.index]),
    el('span', 'hit-ability', ability),
    el('span', '', element),
    el('span', 'hit-reaction', reactionName(hit.reaction)),
    dmg,
  )
  item.append(summary)
  preview(item, summary, hit, names)
  item.addEventListener('toggle', () => {
    if (item.open && item.childElementCount === 1) item.append(detailsFor(hit, names))
  })
  return item
}

export function showHits(container, sample, names, chars) {
  const root = el('section', 'hit-view')
  container.replaceChildren(root)
  if (!sample?.hits?.length) {
    root.append(el('p', '', '本轮没有命中记录。'))
    return
  }
  const { hits } = sample
  root.append(
    el(
      'p',
      'hit-note',
      '单轮样本 · 悬停预览本击算式与增益，点击查看代入过程和复算差值。反应列标记本段伤害的反应，同帧各段独立结算。',
    ),
  )
  const filters = el('form', 'hit-filters')
  const label = (title, child) => {
    const node = el('label', '', title)
    node.append(child)
    filters.append(node)
    return child
  }
  const actor = label('伤害归属', el('select'))
  actor.add(new Option('全部角色', ''))
  names.forEach((name, i) => actor.add(new Option(name, String(i))))
  const react = label('伤害反应', el('select'))
  react.add(new Option('全部反应', ''))
  react.add(new Option('无标记', 'none'))
  for (const id of new Set<string>(hits.map((h) => h.reaction).filter(Boolean))) {
    react.add(new Option(reactionName(id), id))
  }
  const seconds = (title, placeholder) => {
    const field = label(title, el('input'))
    Object.assign(field, { type: 'number', step: 'any', min: '0', placeholder })
    return field
  }
  const from = seconds('起始秒数', '0')
  const to = seconds('结束秒数', '不限')
  const zero = label('含零伤害', el('input'))
  zero.type = 'checkbox'
  const reset = el('button', '', '重置')
  reset.type = 'reset'
  filters.append(reset)
  const total = el('div', 'hit-total')
  total.setAttribute('aria-live', 'polite')
  const header = el('div', 'hit-head')
  for (const text of ['时间', '角色', '伤害来源', '属性', '反应', '伤害']) header.append(el('span', '', text))
  const list = el('div', 'hit-list')
  const more = el('button', 'hit-more')
  more.type = 'button'
  root.append(filters, total, header, list, more)
  let results, offset
  function appendRows() {
    const batch = results.slice(offset, offset + 60)
    list.append(...batch.map((hit) => hitRow(hit, names, chars?.[hit.index]?.id)))
    offset += batch.length
    more.hidden = offset >= results.length
    more.textContent = '展开更多 · 还剩 ' + (results.length - offset) + ' 条'
  }
  function refresh() {
    const lo = from.valueAsNumber || 0
    const hi = to.value === '' ? Infinity : to.valueAsNumber
    results = hits.filter(
      (h) =>
        (zero.checked || h.damage > 0) &&
        (!actor.value || h.index === Number(actor.value)) &&
        (!react.value || (h.reaction || 'none') === react.value) &&
        secondsAt(h) >= lo &&
        secondsAt(h) <= hi,
    )
    const damage = results.reduce((sum, h) => sum + h.damage, 0)
    total.textContent =
      lo > hi
        ? '结束秒数需大于或等于起始秒数'
        : results.length
          ? results.length + ' 条记录  ·  合计 ' + Math.round(damage).toLocaleString('zh-CN') + ' 伤害'
          : '没有符合条件的记录'
    offset = 0
    list.replaceChildren()
    appendRows()
  }
  filters.addEventListener('input', refresh)
  filters.addEventListener('reset', () => queueMicrotask(refresh))
  filters.addEventListener('submit', (e) => e.preventDefault())
  more.addEventListener('click', appendRows)
  refresh()
}
