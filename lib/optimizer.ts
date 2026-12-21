// Propose small edits to a measured rotation. All edits are parameters of
// the trusted generator. Nothing in a log or a client request is GCSL.
import { ordinaryBurst, maxPoolFrames } from './planner.ts'
import { recoveryOptions } from './adaptive.ts'

// Preserve every already-tested timing, combo and equipment choice. A
// conditional block may not exist in a particular stance or rotation.
export function adaptiveVariants(parent, team, delay) {
  const variants = [],
    seen = new Set([parent.script])
  for (const { title, note, policy } of recoveryOptions(team, { ...parent, delay })) {
    // Catching particles can itself trigger Protect before the planned
    // return. Only burst on that handoff if the parent planned a guard Q.
    if (parent.driver !== 'danica' && policy.targets.includes('danica') && parent.script.includes('danica burst;')) {
      policy.guardBurst = true
    }
    const p = parent.adjust({ recovery: policy }, title, note)
    if (seen.has(p.script)) continue
    variants.push({ ...p, kind: 'adaptive', policy })
    seen.add(p.script)
  }
  return variants
}

// A team with two Favonius users has many variations of the same timing.
// Leave room for a team-wide check and an early catch, even when only one
// driver has made it to the top of the initial ranking.
export function shortlistAdaptive(variants: any[], budget: number) {
  if (variants.length <= budget) return variants
  const picks = []
  function pick(test) {
    const next = variants.find((v) => test(v.policy))
    if (next && !picks.includes(next)) picks.push(next)
  }
  const retries = (p) => Object.keys(p.stages).length > 0
  pick((p) => p.catch === 'critical' && !retries(p))
  pick((p) => !p.catch && p.hits === 1 && retries(p))
  pick((p) => !p.catch && p.hits === 2 && retries(p))
  pick((p) => p.catch && p.targets.length > 1 && retries(p))
  pick((p) => p.cooldown && p.finishHits === 4)
  pick((p) => p.catch === 'early')
  // Cover every holder before spending the remaining budget on more
  // attempts by the same character.
  const holders = new Set(variants.flatMap((v) => Object.keys(v.policy.stages)))
  for (const id of holders) pick((p) => p.stages[id] === 'both' && p.finishHits === 6)
  return [...new Set([...picks, ...variants])].slice(0, budget)
}

const sacrificial = new Set(['sacrificialsword', 'sacrificialgreatsword', 'sacrificialbow', 'sacrificialfragments'])
// Avoid replaying the opener of stances, multi-step skills or fixed sequences.
export const reserved = new Set([
  'durin',
  'odette',
  'fischl',
  'lauma',
  'nilou',
  'flins',
  'zibai',
  'tartaglia',
  'anastasya',
  'mitya',
  'vesna',
  'danica',
  'valeriy',
  'lohen',
  'faruzan',
  'xingqiu',
  'yaemiko',
  'skirk',
  'mavuika',
  'kinich',
  'alhaitham',
  'keqing',
  'diluc',
  'clorinde',
  'hutao',
  'kamisatoayato',
  'yoimiya',
  'varesa',
  'xilonen',
  'sandrone',
])
const auraNames = { pyro: '火', hydro: '水', cryo: '冰', electro: '雷', dendro: '草', quicken: '原激化' }
const limit = (n, max = 90) => Math.min(max, Math.max(10, Math.ceil(n / 5) * 5))
const moveBefore = (order, provider, id) => {
  const next = order.filter((k) => k !== provider)
  next.splice(next.includes(id) ? next.indexOf(id) : next.length, 0, provider)
  return next
}

// An ordinary Q missed by a few frames may have particles on the way.
// Use aggregate cast counts too: one lucky replay may show no misses.
function energyTargets(parent, feedback, team) {
  const targets = new Map()
  // A stance or an E-else-Q combo may own its readiness check. Probe the
  // generator to avoid describing a wait that would never be emitted.
  const supported = new Set(
    team
      .filter(
        ({ id }) =>
          ordinaryBurst(id) && parent.adjust({ poolQ: { id, frames: 90, deficit: 24 } }).script !== parent.script,
      )
      .map((c) => c.id),
  )
  for (const gap of feedback.energy) {
    if (!supported.has(gap.id) || targets.has(gap.id)) continue
    if ((gap.wait != null && gap.wait <= 110) || (gap.cd <= 110 && gap.particle && gap.deficit <= 30)) {
      const wait = gap.wait ?? 0
      const landing = gap.particle ? gap.particle.frame - gap.frame : 0
      targets.set(gap.id, {
        id: gap.id,
        frames: limit(Math.max(Math.min(wait, 110), gap.cd, landing) + 5, maxPoolFrames),
        deficit: Math.max(12, Math.ceil(gap.deficit)),
      })
    }
  }
  for (const { id, actions } of parent.characters) {
    if (!supported.has(id) || targets.has(id) || !actions.skill) continue
    const reset = sacrificial.has(team.find((c) => c.id === id).weapon)
    if ((actions.burst ?? 0) + 0.05 < actions.skill || reset) {
      targets.set(id, { id, frames: 90, deficit: 24 })
    }
  }
  return [...targets.values()]
}

