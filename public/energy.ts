import { $, esc, dec, elementNames } from './ui.ts'
import { energyLog } from './energy-log.ts'

const seconds = (f) => (f / 60).toFixed(2) + 's'
const amount = (v) => Number(v.toFixed(2))
const resource = (id) => (id === 'mavuika' ? '战意' : id === 'skirk' ? '蛇之狡谋' : '元素能量')
const labels = {
  normal: '普通 Q',
  spirit: '战意 Q',
  subtlety: '伤害 Q',
  flash: '强化 Q',
  symphony: '特殊 Q',
  apex: '特殊 Q',
}
const independent = (mode) => mode === 'symphony' || mode === 'apex'
const cd = (q) => Math.max(0, q.until - q.frame)
const shortfall = (q) => (q.value < q.need ? '缺 ' + Math.ceil((q.need - q.value) * 100) / 100 : '')
function reason(q) {
  const waiting = q.charges < 1 && !independent(q.mode)
  return [shortfall(q), waiting ? '冷却 ' + seconds(cd(q)) : ''].filter(Boolean).join(' · ') || '条件未满足'
}
function current(v) {
  // Don't round a nearly full meter up to its requirement.
  const rounded = dec(v.value)
  return v.value < v.need && rounded >= v.need ? '<' + v.need : rounded
}
const explain = {
  mavuika: '战意上限 200，达到 100 才能开 Q，来源包括消耗夜魂值和普攻命中。',
  skirk: '蛇之狡谋上限 100，普通爆发至少需要 50。七相一闪中可直接施放强化 Q，两种 Q 共用冷却。',
  flins: '普通 Q 需要 80 点能量。特殊状态下的小 Q 只需 30 点，不受普通 Q 冷却限制。',
  varesa: '普通 Q 需要 70 点能量。特殊状态下的小 Q 只需 30 点，不受普通 Q 冷却限制。',
}

export function liveBurst(root, sample, chars, at) {
  const { energy, trace } = sample
  if (!energy) return () => {}
  root.innerHTML = ['Q 资源', 'Q 冷却', 'Q 状态']
    .map(
      (label) => `<div class="live-row q-row"><span>${label}</span>${chars.map(() => '<span></span>').join('')}</div>`,
    )
    .join('')
  const cells = [...root.children].map((r) => [...r.children].slice(1))
  const seals = (sample.effects ?? []).filter((e) => e.key === 'anastasya-sealed')
  return (f) => {
    for (const [i, c] of chars.entries()) {
      const q = at(trace.bursts[i], f)
      const inCast = energy.players[i].pending.some(([a, b]) => f >= a && f < b)
      const small = independent(q.mode)
      const value = cells[0][i],
        timer = cells[1][i],
        status = cells[2][i]
      value.textContent = current(q) + '/' + q.max
      const info = resource(c.id) + ' ' + amount(q.value) + ' / ' + q.max + '，' + labels[q.mode] + ' 需要 ' + q.need
      value.title = info
      timer.textContent = inCast ? '待起算' : q.until > f ? seconds(q.until - f) : '0s'
      timer.title =
        '普通 Q 冷却。' +
        (small ? '当前特殊 Q 独立结算。' : '') +
        (q.until > f ? '按当前冷却将于 ' + seconds(q.until) + ' 结束。' : '')
      status.textContent = inCast
        ? '施放中'
        : q.ready
          ? q.mode === 'flash'
            ? '强化就绪'
            : small
              ? '小Q就绪'
              : '就绪'
          : q.charges < 1 && !small
            ? '冷却中'
            : shortfall(q) || '未就绪'
      status.className = !inCast && q.ready ? 'q-ready' : !inCast && q.value < q.need ? 'q-low' : ''
      status.title =
        info +
        '。' +
        (inCast
          ? '技能已按下，尚未开始冷却。'
          : q.ready
            ? '已满足资源与冷却条件。'
            : reason({ ...q, frame: f }) + '。') +
        (explain[c.id] ?? '')
      const seal = seals.find((e) => e.recipient === i && e.start <= f && f < e.end)
      if (seal) {
        const meter = at(trace.seal ?? [], f)
        status.textContent = meter ? '封存 ' + meter.progress + '/' + meter.total : '封存中'
        status.className = 'q-low'
        status.title = info + '。封存期间无法切入，将在 ' + seconds(seal.end) + ' 解封。'
      }
    }
  }
}

