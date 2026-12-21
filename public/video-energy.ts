import { avatar, elementNames, esc, fmt, icon } from './ui.ts'
import { abilityName } from './ability-names.ts'

const archon = 'anastasya'
const fixed = (x) => (Number.isFinite(x) ? x.toFixed(2) : '—')
const precise = (x) => (Number.isFinite(x) ? Number(x.toFixed(6)) : '—')
const seconds = (x) => fixed(x) + ' s'
const energy = (x) => (x > 0 ? '+' : '') + fixed(x)
const percent = (x) => (Number.isFinite(x) ? fixed(100 * x) + '%' : '—')
const stamp = (t, f) => [t == null ? '' : seconds(t), f == null ? '' : 'F' + f].filter(Boolean).join(' · ') || '未确认'
const inside = (c, t) => t != null && t >= c.from && t < c.to
const selected = (value, chosen) => `aria-pressed="${value === chosen}"`
const header = (label, text) => `<span><small>${label}</small>${text}</span>`
const startingEnergy = (ledger, c, id) =>
  ledger.events
    .findLast((e) => e.t < c.from && e.recipients.some((r) => r.id === id))
    ?.recipients.find((r) => r.id === id).post ?? ledger.opening[id]

function runButton(run, c, chosen) {
  const w = run.windows.find((w) => w.cycle === c.cycle)
  const { decisions } = run.ledger
  const need = w?.need ?? decisions.find((d) => d.id === archon)?.need
  const gap = need - w?.value
  const note = w?.cast ? '已施放' : gap > 1e-6 ? '差 ' + fixed(gap) : '未施放'
  const count = run.windows.filter((w) => w.cast).length
  return `<button data-run="${esc(run.id)}" ${selected(run.id, chosen)}>
    <span>${esc(run.title)}<small>全程 ${count} Q</small></span>
    <span><b>${fixed(w?.value)}</b> / ${need ?? '—'}<strong class="${w?.cast ? '' : 'warn'}">${note}</strong></span>
    <span class="track"><i style="width:${need && w ? Math.min((w.value / need) * 100, 100) : 0}%"></i></span>
    <small>轮初 ${fixed(startingEnergy(run.ledger, c, archon))} · ${w ? '检查 ' + stamp((w.frame - run.ledger.startFrame) / 60, w.frame) : '无检查记录'}</small>
  </button>`
}

function checks(data, c, run, who) {
  const t = (frame) => (frame - run.ledger.startFrame) / data.simulationFps
  const hits = run.attempts.filter((a) => a.id === a.active && inside(c, t(a.frame)))
  const frames = new Map()
  for (const hit of hits) {
    const key = hit.id + '/' + hit.frame
    if (!frames.has(key)) frames.set(key, [])
    frames.get(key).push(hit)
  }
  const crit = (a) => (a.crit == null ? '判暴未知' : a.crit ? '暴击' : '未暴击')
  return `<details class="film-notes">
    <summary>辅助 Q 录像帧与模拟西风判定（前台 ${hits.length} 击）</summary>
    <p>录像 · ${who('alyosha')} Q 首次显示冷却 F${data.supportCasts.alyosha[c.cycle - 1]}　${who('danica')} Q 特写 F${data.supportCasts.danica[c.cycle - 1]}</p>
    <p class="hint">模拟只列西风持有者在前台时的命中。两把精 5 西风各有 6 秒冷却，每把武器同帧多击只可触发一次。</p>
    <div class="attempt-grid caption"><span>模拟命中</span><span>角色</span><span>技能 · 伤害 · 暴击</span><span>西风判定</span></div>
    ${[...frames.values()]
      .map((group) => {
        const [h] = group
        const outcome = h.procFrame != null ? '触发一组' : h.icd ? '冷却剩 ' + h.icd + ' 帧' : '未触发'
        return `<div class="attempt-grid">
        <span>${stamp(t(h.frame), h.frame)}</span><span>${who(h.id)}</span>
        <span>${group.map((a) => esc(abilityName(a.id, a.ability, a.tag)) + ' · ' + fmt(a.damage) + ' · ' + crit(a)).join('<br>')}</span>
        <b>${outcome}</b>
      </div>`
      })
      .join('')}
  </details>`
}

