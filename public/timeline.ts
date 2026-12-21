import { $, esc, fmt, dec, icon, btn, elementNames, modal, reactions } from './ui.ts'
import { hitRow } from './hits.ts'
import { formulaPreview } from './formula-view.ts'
import { bonusHtml, hitKind, hitSourceLabel, reactionRows } from './bonuses.ts'
import { abilityName } from './ability-names.ts'
import { liveBurst, energyPanel, energyTracks } from './energy.ts'
import { auraLog, auraText } from './aura-log.ts'

const seq: Record<string, string> = {
  hold: '长按战技',
  attack: '普攻',
  skill: '战技',
  burst: '爆发',
  charge: '重击',
  aim: '瞄准',
  swap: '切人',
  dash: '冲刺',
  jump: '跳跃',
  high_plunge: '高空下落',
  low_plunge: '低空下落',
  special_skill: '特殊战技',
  walk: '移动',
  wait: '等待',
}
const code: Record<string, string> = {
  hold: '长E',
  attack: 'A',
  skill: 'E',
  burst: 'Q',
  charge: '重',
  aim: '瞄',
  swap: '切',
  dash: '冲',
  jump: '跳',
  high_plunge: '下落',
  low_plunge: '下落',
  special_skill: '特E',
  walk: '移',
  wait: '等',
}
const types = { skill: '技能', set: '圣遗物', weapon: '武器', team: '队伍' }
seq.final = '终结劈'
code.final = '劈'
seq.danica_entry = '护持之志（切入自动开盾）'
code.danica_entry = '自动盾'
seq.danica_guard = '护持之志（E开盾）'
code.danica_guard = 'E开盾'
for (let slot = 1; slot <= 4; slot++) {
  seq['unseal' + slot] = '裁灭 · 第 ' + slot + ' 位'
  code['unseal' + slot] = '裁' + slot
}
const elementSlot = { pyro: 12, hydro: 13, cryo: 14, electro: 15, anemo: 16, geo: 17, dendro: 18, physical: 19 }
const resistance = ['def', 'pyro', 'hydro', 'dendro', 'electro', 'cryo', 'anemo', 'geo', 'physical']
const clock = (f) => (f / 60).toFixed(2) + 's'
const pct = (v) => (v * 100).toFixed(1) + '%'
const compact = (s) => s.replace(' (', '（').replace('元素)', '）')
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const visible = (e, start, end) => e.start < end && e.end > start

// The recorder stores a new value only when a panel changes. Never take a
// later value for an earlier frame, or interpolate between changes.
export function atFrame(series, frame) {
  let l = 0,
    r = series.length
  while (l < r) {
    const mid = (l + r) >>> 1
    if (series[mid].frame <= frame) l = mid + 1
    else r = mid
  }
  return series[l - 1]?.data
}

const actionKey = (a) => a.variant ?? a.action
export const actionTitle = (a, chars?) => {
  const k = actionKey(a)
  if (chars && /^unseal([1-4])$/.test(k)) {
    const who = chars[Number(k[6]) - 1]?.name
    if (who) return '裁灭 · ' + who
  }
  return seq[k] ?? a.action
}
const shortAction = (a) => code[actionKey(a)] ?? a.action

export function collapseActions(actions) {
  const moves = []
  for (const a of actions) {
    const tail = moves.at(-1)
    if (tail && actionKey(tail) === actionKey(a)) tail.frames.push(a.frame)
    else moves.push({ action: a.action, variant: a.variant, frames: [a.frame] })
  }
  return moves
}

export function turns(actions, total) {
  const groups = []
  for (const a of actions) {
    if (a.frame >= total) continue
    let g = groups.at(-1)
    if (!g || g.index !== a.index || a.action === 'swap') {
      if (g) g.end = a.frame
      g = { index: a.index, start: a.frame, end: total, actions: [] }
      groups.push(g)
    }
    if (a.action !== 'swap') g.actions.push(a)
  }
  return groups
}

export function turnLabel(turn, start = 0, end = Infinity) {
  const actions = turn.actions.filter((a) => a.frame >= start && a.frame < end)
  if (!actions.length) {
    const last = turn.actions.findLast((a) => a.frame < start)
    return last ? '续' + shortAction(last) : '切'
  }
  return collapseActions(actions)
    .map((m) => shortAction(m) + (m.frames.length > 1 ? '×' + m.frames.length : ''))
    .join(' ')
}

export function effectRows(effects, start, end) {
  const map = new Map()
  for (const e of effects) {
    if (!visible(e, start, end)) continue
    const key = [e.kind, e.source, e.label].join('/')
    if (!map.has(key)) map.set(key, { ...e, items: [], spans: [] })
    const row = map.get(key),
      last = row.spans.at(-1)
    row.items.push(e)
    // Merge only the visual coverage. Ownership and stack amounts still
    // come from the exact underlying interval when the pointer moves.
    const instant = e.end - e.start === 1
    if (last && !instant && !last.instant && e.start <= last.end) last.end = Math.max(e.end, last.end)
    else if (!instant || !last || last.start !== e.start) row.spans.push({ start: e.start, end: e.end, instant })
  }
  return [...map.values()].sort((a, b) => a.start - b.start)
}

