import { abilityName } from './ability-names.ts'
import { elementNames, fmt, reactions } from './ui.ts'

const bottoms = new Map(
  Object.entries({ ...elementNames, 'dendro-fuel': '燃料', quicken: '原激化', frozen: '冻结', burning: '燃烧' }),
)
const label = (k) => reactions[k] ?? '其他反应'
const units = (value) => (value > 0 && value < 0.025 ? '<0.001U' : +(value / 25).toFixed(3) + 'U')
const factor = (n) => '×' + Number(n.toFixed(3))
const bike = new Map([
  ['Flamestrider Charged Attack (Cyclic)', '循环重击'],
  ['Flamestrider Charged Attack (Final)', '终结重击'],
  ['Flamestrider Sprint', '摩托冲刺'],
])

// ActiveAuraString uses nil for an empty aura. Missing telemetry is distinct.
export function auraText(array) {
  if (array === null || (Array.isArray(array) && !array.length)) return '无'
  if (!Array.isArray(array)) return '未记录'
  return array
    .map((text) => {
      const match = /^([a-z-]+):\s*([0-9]+(?:\.[0-9]+)?)$/.exec(text)
      return match ? (bottoms.get(match[1]) ?? match[1]) + ' ' + units(+match[2]) : String(text)
    })
    .join(' + ')
}

function el(tag: any, cls?: string, text?: any): any {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text != null) n.textContent = text
  return n
}
function button(cls?: string, text?: any): any {
  const b = el('button', cls, text)
  b.type = 'button'
  return b
}

function application(hit) {
  const { aura, element } = hit
  if (!Object.hasOwn(elementNames, element) || element === 'physical') return '无元素附着'
  if (!aura) return '附着未记录'
  if (!(aura.attempted > 0)) return '无附着量'
  if (aura.applied === 0) return '附着冷却 · ' + units(aura.attempted) + ' → 0U'
  const initial = aura.attempted === aura.applied ? '' : units(aura.attempted) + ' → '
  return '施加 ' + initial + units(aura.applied)
}

// The source frame of a spin hit is normally the hit itself. Use the actual
// combo start and target instead, and measure gaps before applying filters.
function classify(hits, chars, actions) {
  const previous = new Map()
  const combos = new Map()
  const dashes = actions.filter((a) => a.action === 'dash' && chars[a.index]?.id === 'mavuika')
  return hits.map((hit) => {
    const kind = chars[hit.index]?.id === 'mavuika' ? bike.get(hit.ability) : null
    const combo = hit.aura?.combo
    const chain = hit.aura?.triggers ?? []
    const keys = new Set(chain)
    if (hit.reaction) keys.add(hit.reaction)
    const info: Record<string, any> = { hit, kind, keys, chain }
    if (!kind) return info
    if (Number.isInteger(combo)) {
      if (!combos.has(combo)) combos.set(combo, combos.size + 1)
      info.series = combos.get(combo)
    }
    const prev = previous.get(hit.target)
    if (kind === '循环重击') {
      if (prev) {
        info.gap = hit.frame - prev.frame
        info.scope =
          info.series == null || prev.aura?.combo == null ? '相隔' : prev.aura.combo === combo ? '同段' : '跨段'
        info.dash = dashes.some((a) => a.frame >= prev.frame && a.frame < hit.frame)
      }
      previous.set(hit.target, hit)
    } else if (kind === '终结重击' && prev && Number.isInteger(combo) && prev.aura?.combo === combo) {
      info.scope = '距同段末次循环'
      info.gap = hit.frame - prev.frame
    }
    return info
  })
}

function meltGroups(box, rows, chars) {
  const groups = new Map()
  for (const { hit: h } of rows) {
    if (h.reaction !== 'melt') continue
    const base = h.calc?.react_mult
    const key = [h.index, h.element, base].join('/')
    if (!groups.has(key))
      groups.set(key, { actor: chars[h.index]?.name, element: h.element, base, hits: 0, damage: 0, amps: [] })
    const g = groups.get(key)
    g.hits++
    g.damage += h.damage
    if (h.calc?.amp_mult_total > 0) g.amps.push(h.calc.amp_mult_total)
  }
  if (!groups.size) return
  const panel = el('div', 'alog-melts')
  panel.append(el('strong', '', '融化触发者'))
  for (const g of groups.values()) {
    const row = el('div', 'alog-melt')
    const factors = []
    if (g.base > 0) factors.push('基础 ' + factor(g.base))
    if (g.amps.length === g.hits) {
      const lo = factor(Math.min(...g.amps)),
        hi = factor(Math.max(...g.amps))
      factors.push('实际 ' + lo + (hi === lo ? '' : ' – ' + hi))
    }
    row.append(
      el('b', '', g.actor + ' · ' + (elementNames[g.element] ?? '其他元素') + '触发 ' + g.hits + ' 次'),
      el('span', '', factors.join('　') || '倍率未记录'),
      el('b', '', fmt(g.damage) + ' 伤害'),
    )
    panel.append(row)
  }
  panel.append(el('div', 'alog-note', '合计触发融化的整次命中伤害，包含基础伤害与暴击。'))
  box.append(panel)
}

