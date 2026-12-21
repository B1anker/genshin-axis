import { appliedEffects, hitEffects, reactionEffects } from './hit-effects.ts'
import { elevationSources, hitSources } from './hit-sources.ts'

// AttackTagOverloadDamage and following tags, in gcsim's pkg/core/attacks/attack.go.
// A skill name like "Passion Overload" is not itself a reaction.
const reactions = [
  'overload',
  'superconduct',
  'electrocharged',
  'shatter',
  'swirl-pyro',
  'swirl-hydro',
  'swirl-cryo',
  'swirl-electro',
  'burning',
  'bloom',
  'bountifulcore',
  'burgeon',
  'hyperbloom',
  'lunarcharged',
  'lunarcrystallize',
  'lunarcharged',
  'lunarbloom',
  'lunarcrystallize',
  'stellar-swirl',
  'stellar-conduct',
  'stellar-swirl',
]

// The aggregate has an empty snapshot; defense, resistance and group
// multipliers still apply once to the weighted sum of contributions.
const sharedFields = [
  'base_dmg',
  'flat_dmg',
  'target_lvl',
  'def_adj',
  'ignore_def',
  'def_mod',
  'res',
  'res_mod',
  'damage_grp_mult',
  'elevation_bonus',
]
const sharedAmpFields = [
  'pre_amp_dmg',
  'melt_vape',
  'reaction_type',
  'em',
  'em_bonus',
  'react_bonus',
  'react_mult',
  'amp_mult_total',
  'reaction_mods',
]
const calcFields = [
  ...sharedFields,
  'talent',
  'total_scaling',
  'use_def',
  'use_hp',
  'use_em',
  'base_atk',
  'atk_per',
  'flat_atk',
  'base_def',
  'def_per',
  'flat_def',
  'base_hp',
  'hp_per',
  'flat_hp',
  'ele_per',
  'bonus_dmg',
  'cr',
  'cd',
  'char_lvl',
  'is_crit',
  'pre_crit_dmg',
  'pre_amp_dmg',
  'catalyzed',
  'melt_vape',
  'reaction_type',
  'em',
  'em_bonus',
  'react_bonus',
  'react_mult',
  'amp_mult_total',
  'react_base_dmg_bonus',
  'base_dmg_bonus',
  'base_damage_mods',
  'base_damage_inputs',
  'reaction_coefficient',
  'reaction_mods',
  'polestar_stacks',
  'reaction_kind',
  'reaction_base',
  'reaction_level',
  'reaction_em',
  'reaction_em_bonus',
  'reaction_bonus',
  'reaction_flat',
  'reaction_flat_mods',
  'secondary_reaction',
]

// pkg/core/special_reaction.go: applySpecialReactionAttackWithSnap logs each contributor,
// then queues a same-frame hit with an empty character snapshot. The direct
// skill variants use a real character snapshot and must not use this path.
const sharedTags = new Set([30, 31, 35])
const contributionFields = [
  'reaction_base',
  'reaction_coefficient',
  'special_multiplier',
  'em_bonus',
  'elevation',
  'flat_dmg',
]

// Transformative and additive reactions are calculated before enemy.calc.
// Their modifiers are separate from a Melt/Vaporize multiplier on the same hit.
function addFlatReactionEffects(hit, team) {
  if (!(hit.damage > 0) || hit.tag >= 30) return
  for (const part of [hit.calc, hit.calc.secondary_reaction]) {
    if (!part?.reaction_flat || !part.reaction_flat_mods) continue
    const type = part.reaction_kind === 'transform' ? '剧变' : part.reaction_kind === 'catalyze' ? '激化' : ''
    if (!type) continue
    const stats = { react_bonus: part.reaction_bonus, reaction_mods: part.reaction_flat_mods }
    for (const row of reactionEffects(stats, hit.tag, hit.index, team))
      hit.applied.push({ ...row, label: row.label + ' · ' + type })
  }
}

function getContributors(sample, position, hit, calc, team, crystallize, bySequence) {
  if (!Number.isFinite(calc.flat_dmg)) return
  if (hit.attackSequence !== undefined) {
    // Even identical simultaneous hits can have different contributor snapshots.
    const end = bySequence.get(hit.attackSequence)
    bySequence.delete(hit.attackSequence)
    if (end !== undefined) return contributorBlock(sample, end, hit, calc, team, undefined)
    return
  }
  const shots = hit.tag === 31 && crystallize.get(hit.sourceFrame + ':' + hit.target)
  if (hit.sourceFrame === hit.frame) return contributorBlock(sample, position, hit, calc, team, shots)
  // KQMSim logs Lunar Crystallize contributions before projectile travel.
  // Several shots can leave for the same target together. Consume each
  // complete block at most once, after confirming its weighted damage.
  if (!shots || !(hit.sourceFrame < hit.frame)) return
  for (const end of shots) {
    const group = contributorBlock(sample, end, hit, calc, team, shots)
    if (group) return group
  }
}