function table(chars, sample) {
  const { trace } = sample
  const head = chars.map((c) => `<span class="${c.element}">${esc(compact(c.name))}</span>`).join('')
  const bonuses = reactionRows(sample)
  const fields = bonuses.some(([, k]) => k === 'stellar-conduct')
    ? [['极星辉域', 'stellar-conduct-coefficient', false, 'stellar']]
    : []
  const main = [
    ['攻击力', 5],
    ['元素精通', 8],
    ['暴击率', 9, true],
    ['暴击伤害', 10, true],
    ['普通元素增伤', 'own', true],
    ['通用增伤', 21, true],
    ...fields,
    ...bonuses,
    ['充能效率', 7, true],
    ['当前生命', 'hp'],
  ]
  const more = [
    ['生命上限', 3],
    ['防御力', 2],
    ['治疗加成', 11, true],
    ['攻速加成', 20, true],
    ...Object.entries(elementSlot).map(([e, i]) => [elementNames[e] + '伤加成', i, true]),
  ]
  const content = (rows) =>
    rows
      .map(([label, k, , group]) => {
        const title = group === 'stellar' ? '星反应增伤' : '月反应增伤'
        const category = k && group && k !== 'stellar-conduct-coefficient'
        return `<div class="live-row ${group ?? ''}"><span>${category ? '<small>' + title + '</small>' : ''}${label}</span>${chars.map(() => '<b></b>').join('')}</div>`
      })
      .join('')
  $('liveStats').innerHTML = `<div class="live-row live-head"><span>角色</span>${head}</div>${content(main)}
    <div id="liveBurst"></div>
    <details><summary>全部元素伤害、生命上限与防御</summary>${content(more)}</details>
    <div class="hint"><i>绿色</i>、<em>橙色</em>表示较开场提高、降低。星、月反应增伤单列，不含精通、独立倍率与特定招式加成。— 表示本轮未涉及或缺少记录。</div>`
  const headers = [...$('liveStats').querySelectorAll('.live-head span')].slice(1)
  const cells = [...$('liveStats').querySelectorAll('.live-row b')]
  const get = (p, k, i, group) =>
    group
      ? p.reactions?.[k]
      : k === 'own'
        ? p.stats[elementSlot[chars[i].element]]
        : typeof k === 'number'
          ? p.stats[k]
          : p[k]
  const format = (v, rate, k) => (rate ? pct(v) : k === 'energy' ? dec(v).toString() : fmt(v))
  const rows = [...main, ...more]
  const initial = trace.players.map((s) => s[0].data)
  const showBurst = liveBurst($('liveBurst'), sample, chars, atFrame)
  let prev = []
  return (f, active) => {
    showBurst(f)
    for (const [i, series] of trace.players.entries()) {
      const current = atFrame(series, f)
      headers[i].classList.toggle('on-field', i === active)
      if (current === prev[i]) continue
      prev[i] = current
      rows.forEach(([label, k, rate, group], j) => {
        const cell = cells[j * chars.length + i]
        const v = get(current, k, i, group),
          base = get(initial[i], k, i, group)
        if (!Number.isFinite(v)) {
          cell.className = ''
          cell.textContent = '—'
          cell.title = '本轮未涉及或缺少记录'
          return
        }
        if (k === 'stellar-conduct-coefficient') {
          const stacks = current.reactions.stacks
          cell.textContent = (stacks == null ? '' : stacks + '层 ') + '×' + Number(v.toFixed(2))
          cell.title = chars[i].name + ' · 星超导独立倍率，不与增伤相加'
          return
        }
        const delta = v - base
        const diff = format(Math.abs(delta), rate, k)
        const displayed = format(v, rate, k)
        const changed = Number.isFinite(base) && displayed !== format(base, rate, k)
        cell.textContent = k === 'own' ? elementNames[chars[i].element] + ' ' + displayed : displayed
        cell.className = changed ? (delta > 0 ? 'rise' : 'fall') : ''
        cell.title =
          chars[i].name +
          ' · ' +
          label +
          ' ' +
          displayed +
          (Number.isFinite(base) ? '，开场 ' + format(base, rate, k) : '') +
          (changed ? '，变化 ' + (delta > 0 ? '+' : '−') + diff : '')
      })
    }
  }
}

// The hit that applies a shred can resolve before that debuff exists.
// Compare the actual hit log with the end-of-frame sample, even when
// several hits or different targets share the exact same frame.
export function resistanceNotes(trace, f, hits = []) {
  const notes = new Set()
  for (const hit of hits) {
    if (hit.frame !== f || !Number.isFinite(hit.calc?.res)) continue
    const slot = resistance.indexOf(hit.element)
    const series = trace?.enemies?.[hit.target]
    if (slot < 1 || !series) continue
    const last = atFrame(series, f)?.[slot]
    if (!Number.isFinite(last) || Math.abs(last - hit.calc.res) < 1e-7) continue
    const target = Object.keys(trace.enemies).length > 1 ? '目标 ' + hit.target + ' · ' : ''
    notes.add(
      target +
        elementNames[hit.element] +
        '抗在命中时为 ' +
        dec(hit.calc.res * 100) +
        '%，帧末为 ' +
        dec(last * 100) +
        '%。',
    )
  }
  return [...notes].join(' ')
}

