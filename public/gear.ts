import { esc, icon, dec } from './ui.ts'

// Item artwork comes from the local catalog. Slots denote stat lines, not an
// assumed assignment of the four pieces or an arbitrary fifth piece.
const slots = [
  'M12 8C7 2 4 10 8 12C1 14 7 21 11 16C12 23 20 19 16 14C23 15 22 6 16 9C19 3 10 1 12 8Z M12 10a2 2 0 1 1 0 4a2 2 0 1 1 0-4',
  'M4 21L16 8M7 18C4 11 9 6 20 3L19 10L15 12L18 13Q14 19 7 18Z',
  'M5 3H19M5 21H19M7 3V6C7 9 12 10 12 12S7 15 7 18V21M17 3V6C17 9 12 10 12 12S17 15 17 18V21M10 18L12 16L14 18Z',
  'M5 4H19L18 10A6 6 0 0 1 6 10ZM6 8H18M12 15V20M8 21H16',
  'M5 16L3 6L8 10L12 4L16 10L21 6L19 16ZM6 20H18M12 11V13',
]
export function slotIcon(i) {
  return `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${slots[i]}"/></svg>`
}
const rarity = (item) => item.rarity ?? Math.max(...item.rarities)
export function orderedGear<T extends { id: string; name: string; effects?: string[] }>(
  items: T[],
  selected: string,
  excluded = '',
  recommended: string[] = [],
) {
  const ranks = new Map(recommended.map((id, index) => [id, index]))
  const rank = (id: string) => ranks.get(id) ?? recommended.length
  return items
    .filter((item) => item.id !== excluded)
    .sort(
      (a, b) =>
        rank(a.id) - rank(b.id) ||
        Number(b.id === selected) - Number(a.id === selected) ||
        rarity(b) - rarity(a) ||
        a.name.localeCompare(b.name, 'zh'),
    )
}
const stars = (item) =>
  `<span class="stars rarity-${rarity(item)}" aria-label="${rarity(item)} 星">${'★'.repeat(rarity(item))}</span>`