function contributorBlock(sample, position, hit, calc, team, shots) {
  const group = []
  let members, end
  // Only walk the contiguous contributor block belonging to this hit.
  // Reading ReactBonus can itself emit character and modifier events.
  for (let i = position - 1; i >= 0; i--) {
    const { event, frame, msg, char_index: index, logs } = sample.logs[i]
    if (frame !== hit.sourceFrame) return
    if (event === 'pre_damage_mods' || event === 'character' || event === 'icd') continue
    // Aino C2, for example, queues its own attack between the last
    // contributor and the aggregate. Never cross another hit or action.
    if (!group.length && (event === 'status' || event === 'snapshot')) continue
    if (event === 'debug' && msg === 'skipped ' + hit.ability + ' target' && logs.target !== hit.target) continue
    if (event !== 'element' || logs?.target !== hit.target) return
    if (
      hit.attackSequence !== undefined &&
      (logs.attack_sequence !== hit.attackSequence || logs.trigger !== hit.trigger || logs.credit !== hit.index)
    )
      return
    end ??= i + 1
    const { damage, mult, em, cr, cd, crit, react_bonus } = logs
    let map = logs.contrib_map
    // Only the original KQMSim Linnea C2 event omits contrib_map. Require
    // all Geo/Hydro members actually logged by doSingleLCrAttack, plus
    // the same rank, actor and damage checks used for observed groups.
    if (
      map === undefined &&
      hit.tag === 31 &&
      hit.frame === hit.sourceFrame &&
      sample.character_details?.[hit.index]?.name === 'linnea' &&
      sample.character_details[hit.index].cons >= 2
    )
      map = sample.character_details.map((c) => c.element === 'geo' || c.element === 'hydro')
    if (!Array.isArray(map) || map[index] !== true || group.some((p) => p.index === index)) return
    members ??= map
    if (members.length !== map.length || !members.every((flag, j) => flag === map[j])) return
    if (![damage, mult, em, cr, cd].every(Number.isFinite) || typeof crit !== 'boolean') return
    const count = map.filter(Boolean).length
    const rank = count - group.length
    // KQMSim logs both vortex hits and detonation under the same name.
    const vortex = hit.tag === 35 && ['Stellar Swirl', 'Stellar Swirl Detonation'].includes(hit.ability)
    if (
      rank < 1 ||
      (msg !== hit.ability + ' contributor ' + rank && !(vortex && msg === 'stellar swirl contributor ' + rank))
    )
      return
    const level = logs.char_lvl ?? sample.character_details?.[index]?.level ?? team?.[index]?.level
    const contributor: Record<string, any> = {
      index,
      level,
      char_lvl: level,
      damage,
      mult,
      em,
      cr,
      cd,
      crit,
      react_bonus,
    }
    if (Number.isInteger(logs.snapshot_frame)) contributor.snapshotFrame = logs.snapshot_frame
    // KQMSim's Lunar-Charged contributor event uses spaces in this field.
    const baseBonus = logs.base_damage_bonus ?? logs['base damage bonus']
    if (Number.isFinite(baseBonus)) contributor.base_damage_bonus = baseBonus
    if (Array.isArray(logs.base_damage_mods)) contributor.base_damage_mods = logs.base_damage_mods
    if (Array.isArray(logs.base_damage_inputs)) contributor.base_damage_inputs = logs.base_damage_inputs
    for (const key of contributionFields) if (Number.isFinite(logs[key])) contributor[key] = logs[key]
    if (logs.reaction_mods) contributor.reaction_mods = logs.reaction_mods
    if (team && Array.isArray(logs.elevation_sources)) {
      const elev = elevationSources(logs.elevation, logs.elevation_sources, { index, damage }, team)
      if (elev.length) contributor.elevation_sources = elev
    }
    if (team) contributor.applied = reactionEffects(contributor, hit.tag, index, team)
    group.unshift(contributor)
    if (rank === 1) {
      if (!group.every((p) => map[p.index])) return
      const sum = group.reduce((s, p) => s + p.damage * p.mult, 0)
      if (Math.abs(sum - calc.flat_dmg) >= 1e-6) return
      // Linnea can fire an immediate hit alongside the delayed projectiles.
      if (shots) {
        const at = shots.indexOf(end)
        if (at >= 0) shots.splice(at, 1)
      }
      return group
    }
  }
}

const enemyResOrder = ['pyro', 'hydro', 'dendro', 'electro', 'cryo', 'anemo', 'geo', 'physical']
function enemyInitialFromDetails(sample: any, target: number) {
  const direct = sample.enemies?.[String(target)]?.[0]?.data ?? sample.enemies?.[target]?.[0]?.data
  if (Array.isArray(direct)) return direct
  const resist = sample.target_details?.[target - 1]?.resist
  if (!resist || typeof resist !== 'object') return undefined
  const values = enemyResOrder.map((k) => resist[k])
  return values.every(Number.isFinite) ? [0, ...values] : undefined
}