export function timingVariants(parent, team, feedback) {
  const { driver, order, script } = parent
  const member = (id) => team.find((c) => c.id === id)
  const variants = [],
    seen = new Set([script])
  function attempt(options, label, note, kind) {
    const p = parent.adjust(options, label, note)
    if (seen.has(p.script)) return
    seen.add(p.script)
    variants.push({ ...p, kind })
  }
  const energy = energyTargets(parent, feedback, team)
  const gap = feedback.aura.find((a) => Object.hasOwn(auraNames, a.needs))
  const providers = order.map(member)
  const reset = providers
    .filter(
      (c) =>
        sacrificial.has(c.weapon) &&
        !reserved.has(c.id) &&
        script.includes('if .' + c.id + '.skill.ready') &&
        script.includes(c.id + ' skill'),
    )
    .sort((a, b) => Number(b.id === gap?.provider) - Number(a.id === gap?.provider))[0]
  const sac = reset ? { sac: reset.id } : {}
  const sacNote = reset ? reset.name + '触发祭礼重置后再补 E。' : ''
  const mainQ = energy.find((q) => q.id === gap?.provider) ?? energy.find((q) => q.id === reset?.id) ?? energy[0]
  const qNote = (q) =>
    member(q.id).name +
    '的 Q 差 ' +
    q.deficit +
    ' 点能量以内且剩余冷却不超过 ' +
    q.frames +
    ' 帧时，最多等 ' +
    q.frames +
    ' 帧再检查。'
  const setup = { ...sac, ...(mainQ && { poolQ: mainQ }) }
  const setupNote = (mainQ ? qNote(mainQ) : '') + sacNote
  if (mainQ) attempt({ poolQ: mainQ }, member(mainQ.id).name + '等 Q', qNote(mainQ), 'energy')
  if (reset) attempt(sac, reset.name + '祭礼', sacNote, 'reset')
  if (reset && mainQ) attempt(setup, '接球与祭礼', setupNote, 'energy')

  // A trigger can be an off-field support. Move the observed applier ahead
  // of that actor, or delay its action without assuming the aura survives.
  const alignments = []
  for (const a of feedback.aura) {
    if (!Object.hasOwn(auraNames, a.needs)) continue
    const { id, target, needs, provider, tag } = a
    const stage =
      id === driver && [1, 2, 3].includes(tag) ? 'chain' : tag === 6 && ordinaryBurst(id) ? 'burst' : 'entry'
    if (alignments.some((x) => x.id === id && x.stage === stage && x.needs === needs && x.target === target)) continue
    const align = { id, target, needs, stage, frames: limit(a.delay ?? 30) }
    const name = member(id).name
    const before = { entry: '起手', burst: '开 Q', chain: '开始连段' }[stage]
    const note =
      name + before + '前检查目标 ' + target + '，最多等 ' + align.frames + ' 帧补上' + auraNames[needs] + '附着。'
    attempt({ align }, name + before + '等' + auraNames[needs], note, 'aura')
    if (provider !== driver) {
      const sequence = moveBefore(order, provider, id)
      const lead = member(provider)
      attempt(
        { sequence },
        lead.name + '先手',
        lead.name + '在' + name + '前出场，尝试先挂' + auraNames[needs] + '。',
        'order',
      )
      if (lead.weaponType === 'catalyst' && !reserved.has(provider)) {
        attempt(
          { sequence, prime: { id: provider, target, needs } },
          lead.name + '补 A',
          lead.name + '离场前若目标 ' + target + ' 缺' + auraNames[needs] + '附着，补一次普攻。',
          'aura',
        )
      }
    }
    if (!alignments.length && setupNote) {
      attempt({ ...setup, align }, '接续挂元素', setupNote + note, 'combined')
    }
    if (a.delay && stage === 'chain' && !alignments.some((x) => x.stage === 'chain')) {
      // Polling stops as soon as an aura is present. Also test a later hit
      // relative to the next observed application, allowing for windup.
      for (const frames of new Set([limit(a.delay + 15), 35, 70])) {
        attempt(
          { ...setup, align: { ...align, frames, fixed: true } },
          '错峰 ' + frames + ' 帧',
          setupNote + name + before + '前等待 ' + frames + ' 帧，尝试对齐下一次附着。',
          'combined',
        )
      }
    }
    alignments.push(align)
    if (alignments.length >= 3) break
  }

  for (const q of energy) {
    if (q !== mainQ) attempt({ poolQ: q }, member(q.id).name + '等 Q', qNote(q), 'energy')
    if (['xingqiu', 'xiangling'].includes(q.id)) {
      const name = member(q.id).name
      attempt(
        { skillFirst: q.id, poolQ: q },
        name + '先 E 后 Q',
        name + '先 E 产球，再尝试开 Q。' + qNote(q),
        'battery',
      )
    }
  }
  const sink = feedback.energy.find((g) => g.deficit > 0 && ordinaryBurst(g.id))?.id ?? mainQ?.id
  if (sink) {
    const receiver = member(sink)
    const donors = providers.filter((c) => !reserved.has(c.id) && feedback.generators?.includes(c.id))
    const source =
      donors.find((c) => c.id !== sink && c.element === receiver.element) ?? donors.find((c) => c.id === sink)
    if (source)
      attempt(
        { feed: { id: sink, source: source.id, frames: 100 } },
        receiver.name + '接球',
        '连段结束时若' +
          receiver.name +
          '未满能，尝试让' +
          source.name +
          '补 E，' +
          receiver.name +
          '前台接球，最多等 100 帧。',
        'energy',
      )
  }
  // Compare the chain trigger's uptime, e.g. Shinobu's ring in Hyperbloom.
  const owner = feedback.reactions.find(
    (r) =>
      ['hyperbloom', 'burgeon', 'lunarcharged', 'aggravate', 'spread', 'melt', 'vaporize'].includes(r.reaction) &&
      r.id !== driver &&
      !reserved.has(r.id),
  )
  if (owner)
    attempt(
      { recast: owner.id },
      member(owner.id).name + '续 E',
      '主连段收尾时尝试补放' + member(owner.id).name + '的 E，延续后台反应。',
      'uptime',
    )
  if (script.includes('let startFrame')) {
    for (const periodDelta of [-30, -45, -120, 60]) {
      const delta = (periodDelta < 0 ? '缩短' : '延长') + ' ' + Math.abs(periodDelta) + ' 帧'
      attempt({ periodDelta }, '循环' + delta, '将每轮收尾普攻的目标周期' + delta + '。', 'cycle')
    }
  }
  for (const shift of [-1, 1]) {
    const action = shift < 0 ? '缩短' : '延长'
    attempt({ shift }, action + '连段', action + '主要连段，调整队友下一轮出场时机。', 'cycle')
  }
  // Even pure direct-damage teams can improve buff coverage via swaps.
  for (const [i, j] of [
    [1, 2],
    [0, 1],
    [0, 2],
  ]) {
    const sequence = [...order]
    ;[sequence[i], sequence[j]] = [sequence[j], sequence[i]]
    attempt(
      { sequence },
      '调整顺序',
      '交换' + member(order[i]).name + '和' + member(order[j]).name + '的出场顺序。',
      'order',
    )
  }
  return variants
}

// Split a bounded search budget across different kinds of edits. Without
// this pass, multiple targets or several low-energy characters can crowd
// out all the timing trials. Deduplicate across parents before budgeting.
export function shortlist(variants: any[], budget: number) {
  const groups = Map.groupBy(variants, (p) => p.kind)
  const picks = []
  for (const key of ['energy', 'aura', 'reset', 'combined', 'cycle', 'order', 'uptime', 'battery']) {
    if (groups.has(key)) picks.push(groups.get(key)[0])
  }
  if (groups.get('cycle')?.length > 1) picks.push(groups.get('cycle')[1])
  if (groups.has('combined')) picks.push(...groups.get('combined'))
  return [...new Set([...picks, ...variants])].slice(0, budget)
}