// Energy tracks have their own filter so per-frame receipts don't hide
// ordinary weapon and artifact windows on the default timeline.
export function energyTracks(energy, chars) {
  if (!energy) return []
  const tracks = []
  for (const [i, p] of energy.players.entries()) {
    const label = chars[i].name + ' · Q'
    const put = (start, end, detail) =>
      tracks.push({ start, end, label, key: 'q' + i, kind: 'energy', source: i, detail })
    for (const w of p.windows) put(w.start, w.end, labels[w.mode] + ' 资源与冷却就绪')
    for (const q of p.casts)
      put(q.frame, q.frame + 1, '施放' + labels[q.mode] + ' · ' + resource(chars[i].id) + ' ' + amount(q.value))
  }
  for (const e of energy.events) {
    if (e.type === 'direct' || (e.type === 'special' && e.recipients[0]?.amount > 0)) {
      for (const r of e.recipients) {
        if (!r.max) continue
        const extra = r.overflow > 1e-8 ? ' · 溢出 ' + amount(r.overflow) : ''
        tracks.push({
          kind: 'energy',
          key: e.key,
          label: e.label,
          source: e.source,
          recipient: r.index,
          start: e.frame,
          end: e.frame + 1,
          detail: (e.resource ?? '直接回能') + ' +' + amount(r.delta) + extra,
        })
      }
    }
    if (e.type !== 'particle') continue
    const elem = elementNames[e.element] ?? '无色'
    const owner =
      e.source != null ? chars[e.source].name : e.kind === 'team' ? '双雷共鸣' : e.kind === 'enemy' ? '敌人' : e.label
    const detail = e.label + ' · ' + elem + '微粒 ×' + e.count
    const track = { key: e.key, label: owner + ' · 微粒', kind: 'energy', source: e.source }
    if (e.produced != null && e.frame > e.produced)
      tracks.push({ ...track, start: e.produced, end: e.frame, detail: detail + ' · 飞行中' })
    if (e.recipients.length)
      tracks.push({
        ...track,
        start: e.frame,
        end: e.frame + 1,
        detail: detail + ' · ' + (chars[e.active]?.name ?? '前台') + '接球',
      })
  }
  return tracks.sort((a, b) => a.start - b.start)
}

function jumpBtn(frame, text = seconds(frame)) {
  if (frame == null) return '<span class="q-none">—</span>'
  return `<button type="button" class="q-jump" title="跳至第 ${frame} 帧" data-go="${frame}">${esc(text)}</button>`
}

// Report the batches that actually spawned, including particles still in
// flight. Averages here would hide RNG, internal cooldowns and delayed procs.
export function productionGroups(events) {
  const groups = new Map()
  for (const e of events) {
    if (e.type !== 'particle') continue
    const key = [e.source, e.key, e.element].join('/')
    if (!groups.has(key)) groups.set(key, { label: e.label, element: e.element, batches: [], count: 0 })
    const group = groups.get(key)
    group.batches.push(e)
    group.count += e.count
  }
  for (const g of groups.values()) g.batches.sort((a, b) => (a.produced ?? a.frame) - (b.produced ?? b.frame))
  return [...groups.values()]
}

function productionPanel(events) {
  const groups = productionGroups(events)
  return (
    '<div class="hint">按本次回放的产球来源分组。每批列出产生时间和数量，点击可核对触发时的动作。接球与溢出见「回能明细」。</div>' +
    (groups
      .map((g) => {
        const rows = g.batches.map((e) =>
          e.produced == null
            ? '时间未知 ×' + e.count
            : jumpBtn(e.produced, seconds(e.produced) + ' ×' + e.count + (e.recipients.length ? '' : '（未接到）')),
        )
        return (
          '<div class="particle-source"><b>' +
          esc(g.label) +
          '</b> · ' +
          (elementNames[g.element] ?? '无色') +
          '微粒 ' +
          dec(g.count) +
          ' 颗 · ' +
          rows.length +
          ' 批<div>' +
          rows.join(' ') +
          '</div></div>'
        )
      })
      .join('') || '<p class="hint">本轮没有产球记录。</p>')
  )
}

function logLine(q, char, total) {
  const label = labels[q.mode]
  const meter = resource(char.id) + ' ' + amount(q.value) + ' / ' + q.max
  const cost = q.mode === 'flash' ? '七相一闪中免消耗' : '需要 ' + q.need
  const actual = independent(q.mode) ? '特殊 Q 独立 · 普通 Q 冷却 ' + seconds(cd(q)) : '按下前冷却 ' + seconds(cd(q))
  let timing = ''
  if (q.cast) {
    const items = []
    if (q.drain != null) items.push(jumpBtn(q.drain, '扣除 ' + seconds(q.drain)))
    if (q.cdStart != null) {
      items.push(jumpBtn(q.cdStart, '起算 ' + seconds(q.cdStart)))
      if (q.cdEnd != null) items.push(jumpBtn(q.cdEnd, '冷却结束 ' + seconds(q.cdEnd)))
      else items.push('结束时仍在冷却')
      const duration = q.cdEnd != null ? q.cdEnd - q.cdStart : q.appliedCD
      items.push(
        (q.cdEnd != null ? '实际 ' : '初始 ') +
          seconds(duration) +
          (duration !== q.baseCD ? '（基础 ' + seconds(q.baseCD) + '）' : ''),
      )
    } else if (!independent(q.mode)) items.push('截至 ' + seconds(total) + ' 未记录冷却起算')
    timing = `<div class="q-timing">${items.join(' · ')}</div>`
  }
  return `<div class="q-entry ${char.element}">${jumpBtn(q.frame)}<b>${esc(char.name)}</b>
    <div><strong class="${q.cast ? 'q-ready' : 'q-low'}">${q.cast ? '施放 ' + label : label + ' 未就绪 · ' + reason(q)}</strong>
    <span>${meter}（${cost}）${q.cast ? ' · ' + actual : ''}</span>${timing}</div></div>`
}

