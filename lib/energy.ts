import { energyEvents } from './energy-events.ts'

// These two alternate bursts do not use (or start) the normal Q cooldown.
const independent = (q) => q.mode === 'apex' || q.mode === 'symphony'
const specialMode = {
  spirit: ['mavuika', 200, 100],
  subtlety: ['skirk', 100, 50],
  flash: ['skirk', 100, 0],
  symphony: ['flins', 80, 30],
  apex: ['varesa', 70, 30],
}

function specialEvents(logs, team) {
  const rows = []
  const skirkNames = {
    'skirk-skill': '战技',
    'skirk-skill-hold': '长按战技',
    skirkskill: '战技持续消耗',
    'skirk-skill-exit': '离场或战技结束',
    'skirk-c2': '二命',
    'a1-void-rifts': '吸收虚境裂隙',
    'skirk-burst-ruin': '元素爆发',
  }
  for (const { event, msg, frame, char_index: index, logs: l } of logs) {
    const id = team[index]?.id
    if (id !== 'mavuika' && id !== 'skirk') continue
    const spirit = id === 'mavuika'
    let pre,
      post,
      amount,
      key,
      label,
      source = index
    if (spirit && msg === 'fighting spirit gained') {
      pre = l.pre
      post = l.post
      amount = l.added
      source = l.actor
      key = l.source
      label = key === 'nightsoul' ? '消耗夜魂值' : '普攻命中'
    } else if (spirit && msg === 'fighting spirit consumed') {
      pre = l.amount
      post = 0
      amount = -pre
      label = '元素爆发'
      key = 'mavuika-burst'
    } else if (!spirit && event === 'energy' && msg.includes("serpent's subtlety")) {
      pre = l.pre_recovery ?? l.pre_drain ?? l.pre
      post = l.post_recovery ?? l.post_drain ?? l.post
      amount = l.added ?? (l.reduced == null ? post - pre : -l.reduced)
      key = l.source
      label = skirkNames[key] ?? key
    } else continue
    const max = spirit ? 200 : 100
    const delta = post - pre
    rows.push({
      type: 'special',
      resource: spirit ? '战意' : '蛇之狡谋',
      source,
      frame,
      produced: null,
      kind: 'skill',
      key,
      label: team[source].name + ' · ' + label,
      active: null,
      element: null,
      count: null,
      recipients: [
        {
          index,
          pre,
          post,
          max,
          amount,
          delta,
          overflow: amount > 0 ? Math.max(0, amount - delta) : 0,
          er: null,
          active: null,
        },
      ],
    })
  }
  return rows
}

// Validate the observed pre-Exec state against both the original actions and
// the known resource rules. Never infer readiness from a post-cast balance.
export function auditCasts(trace, team, actions) {
  const actual = actions.filter((a) => a.action === 'burst')
  const casts = trace.decisions.filter((d) => d.cast)
  const warnings = []
  if (actual.length !== casts.length) warnings.push('施放记录数量和原版动作日志不符')
  for (const [i, q] of casts.entries()) {
    if (!team[q.index] || !Number.isInteger(q.index)) {
      warnings.push('无法确认第 ' + q.frame + ' 帧的 Q 施放者')
      continue
    }
    const id = team[q.index].id
    const [owner, max, need] = specialMode[q.mode] ?? [id, q.max, q.max]
    if (
      ![q.value, q.max, q.need, q.charges, q.until].every(Number.isFinite) ||
      (q.mode !== 'normal' && !Object.hasOwn(specialMode, q.mode)) ||
      q.frame !== actual[i]?.frame ||
      q.index !== actual[i]?.index ||
      !q.ready ||
      q.value < need ||
      q.value > max ||
      max <= 0 ||
      q.max !== max ||
      q.need !== need ||
      owner !== id ||
      (!independent(q) && (q.charges < 1 || q.until > q.frame))
    ) {
      warnings.push(team[q.index].name + ' 第 ' + q.frame + ' 帧的 Q 未通过资源和冷却校验')
    }
  }
  return warnings
}