export function parseSample(sample: any, team?: any[]): Record<string, any> {
  const actions = []
  const hits = []
  const effects = []
  const pending = new Map()
  const crystallize = new Map()
  const bySequence = new Map<number, number>()
  const danicaGuards = new Map<number, number>()
  const initialStats = new Map<number, number[]>()
  for (const [position, { event, frame, char_index: index, logs: data, msg }] of sample.logs.entries()) {
    if (!data || index < 0 || !Number.isInteger(index)) continue
    if (
      team &&
      frame === 0 &&
      event === 'character' &&
      msg === 'stat calc done for ' + team[index]?.id &&
      Array.isArray(data.final_stats)
    ) {
      initialStats.set(index, data.final_stats)
      continue
    }
    // Guard starts on cast. Its later Skill Entry hit may miss or fall
    // outside the simulation. Hitlag extensions are not new casts.
    if (
      event === 'status' &&
      data.key === 'danica-maid-defend' &&
      (msg === 'status mod added' || msg === 'status added' || msg === 'status mod refreshed')
    ) {
      danicaGuards.set(frame, index)
      continue
    }
    if (event === 'element' && Array.isArray(data.contrib_map) && Number.isInteger(data.attack_sequence)) {
      bySequence.set(data.attack_sequence, position + 1)
      continue
    }
    if (
      event === 'element' &&
      Array.isArray(data.contrib_map) &&
      msg === 'lunarcrystallize contributor ' + data.contrib_map.filter(Boolean).length
    ) {
      const key = frame + ':' + data.target
      if (!crystallize.has(key)) crystallize.set(key, [])
      crystallize.get(key).push(position + 1)
      continue
    }
    if (event === 'action' && data.action) {
      const unseal = data.action === 'skill' && /\bunseal=([1-4])\b/.exec(msg)
      const action = unseal
        ? 'unseal' + unseal[1]
        : data.action === 'skill' && /\bhold=[1-9]\d*/.test(msg)
          ? 'hold'
          : data.action === 'charge' && /\bfinal=1\b/.test(msg)
            ? 'final'
            : data.action
      actions.push({ frame, index, action })
      continue
    }
    if (event !== 'damage' && event !== 'calc') continue
    if ('damage_pre_shield' in data || !(data.target > 0) || !Number.isFinite(data.damage)) continue

    // Pair with the matching calculation, even for multiple hits in one frame.
    const sourceFrame = data.source_frame ?? data.src_frame
    const key = JSON.stringify([frame, index, data.target, sourceFrame, data.abil, data.damage])
    if (event === 'damage') {
      const hit: Record<string, any> = {
        frame,
        index,
        sourceFrame,
        target: data.target,
        ability: data.abil,
        damage: data.damage,
        crit: data.crit,
        element: data.ele,
        tag: data['attack-tag'],
        reaction: data.amp || data.cata || reactions[data['attack-tag'] - 17] || '',
      }
      if (hit.tag >= 17 && hit.tag <= 29) hit.transformReaction = reactions[hit.tag - 17]
      if (sharedTags.has(hit.tag)) {
        hit.shared = true
        if (Number.isInteger(data.attack_sequence) && Number.isInteger(data.trigger)) {
          hit.attackSequence = data.attack_sequence
          hit.trigger = data.trigger
        }
        // The aggregate crit flag reflects only the top contributor.
        delete hit.crit
      }
      if (team) hit.applied = []
      if (team && data.pre_damage_mods) {
        const bonuses = hitEffects({ logs: [sample.logs[position]] }, team)
        if (bonuses.length) {
          hit.bonuses = bonuses.map(({ label, detail }) => ({ label, detail }))
          effects.push(...bonuses)
        }
      }
      hits.push(hit)
      if (!pending.has(key)) pending.set(key, [])
      pending.get(key).push({ hit, position })
    } else {
      const queue = pending.get(key)
      if (!queue?.length) continue
      const { hit, position } = queue.shift()
      if (!queue.length) pending.delete(key)
      const fields = hit.shared
        ? data.melt_vape || data.amp_mult_total
          ? [...sharedFields, ...sharedAmpFields]
          : sharedFields
        : calcFields
      hit.calc = Object.fromEntries(fields.filter((k) => k in data).map((k) => [k, data[k]]))
      if (team) {
        const initialEnemy = enemyInitialFromDetails(sample, hit.target)
        hit.sources = hitSources(data, hit, team, {
          damageLog: sample.logs[position].logs,
          initialStats: initialStats.get(hit.index),
          initialEnemy,
        })
        hit.applied = appliedEffects(sample.logs[position].logs, hit, team)
        if (hit.calc.reaction_kind) addFlatReactionEffects(hit, team)
      }
      if (hit.shared) hit.contributors = getContributors(sample, position, hit, data, team, crystallize, bySequence)
    }
  }
  // Keep the recorded skill action for replay comparisons. Only a guard
  // paired with a same-frame switch is automatic (C2 can cast it on field).
  if (danicaGuards.size)
    for (const [i, move] of actions.entries()) {
      if (move.action !== 'skill' || danicaGuards.get(move.frame) !== move.index) continue
      const prev = actions[i - 1]
      move.variant =
        prev?.action === 'swap' && prev.frame === move.frame && prev.index === move.index
          ? 'danica_entry'
          : 'danica_guard'
      danicaGuards.delete(move.frame)
    }
  return { seed: sample.seed, actions, hits, ...(team ? { effects } : {}) }
}