function evidence(data, c, run, who) {
  const events = [...run.ledger.events, ...run.ledger.inFlight]
  const particles = events.filter((e) => e.type === 'particle' && inside(c, e.producedT))
  const procs = particles.filter((e) => e.favonius)
  const skills = data.skills.filter((s) => s.cycle === c.cycle)
  const rows = data.favonius.filter((f) => f.cycle === c.cycle)
  const ids = new Set([...rows.map((f) => f.id), ...procs.map((e) => e.sourceId)])
  const inference = (f) => (f.proc == null ? '未确认' : f.proc ? '推测触发' : '推测未触发')
  const pickup = (e) => (e.activeId ? stamp(e.t, e.frame) + ' · ' + who(e.activeId) : '飞行中')
  return `<div class="film">
    <div class="film-times">
      <b>录像 · 冰神</b>${header('长 E 命中', stamp(c.skill, c.skillFrame))}
      ${header('Q 槽闪光 → 满槽', stamp(null, c.flashFrame) + ' → ' + stamp(null, c.readyFrame))}
      ${header('Q 命中', stamp(c.burst, c.burstFrame))}
    </div>
    ${[...ids]
      .map((id) => {
        const seen = rows.filter((f) => f.id === id)
        const sim = procs.filter((e) => e.sourceId === id)
        return `<div class="fav-row">
        <b>${who(id)} · 西风</b>
        <div><small>录像</small>${seen.map((f) => `<p><b>${inference(f)}</b> · ${esc(f.label)}${f.clock != null || f.frame != null ? ' · ' + stamp(f.clock, f.frame) : ''}</p>`).join('') || '未标注'}</div>
        <div><small>模拟</small>${sim.map((e) => `<p>${stamp(e.producedT, e.produced)} 产 ${e.count} 球 → ${pickup(e)}</p>`).join('') || '本轮未触发'}</div>
      </div>`
      })
      .join('')}
    <div class="skill-grid caption"><span>技能产球</span><span>录像命中</span><span>模拟产球</span><span>模拟接球</span></div>
    ${skills
      .map((s) => {
        const batches = particles.filter((e) => !e.favonius && e.sourceId === s.id && e.kind === 'skill')
        return `<div class="skill-grid">
        <b>${who(s.id)} · ${esc(abilityName(s.id, s.ability, s.tag))}</b>${header('录像命中', stamp(s.clock, s.frame))}
        ${header('模拟产球', batches.map((e) => stamp(e.producedT, e.produced) + ' · ' + esc(elementNames[e.element] ?? '无元素') + ' × ' + e.count).join('<br>') || '无对应产球')}
        ${header('模拟接球', batches.map(pickup).join('<br>') || '—')}
      </div>`
      })
      .join('')}
    <p class="hint">录像 30 帧/秒，模拟 60 帧/秒。按木桩计时对齐，F 为各自从 0 起算的帧号。录像中的西风触发根据在场暴击和冷却推断，技能每批 5 颗按角色机制估算。画面无法核实每颗球的到达帧、接球人和能量变化。</p>
    ${checks(data, c, run, who)}
    ${c.notes?.length ? `<details class="film-notes"><summary>原片逐帧观察（${c.notes.length}）</summary>${c.notes.map((n) => `<p>${esc(n)}</p>`).join('')}</details>` : ''}
  </div>`
}

function eventRow(e, r, who) {
  const particle = e.type === 'particle'
  const kind = particle
    ? (e.element === 'none' ? '无色' : (elementNames[e.element] ?? e.element)) + '微粒 × ' + e.count
    : e.type === 'drain'
      ? '消耗'
      : '直接回复'
  const crit = (e.critHits ?? []).map((h) => abilityName(e.sourceId, h.ability, h.tag))
  const more = crit.length ? '同帧暴击 · ' + esc(crit.join('、')) + '　' : ''
  const recipient = e.activeId ? who(e.activeId) : '—'
  return `<details class="shot ${e.favonius ? 'is-fav' : ''}">
    <summary class="energy-row">
      ${header('接球 / 结算', seconds(e.t) + '<small>F' + e.frame + '</small>')}
      ${header('来源', esc(e.label) + '<small>' + esc(kind) + '</small>')}
      ${header('产球', particle ? seconds(e.producedT) + '<small>F' + e.produced + '</small>' : '—')}
      ${header('前台接球', recipient + (particle ? '<small>' + (r.active ? '前台' : '后台') + ' · ' + percent(r.er) + '</small>' : ''))}
      ${header('结算前 → 后', fixed(r.pre) + ' → ' + fixed(r.post))}
      ${header('实得', `<b class="${r.delta < 0 ? 'warn' : ''}">${energy(r.delta)}</b>` + (r.overflow ? '<small>溢出 ' + fixed(r.overflow) + '</small>' : ''))}
      ${icon('next', 12)}
    </summary>
    <div class="receipt">
      ${more}${particle ? '飞行 ' + (e.frame - e.produced) + ' 帧' : '直接结算'} · ${esc(e.key)}
      ${e.recipients.map((x) => `<div>${who(x.id)}${x.active != null ? '（' + (x.active ? '前台' : '后台') + ' · ' + percent(x.er) + '）' : ''}　${precise(x.pre)} → ${precise(x.post)}　应计 ${precise(x.amount)} · 实得 ${precise(x.delta)} · 溢出 ${precise(x.overflow)}</div>`).join('')}
    </div>
  </details>`
}

