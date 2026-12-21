import catalog from '../../public/catalog.json' with { type: 'json' }
import { energyReport } from '../../lib/energy.ts'
import { parseSample } from '../../lib/sample.ts'

const characters = new Map(catalog.characters.map((c) => [c.id, c]))
const differs = (a, b) => !Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - b) > 1e-6
const at = (series, frame) => series.findLast((row) => row.frame <= frame)?.data
const special = (id) => id === 'mavuika' || id === 'skirk'

function roster(trace, input, startFrame) {
  let members = input
  if (typeof input === 'string') {
    const config = input.replace(/#[^\n]*/g, '')
    members = Array.from(config.matchAll(/\b(\w+)\s+char\s+/g), ([, id]) => ({ id, sets: [] }))
    for (const [, id, kind, key, params] of config.matchAll(/\b(\w+)\s+add\s+(weapon|set)\s*=\s*"([^"]+)"([^;]*);/g)) {
      const member = members.find((m) => m.id === id)
      if (!member) continue
      if (kind === 'weapon') member.weapon = key
      else {
        const count = Number(/\bcount\s*=\s*(\d+)/.exec(params)?.[1] ?? 0)
        if (count >= 2) member.sets.push(key)
        if (count >= 4) member.sets.push(key)
      }
    }
  }
  const prefix = 'stat calc done for '
  const ids = []
  for (const e of trace.logs) {
    if (e.frame === 0 && e.msg?.startsWith(prefix)) ids[e.char_index] = e.msg.slice(prefix.length)
  }
  return trace.players.map((panel, index) => {
    const id = ids[index] ?? members?.[index]?.id
    if (!id) throw new Error('无法确认队伍第 ' + (index + 1) + ' 位角色')
    const info = characters.get(id)
    const {
      name = info?.name ?? id,
      element = info?.element,
      weapon,
      sets = [],
    } = members?.find((m) => m.id === id) ?? {}
    return { index, id, name, element, weapon, sets, er: at(panel, startFrame)?.stats?.[7] ?? null }
  })
}

// Check each transaction, then compare the running balance with both sparse
// frame series. A missed gain followed by a cap can leave the final total intact.
function reconcile(trace, team, events, start, end, warnings) {
  const opening: Record<string, number> = {},
    closing: Record<string, number> = {}
  for (const { index, id, element } of team) {
    const resource = special(id)
    const changes = new Map()
    for (const event of events) {
      if (resource !== (event.type === 'special')) continue
      const r = event.recipients.find((x) => x.index === index)
      if (!r) continue
      if (event.type === 'particle' && element) {
        const base = event.element === 'none' ? 2 : event.element === element ? 3 : 1
        const share = r.active ? 1 : 1 - 0.1 * team.length
        if (differs(r.amount, event.count * base * share * r.er))
          warnings.push(id + ' F' + event.frame + ' ' + event.key + ' 颗粒回复量与元素、前后台及充能效率不符')
      }
      if (!changes.has(event.frame)) changes.set(event.frame, [])
      changes.get(event.frame).push({ r, key: event.key })
    }
    const burst = trace.bursts[index],
      panel = trace.players[index]
    let value = start ? at(burst, start - 1).value : (changes.get(0)?.[0].r.pre ?? burst[0].data.value)
    opening[id] = value
    const frames = new Set(changes.keys())
    for (const series of [burst, panel]) {
      for (const { frame } of series) if (frame >= start && frame < end) frames.add(frame)
    }
    let b = 0,
      p = 0
    for (const frame of [...frames].sort((a, b) => a - b)) {
      for (const { r, key } of changes.get(frame) ?? []) {
        if (differs(r.pre, value))
          warnings.push(id + ' F' + frame + ' ' + key + ' 结算前余额 ' + r.pre + ' 与上一笔 ' + value + ' 不符')
        if (differs(r.post, Math.max(0, Math.min(r.max, r.pre + r.amount))))
          warnings.push(id + ' F' + frame + ' ' + key + ' 结算后余额与本笔变化不符')
        value = r.post
      }
      while (burst[b + 1]?.frame <= frame) b++
      while (panel[p + 1]?.frame <= frame) p++
      const expected = burst[b].data.value
      if (differs(expected, value)) {
        warnings.push(id + ' F' + frame + ' 账本余额 ' + value + ' 与 Q 资源快照 ' + expected + ' 不符')
        value = expected
      }
      if (!resource && differs(panel[p].data.energy, value))
        warnings.push(id + ' F' + frame + ' 角色能量面板与 Q 资源快照不符')
    }
    closing[id] = value
  }
  return { opening, closing }
}