export function gearImage(item) {
  return `<span class="gear-image rarity-${rarity(item)}"><img src="${esc(item.image)}" alt="" decoding="async"></span>`
}
export function gearButton(item, caption) {
  return `${item ? gearImage(item) : '<span class="gear-empty">＋</span>'}
    <span class="gear-name"><strong>${item ? esc(item.name) : '选择圣遗物'}</strong>
    <span>${item ? stars(item) : ''}${esc(caption)}</span></span>${icon('next', 16)}`
}
export const maxLevel = (w) => (w.rarity < 3 ? 70 : 90)
export const maxRefine = (w) => w.maxRefine ?? (w.effects?.length || 1)
export function weaponInfo(item) {
  const level = maxLevel(item)
  const stats = item.statsByLevel[level]
  const s = stats.substat
  return {
    level,
    atk: Math.round(stats.atk),
    stat: s?.name ?? '',
    value: !s ? '' : s.isPercent ? dec(s.displayValue) + '%' : Math.round(s.displayValue),
  }
}
const normalize = (s) => s.toLowerCase().replace(/[\s·「」'.-]/g, '')
const traits = {
  暴击: '暴击率 暴击伤害',
  双暴: '暴击率 暴击伤害',
  爆伤: '暴击伤害',
  暴伤: '暴击伤害',
  充能: '元素充能效率',
  精通: '元素精通',
  草套: '深林的记忆',
  风套: '翠绿之影',
  冰套: '冰风迷途的勇士',
  勇者套: '烬城勇者绘卷',
  绘卷套: '烬城勇者绘卷',
  宗室套: '昔日宗室之仪',
  绝缘套: '绝缘之旗印',
  华馆套: '华馆梦醒形骸记',
  猎人套: '逐影猎人',
  剧团套: '黄金剧团',
  黑曜套: '黑曜秘典',
}
export function gearSearchText(item) {
  const info = item.rarity
    ? [weaponInfo(item).stat, item.passive, ...item.effects]
    : item.bonuses.map((b) => b.description)
  return normalize([item.name, item.id, ...info].join(' '))
}
export function matchingGear(items, query, filter, searchIndex?: Record<string, string>) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter((item) => {
    if (filter && (filter === 'low' ? rarity(item) > 2 : rarity(item) !== Number(filter))) return false
    if (!terms.length) return true
    const text = searchIndex?.[item.id] ?? gearSearchText(item)
    return terms.every(
      (t) =>
        text.includes(normalize(t)) ||
        (Object.hasOwn(traits, t) && traits[t].split(' ').some((alias) => text.includes(alias))),
    )
  })
}

function detail(item, refine, count) {
  let meta, description
  if (item.rarity) {
    const { level, atk, stat, value } = weaponInfo(item)
    const rank = Math.min(refine, maxRefine(item))
    meta = item.weaponTypeName + ' · Lv.' + level
    const ranks = item.effects
      .map(
        (_, i) =>
          `<button type="button" data-rank="${i + 1}" aria-label="精炼 ${i + 1} 阶" aria-pressed="${rank === i + 1}">${i + 1}</button>`,
      )
      .join('')
    description = `<div class="gear-stats"><span>基础攻击力<b>${atk}</b></span>${stat ? `<span>${esc(stat)}<b>${value}</b></span>` : ''}</div>
      ${item.effects.length > 1 ? `<div class="gear-rank" role="group" aria-label="选择精炼等级">精炼 ${ranks}</div>` : ''}
      ${item.passive ? `<h3>${esc(item.passive)}<small class="rank-label">精炼 ${rank} 阶</small></h3><p>${esc(item.effects[rank - 1] ?? '')}</p>` : '<p>无武器特效</p>'}`
  } else {
    meta = '圣遗物套装'
    description = item.bonuses
      .map(
        (b) =>
          `<section class="gear-effect ${b.count <= count ? 'is-used' : ''}"><h3>${b.count} 件套${b.count > count ? '<small>当前组合未启用</small>' : ''}</h3><p>${esc(b.description)}</p></section>`,
      )
      .join('')
    description += `<div class="gear-pieces">${item.pieces.map((p, i) => `<span>${slotIcon(i)}${esc(p.name)}</span>`).join('')}</div>`
  }
  return `<div class="gear-hero">${gearImage(item)}<div><small>${esc(meta)}</small><h2>${esc(item.name)}</h2>${stars(item)}</div></div>${description}`
}

// A separate native dialog traps focus and leaves every unfinished input
// and the scroll position of the underlying build editor intact.
export function pickGear({ items, selected, excluded = '', refine = 1, count = 4, choose }) {
  const weapons = !!items[0].weaponType
  const kind = weapons ? '武器' : '圣遗物套装'
  const scope = weapons ? items[0].weaponTypeName : count + ' 件套'
  const all = orderedGear(items, selected, excluded)
  const filters = [
    ['', '全部'],
    ['5', '5 星'],
    ['4', '4 星'],
    ...(weapons
      ? [
          ['3', '3 星'],
          ['low', '1–2 星'],
        ]
      : []),
  ]
  const dlg = document.createElement('dialog')
  dlg.className = 'gear-dialog'
  dlg.setAttribute('aria-labelledby', 'gearTitle')
  dlg.innerHTML = `<div class="modalhead flex"><h2 id="gearTitle">选择${kind}</h2><span class="gear-scope">${esc(scope)}</span>
    <button type="button" class="end icon" aria-label="关闭选择窗口" data-cancel>${icon('close', 19)}</button></div>
    <div class="gear-content"><section class="inventory">
      <div class="gear-search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15L21 21"/></svg>
        <input type="search" autofocus autocomplete="off" aria-label="搜索${kind}" placeholder="${weapons ? '搜索武器、副属性或特效' : '搜索套装名称或效果，如精通、充能'}"></div>
      <div class="gear-filters flex">${filters.map(([id, label]) => `<button type="button" data-star="${id}" aria-pressed="${!id}">${label}</button>`).join('')}<small class="end" role="status"></small></div>
      <div class="gear-grid" role="group" aria-label="${kind}列表"></div>
    </section><div class="gear-preview" aria-label="装备详情" aria-live="polite"></div></div>
    <div class="modalfoot flex"><span class="gear-current">${excluded ? '另一套已从列表排除' : '点击预览，双击直接选用'}</span>
      <button type="button" class="end border" data-cancel>取消</button><button type="button" class="primary">选用${weapons ? '武器' : '套装'}</button></div>`
  document.body.append(dlg)
  const get = (q) => dlg.querySelector(q)
  const input = get('input'),
    grid = get('.gear-grid'),
    preview = get('.gear-preview'),
    ok = get('.primary')
  let current = all.find((w) => w.id === selected),
    filter = '',
    shown = []
  function highlight(item) {
    current = item
    for (const cell of grid.querySelectorAll('button'))
      cell.setAttribute('aria-pressed', String(cell.dataset.item === item?.id))
    preview.innerHTML = item ? detail(item, refine, count) : '<p class="gear-nothing">没有可预览的装备</p>'
    preview.scrollTop = 0
    ok.disabled = !item
  }
  function draw() {
    shown = matchingGear(all, input.value, filter)
    get('[role=status]').textContent = shown.length + (weapons ? ' 把' : ' 套')
    grid.innerHTML =
      shown
        .map((item) => {
          const summary = weapons ? weaponInfo(item).stat : item.bonuses.find((b) => b.count === 2)?.description
          return `<button type="button" class="gear-item" data-item="${item.id}" aria-label="${esc(item.name)}" title="${esc(item.name)}">
        ${gearImage(item)}${item.id === selected ? '<span class="equipped">已装备</span>' : ''}
        <strong>${esc(item.name)}</strong><small>${esc(summary || '无副属性')}</small></button>`
        })
        .join('') || '<div class="gear-nothing">没有匹配的装备<br>试试其他关键词或星级</div>'
    highlight(shown.includes(current) ? current : shown[0])
    grid.scrollTop = 0
  }
  function confirm() {
    if (!current) return
    dlg.close()
    choose(current, weapons ? Math.min(refine, maxRefine(current)) : undefined)
  }
  preview.onclick = (e) => {
    const b = e.target.closest('[data-rank]')
    if (!b) return
    refine = Number(b.dataset.rank)
    for (const rank of preview.querySelectorAll('[data-rank]')) rank.setAttribute('aria-pressed', String(rank === b))
    preview.querySelector('.rank-label').textContent = '精炼 ' + refine + ' 阶'
    preview.querySelector('p').textContent = current.effects[refine - 1]
  }
  get('.gear-filters').onclick = (e) => {
    const b = e.target.closest('button')
    if (!b) return
    filter = b.dataset.star
    for (const t of get('.gear-filters').querySelectorAll('button')) t.setAttribute('aria-pressed', String(t === b))
    draw()
  }
  input.oninput = draw
  input.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter' && shown.length === 1) confirm()
    if (e.key === 'ArrowDown') grid.querySelector('button')?.focus()
  }
  grid.onclick = (e) => {
    const b = e.target.closest('[data-item]')
    if (b) highlight(shown.find((item) => item.id === b.dataset.item))
  }
  grid.ondblclick = (e) => {
    if (e.target.closest('[data-item]')) confirm()
  }
  for (const b of dlg.querySelectorAll<HTMLElement>('[data-cancel]')) b.onclick = () => dlg.close()
  dlg.onclick = (e) => {
    if (e.target !== dlg) return
    const b = dlg.getBoundingClientRect()
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dlg.close()
  }
  dlg.onclose = () => dlg.remove()
  ok.onclick = confirm
  draw()
  dlg.showModal()
}
