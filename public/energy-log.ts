import { elementNames } from './ui.ts'

const sources = {
  skill: '技能与天赋',
  team: '共鸣',
  equipment: '装备',
  enemy: '敌人掉落',
  normal: '普通回能',
  other: '其他',
}
const source = (kind) =>
  kind === 'set' || kind === 'weapon' ? 'equipment' : Object.hasOwn(sources, kind) ? kind : 'other'
const time = (frame) => (frame / 60).toFixed(2) + 's'
const number = (n) => (Number.isFinite(n) ? String(+n.toFixed(2)) : '—')
const change = (n) => (Math.abs(n) < 1e-8 ? '0' : n > 0 ? '+' + number(n) : number(n))
const overflows = (r) => r.overflow > 1e-8
const sum = (rows, key) => rows.reduce((v, row) => v + (row[key] ?? 0), 0)
const particle = (e) => e.type === 'particle'
const pending = (e) => particle(e) && !e.recipients.length

function el(tag: any, cls?: string, text?: any): any {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text != null) node.textContent = text
  return node
}
function button(cls?: string, text?: any): any {
  const node = el('button', cls, text)
  node.type = 'button'
  return node
}

// Direct team restoration is logged once per party member. Combine adjacent
// receipts from the same source, never two batches or repeat gains by one actor.
function batches(events) {
  const rows = []
  for (const e of events) {
    const last = rows.at(-1)
    if (
      e.type === 'direct' &&
      last?.type === 'direct' &&
      last.frame === e.frame &&
      last.key === e.key &&
      last.source === e.source &&
      last.label === e.label &&
      !last.recipients.some((a) => e.recipients.some((b) => a.index === b.index))
    ) {
      last.recipients.push(...e.recipients)
    } else rows.push({ ...e, recipients: [...e.recipients] })
  }
  return rows
}

function timing(e, total, jump) {
  const box = el('div', 'elog-time')
  function stamp(frame, label) {
    if (!Number.isInteger(frame) || frame < 0 || frame >= total) return
    const b = button('elog-jump', time(frame))
    b.title = label + ' · 第 ' + frame + ' 帧'
    b.setAttribute('aria-label', '跳到' + label + ' ' + time(frame) + '，第 ' + frame + ' 帧')
    if (label === '产球' || label === '接球') b.prepend(el('span', '', label[0]))
    b.onclick = () => jump(frame)
    box.append(b)
  }
  if (particle(e) && e.produced !== e.frame) {
    stamp(e.produced, '产球')
    if (pending(e)) box.append(el('small', 'elog-loss', '未接球'))
    else stamp(e.frame, '接球')
  } else stamp(e.frame, particle(e) ? '产球与接球' : '结算')
  return box
}

function expanded(e, chars) {
  const panel = el('div', 'elog-details')
  const note = []
  if (particle(e)) {
    if (e.produced != null) note.push('产球第 ' + e.produced + ' 帧')
    else note.push('产球时刻未记录')
    if (pending(e)) {
      note.push('预计 ' + time(e.frame) + ' 抵达，已超出模拟时长，未计入回能')
    } else {
      note.push('接球第 ' + e.frame + ' 帧')
      if (e.produced != null) note.push('间隔 ' + (e.frame - e.produced) + ' 帧')
      if (e.active != null) note.push('前台 ' + chars[e.active].name)
    }
  } else note.push((e.resource ?? '元素能量') + ' · 第 ' + e.frame + ' 帧')
  panel.append(el('div', 'elog-note', note.join(' · ')))
  if (pending(e)) return panel
  const titles = ['角色', '充能效率', '结算前 → 结算后 / 上限', '计入上限前', '实际变化', '溢出']
  const header = el('div', 'elog-detail-head')
  for (const t of titles) header.append(el('span', '', t))
  panel.append(header)
  for (const r of e.recipients) {
    const row = el('div', 'elog-recipient')
    const name = el('strong', '', chars[r.index]?.name)
    if (typeof r.active === 'boolean')
      name.append(el('small', r.active ? 'elog-front' : '', r.active ? '前台' : '后台'))
    row.append(name)
    if (!e.resource && r.max === 0) {
      row.append(el('span', 'elog-no-energy', '该角色不使用元素能量'))
    } else {
      const values = [
        r.er == null ? '—' : number(r.er * 100) + '%',
        number(r.pre) + ' → ' + number(r.post) + ' / ' + number(r.max),
        change(r.amount),
        change(r.delta),
        number(r.overflow),
      ]
      for (const [i, value] of values.entries()) {
        const cls = i === 3 ? (r.delta < 0 ? 'elog-down' : 'elog-net') : i === 4 && overflows(r) ? 'elog-loss' : ''
        const cell = el('span', cls, value)
        cell.prepend(el('small', '', titles[i + 1]))
        row.append(cell)
      }
    }
    panel.append(row)
  }
  return panel
}