// Frame numbers are absolute engine frames. Seconds are relative to the
// requested video cut. A particle can be airborne across either boundary.
export function energyLedger(
  trace: any,
  configOrTeam: any,
  { startFrame = 0, seconds }: { startFrame?: number; seconds?: number } = {},
) {
  if (trace.warning) throw new Error(trace.warning)
  if (
    !Number.isInteger(startFrame) ||
    startFrame < 0 ||
    startFrame >= trace.frames ||
    (seconds != null && (!Number.isFinite(seconds) || seconds <= 0))
  )
    throw new RangeError('无效的回放时间范围')
  const t = (frame) => (frame - startFrame) / 60
  const endFrame = seconds == null ? trace.frames : Math.min(trace.frames, startFrame + Math.ceil(seconds * 60 - 1e-9))
  const within = ({ frame }) => frame >= startFrame && frame < endFrame
  const team = roster(trace, configOrTeam, startFrame)
  const { actions, hits } = parseSample(trace)
  const report = energyReport(trace, team, actions)
  if (!report) throw new Error('回放缺少 Q 资源快照')
  const warnings = [...report.warnings]
  const swaps = [
    { frame: startFrame, data: at(trace.active, startFrame) },
    ...trace.active.filter((e) => e.frame > startFrame && within(e)),
  ].map(({ frame, data: index }) => ({ frame, t: t(frame), index, id: team[index].id }))
  const decisions = trace.decisions.filter(within).map((d) => ({
    ...d,
    t: t(d.frame),
    id: team[d.index].id,
    deficit: Math.max(0, d.need - d.value),
    cdFrames: Math.max(0, d.until - d.frame),
  }))
  const queues = new Map()
  const tag = (produced, frame, key, element, count) => [produced, frame, key, element, count].join('/')
  for (const { frame, event, msg, logs: l } of trace.logs) {
    if (event !== 'energy' || msg !== 'particle queued' || frame < 0 || frame >= endFrame || l.count <= 0) continue
    const due = frame + l.delay
    if (due < startFrame) continue
    const key = tag(frame, due, l.source, l.ele, l.count)
    queues.set(key, (queues.get(key) ?? 0) + 1)
  }
  const events = [],
    inFlight = []
  for (const row of report.events) {
    const { frame, produced, key, count, element } = row
    if (frame < startFrame || (frame >= endFrame && (produced == null || produced >= endFrame))) continue
    const received = frame < endFrame
    const favonius = key.startsWith('favonius-')
    const source = row.source ?? (favonius ? team.find((m) => m.id === key.slice(9))?.index : null) ?? null
    // A simultaneous multi-hit can have more than one eligible crit. Do
    // not invent a unique trigger from the order of the damage log.
    const critHits = favonius
      ? hits
          .filter((h) => h.frame === produced && h.index === source && h.crit)
          .map(({ ability, target, damage }) => ({ ability, target, damage }))
      : undefined
    const active = received ? row.active : null
    let queued = false
    if (row.type === 'particle') {
      const k = tag(produced, frame, key, element, count)
      if (queues.get(k)) {
        queued = true
        queues.set(k, queues.get(k) - 1)
      } else if (produced !== frame) warnings.push('F' + frame + ' ' + key + ' 无对应产球记录')
      if (received && (row.recipients.length !== team.length || row.recipients.filter((r) => r.active).length !== 1))
        warnings.push('F' + frame + ' ' + key + ' 接球记录不完整')
    }
    const recipients = received ? row.recipients.map((r) => ({ ...r, id: team[r.index].id })) : []
    const target = received ? events : inFlight
    target.push({
      ...row,
      t: t(frame),
      producedT: produced == null ? null : t(produced),
      queued,
      favonius,
      critHits,
      source,
      sourceId: team[source]?.id ?? null,
      active,
      activeId: team[active]?.id ?? null,
      recipients,
    })
  }
  for (const [k, n] of queues) if (n) warnings.push(k + ' 有 ' + n + ' 批产球未匹配到达记录')
  const { opening, closing } = reconcile(trace, team, events, startFrame, endFrame, warnings)
  return { startFrame, endFrame, team, opening, closing, events, inFlight, swaps, decisions, warnings }
}
