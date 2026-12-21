// Expand a small beam of complete, executable policies. All choices made at
// runtime use live Axis conditions. A replay can suggest a branch, never grant
// an action, decide a crit or import a snippet of script.
import { ordinaryBurst } from './adaptive.ts'
import { canPrecastSkill, fieldStop, hasFieldRule } from './field-policy.ts'
import { reserved } from './optimizer.ts'
import type { PolicyFeedback } from './policy-feedback.ts'

interface Observation {
  policy: PolicyFeedback
  energy: { id: string; deficit: number }[]
  generators: string[]
}

const names = { hydro: '水', pyro: '火', electro: '雷', cryo: '冰' }
const carriesWindSet = (c) => c.element === 'anemo' && c.sets?.filter((s) => s === 'viridescentvenerer').length === 2
const unique = <T>(xs: T[]) => [...new Set(xs)]
// Only these normal-energy stances depend on a burst. A skill carry
// with an empty gauge should still use E and generate particles normally.
const burstStance = new Set([
  'aratakiitto',
  'cyno',
  'kaveh',
  'noelle',
  'raidenshogun',
  'razor',
  'sangonomiyakokomi',
  'sethos',
  'xiao',
])

// Skills that enter a swap-cancelled stance cannot in general be used to
// prime an aura. Bow stance entry itself can apply Hydro before swapping.
function primeAction(c, empty: boolean) {
  if (c.weaponType === 'catalyst' && !reserved.has(c.id)) return 'attack'
  if (canPrecastSkill(c.id) && (!reserved.has(c.id) || c.id === 'tartaglia')) return 'skill'
  if (!empty && ordinaryBurst(c.id) && !['danica', 'anastasya', 'mitya', 'valeriy', 'vesna', 'kinich'].includes(c.id))
    return 'burst'
}

function proposals(parent, team, observed: Observation, empty: Set<string>, frames: number) {
  const { driver, order, script } = parent
  const member = (id) => team.find((c) => c.id === id)
  const main = member(driver)
  const { swirls, refresh, field } = observed.policy
  const guard = hasFieldRule(driver)
  const protectedStart = order.includes('danica')
  const guarded = guard ? { field: { guard: true } } : {}
  const variants = []
  const tried = new Set([script])
  const edits = parent.edits ?? []
  function add(group: string, patch, label: string, note: string) {
    // A composition may keep the previous opening, order or exit trigger,
    // never silently replace one while retaining its old description.
    if (edits.some((k) => Object.hasOwn(patch, k))) return
    const plan = parent.adjust(patch, label, note)
    if (tried.has(plan.script)) return
    // Some special techniques own the full turn and cannot be interrupted.
    if (patch.field && !plan.script.includes(fieldStop(driver, patch.field))) return
    tried.add(plan.script)
    variants.push({ ...plan, kind: 'policy', group, edits: [...edits, ...Object.keys(patch)] })
  }
  const fullGuard = edits.includes('field') ? {} : guarded
  const wind = order.map(member).find(carriesWindSet) ?? (carriesWindSet(main) ? main : undefined)
  const gaps = swirls.filter(
    (g) => Object.hasOwn(names, g.element) && Number.isInteger(g.target) && g.target >= 1 && g.target <= 3,
  )
  if (wind) {
    // Consider each valuable element even when a different element was the
    // only Swirl seen in the trace. A turn can start on residual aura too.
    for (const element of unique(gaps.map((g) => g.element)).slice(0, 2)) {
      const gap = gaps.find((g) => g.element === element)
      const providers = gap.providers.map(member).filter((c) => c && c.element === element && c.id !== wind.id)
      const source = providers.find((c) => c.id !== driver) ?? providers[0]
      const name = names[element]
      if (wind.id === driver) {
        if (source && order.at(-1) !== source.id) {
          const sequence = [...order.filter((id) => id !== source.id), source.id]
          add('swirl-' + element, { sequence }, '尝试扩' + name, `让${source.name}在${main.name}入场前尝试挂${name}。`)
        }
        continue
      }
      const sequence = unique([...(source && source.id !== driver ? [source.id] : []), wind.id, ...order])
      const lead = source?.id === driver && !protectedStart && primeAction(main, empty.has(driver))
      const setup = lead ? { opening: { id: driver, action: lead } } : {}
      const action = { burst: 'Q', skill: 'E', attack: '普攻' }[lead]
      const note = lead
        ? `开局仅一次尝试用${main.name}${action}挂${name}，随后让${wind.name}扩散。`
        : `让${wind.name}尝试扩散${name}，后续轮转也可利用残留附着。`
      const reordered = sequence.join() !== order.join()
      if (lead || reordered) add('swirl-' + element, { ...fullGuard, ...setup, sequence }, '尝试扩' + name, note)
      if (lead && reordered)
        add('residual', { ...fullGuard, sequence }, '利用残留附着', `让${wind.name}提前出场，尝试利用上轮残留元素。`)
      // Revisit the carrier on the *other* element, with no blind wait.
      const other = gaps.find(
        (g) => g.element !== element && g.providers.some((id) => order.includes(id) && id !== wind.id),
      )
      const after = other?.providers.find(
        (id) => order.includes(id) && id !== wind.id && member(id).element === other.element,
      )
      if (after && sequence.indexOf(after) > sequence.indexOf(wind.id)) {
        const swirl = {
          id: wind.id,
          after,
          target: other.target,
          element: other.element,
          normal: wind.weaponType === 'catalyst',
        }
        add(
          'double',
          { ...fullGuard, ...setup, sequence, swirl },
          '尝试双扩散',
          note + `目标 ${other.target} 仍有${names[other.element]}附着且缺少对应减抗时，再尝试扩散。`,
        )
      }
    }
  }

  if (guard) add('stance', guarded, '强化结束退场', '检查站场强化，失效时提前结束连段和收尾补打。')

  // Target a real deficit. An empty start can use a different first caster
  // and a different receiver, without repeating the opener on every loop.
  const hungry = unique(observed.energy.filter((e) => e.deficit > 0).map((e) => e.id))
    .filter((id) => ordinaryBurst(id) && member(id) && script.includes(id + ' burst;'))
    .sort((a, b) => Number(empty.has(b)) - Number(empty.has(a)))
  if (!protectedStart && empty.size) {
    const sources = observed.generators.map(member).filter((c) => c && !reserved.has(c.id) && canPrecastSkill(c.id))
    for (const receiver of hungry.filter((id) => empty.has(id) && !reserved.has(id)).slice(0, 2)) {
      const target = member(receiver)
      const source =
        sources.find((c) => c.id !== receiver && c.element === target.element) ??
        sources.find((c) => c.id === receiver) ??
        sources[0]
      if (!source) continue
      add(
        'battery',
        { opening: { id: source.id, action: 'skill', receiver } },
        target.name + '开局接球',
        `开局${source.name}先用 E，${target.name}尝试前台接球，实际就绪才开 Q。`,
      )
    }
  }
  if (
    burstStance.has(driver) &&
    script.includes('.' + driver + '.burst.ready') &&
    (empty.has(driver) || hungry.includes(driver))
  ) {
    for (const n of [6, 3])
      add(
        'rebuild',
        { rebuild: n },
        '缺能短打 ' + n + ' A',
        `${main.name}入场时若爆发还缺能，先普攻 ${n} 次再回到队友轮转。`,
      )
  }

  // Supports may have finished their animations long before the carry
  // arrived. Delay a short effect, or return only when a recast is possible.
  for (const gap of refresh.slice(0, 2)) {
    const id = gap.id
    if (!order.includes(id) || id === 'danica') continue
    const name = member(id).name
    const sequence = [...order.filter((x) => x !== id), id]
    if (sequence.join() !== order.join())
      add('late', { sequence }, name + '后置', `让${name}靠近站场连段出场，减少铺场消耗的增益时间。`)
    if (!gap.key || !field.frames) continue
    const oz = gap.key === '.fischl.oz-duration'
    if (oz)
      add(
        'uptime',
        { ozWindow: field.frames },
        '奥兹提前续场',
        `奥兹剩余时间短于观测站场时长 ${field.frames} 帧时，尝试用已就绪的 E 或 Q 续场。`,
      )
    const available = ['skill', 'burst']
      .filter((action) => gap.ready.includes('.' + id + '.' + action + '.ready') && script.includes(id + ' ' + action))
      .map((action) => '.' + id + '.' + action + '.ready')
    if (!available.length) continue
    const exit = `f() - fieldStart >= ${Math.floor(field.frames / 2)} && .${id}.swap.ready && ${gap.key} == 0 && (${available.join(' || ')})`
    add(
      'refresh',
      { field: { guard, exit } },
      '回切' + name,
      `轮转中检查${name}的效果，失效且可换人补技能时提前结束站场连段。`,
    )
  }
  // Do not budget another whole setup if only a short damage window is left.
  if (!protectedStart)
    add('finish', { finishAt: frames - 240 }, '收尾抢攻', '最后 4 秒若站场角色的战技或爆发已就绪，跳过新一轮辅助铺场。')
  // Give different elements and a live handoff a chance before spending
  // the remaining slots on more versions of the same opener.
  const priority = (v: any) =>
    v.group.startsWith('swirl-') ? 0 : ['stance', 'refresh', 'battery'].includes(v.group) ? 1 : 2
  return variants.sort((a, b) => priority(a) - priority(b))
}

