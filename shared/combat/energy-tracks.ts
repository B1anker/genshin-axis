import { elementNames } from '../labels.ts'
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
