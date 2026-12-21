const icons = {
  swap: 'M3 7h17m-5-5 5 5-5 5M21 17H4m5 5-5-5 5-5',
  edit: 'm15 5 4 4M4 20l5-1L21 7l-4-4L5 15Z',
  gear: 'M3 6h6m4 0h8M3 18h12m4 0h2M3 12h2m4 0h12M13 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M9 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M19 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  save: 'M5 3h11l4 4v14H4V3Zm3 0v6h8V3M8 21v-7h8v7',
  folder: 'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10h18',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 17h.01',
  time: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  target: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0m-5 0a4 4 0 1 1-8 0 4 4 0 1 1 8 0M12 1v4m0 14v4M1 12h4m14 0h4',
  play: 'M6 3.8 21 12 6 20.2Z',
  close: 'm6 6 12 12M6 18 18 6',
  wand: 'm3 21 13-13-3-3L0 18ZM14 16h7m-3.5-3.5v7M4 3v5M1.5 5.5h5M19 2v5m-2.5-2.5h5M9 9l3 3',
  download: 'M4 16v5h16v-5M12 3v12m-5-5 5 5 5-5',
  loop: 'M3 11a9 9 0 0 1 15-5l2 2m0-5v5h-5M21 13a9 9 0 0 1-15 5l-2-2m0 5v-5h5',
  next: 'm9 5 7 7-7 7',
  prev: 'm15 5-7 7 7 7',
  pin: 'M8 3h8l-1 7 4 4v1H5v-1l4-4ZM12 15v7',
  check: 'm4 12 5 5L20 6',
  delete: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  stats: 'M3 4v16h18M6 15l5-6 4 3 6-8',
}
export function icon(key, w = 16) {
  return (
    '<svg width="' +
    w +
    '" height="' +
    w +
    '" aria-hidden="true" viewBox="0 0 24 24" fill="' +
    (key === 'play' ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    icons[key] +
    '"/></svg>'
  )
}
export const $ = (id: string): any => document.getElementById(id)
export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export const fmt = (v) => Math.round(v).toLocaleString('en-US')
export const dec = (v) => Number((v ?? 0).toFixed(1))
export const elementNames = {
  electro: '雷',
  hydro: '水',
  pyro: '火',
  cryo: '冰',
  dendro: '草',
  anemo: '风',
  geo: '岩',
  physical: '物理',
}
export const attr = {
  atk: '攻击力',
  hp: '生命值',
  def: '防御力',
  'atk%': '攻击力 %',
  'hp%': '生命值 %',
  'def%': '防御力 %',
  cr: '暴击率 %',
  cd: '暴击伤害 %',
  er: '元素充能 %',
  em: '元素精通',
  heal: '治疗加成 %',
  'phys%': '物伤 %',
}
for (const [k, v] of Object.entries(elementNames)) attr[k + '%'] = v + '伤 %'
export const reactions = {
  electrocharged: '感电',
  overload: '超载',
  vaporize: '蒸发',
  melt: '融化',
  spread: '蔓激化',
  quicken: '原激化',
  aggravate: '超激化',
  superconduct: '超导',
  burning: '燃烧',
  freeze: '冻结',
  shatter: '碎冰',
  'freeze-extend': '延长冻结',
  bountifulcore: '丰穰之核',
  bloom: '绽放',
  burgeon: '烈绽放',
  hyperbloom: '超绽放',
  lunarcharged: '月感电',
  lunarbloom: '月绽放',
  lunarcrystallize: '月结晶',
  'stellar-swirl': '星扩散',
  'stellar-conduct': '星超导',
}
for (const k of ['electro', 'cryo', 'hydro', 'pyro']) {
  reactions['swirl-' + k] = elementNames[k] + '扩散'
  reactions['crystallize-' + k] = elementNames[k] + '结晶'
}
export const options = (map: any, val?: any) =>
  Object.entries(map)
    .map(
      ([k, v]) =>
        '<option value="' + esc(k) + '" ' + (String(val) === k ? 'selected' : '') + '>' + esc(v) + '</option>',
    )
    .join('')
export const portrait = (c, lazy = false) =>
  '<img class="face" alt="" ' +
  (lazy ? 'loading="lazy" ' : '') +
  'src="' +
  esc(c.image || '/icons/characters/' + c.icon + '.png') +
  '">'
export const avatar = (c) =>
  '<span class="avatar ' + c.element + '"><span>' + c.name[0] + '</span>' + portrait(c) + '</span>'
export const btn = (id, label, kind = '') =>
  '<button type="button" id="' + id + '" class="' + kind + '">' + label + '</button>'
export function modal(title, content, footer = '', kind = '') {
  const el = $('dialog')
  el.className = kind
  el.innerHTML =
    '<div class="modalhead flex"><h2 id="dialog-title">' +
    esc(title) +
    '</h2>' +
    btn('close', icon('close', 19), 'end icon') +
    '</div><div class="modalbody">' +
    content +
    '</div>' +
    (footer ? '<div class="modalfoot flex">' + footer + '</div>' : '')
  $('close').ariaLabel = '关闭'
  $('close').onclick = () => el.close()
  el.onclick = (e) => {
    if (e.target === el) {
      const b = el.getBoundingClientRect()
      if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) el.close()
    }
  }
  if (!el.open) el.showModal()
}