// A change in remaining units alone is not a switch of aura. Do not lose
// coexisting elements or count two differently ordered lists as a change.
export function auraChanged(hit) {
  const keys = (list) =>
    list
      .map((v) => v.split(':')[0])
      .sort()
      .join('/')
  return !!hit.aura && keys(hit.aura.before) !== keys(hit.aura.after)
}

function sunfell(box, rows, chars, jump) {
  const hits = rows.map((r) => r.hit).filter((h) => chars[h.index]?.id === 'mavuika' && h.ability === 'Sunfell Slice')
  if (!hits.length) return
  const panel = el('div', 'alog-sunfell')
  const count = hits.filter((h) => h.reaction === 'melt').length
  panel.append(el('strong', '', '玛薇卡 · 爆发首击融化 ' + count + ' / ' + hits.length))
  for (const h of hits) {
    const melted = h.reaction === 'melt'
    const tag = melted ? '融化' : h.reaction ? label(h.reaction) : '未融化'
    const b = button('alog-cast' + (melted ? ' melt' : ''))
    b.append(
      el('span', '', (h.frame / 60).toFixed(2) + 's · 目标 ' + h.target),
      el('span', '', '命中前 ' + auraText(h.aura?.before)),
      el('b', '', tag + ' · ' + fmt(h.damage)),
    )
    b.title = '定位坠日斩 · 第 ' + h.frame + ' 帧'
    b.onclick = () => jump(h.frame)
    panel.append(b)
  }
  box.append(panel)
}

function bikeGroups(box, rows) {
  const targets = new Map()
  for (const row of rows) {
    if (!row.kind) continue
    const id = row.hit.target
    if (!targets.has(id)) targets.set(id, [])
    targets.get(id).push(row)
  }
  if (!targets.size) return
  const panel = el('div', 'alog-bike')
  panel.append(el('strong', '', '玛薇卡 · 摩托命中'))
  for (const [id, items] of targets) {
    const count = (kind) => items.filter((r) => r.kind === kind)
    const spins = count('循环重击')
    const gaps = new Map()
    for (const r of spins) if (r.scope === '同段') gaps.set(r.gap, (gaps.get(r.gap) ?? 0) + 1)
    const melts = spins.filter((r) => r.hit.reaction === 'melt').length
    const line = el('div', 'alog-bike-line')
    line.append(
      el('b', '', '目标 ' + id),
      el(
        'span',
        '',
        '循环 ' +
          spins.length +
          ' 击（融化 ' +
          melts +
          '） · 终结 ' +
          count('终结重击').length +
          ' 击 · 冲刺 ' +
          count('摩托冲刺').length +
          ' 击',
      ),
    )
    if (gaps.size) line.append(el('span', '', '同段间隔 ' + [...gaps].map(([f, n]) => f + ' 帧 × ' + n).join('、')))
    panel.append(line)
  }
  panel.append(
    el(
      'div',
      'alog-note',
      '转一圈约 45 帧（0.75 秒）。间隔按同目标同段循环命中的实际帧差计算，终结、冲刺、跨段另列。引擎未给循环重击设置自身卡肉时长。',
    ),
  )
  box.append(panel)
}

function hitRow({ hit: h, kind, series, gap, scope, dash, chain }, chars, jump) {
  const row = button('alog-row')
  const name = h.shared ? '多人共算' : chars[h.index].name
  const stamp = el('span', 'alog-stamp', (h.frame / 60).toFixed(2) + 's')
  stamp.append(el('small', '', h.frame + ' 帧'))
  row.onclick = () => jump(h.frame)
  const origin = el('span', 'alog-origin', name + ' · 目标 ' + h.target)
  const ability = kind ?? reactions[h.ability] ?? abilityName(chars[h.index].id, h.ability, h.tag)
  row.title = '跳至第 ' + h.frame + ' 帧 · ' + ability
  origin.append(el('small', '', (series ? '第 ' + series + ' 段 · ' : '') + ability))
  if (gap != null) origin.append(el('small', 'alog-gap', scope + ' ' + gap + ' 帧' + (dash ? ' · 期间冲刺' : '')))
  const aura = el(
    'span',
    'alog-aura',
    h.aura ? auraText(h.aura.before) + ' → ' + auraText(h.aura.after) : '元素底未记录',
  )
  const state = application(h)
  aura.append(
    el(
      'small',
      state.startsWith('附着冷却') ? 'alog-icd' : '',
      (elementNames[h.element] ?? '其他元素') + ' · ' + state,
    ),
  )

  // A delayed reaction-damage hit is not necessarily a new trigger.
  const amp = ['melt', 'vaporize', 'aggravate', 'spread'].includes(h.reaction)
  const names = chain.map(label)
  if (amp && !chain.includes(h.reaction)) names.push(label(h.reaction))
  const text = names.join(' → ') || (h.aura?.reacted ? '反应未注明' : '')
  const damageTag = !amp && h.reaction ? label(h.reaction) + '伤害' : ''
  const result = el('span', text ? 'alog-reaction' : 'alog-none', text || damageTag || '—')
  if (text && damageTag) result.append(el('small', '', damageTag))
  if (h.calc?.react_mult > 0 && h.calc?.amp_mult_total > 0)
    result.append(el('small', '', '基础 ' + factor(h.calc.react_mult) + ' · 实际 ' + factor(h.calc.amp_mult_total)))
  const damage = el('strong', 'alog-damage', fmt(h.damage))
  if (h.crit) damage.append(el('small', '', '暴击'))
  row.append(stamp, origin, aura, result, damage)
  return row
}