function enemies(trace, f, hits) {
  const note = resistanceNotes(trace, f, hits)
  return (
    Object.entries(trace.enemies)
      .map(([id, row]) => {
        const current = atFrame(row, f),
          baseline = row[0].data
        const changed = resistance.flatMap((e, i) => {
          const label = i === 0 ? '防御修正' : elementNames[e] + '抗'
          const value = current[i],
            base = baseline[i]
          if (Math.abs(value - base) < 1e-7) return []
          return [`<b>${label} ${dec(base * 100)}% → ${dec(value * 100)}%</b>`]
        })
        const full = resistance
          .map((e, i) => (i === 0 ? '防御修正' : elementNames[e] + '抗') + ' ' + pct(current[i]))
          .join('　')
        const bottom = trace.auras?.[id] ? auraText(atFrame(trace.auras[id], f)) : '未记录'
        return `<div title="${full}">目标 ${id}　<b>元素底 ${esc(bottom)}</b>　${changed.join('　') || '抗性与防御无变化'}</div>`
      })
      .join('') + (note ? '<div class="timing-diff">' + esc(note) + '</div>' : '')
  )
}

function effectText(e, chars) {
  const by = e.source == null ? '' : chars[e.source]?.name
  const dst = e.recipient != null && e.recipient !== e.source ? chars[e.recipient]?.name : ''
  return [by, dst, e.target != null ? '目标 ' + e.target : ''].filter(Boolean).join(' → ')
}
function activeList(effects, chars, focus) {
  const grouped = new Map()
  const priority = (e) => Number(focus?.includes(e) ?? false)
  for (const e of effects.toSorted((a, b) => priority(b) - priority(a) || b.start - a.start)) {
    const k = [e.key, e.label, e.detail, e.source, e.start, e.end].join('/')
    if (!grouped.has(k)) grouped.set(k, [])
    grouped.get(k).push(e)
  }
  if (!grouped.size) return '<div class="hint">此帧没有记录到额外效果。</div>'
  return [...grouped.values()]
    .map((list) => {
      const e = list[0]
      const names = new Set(list.map((item) => effectText(item, chars)).filter(Boolean))
      const who =
        e.target == null && list.length >= 4 && new Set(list.map((x) => x.recipient)).size === 4
          ? (e.source != null ? chars[e.source].name + ' → ' : '') + '全队'
          : [...names].join('、')
      const time = e.end - e.start === 1 ? '瞬时' : clock(e.start) + ' – ' + clock(e.end)
      return `<div class="now-effect fx-${e.kind}"><i>${types[e.kind] ?? (e.kind === 'energy' ? '能量' : '附着')}</i><div><strong>${esc(e.label)}</strong> ${esc(e.detail)}
      <div class="hint">${esc(who)}　${time}</div></div></div>`
    })
    .join('')
}

// Build intervals only from the measured end-of-frame aura on each target.
// Same-frame changes are kept separately on the exact hits below.
export function auraTracks(sample, chars, total) {
  const tracks = []
  for (const [id, series] of Object.entries<any>(sample.trace.auras ?? {})) {
    const open = new Map()
    for (const { frame, data } of series) {
      const active = new Set((data ?? []).map((x) => x.split(':')[0]))
      for (const [key, span] of open)
        if (!active.has(key)) {
          span.end = frame
          open.delete(key)
        }
      for (const key of active)
        if (!open.has(key)) {
          const name = auraText([key + ': 25']).split(' ')[0]
          const span = {
            kind: 'aura',
            key,
            source: null,
            target: +id,
            label: '目标 ' + id + ' · ' + name + '底',
            start: frame,
            end: total,
            detail: '帧末附着',
          }
          open.set(key, span)
          tracks.push(span)
        }
    }
  }
  for (const h of sample.hits) {
    for (const key of h.aura?.triggers ?? []) {
      const multiplier = h.calc?.react_mult && key === h.reaction ? ' ×' + h.calc.react_mult : ''
      tracks.push({
        kind: 'aura',
        key,
        source: h.index,
        target: h.target,
        label: chars[h.index].name + ' · ' + (reactions[key] ?? key),
        start: h.frame,
        end: h.frame + 1,
        detail: auraText(h.aura.before) + ' → ' + auraText(h.aura.after) + multiplier,
      })
    }
  }
  return tracks.sort((a, b) => a.start - b.start)
}

// Observed damage in the displayed replay, not the marginal gain of an
// effect. In particular, one detonation can hit several enemies.
export function mechanicBreakdown(sample, chars, seconds) {
  const rows = []
  // Several party shields can coexist. Count the union of real windows
  // in this replay, never the sum of durations or a defensive stance.
  const shields = sample.effects.filter((e) => e.shield && e.start < seconds * 60).sort((a, b) => a.start - b.start)
  if (shields.length) {
    let covered = 0,
      until = 0
    for (const s of shields) {
      const end = Math.min(seconds * 60, s.end)
      covered += Math.max(0, end - Math.max(s.start, until))
      until = Math.max(until, end)
    }
    const frame = shields[0].start
    rows.push({ frame, label: '首次上盾 ' + clock(frame) + ' · 全场覆盖 ' + pct(covered / (seconds * 60)) })
  }
  const seals = new Set(sample.effects.filter((e) => e.key === 'anastasya-sealed').map((e) => e.start))
  if (seals.size) rows.push({ frame: [...seals][0], label: '封存 ' + seals.size + ' 次' })
  for (const [id, prefix, title] of [
    ['anastasya', 'Doom ', '裁灭'],
    ['anastasya', 'Triumph', '凯旋'],
    ['danica', 'Storm Anchor Normal', '强化普攻'],
    ['danica', 'Will to Purge', '荡除之志'],
    [null, 'Stellar Swirl Detonation', '风旋引爆'],
  ]) {
    const hits = sample.hits.filter(
      (h) => (!id || chars[h.index]?.id === id) && h.ability.startsWith(prefix) && h.frame < seconds * 60,
    )
    if (!hits.length) continue
    const count = id ? 0 : sample.effects.filter((e) => e.detonation).length
    const dps = hits.reduce((sum, h) => sum + h.damage, 0) / seconds
    const label = title + (count ? ' ' + count + ' 次' : '') + ' · ' + hits.length + ' 命中 · ' + fmt(dps) + ' DPS'
    rows.push({ frame: hits[0].frame, label })
  }
  return rows
}