function receipts(ledger, c, person, who, people) {
  const { events, decisions, swaps, team } = ledger
  const rows = events
    .filter((e) => inside(c, e.t))
    .flatMap((e) => e.recipients.filter((r) => r.id === person).map((r) => ({ e, r })))
  const opening = startingEnergy(ledger, c, person)
  const closing = rows.at(-1)?.r.post ?? opening
  const queries = decisions.filter((q) => inside(c, q.t) && q.id === person)
  const changes = swaps.filter((s) => inside(c, s.t))
  const late = [...events, ...ledger.inFlight].filter((e) => inside(c, e.producedT) && e.t >= c.to)
  const result = (q) =>
    q.cast
      ? '施放'
      : q.ready
        ? '可用'
        : [q.deficit ? '差 ' + fixed(q.deficit) : '', q.cdFrames ? '冷却剩 ' + q.cdFrames + ' 帧' : '']
            .filter(Boolean)
            .join(' · ') || '不可用'
  return `<div class="receipt-title flex">
      <b>模拟明细</b>
      <div class="flex recipients" aria-label="查看角色能量">
        ${team.map((m) => `<button data-person="${esc(m.id)}" ${selected(m.id, person)}>${avatar(people.get(m.id))}${who(m.id)}</button>`).join('')}
      </div>
      <span class="end">轮初 ${fixed(opening)} → 轮末 ${fixed(closing)}</span>
    </div>
    <div class="energy-meta hint">
      桩计时 ${seconds(c.from)} 至 ${seconds(c.to)} · 按结算时间分轮，展开可看全队能量。前台接球列下方显示所选角色的前后台与充能效率。
      <details><summary>${who(person)} Q 检查与施放（${queries.length}） · 全队上场记录（${changes.length}）</summary>
        ${[...changes, ...queries]
          .sort((a, b) => a.frame - b.frame)
          .map(
            (q) =>
              `<p>${stamp(q.t, q.frame)}　${
                q.cast == null ? who(q.id) + '上场' : precise(q.value) + ' / ' + q.need + ' · ' + result(q)
              }</p>`,
          )
          .join('')}
      </details>
    </div>
    <div class="energy-row caption"><span>接球 / 结算</span><span>来源</span><span>产球</span><span>前台接球</span><span>结算前 → 后</span><span>实得</span></div>
    ${rows.map(({ e, r }) => eventRow(e, r, who)).join('') || '<p class="empty">本轮该角色无能量结算</p>'}
    ${late.map((e) => `<p class="hint late">${stamp(e.producedT, e.produced)} · ${esc(e.label)} · ${e.count} 球，轮末仍在飞行，预计 ${stamp(e.t, e.frame)} 到达。</p>`).join('')}`
}

