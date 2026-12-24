const sources = (stat: any) =>
  Object.fromEntries(Object.entries(stat?.sources ?? {}).map(([key, x]: [string, any]) => [key, x.mean]))
export function summary(result) {
  const s = result.statistics
  const characters = result.character_details.map(({ name, snapshot }, i) => ({
    id: name,
    dps: s.character_dps[i].mean,
    field: s.field_time[i].mean,
    sources: sources(s.source_dps[i]),
    reactions: sources(s.source_reactions[i]),
    actions: sources(s.character_actions[i]),
    energy: s.end_stats[i]?.ending_energy?.mean,
    snapshot,
  }))
  return {
    characters,
    dps: s.dps.mean,
    sd: s.dps.sd,
    total: s.total_damage.mean,
    q1: s.dps.q1,
    q3: s.dps.q3,
    warnings: s.warnings || {},
    incomplete: result.incomplete_characters || [],
    damage: s.damage_buckets.buckets.map((b) => b.mean),
    bucketFrames: s.damage_buckets.bucket_size,
    duration: s.duration.mean,
    iterations: s.iterations,
  }
}
