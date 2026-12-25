const six = (s) => s.counts?.[6] ?? 0

// Keep the fixed-rotation distribution authoritative. The two optional files
// can be regenerated independently, including for a different recording.
export function sameTrials(team, { seed, count }, policy) {
  if (
    !policy ||
    team.id !== policy.id ||
    team.configSha256 !== policy.configSha256 ||
    policy.seed !== seed ||
    policy.count !== count ||
    policy.measuredDps !== team.measuredDps
  )
    return false
  const { baseline, adaptive, paired } = policy
  return (
    [
      adaptive?.meanDps,
      adaptive?.p10,
      adaptive?.p90,
      baseline?.p10,
      baseline?.p90,
      paired?.gainedDps,
      paired?.ci95,
    ].every(Number.isFinite) &&
    Math.abs(adaptive.meanDps - baseline.meanDps - paired.gainedDps) < 1 &&
    Math.abs(baseline?.meanDps - team.video.meanDps) < 0.5 &&
    team.video.characters.anastasya.bursts.every((g) => baseline.counts?.[g.n] === g.count) &&
    Object.values<number>(adaptive.counts ?? {}).reduce((a, b) => a + b, 0) === count &&
    six(adaptive) === six(baseline) + paired.recovered - paired.lost
  )
}

// Keep the existing natural replay and its reference in the original
// comparison. Give it a separate button alongside the same-seed policy.
export function withAdaptiveRun(data, policy) {
  const fixed = data.runs.find((r) => r.id === 'revised')
  const example = policy.example
  if (!fixed || !example || fixed.configSha256 !== policy.configSha256 || example.seed !== fixed.seed) return data
  return { ...data, runs: [...data.runs, example, { ...fixed, id: 'fixed', title: '固定轴' }], policy }
}
