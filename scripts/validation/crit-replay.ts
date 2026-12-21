// Only the offline executable can consume observations. Preserve each
// natural random draw, and bind all overrides to one exact hit.
import { parseSample } from '../../lib/sample.ts'
import { traceVideo } from '../validate-video.ts'
import { offline, videoProfile } from './probe.ts'

function slot(trace, id) {
  const i = trace.logs.find((l) => l.frame === 0 && l.msg === 'stat calc done for ' + id)?.char_index
  if (!Number.isSafeInteger(i) || i < 0) throw Error('未找到 ' + id)
  return i
}

const selector = ({ frame, index, ability, target = 1 }) => [frame, target, index, ability].join('/')
export function critReplay(c, baseline, { id, ability, frame, crit, target = 1 }, { energy = true } = {}) {
  const index = slot(baseline, id)
  if (
    ![frame, target].every((x) => Number.isSafeInteger(x) && x >= 0) ||
    typeof crit !== 'boolean' ||
    typeof ability !== 'string'
  )
    throw Error('命中条件不完整')
  function identify(trace) {
    const hits = parseSample(trace).hits.filter(
      (h) => h.frame === frame && h.target === target && h.index === index && h.ability === ability,
    )
    if (hits.length !== 1 || hits[0].shared || hits[0].damage <= 0) throw Error('不能唯一识别独立命中')
    return hits[0]
  }
  if (identify(baseline).crit !== !crit) throw Error('原始暴击结果不符合实验条件')
  const key = selector({ frame, index, ability, target })
  const replay = traceVideo(
    c,
    offline({ ...videoProfile, oldEnergy: !energy, isolated: crit ? key : undefined, marks: { [key]: crit } }),
  )
  if (identify(replay).crit !== crit) throw Error('未复现目标命中')
  return replay
}

// Anchor the film separately for each set of travel assumptions. If a
// different rotation removes or shifts a hit, report the unmatched mark.
// Never slide to another hit after observing its crit or damage.
export function filmReplay(c, baseline, marks) {
  const shots = (trace) =>
    parseSample(trace).hits.filter(
      (h) => !h.shared && h.target === 1 && trace.active.findLast((s) => s.frame <= h.frame)?.data === h.index,
    )
  const initial = shots(baseline)
  const anchors = marks.map((m) => {
    const index = slot(baseline, m.id)
    const h = initial.filter(
      (h) => h.index === index && h.ability === m.ability && Math.abs(h.frame / 60 - m.t) <= 0.55,
    )[(m.n ?? 1) - 1]
    return { ...m, index, frame: h?.frame ?? null }
  })
  const rules: Record<string, boolean> = {}
  for (const m of anchors) {
    if (m.frame == null) continue
    const key = selector(m)
    if (Object.hasOwn(rules, key)) throw Error('录像标注对应同一模拟命中')
    rules[key] = m.crit
  }
  const trace = traceVideo(c, offline({ ...videoProfile, activeOnly: true, marks: rules }))
  const hits = shots(trace)
  for (const m of anchors) {
    const same = hits.filter((h) => h.frame === m.frame && h.index === m.index && h.ability === m.ability)
    m.matched = same.length === 1 && same[0].crit === m.crit
  }
  return { trace, anchors }
}