export function energyReport(trace, team, actions) {
  if (!trace.bursts || trace.warning) return null
  const warnings = auditCasts(trace, team, actions)
  // On its final stop check gcsim can still run tasks at F == duration*60.
  // Our timeline spans [0, frames). Keep those particles in flight, never
  // count both their queued and final boundary records as a receipt.
  const logs = trace.logs.filter((e) => e.frame >= 0 && e.frame < trace.frames)
  const events = energyEvents({ logs, frames: trace.frames }, team)
    .concat(specialEvents(logs, team))
    .sort((a, b) => a.frame - b.frame)
  const cdLogs = logs.filter((x) => x.event === 'cooldown' && x.logs?.type === 'burst')
  const casts = trace.decisions.filter((x) => x.cast)
  const players = trace.bursts.map((series, index) => {
    const delta = events.reduce(
      (sum, e) => sum + (e.frame > 0 ? (e.recipients.find((r) => r.index === index)?.delta ?? 0) : 0),
      0,
    )
    if (Math.abs(series[0].data.value + delta - series.at(-1).data.value) > 1e-5)
      warnings.push(team[index].name + ' 的回能明细未能解释全部资源变化，请以逐帧实测为准')
    const queries = trace.decisions.filter((x) => x.index === index)
    const used = casts.filter((x) => x.index === index)
    const cd = cdLogs.filter((x) => x.char_index === index)
    const history = used.map((q, i) => {
      const stop = used[i + 1]?.frame ?? trace.frames
      const drain = events.find(
        (e) =>
          e.frame >= q.frame &&
          e.frame < stop &&
          e.recipients[0]?.index === index &&
          (e.key.endsWith('-burst-energy-drain') || ['skirk-burst-ruin', 'mavuika-burst'].includes(e.key)),
      )
      // An alternate Q can land while a previous normal CD is running.
      // Do not truncate the normal CD on the alternate cast.
      const start =
        !independent(q) && cd.find((x) => x.frame >= q.frame && x.frame < stop && x.msg === 'burst cooldown triggered')
      const ready =
        start &&
        cd.find(
          (x) => x.frame >= start.frame && ['burst cooldown ready', 'burst cooldown forcefully reset'].includes(x.msg),
        )
      return {
        ...q,
        drain: drain?.frame ?? null,
        cdStart: start?.frame ?? null,
        cdEnd: ready?.frame ?? null,
        baseCD: start?.logs?.original_cd ?? null,
        appliedCD: start?.logs?.modified_cd_by_cdr ?? null,
      }
    })
    // Some characters (e.g. Bennett) start cooldown after a delay. The
    // low-level charge may still be present during their cast animation.
    const pending = history
      .filter((q) => !independent(q) && q.frame !== q.cdStart)
      .map((q) => [q.frame, q.cdStart ?? trace.frames])
    const changes = new Map<number, any>(series.map((row: any) => [row.frame, row.data]))
    for (const [f] of pending) {
      if (!changes.has(f)) changes.set(f, series.findLast((row) => row.frame <= f).data)
    }
    const windows = [],
      full = []
    let wasFull = false,
      window
    for (const [frame, state] of [...changes].sort((a, b) => a[0] - b[0])) {
      const inCast = pending.some(([a, b]) => frame >= a && frame < b)
      const isFull = state.value >= state.max
      if (isFull && !wasFull) full.push(frame)
      wasFull = isFull
      const canUse = state.ready && !inCast
      if (window && (!canUse || state.mode !== window.mode)) {
        window.end = frame
        window = null
      }
      if (!window && canUse) {
        window = { start: frame, end: trace.frames, mode: state.mode }
        windows.push(window)
      }
    }
    const generated = events.filter((e) => e.type === 'particle' && e.source === index)
    return {
      casts: history,
      skips: queries.filter((x) => !x.cast && !x.ready),
      pending,
      windows,
      full,
      particles: generated.reduce((sum, e) => sum + e.count, 0),
    }
  })
  return { events, players, warnings }
}
