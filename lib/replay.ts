// Offline audit of a recorded run against an independent sample, in log order.
export function matchesReplay(original, replay) {
  const relevant = (e) => e.event === 'action' || e.event === 'damage'
  const a = original.logs.filter(relevant),
    b = replay.logs.filter(relevant)
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i]
      if (x.frame !== y.frame || x.event !== y.event || x.char_index !== y.char_index || x.msg !== y.msg) return false
      for (const k of ['action', 'abil', 'target', 'source_frame', 'crit', 'ele', 'attack-tag']) {
        if (x.logs?.[k] !== y.logs?.[k]) return false
      }
      const u = x.logs?.damage,
        v = y.logs?.damage
      return u === v
    })
  )
}