// Keep the existing natural replay and its reference in the original
// comparison. Give it a separate button alongside the same-seed policy.
export function withAdaptiveRun(data, policy) {
  const fixed = data.runs.find((r) => r.id === 'revised')
  const example = policy.example
  if (!fixed || !example || fixed.configSha256 !== policy.configSha256 || example.seed !== fixed.seed) return data
  return { ...data, runs: [...data.runs, example, { ...fixed, id: 'fixed', title: '固定轴' }], policy }
}
function decisionList(run, cycle, who) {
  if (!run.recovery) return ''
  const label = {
    favonius: '西风可触发，补 A',
    finish: '接近满能，补 A',
    swap: '切人接球',
    pickup: '开 Q 前等球',
    cd: '满能等冷却',
  }
  const rows = run.recovery.filter((e) => inside(cycle, e.frame / 60))
  return `<details class="film-notes" open>
    <summary>第 ${cycle.cycle} 轮的动态调整 · ${rows.length} 次</summary>
    ${rows.map((e) => `<p>${stamp(e.frame / 60, e.frame)}　${who(run.ledger.team[e.index].id)} · ${label[e.kind]}　本人能量 ${fixed(e.energy)} / ${e.max}，预计前台接球 +${fixed(e.incoming)}</p>`).join('') || '<p>本轮没有触发额外操作。</p>'}
  </details>`
}
export function energyView(data, state, people) {
  const run = data.runs.find((r) => r.id === state.run) ?? data.runs[0]
  const c = data.cycles.find((c) => c.cycle === state.cycle) ?? data.cycles[0]
  const who = (id) => esc(people.get(id)?.name ?? id ?? '未知')
  const { ledger } = run
  const groups = [
    ['单次西风对照', 'baseline', 'paired', 'danica'],
    ['引擎与手法', 'current', 'revised', 'entry'],
    ['全程判暴与飞行', 'film', 'travel', 'travelFilm'],
  ]
  if (data.policy) groups.push(['动态补能', 'adaptive', 'fixed'])
  const active = groups.find((g) => g.includes(run.id))
  const { revised } = data.experiments
  const adaptive = active[1] === 'adaptive'
  const distribution = adaptive ? data.policy.adaptive : revised
  return `<div class="cycle-head flex">
      <div class="cycles flex" aria-label="定位冰神输出轮次">
        ${data.cycles.map((x) => `<button data-cycle="${x.cycle}" ${selected(x.cycle, c.cycle)}>第 ${x.cycle} 轮</button>`).join('')}
      </div>
      <a class="flex end" href="${run.id === 'adaptive' ? '/video-policy.json' : '/video-energy.json'}" download>${icon('download', 14)}下载充能 JSON</a>
    </div>
    <div class="run-groups flex">
      ${groups.map((g) => `<button data-group="${g[1]}" ${selected(g, active)}>${g[0]}</button>`).join('')}
      <span class="end hint">${adaptive ? '动态轴' : '固定轴'}自然暴击 · ${distribution.counts[6] ?? 0} / ${adaptive ? data.policy.count : revised.count} 场开出 6 次 Q</span>
    </div>
    <div class="runs" aria-label="切换模拟版本">${active
      .slice(1)
      .map((id) =>
        runButton(
          data.runs.find((r) => r.id === id),
          c,
          run.id,
        ),
      )
      .join('')}</div>
    <p class="hint energy-tip" aria-live="polite">上方显示第 ${c.cycle} 轮冰神 Q 检查时的能量。<b>${esc(run.title)} · 单次重放 ${fmt(run.dps)} DPS</b>　${esc(run.note)}</p>
    ${ledger.warnings.map((w) => `<p class="warn">${esc(w)}</p>`).join('')}
    ${decisionList(run, c, who)}
    ${evidence(data, c, run, who)}
    ${receipts(ledger, c, state.person, who, people)}`
}

export async function mountEnergy(panel, people, load, adaptive = false) {
  if (panel.dataset.loaded) return
  panel.dataset.loaded = '1'
  panel.innerHTML = '<p class="hint">正在读取逐帧能量…</p>'
  const state = { cycle: 5, run: 'baseline', person: archon }
  try {
    const data = await load('/video-energy.json')
    if (adaptive && data.policy) {
      state.run = 'adaptive'
      state.cycle = data.runs.find((r) => r.id === 'fixed').windows.find((w) => !w.cast)?.cycle ?? 1
    }
    const draw = () => {
      panel.innerHTML = energyView(data, state, people)
    }
    draw()
    panel.onclick = (event) => {
      const btn = event.target.closest('button')
      if (!btn) return
      if (btn.dataset.group) {
        state.run = btn.dataset.group
        draw()
        panel.querySelector('[data-group][aria-pressed=true]')?.focus({ preventScroll: true })
        return
      }
      const key = Object.keys(state).find((k) => k in btn.dataset)
      if (!key) return
      state[key] = key === 'cycle' ? Number(btn.dataset[key]) : btn.dataset[key]
      draw()
      panel.querySelector(`[data-${key}][aria-pressed=true]`)?.focus({ preventScroll: true })
    }
  } catch (err) {
    delete panel.dataset.loaded
    panel.innerHTML = '<p class="dirty">逐帧充能数据加载失败。请检查实机核验数据，再重新打开此页签。</p>'
    console.error(err)
  }
}
