// Mirror parseSample's damage filter. A frame can contain identical hits,
// different targets, and deferred attachments. Keep replay order rather
// than looking up the nearest application or the final aura of the frame.
function isHit({ event, char_index: index, logs: l }) {
  return (
    event === 'damage' &&
    Number.isInteger(index) &&
    index >= 0 &&
    l?.target > 0 &&
    !('damage_pre_shield' in l) &&
    Number.isFinite(l.damage)
  )
}

function matches(hit, { frame, char_index: index, logs: l }) {
  return (
    hit.frame === frame &&
    hit.index === index &&
    hit.target === l.target &&
    hit.sourceFrame === (l.source_frame ?? l.src_frame) &&
    hit.ability === l.abil &&
    hit.element === l.ele &&
    hit.tag === l['attack-tag'] &&
    Math.abs(hit.damage - l.damage) < 1e-6
  )
}

// ActiveAuraString returns nil for a known empty aura. A missing field
// instead means this replay lacks instrumentation for the hit.
const list = (v) => v === null || (Array.isArray(v) && v.every((x) => typeof x === 'string'))

export function annotateHits(hits, trace, onHit?: (hit: any, logs: any) => void) {
  if (trace?.warning || !trace?.logs) return hits
  const rows = trace.logs.filter(isHit)
  if (rows.length !== hits.length || !hits.every((h, i) => matches(h, rows[i]))) return hits
  for (const [i, hit] of hits.entries()) {
    const l = rows[i].logs
    onHit?.(hit, l)
    const { aura_after: after, attempted_dur: attempted, reacted, triggers, combo } = l
    const before = Object.hasOwn(l, 'aura_apply_before') ? l.aura_apply_before : l.aura_before
    // WillApplyEle (and its log) runs only for attacks with positive gauge.
    const applied = l.applied_dur ?? (attempted === 0 ? 0 : undefined)
    if (
      !list(before) ||
      !list(after) ||
      !Number.isFinite(attempted) ||
      !Number.isFinite(applied) ||
      typeof reacted !== 'boolean'
    )
      continue
    // Attack tags describe the damage dealt (e.g. delayed Overload).
    // Only explicit reaction events describe what this hit triggered.
    hit.aura = {
      before: before ?? [],
      after: after ?? [],
      attempted,
      applied,
      reacted,
      triggers: list(triggers) && triggers ? triggers : [],
    }
    if (Number.isFinite(combo)) hit.aura.combo = combo
  }
  return hits
}