const decisions = {
  favonius: '西风可触发，补 A',
  finish: '接近满能，补 A',
  swap: '提前切人接球',
  pickup: '开 Q 前等球',
  cd: '能量已满，等 Q 冷却',
}

// Show only the branch taken in this replay. The decision predates the
// end-of-frame panel and incoming energy has not yet been collected.
export function recoveryTimeline(events, chars, total) {
  const rows = (events ?? [])
    .filter(
      (e) =>
        Number.isInteger(e.frame) &&
        e.frame >= 0 &&
        e.frame < total &&
        chars[e.index] &&
        Object.hasOwn(decisions, e.kind),
    )
    .sort((a, b) => a.frame - b.frame)
  if (!rows.length) return ''
  const amount = (n) => Number(n.toFixed(2))
  return `<details id="recoveryLog">
    <summary>本场动态调整 · ${rows.length} 次</summary>
    <div class="hint">点击记录锁定决策帧。能量为该角色出招前的数值，在途按前台接球预估，尚未到账。${rows.some((r) => r.kind === 'favonius') ? '队友缺能也可能触发西风补 A。' : ''}</div>
    <div class="recovery-list">${rows
      .map(({ frame, kind, index, energy, max, incoming }) => {
        const now = energy < max && amount(energy) >= max ? '&lt;' + max : amount(energy)
        return `<button type="button" data-at="${frame}">
        <span class="recovery-time">${clock(frame)} <small>${frame} 帧</small></span>
        <span class="recovery-action"><b class="${chars[index].element}">${esc(compact(chars[index].name))}</b>${decisions[kind]}</span>
        <span class="recovery-energy">${max > 0 ? `<span>能量 ${now} / ${max}</span><span>在途 ${amount(incoming)}</span>` : '不使用元素能量'}</span>
      </button>`
      })
      .join('')}</div>
  </details>`
}