function entry(e, chars, total, jump) {
  const box = el('div', 'elog-row')
  const toggle = button('elog-toggle')
  const title = el('span', 'elog-title', e.label)
  const isElement = Object.hasOwn(elementNames, e.element)
  const tag = particle(e)
    ? (isElement ? elementNames[e.element] : '无元素') + '微粒 × ' + number(e.count)
    : (e.resource ?? (e.type === 'drain' ? '扣能' : '直充'))
  title.append(el('small', isElement ? e.element : '', tag))
  const rows = e.recipients
  const target =
    rows.length === 1 ? chars[rows[0].index]?.name : rows.length === chars.length ? '全队' : rows.length + ' 人'
  const who = el('span', 'elog-who', pending(e) ? '模拟结束' : target)
  if (particle(e) && e.active != null)
    who.append(
      el(
        'small',
        '',
        rows.length === 1 ? (e.active === rows[0].index ? '前台' : '后台') : '前台 ' + chars[e.active].name,
      ),
    )
  const actual = sum(rows, 'delta'),
    lost = sum(rows.filter(overflows), 'overflow')
  const delta = el('strong', actual < 0 ? 'elog-down' : 'elog-net', pending(e) ? '—' : change(actual))
  const overflow = el('span', lost > 0 ? 'elog-loss' : 'elog-muted', pending(e) || !lost ? '—' : number(lost))
  if (lost > 0) overflow.prepend(el('small', '', '溢出 '))
  toggle.append(title, who, delta, overflow)
  toggle.setAttribute('aria-expanded', 'false')
  box.append(timing(e, total, jump), toggle)
  let detail
  toggle.onclick = () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true'
    if (!detail) {
      detail = expanded(e, chars)
      box.append(detail)
    }
    toggle.setAttribute('aria-expanded', String(open))
    detail.hidden = !open
  }
  return box
}

export function energyLog(root, events, chars, totalFrames, jump) {
  const view = el('div', 'elog')
  root.replaceChildren(view)
  if (!events?.length) {
    view.append(el('div', 'elog-note', '本轮没有可显示的资源变化记录。'))
    return
  }
  const rows = batches(events)
  const filters = el('div', 'elog-filters')
  function select(title, all, choices) {
    const label = el('label', '', title)
    const field = el('select')
    field.add(new Option(all, ''))
    for (const [value, text] of Object.entries<string>(choices)) field.add(new Option(text, value))
    label.append(field)
    filters.append(label)
    return field
  }
  const kind = select('来源类型', '全部来源', sources)
  const actor = select(
    '受益角色',
    '全部角色',
    chars.map((c) => c.name),
  )
  const types = { particle: '微粒', direct: '直充', drain: '扣能' }
  for (const e of rows) if (e.resource) types[e.resource] = e.resource
  const type = select('变化方式', '全部方式', types)
  const only = el('label', 'elog-check', '仅看溢出')
  const check = el('input')
  check.type = 'checkbox'
  only.prepend(check)
  const reset = button('elog-reset', '重置')
  filters.append(only, reset)

  const status = el('div', 'elog-status')
  status.setAttribute('aria-live', 'polite')
  const head = el('div', 'elog-head')
  for (const title of ['产球 / 结算时间', '来源与方式', '受益角色', '实际变化', '溢出'])
    head.append(el('span', '', title))
  const list = el('div', 'elog-list')
  const more = button('elog-more')
  view.append(filters, status, head, list, more)
  let filtered, offset
  function append() {
    const next = filtered.slice(offset, offset + 24)
    list.append(...next.map((e) => entry(e, chars, totalFrames, jump)))
    offset += next.length
    more.hidden = offset >= filtered.length
    more.textContent = '查看更多 · 还剩 ' + (filtered.length - offset) + ' 条'
  }
  function refresh() {
    filtered = []
    for (const row of rows) {
      if (kind.value && source(row.kind) !== kind.value) continue
      if (type.value && (row.resource ?? row.type) !== type.value) continue
      const recipients =
        actor.value === '' ? row.recipients : row.recipients.filter((r) => r.index === Number(actor.value))
      if (actor.value !== '' && !recipients.length) continue
      if (check.checked && !recipients.some(overflows)) continue
      filtered.push({ ...row, recipients })
    }
    const missed = filtered.filter(pending).length
    const scope = actor.value === '' ? '多人的变化按行合计' : '仅统计' + chars[Number(actor.value)].name
    status.replaceChildren(el('b', '', filtered.length ? filtered.length + ' 条记录' : '没有符合条件的记录'))
    if (missed) status.append(el('span', 'elog-loss', missed + ' 批未接球'))
    if (filtered.length) status.append(el('span', '', scope + '。点击时间定位，展开查看明细。'))
    head.hidden = !filtered.length
    offset = 0
    list.replaceChildren()
    append()
  }
  filters.onchange = refresh
  reset.onclick = () => {
    kind.value = actor.value = type.value = ''
    check.checked = false
    refresh()
  }
  more.onclick = append
  refresh()
}