export function auraLog(root, hits, chars, totalFrames, jump, actions = []) {
  const view = el('div', 'alog')
  root.replaceChildren(view)
  const rows = classify(
    hits.filter((h) => h.frame >= 0 && h.frame < totalFrames),
    chars,
    actions,
  )
  if (!rows.length) {
    view.append(el('div', 'alog-note', '本轮没有命中记录。'))
    return
  }
  const filters = el('div', 'alog-filters')
  function select(title, all, options) {
    const field = el('select')
    field.add(new Option(all, ''))
    for (const [value, name] of options) field.add(new Option(name, String(value)))
    const item = el('label', '', title)
    item.append(field)
    filters.append(item)
    return field
  }
  const targets = [...new Set<number>(rows.map((r) => r.hit.target))].sort((a, b) => a - b)
  const target = select(
    '目标',
    '全部目标',
    targets.map((i) => [i, '目标 ' + i]),
  )
  const actor = select(
    '命中角色',
    '全部角色',
    chars.map((c, i) => [i, c.name]),
  )
  const names = [...new Set(rows.flatMap((r) => [...r.keys]))]
  const reaction = select('反应类型', '全部反应', [...names.map((k) => [k, label(k)]), ['none', '无反应记录']])
  const changed = el('input')
  changed.type = 'checkbox'
  const changeLabel = el('label', 'alog-check', '仅看换底')
  changeLabel.title = '只保留新增、清除或改变元素底的命中。单纯改变残留量不计入。'
  changeLabel.prepend(changed)
  filters.append(changeLabel)
  const bikeOnly = el('input')
  bikeOnly.type = 'checkbox'
  if (rows.some((r) => r.kind)) {
    const option = el('label', 'alog-check', '只看摩托')
    option.prepend(bikeOnly)
    filters.append(option)
  }
  const reset = button('alog-reset', '重置')
  filters.append(reset)
  const stats = el('div', 'alog-stats')
  const count = el('div', 'alog-note')
  count.setAttribute('aria-live', 'polite')
  const head = el('div', 'alog-head')
  for (const title of ['时间', '角色与招式', '元素底变化 · 附着判定', '反应链或反应伤害', '命中伤害'])
    head.append(el('span', '', title))
  const list = el('div', 'alog-list')
  const more = button('alog-more')
  view.append(filters, stats, count, head, list, more)
  let filtered, offset
  function append() {
    const batch = filtered.slice(offset, offset + 36)
    list.append(...batch.map((r) => hitRow(r, chars, jump)))
    offset += batch.length
    more.hidden = offset >= filtered.length
    more.textContent = '查看更多 · 还剩 ' + (filtered.length - offset) + ' 条'
  }
  function refresh() {
    filtered = rows.filter(
      ({ hit, kind, keys }) =>
        (!target.value || hit.target === Number(target.value)) &&
        (!actor.value ||
          (hit.shared
            ? hit.contributors?.some((c) => c.index === Number(actor.value))
            : hit.index === Number(actor.value))) &&
        (!reaction.value ||
          (reaction.value === 'none' ? !keys.size && !hit.aura?.reacted : keys.has(reaction.value))) &&
        (!changed.checked || auraChanged(hit)) &&
        (!bikeOnly.checked || kind),
    )
    stats.replaceChildren()
    sunfell(stats, filtered, chars, jump)
    meltGroups(stats, filtered, chars)
    bikeGroups(stats, filtered)
    const hint = changed.checked
      ? '显示挂底、清底和元素种类变化。自然衰减请看时间轴。'
      : '25 点耐久为 1U，施加量与命中后残留量分别显示。'
    count.textContent = filtered.length ? filtered.length + ' 条命中 · 点击定位。' + hint : '没有符合条件的命中。'
    head.hidden = !filtered.length
    list.replaceChildren()
    offset = 0
    append()
  }
  filters.onchange = refresh
  reset.onclick = () => {
    target.value = actor.value = reaction.value = ''
    changed.checked = bikeOnly.checked = false
    refresh()
  }
  more.onclick = append
  refresh()
}