export function renderTimeline(el, sample, chars, seconds) {
  const { trace, actions } = sample
  const total = seconds * 60
  const groups = turns(actions, total)
  const effects = [...sample.effects].sort((a, b) => a.start - b.start)
  const hitFrames = []
  for (const hit of sample.hits) {
    if (!(hit.damage > 0)) continue
    if (hitFrames.at(-1)?.frame !== hit.frame) hitFrames.push({ frame: hit.frame, data: [] })
    hitFrames.at(-1).data.push(hit)
  }
  const names = chars.map((c) => c.name)
  const available = !trace.warning && trace.frames === total
  const summary = available ? mechanicBreakdown(sample, chars, seconds) : []
  const ledgers = { energy: energyTracks(sample.energy, chars), aura: auraTracks(sample, chars, total) }
  const activeTracks = () => ledgers[filter] ?? effects
  const showAura = available && chars.some((c) => c.id === 'mavuika')
  const limit = total - 1
  let f = 0,
    start = 0,
    span = 1200,
    locked = false,
    filter = showAura ? 'aura' : 'all'
  const pageEnd = () => Math.min(start + span, total)
  const inspector = `<aside class="frame-panel">
    <div class="frame-title flex"><strong>实时面板</strong><b id="liveTime"></b>
      ${btn('lockFrame', icon('pin', 14) + '锁定', 'border end')}</div>
    <div class="frame-line flex">${btn('backFrame', icon('prev', 14), 'border icon')}
      <input aria-label="选中帧" id="frameRange" type="range" min="0" step="1" max="${limit}" value="0">
      ${btn('forwardFrame', icon('next', 14), 'border icon')}</div>
    <div class="frame-action flex"><span id="nowAction"></span>${btn('frameHits', '', 'end subtle')}</div>
    ${available ? '<div id="liveStats"></div><div id="resNow"></div>' : `<div class="dirty">${esc(trace.warning ?? '本次回放缺少完整面板。')}</div>`}
    <div class="effects-title"><b>当前效果</b><span id="effectCount"></span></div><div id="nowEffects"></div>
    </aside>`
  el.innerHTML = `${recoveryTimeline(sample.recovery, chars, total)}
    <div class="time-layout">
    <div class="time-main">
      <div class="tl-tools flex">
        <select id="windowSize" aria-label="时间轴缩放"><option value="1200">20 秒</option><option value="600">10 秒</option><option value="300">5 秒</option></select>
        <span class="hint">悬停查看，点击锁定</span>
        <div class="end flex pages">${btn('prev', icon('prev'), 'border icon')}<b id="window"></b>${btn('next', icon('next'), 'border icon')}</div>
      </div>
      ${
        summary.length
          ? `<div id="specialHits" class="hint">本轮样本 · 点击定位首次触发
        ${summary.map((r) => `<button type="button" data-at="${r.frame}">${esc(r.label)}</button>`).join('')}</div>`
          : ''
      }
      <div id="lanes" aria-label="角色动作与增益时间轴"></div>
      <div class="time-key hint" id="trackHelp"></div>
      ${available ? '<div class="trace-links flex"><button id="goEnergy">能量与爆发 ↓</button><button id="goAura">元素底与反应 ↓</button></div>' : ''}
    </div>${inspector}</div>
    <div class="timeline-note hint">面板取单轮样本每帧结束时的数值，每秒 60 帧。图中仅列出可识别的效果。点击「查看公式」核对命中时的快照、增益和实际伤害。</div>
    ${available ? '<div class="audit-panel" id="energyPanel"></div><div class="audit-panel" id="auraPanel"><h3>元素底与反应</h3><div id="auraLog"></div></div>' : ''}
    <h3>动作明细</h3><div id="order"></div>`
  const lanes = $('lanes')
  lanes.tabIndex = 0
  const renderStats = available ? table(chars, sample) : null
  $('prev').ariaLabel = '前一段时间'
  $('next').ariaLabel = '后一段时间'
  $('backFrame').ariaLabel = '上一帧'
  $('forwardFrame').ariaLabel = '下一帧'
  const range = $('frameRange')
  let action,
    activeIndex,
    activeEffects = [],
    focusedRow,
    latestHits
  let selectedHit = 0,
    pageHits = [],
    currentMark
  function markSegment(i?: number) {
    currentMark?.classList.remove('current')
    currentMark?.querySelector('[aria-pressed]')?.removeAttribute('aria-pressed')
    currentMark = latestHits && lanes.querySelector('.hit-mark[data-jump="' + latestHits[0].frame + '"]')
    currentMark?.classList.add('current')
    currentMark?.children[i]?.setAttribute('aria-pressed', 'true')
  }
  function previewHit(i) {
    const h = latestHits?.[i]
    if (!h) return
    selectedHit = i
    const ability = reactions[h.ability] || abilityName(chars[h.index].id, h.ability, h.tag)
    const result = [
      h.shared ? '多人共算' : names[h.index],
      ability,
      '目标 ' + h.target,
      h.crit ? '暴击' : '',
      fmt(h.damage) + ' 伤害',
    ]
      .filter(Boolean)
      .join(' · ')
    $('hitResult').innerHTML =
      '<div class="hit-result">' + esc(result) + '</div>' + formulaPreview(h, names, true) + bonusHtml(h, names)
    $('hitResult').scrollTop = 0
    markSegment(i)
    for (const b of $('hitFocus').querySelectorAll('[data-which]'))
      b.setAttribute('aria-pressed', String(+b.dataset.which === i))
  }
  function previewFrame() {
    if (!hitFrames.length) return
    const box = $('hitFocus')
    if (!latestHits) {
      markSegment()
      const first = hitFrames[0].frame
      box.innerHTML = `<div class="hit-empty">悬停命中刻线查看各段增益，点击锁定。<button type="button" data-jump="${first}">首击 ${clock(first)} ›</button></div>`
      return
    }
    const frame = latestHits[0].frame
    box.innerHTML = `<div class="hit-pick">
      <button type="button" data-detail title="查看代入公式与复算差值">${clock(frame)} · ${frame} 帧 ›</button>
      <div>${latestHits
        .map(
          (h, i) => `<button type="button" class="${hitKind(h)}" data-which="${i}"
        aria-label="${esc(names[h.index] + ' · ' + hitSourceLabel(h, chars[h.index]) + ' · 目标 ' + h.target + ' · ' + fmt(h.damage))}">
        ${latestHits.length > 1 ? (i + 1) + ' · ' : ''}${esc(hitSourceLabel(h, chars[h.index]))} ${fmt(h.damage)}</button>`,
        )
        .join('')}</div>
      </div><div id="hitResult"></div>`
    previewHit(selectedHit)
  }
  $('frameHits').onclick = () => {
    if (!latestHits) return
    const frame = latestHits[0].frame
    setLock(true)
    inspect(frame)
    const note = resistanceNotes(trace, frame, latestHits)
    modal(
      clock(frame) + ' · 第 ' + frame + ' 帧命中',
      (note ? '<p class="timing-diff">' + esc(note) + '</p>' : '') + '<div class="hit-view" id="hitsAtFrame"></div>',
      '',
      'formula-dialog',
    )
    const entries = latestHits.map((hit) => hitRow(hit, names, chars[hit.index].id))
    $('hitsAtFrame').append(...entries)
    entries[selectedHit].open = true
    entries[selectedHit].scrollIntoView({ block: 'nearest' })
  }
  function setLock(value) {
    locked = value
    $('lockFrame').setAttribute('aria-pressed', String(value))
    $('lockFrame').innerHTML = icon('pin', 14) + (value ? '解锁' : '锁定')
  }
  function inspect(frame: number, force = false, focus?: any) {
    const next = clamp(Math.round(frame), 0, limit)
    if (!force && next === f && focus === focusedRow) return
    f = next
    if (f < start || f >= pageEnd()) {
      start = Math.floor(f / span) * span
      renderPage(focus)
      return
    }
    range.value = f
    range.setAttribute('aria-valuetext', clock(f) + '，第 ' + f + ' 帧')
    $('backFrame').disabled = f === 0
    $('forwardFrame').disabled = f === limit
    const x = (100 * (f - start)) / (pageEnd() - start) + '%'
    lanes.style.setProperty('--needle', x)
    $('liveTime').textContent = clock(f) + ' · ' + f + ' 帧'
    const hits = atFrame(hitFrames, f)
    if (hitFrames.length) {
      $('previousHit').disabled = hitFrames[0].frame >= f
      $('nextHit').disabled = hitFrames.at(-1).frame <= f
    }
    if (hits !== latestHits) selectedHit = 0
    if (force || hits !== latestHits) {
      latestHits = hits
      previewFrame()
    }
    $('frameHits').hidden = !latestHits
    if (latestHits) {
      const when = latestHits[0].frame
      $('frameHits').textContent =
        (when === f ? '本帧' : '上次 ' + clock(when)) + ' · ' + latestHits.length + ' 次命中 ›'
    }
    const current = actions.findLast((a) => a.frame <= f)
    const index = available ? atFrame(trace.active, f) : current?.index
    if (force || action !== current || index !== activeIndex) {
      activeIndex = index
      action = current
      const label = current ? clock(current.frame) + '　' + actionTitle(current, chars) : '开场'
      $('nowAction').textContent = (chars[index]?.name ?? '') + '　' + label
    }
    if (available) {
      renderStats(f, index)
      const content = enemies(trace, f, latestHits)
      if ($('resNow').innerHTML !== content) $('resNow').innerHTML = content
    }
    const on = activeTracks().filter((e) => e.start <= f && f < e.end)
    if (
      force ||
      focus !== focusedRow ||
      on.length !== activeEffects.length ||
      on.some((e, i) => activeEffects[i] !== e)
    ) {
      focusedRow = focus
      activeEffects = on
      $('nowEffects').innerHTML = activeList(on, chars, focus)
      $('nowEffects').scrollTop = 0
      $('effectCount').textContent = on.length ? ' · ' + $('nowEffects').children.length : ''
      for (const row of lanes.querySelectorAll('.fx-row')) {
        row.classList.toggle(
          'lit',
          on.some((e) => row._items.includes(e)),
        )
      }
    }
    for (const node of lanes.querySelectorAll('.tl-action')) {
      node.classList.toggle('lit', +node.dataset.from <= f && f < +node.dataset.to)
    }
  }
  function renderPage(focus?: any) {
    const end = pageEnd(),
      length = end - start
    const left = (n) => clamp(((n - start) * 100) / length, 0, 100)
    const style = (g) => 'left:' + left(g.start) + '%;width:' + (left(g.end) - left(g.start)) + '%'
    $('prev').disabled = start === 0
    $('next').disabled = end === total
    $('window').textContent = start / 60 + ' – ' + end / 60 + ' s'
    const page = groups.filter((g) => visible(g, start, end))
    const liveRows = effectRows(effects, start, end)
    const rows = ledgers[filter]
      ? effectRows(activeTracks(), start, end)
      : liveRows.filter((r) => filter === 'all' || r.kind === filter)
    const choices = Object.entries({ all: '全部', ...types }).filter(
      ([k]) => k === 'all' || k === filter || liveRows.some((r) => r.kind === k),
    )
    if (available) choices.push(['energy', '能量'], ['aura', '元素底'])
    $('trackHelp').textContent =
      filter === 'energy'
        ? 'Q 色条表示资源与冷却就绪，微粒色条表示飞行时间。菱形标记施放、接球或直接回能。'
        : filter === 'aura'
          ? '色条表示每个目标帧末的元素底，菱形标出触发反应的人和时刻。点击菱形查看该帧。'
          : '短刻线标记出招，色条表示持续时间，菱形表示单次触发。点击效果名称跳到生效帧。'
    const axis = [0, 1, 2, 3, 4]
      .map((i) => `<span>${Number(((start + (length * i) / 4) / 60).toFixed(2))}s</span>`)
      .join('')
    const line = '<span class="tl-line"></span>'
    pageHits = hitFrames.filter((h) => h.frame >= start && h.frame < end)
    const hitLane = hitFrames.length
      ? `<div class="tl-row tl-damage"><div class="hit-nav"><b>逐击增益</b>
        <button type="button" id="previousHit" aria-label="上一命中帧" title="上一命中帧">${icon('prev', 15)}</button>
        <button type="button" id="nextHit" aria-label="下一命中帧" title="下一命中帧">${icon('next', 15)}</button>
      </div><div class="tl-track">
      ${pageHits
        .map(
          ({ frame, data }) => `<div class="hit-mark" style="left:${left(frame)}%" data-jump="${frame}">
        ${data
          .map(
            (h, i) => `<button type="button" class="${hitKind(h)}" data-segment="${i}" data-jump="${frame}"
          aria-label="${esc(clock(frame) + ' ' + names[h.index] + ' ' + hitSourceLabel(h, chars[h.index]) + ' ' + fmt(h.damage))}"></button>`,
          )
          .join('')}</div>`,
        )
        .join('')}
      ${line}</div></div><div id="hitFocus"></div>`
      : ''
    lanes.innerHTML =
      `<div class="tl-row tl-ruler"><b>角色动作</b><div class="tl-scale" id="timeScale">${axis}${line}</div></div>` +
      chars
        .map(
          (c, i) => `<div class="tl-row ${c.element}">
        <strong>${esc(compact(c.name))}</strong>
        <div class="tl-track">${page
          .filter((g) => g.index === i)
          .map((g) => {
            const name = turnLabel(g, start, end)
            const ticks = g.actions
              .filter((a) => a.frame >= start && a.frame < end)
              .map(
                (a) =>
                  '<i style="left:' +
                  (100 * (a.frame - Math.max(start, g.start))) / (Math.min(end, g.end) - Math.max(start, g.start)) +
                  '%"></i>',
              )
              .join('')
            const title = clock(g.start) + ' – ' + clock(g.end) + ' · ' + c.name + ' ' + name
            return `<button class="tl-action" type="button" style="${style(g)}" title="${esc(title)}" aria-label="${esc(title)}"
            data-from="${g.start}" data-to="${g.end}" data-jump="${Math.min(end - 1, Math.max(g.actions[0]?.frame ?? g.start, start))}">${ticks}<span>${esc(name)}</span></button>`
          })
          .join('')}${line}</div></div>`,
        )
        .join('') +
      hitLane +
      `<div class="fx-tabs flex">${choices.map(([k, name]) => `<button data-filter="${k}" aria-pressed="${filter === k}">${name}</button>`).join('')}</div>` +
      `<div class="fx-scroll">${
        rows
          .map((row) => {
            const owner =
              row.source == null || row.label.startsWith(chars[row.source].name + ' · ')
                ? ''
                : chars[row.source].name + ' · '
            const title = owner + row.label
            const repeated = rows.some((r) => r !== row && r.label === row.label)
            const label = (repeated ? owner : '') + row.label.replace(/ · ([24])件套/, ' $1件')
            const tone =
              row.kind === 'aura' && elementSlot[row.key]
                ? row.key
                : row.source != null
                  ? chars[row.source].element
                  : ''
            return `<div class="tl-row fx-row fx-${row.kind} ${tone}">
          <button class="fx-name" data-jump="${row.start}" title="${esc(title)}"><i></i><span>${esc(label)}</span></button>
          <div class="tl-track">${row.spans
            .map((g) => {
              const tip = title + ' · ' + clock(g.start) + (g.instant ? '' : ' – ' + clock(g.end))
              return `<button type="button" class="fx-span${g.instant ? ' instant' : ''}" data-jump="${Math.max(start, g.start)}"
              aria-label="${esc(tip)}" title="${esc(tip)}" style="${style(g)}"></button>`
            })
            .join('')}${line}</div></div>`
          })
          .join('') || '<div class="hint">这段时间没有相应的效果记录。</div>'
      }</div>`
    lanes.querySelectorAll('.fx-row').forEach((node, i) => {
      node._items = rows[i].items
    })
    $('order').innerHTML = page
      .map((g) => {
        const c = chars[g.index]
        const moves = collapseActions(g.actions.filter((a) => a.frame >= start && a.frame < end))
        return `<div class="turn ${c.element}"><time>${g.start < start ? '延续' : clock(g.start)}</time><strong>${esc(c.name)}</strong><div class="moves">
      ${moves.map((a) => `<button class="move ${esc(a.action)}" data-frames="${a.frames.join(',')}" title="${a.frames.map(clock).join('、')}">${esc(actionTitle(a, chars))}${a.frames.length > 1 ? ' ×' + a.frames.length : ''}</button>`).join('<span>›</span>') || '等待下一动作'}</div><div class="hint moveTime"></div></div>`
      })
      .join('')
    inspect(f, true, focus)
    fitLabels(lanes)
  }
  function position(e) {
    const mark = e.target.closest('.hit-mark')
    if (mark) return +mark.dataset.jump
    const bounds = $('timeScale').getBoundingClientRect()
    const x = e.clientX - bounds.left
    if (x < 0 || x > bounds.width) return
    const instant = e.target.closest('.instant')
    if (instant) return +instant.dataset.jump
    const frame = start + ((pageEnd() - start) * x) / bounds.width
    if (pageHits.length && e.target.closest('.tl-damage'))
      return pageHits.reduce((a, b) => (Math.abs(b.frame - frame) < Math.abs(a.frame - frame) ? b : a)).frame
    return Math.min(pageEnd() - 1, Math.floor(frame))
  }
  function point(e, pos) {
    if (pos == null) return
    inspect(pos, false, e.target.closest('.fx-row')?._items)
    const segment = e.target.closest('[data-segment]')
    if (segment && +segment.dataset.segment !== selectedHit) previewHit(+segment.dataset.segment)
  }
  function selectSegment(e) {
    const pick = e.target.closest('[data-which]')
    if (!pick) return false
    if (+pick.dataset.which !== selectedHit) previewHit(+pick.dataset.which)
    return true
  }
  lanes.onpointermove = (e) => {
    if (e.pointerType === 'touch' || selectSegment(e) || locked || e.target.closest('.fx-tabs,#hitFocus')) return
    point(e, position(e))
  }
  lanes.onfocusin = (e) => {
    if (!e.target.matches(':focus-visible') || selectSegment(e)) return
    if (e.target.matches('[data-segment]')) point(e, +e.target.dataset.jump)
  }
  lanes.onkeydown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    setLock(true)
    inspect(f + (e.key === 'ArrowLeft' ? -1 : 1))
  }
  lanes.onclick = (e) => {
    const step = e.target.closest('.hit-nav button')
    if (step) {
      const hit =
        step.id === 'previousHit' ? hitFrames.findLast((h) => h.frame < f) : hitFrames.find((h) => h.frame > f)
      if (hit) {
        setLock(true)
        inspect(hit.frame)
      }
      return
    }
    const filterBtn = e.target.closest('[data-filter]')
    if (filterBtn) {
      filter = filterBtn.dataset.filter
      renderPage()
      return
    }
    if (e.target.closest('[data-detail]')) {
      $('frameHits').click()
      return
    }
    if (selectSegment(e)) {
      setLock(true)
      inspect(latestHits[0].frame)
      return
    }
    const jump = e.target.closest('[data-jump]')
    if (!jump && e.target.closest('#hitFocus')) return
    const snap = jump && (!e.detail || jump.matches('.fx-name,.instant,[data-segment],#hitFocus button'))
    const pos = snap ? +jump.dataset.jump : position(e)
    if (pos == null) return
    setLock(true)
    point(e, pos)
  }
  $('order').onclick = (e) => {
    const m = e.target.closest('.move')
    if (!m) return
    const frames = m.dataset.frames.split(',').map(Number)
    const idx = (+m.dataset.current || 0) % frames.length
    m.dataset.current = idx + 1
    m.closest('.turn').querySelector('.moveTime').textContent =
      m.textContent + '　' + frames.map((v, i) => (i === idx ? '[' + clock(v) + ']' : clock(v))).join('、')
    setLock(true)
    inspect(frames[idx])
    $('lanes').scrollIntoView({ block: 'nearest' })
  }
  $('prev').onclick = () => inspect(Math.max(0, start - span))
  $('next').onclick = () => inspect(pageEnd())
  $('windowSize').onchange = (e) => {
    span = +e.target.value
    start = Math.floor(f / span) * span
    renderPage()
  }
  $('lockFrame').onclick = () => setLock(!locked)
  $('backFrame').onclick = () => {
    setLock(true)
    inspect(f - 1)
  }
  $('forwardFrame').onclick = () => {
    setLock(true)
    inspect(f + 1)
  }
  range.oninput = () => {
    setLock(true)
    inspect(+range.value)
  }
  const jump = (which) => (frame) => {
    filter = which
    setLock(true)
    f = clamp(frame, 0, limit)
    start = Math.floor(f / span) * span
    renderPage()
    lanes.scrollIntoView({ block: 'start' })
  }
  for (const [id, which] of [
    ['specialHits', 'all'],
    ['recoveryLog', available ? 'energy' : 'all'],
  ]) {
    const list = $(id)
    if (list)
      list.onclick = (e) => {
        const btn = e.target.closest('[data-at]')
        if (btn) jump(which)(+btn.dataset.at)
      }
  }
  if (available) {
    energyPanel($('energyPanel'), sample, chars, jump('energy'))
    auraLog($('auraLog'), sample.hits, chars, total, jump('aura'), actions)
    $('goEnergy').onclick = () => $('energyPanel').scrollIntoView({ block: 'start' })
    $('goAura').onclick = () => $('auraPanel').scrollIntoView({ block: 'start' })
  }
  setLock(false)
  renderPage()
  const observer = new ResizeObserver(() => {
    if (!lanes.isConnected) {
      observer.disconnect()
      return
    }
    fitLabels(lanes)
  })
  observer.observe(lanes)
}