// Retain each competing driver. In the second expansion keep two distinct
// promising policies, including an alternative setup when available. Keep
// the original scripts in the final ranking even if no child improves them.
export function policyRound(
  ranked,
  team,
  observations: Map<string, Observation>,
  empty: Set<string>,
  frames: number,
  deep: boolean,
  round: number,
  seen: Set<string>,
) {
  const picked = []
  const local = new Set(seen)
  const groups = Map.groupBy<string, any>(ranked, (p) => p.driver)
  for (const [rank, [driver, rows]] of [...groups].entries()) {
    const feedback = observations.get(driver)
    if (!feedback) continue
    // Give every driver a first chance. In normal mode expand the second
    // generation only on the leader, to bound the number of full trials.
    const budget = round ? (deep ? 6 : rank === 0 ? 4 : 0) : deep ? 10 : rank === 0 ? 8 : 1
    if (!budget) continue
    const leaders = round ? rows.filter((p) => p.kind === 'policy') : rows
    const first = leaders[0]
    if (!first) continue
    const other = leaders.find((p) =>
      round
        ? p.group !== first.group
        : p.order.join() !== first.order.join() || p.title.split(' · ')[0] !== first.title.split(' · ')[0],
    )
    const beams = [first, budget >= 3 && other].filter(Boolean).map((p) => {
      const list = proposals(p, team, feedback, empty, frames).filter((x) => !local.has(x.script))
      // Don't spend every slot on the same kind of edit.
      return [...new Set([...Map.groupBy(list, (v) => v.group).values()].map((g) => g[0]).concat(list))]
    })
    for (let i = 0; i < budget; i++) {
      const beam = i % 3 === 2 && beams[1]?.length ? beams[1] : beams[0].length ? beams[0] : beams[1]
      if (!beam?.length) break
      const next = beam.shift()
      if (local.has(next.script)) {
        i--
        continue
      }
      local.add(next.script)
      picked.push(next)
    }
  }
  return picked
}