export function energyPanel(root, sample, chars, jump) {
  const { trace, energy } = sample
  if (!energy) return
  const { players, events, warnings } = energy
  const decisions = players.flatMap((p) => [...p.casts, ...p.skips]).sort((a, b) => a.frame - b.frame)
  const castCount = decisions.filter((q) => q.cast).length
  const notes = chars.map((c) => (explain[c.id] ? c.name + ' · ' + explain[c.id] : '')).filter(Boolean)
  const opening = trace.bursts.map((s) => s[0].data)
  const mode = opening.every((q) => q.value === 0)
    ? '全队零资源'
    : opening.every((q) => q.value === q.max)
      ? '全队满资源'
      : '逐人设置'
  root.innerHTML = `<div class="flex q-head"><h3>能量与爆发</h3><span>${mode}开局</span>
    <span class="end ${warnings.length ? 'q-low' : 'q-ready'}">${warnings.length ? '需要核对' : castCount ? castCount + ' 次 Q 已核验' : '本轮未施放 Q'}</span></div>
    ${warnings.map((w) => '<div class="dirty error">' + esc(w) + '</div>').join('')}
    <div class="q-summary">
      <div class="q-summary-row"><span>角色</span><span>开局资源</span><span>产球</span><span>首次满</span><span>首次就绪</span><span>实放 Q</span></div>
      ${players
        .map((p, i) => {
          const q = opening[i],
            c = chars[i]
          const first = Math.min(p.windows[0]?.start ?? Infinity, p.casts[0]?.frame ?? Infinity)
          return `<div class="q-summary-row ${c.element}"><b>${esc(c.name)}</b>
          <span title="${resource(c.id)}">${amount(q.value)}/${q.max}</span><span>${dec(p.particles)}</span>
          ${jumpBtn(p.full[0])}${jumpBtn(Number.isFinite(first) ? first : null)}
          <span>${p.casts.length}</span></div>`
        })
        .join('')}
    </div>
    <div class="hint">产球含角色与其装备生成的微粒。就绪只看资源和冷却，出招还受切人和动作限制。点击时间可回到输出轴。</div>
    ${notes.map((s) => '<div class="hint">' + esc(s) + '</div>').join('')}
    <div class="q-nav flex">
      <button aria-pressed="true" id="burstTab">Q 判定</button>
      <button aria-pressed="false" id="produceTab">产球统计</button>
      <button aria-pressed="false" id="energyTab">回能明细</button>
      <select class="end" aria-label="筛选爆发角色" id="burstWho"><option value="">全部角色</option>${chars.map((c, i) => `<option value="${i}">${esc(c.name)}</option>`).join('')}</select>
    </div>
    <div id="burstPanel"><div id="burstDates"></div><div id="burstRows"></div></div>
    <div id="producePanel" hidden></div>
    <div id="energyLedger" hidden></div>`
  const who = $('burstWho')
  function list() {
    const index = who.value === '' ? null : +who.value
    const selected = index != null ? players[index] : null
    const rows = decisions.filter((q) => index == null || q.index === index)
    $('burstDates').innerHTML = selected
      ? `<div>资源已满　${selected.full.map((t) => jumpBtn(t)).join(' ') || '未满'}</div>
      <div>Q 就绪　${selected.windows.map((w) => jumpBtn(w.start, labels[w.mode] + ' ' + seconds(w.start) + ' – ' + seconds(w.end))).join(' ') || '无持续窗口'}</div>`
      : ''
    $('burstRows').innerHTML =
      rows.map((q) => logLine(q, chars[q.index], trace.frames)).join('') ||
      '<div class="hint">这套手法没有检查或施放该角色的爆发。</div>'
  }
  who.onchange = list
  list()
  const tabs = { burst: 'burstPanel', produce: 'producePanel', energy: 'energyLedger' }
  for (const id of Object.keys(tabs))
    $(id + 'Tab').onclick = () => {
      for (const [name, panel] of Object.entries(tabs)) {
        $(name + 'Tab').setAttribute('aria-pressed', String(name === id))
        $(panel).hidden = name !== id
      }
      who.hidden = id !== 'burst'
      if (id === 'produce' && !$('producePanel').childElementCount)
        $('producePanel').innerHTML = productionPanel(events)
      if (id === 'energy' && !$('energyLedger').childElementCount)
        energyLog($('energyLedger'), events, chars, trace.frames, jump)
    }
  root.onclick = (e) => {
    const button = e.target.closest('[data-go]')
    if (button) jump(+button.dataset.go)
  }
}