// Separate close timestamps vertically without moving or merging any hit.
// Positions in xs are sorted, in CSS pixels relative to this page's ruler.
export function hitLevels(xs, spacing) {
  const ends = []
  const levels = xs.map((x) => {
    const free = ends.findIndex((end) => x >= end)
    const level = free < 0 ? ends.length : free
    ends[level] = x + spacing
    return level
  })
  return { depth: ends.length, levels }
}

// Keep the real bar width. Labels may extend outside a very short action,
// but stay inside the time ruler and never disappear at a page boundary.
function fitLabels(lanes) {
  const hits = lanes.querySelector('.tl-damage .tl-track')
  if (hits && hits.clientWidth && hits._fitWidth !== hits.clientWidth) {
    const marks = [...hits.children].filter((m) => m.classList.contains('hit-mark'))
    hits._fitWidth = hits.clientWidth
    const xs = marks.map((m) => (parseFloat(m.style.left) * hits.clientWidth) / 100)
    const { depth, levels } = hitLevels(xs, (marks[0]?.offsetWidth ?? 5) + 1)
    hits.style.height = clamp(depth * 15, 27, 120) + 'px'
    for (const [i, mark] of marks.entries()) {
      mark.style.top = (100 * levels[i]) / depth + '%'
      mark.style.height = 100 / depth + '%'
    }
  }
  // Keep the two sets of tracks aligned with and without a native scrollbar.
  const fx = lanes.querySelector('.fx-scroll')
  const gutter = fx.offsetWidth - fx.clientWidth
  fx.style.marginRight = -(gutter + parseFloat(getComputedStyle(fx).paddingRight)) + 'px'
  for (const row of lanes.querySelectorAll('.tl-track')) {
    const labels = row.querySelectorAll('.tl-action span')
    if (!labels.length) continue
    const width = row.clientWidth
    let right = 0
    for (const label of labels) {
      const bar = label.parentElement
      const name = label.textContent
      const x = bar.offsetLeft,
        space = bar.offsetWidth
      const maxWidth = Math.min(width, Math.max(space, Math.min(85, width - right)))
      label.style.maxWidth = maxWidth + 'px'
      const w = label.offsetWidth
      const pos = clamp(x + (space - w) / 2, Math.min(right, width - w), width - w)
      label.style.left = pos - x + 'px'
      label.classList.toggle('outside', w > space)
      label.title = name
      right = pos + w + 3
    }
  }
}
