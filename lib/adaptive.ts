import { guardReady } from './shields.ts'

// Only trusted planner ids and fixed policy parameters reach this generator.
// These conditions run *inside* each simulated rotation. Observations from
// the previous seed never decide whether to attack or who picks up a batch.
const special = new Set(['mavuika', 'skirk', 'flins', 'varesa'])
export const ordinaryBurst = (id) => !special.has(id)
export const favoniusWeapons = new Set([
  'favoniuscodex',
  'favoniusgreatsword',
  'favoniuslance',
  'favoniussword',
  'favoniuswarbow',
])
const favonius = favoniusWeapons
const favoniusRetryLine =
  /^\s*if\s+\.([a-z0-9_]+)\.onfield\s*&&\s*\.\1\.status\.favonius-cd\s*==\s*0\b[^{\n]*\{\s*(?:print\([^)]*\);\s*)?\1\s+attack;\s*\}\s*$/

/**
 * Strips Favonius normal-attack retry lines for characters who no longer hold
 * a Favonius weapon. Without a Favonius weapon `.holder.status.favonius-cd`
 * remains 0 forever and would otherwise trigger pointless normal attacks.
 */
export function stripInactiveFavonius(script: string, team: { id: string; weapon: string }[]) {
  const holders = new Set(team.filter((c) => favoniusWeapons.has(c.weapon)).map((c) => c.id))
  const removed = new Set<string>()
  const kept: string[] = []
  for (const line of script.split('\n')) {
    const match = favoniusRetryLine.exec(line)
    if (match && !holders.has(match[1])) {
      removed.add(match[1])
      continue
    }
    kept.push(line)
  }
  return {
    script: kept.join('\n').trim(),
    removedFavonius: [...removed],
  }
}
const unlocked = (id) => '.' + id + '.status.anastasya-sealed == 0 && '
const available = (id, holder) => `.${id}.energy + .${id}.${id === holder ? 'incoming' : 'incomingoff'}`
// Capture the decision frame, before animation / switch delays. Both
// engines store print() in the per-run log, separate from action events.
const mark = (kind, id) =>
  `print("recovery ${kind} ${id} ", .${id}.energy, " ", .${id}.energymax, " ", .${id}.incoming);`
export function recoveryLog(logs, team) {
  const records = []
  for (const { event, msg, frame } of logs) {
    if (event !== 'user' || !msg.startsWith('recovery ')) continue
    const [, kind, id, ...stats] = msg.split(' ')
    const index = team.findIndex((c) => c.id === id)
    const [energy, max, incoming] = stats.map(Number)
    if (index >= 0 && [energy, max, incoming].every(Number.isFinite))
      records.push({ frame, index, kind, energy, max, incoming })
  }
  return records
}

// A new normal can itself proc a weapon, generate flat energy or leave
// the player in hitlag. Read all guards again before the next attempt.
export function retryAttack(policy, holder, stage) {
  const phase = policy?.stages[holder]
  if (phase !== stage && phase !== 'both') return ''
  const needs = policy.targets.map((id) => `(${unlocked(id)}${available(id, holder)} < .${id}.energymax)`).join(' || ')
  if (!needs) return ''
  const test = `.${holder}.onfield && .${holder}.status.favonius-cd == 0 && (${needs})`
  const count = stage === 'exit' && phase === 'both' ? policy.exitHits : policy.hits
  return Array(count)
    .fill(`if ${test} { ${mark('favonius', holder)} ${holder} attack; }`)
    .join('\n')
}

// Flat normal-attack recovery is probabilistic. Never count it before it
// happens or chase a large deficit. Only retry a near-ready ordinary burst.
export function lastChance(policy, id) {
  if (policy?.finish !== id || !ordinaryBurst(id)) return ''
  const c = '.' + id
  const pending = `${c}.energy + ${c}.incoming`
  const canTry = `${c}.onfield && ${c}.burst.cd == 0 && ${pending} < ${c}.energymax && ${pending} + 2 >= ${c}.energymax`
  return Array(policy.finishHits ?? 2)
    .fill(`if ${canTry} { ${mark('finish', id)} ${id} attack; }`)
    .join('\n')
}

// A critical catch matters if being on field can fill an otherwise short
// burst. No particle in flight => no anticipatory swap or free wait. Only
// one receiver can take the field at each handoff. The engine still owns
// the swap, ER at pickup, burst cooldown, hitlag and actual energy.
export function handoff(policy, holder) {
  if (!policy?.catch) return ''
  const choices = policy.targets.filter((id) => id !== holder)
  return choices
    .map((id) => {
      const c = '.' + id
      const need = `${c}.energy + ${c}.incomingoff < ${c}.energymax`
      const canFill = policy.catch === 'early' ? '' : ` && ${c}.energy + ${c}.incoming >= ${c}.energymax`
      const guard = policy.guardBurst && id === 'danica'
      const ready = guard ? ' && ' + guardReady : ''
      const follow = guard
        ? '\n  if .danica.status.danica-maid-defend > 0 && .danica.burst.ready { danica burst; }'
        : ''
      return `if .${holder}.onfield && ${unlocked(id)}${c}.swap.ready && ${c}.arrival > ${policy.delay} && ${need}${canFill}${ready} {
  ${mark('swap', id)}
  ${id} swap;
  if ${c}.arrival > 0 && ${c}.energy < ${c}.energymax { wait(${c}.arrival); }${follow}
}`
    })
    .join(' else ')
}

export function leaveTurn(policy, holder) {
  return [retryAttack(policy, holder, 'exit'), handoff(policy, holder)].filter(Boolean).join('\n')
}

// If a queued batch could finish this Q, wait up to 120 frames across
// batches. Test readiness again outside this block before actually casting.
export function awaitPickup(policy, id) {
  if (!policy?.catch || !policy.receivers.includes(id)) return ''
  const c = '.' + id
  return `if ${unlocked(id)}${c}.energy < ${c}.energymax && ${c}.arrival > 0 && ${c}.energy + ${c}.incoming >= ${c}.energymax && ${c}.burst.cd <= 120 && (${c}.onfield || (${c}.swap.ready && ${c}.arrival > ${policy.delay})) {
  ${mark('pickup', id)}
  if ${c}.onfield == 0 { ${id} swap; }
  for let land = 0; land < 24; land = land + 1 {
    if ${c}.energy >= ${c}.energymax || ${c}.arrival == 0 { break; }
    wait(5);
  }
}`
}

// A normal may just have generated a new batch. Forecast *after* the last
// attack, then wait only for a short remaining cooldown with a full gauge.
export function prepareBurst(policy, id) {
  const c = '.' + id
  const wait =
    policy?.finish === id &&
    policy.cooldown &&
    ordinaryBurst(id) &&
    `if ${c}.onfield && ${c}.energy >= ${c}.energymax && ${c}.burst.cd > 0 && ${c}.burst.cd <= ${policy.cooldown} { ${mark('cd', id)} wait(${c}.burst.cd); }`
  return [retryAttack(policy, id, 'before'), lastChance(policy, id), awaitPickup(policy, id), wait]
    .filter(Boolean)
    .join('\n')
}

export function recoveryOptions(team: any[], { driver, order, script, delay }: any) {
  const byId = new Map(team.map((c) => [c.id, c]))
  const name = (id) => byId.get(id).name
  const ids = [driver, ...order]
  const bursts = new Set([...script.matchAll(/\b(\w+) burst;/g)].map((m) => m[1]))
  const targets = ids.filter((id) => ordinaryBurst(id) && bursts.has(id))
  if (!targets.length) return []
  const holders = ids.filter((id) => favonius.has(byId.get(id).weapon))
  const main = targets[0]
  const options = []
  function add(stages, hits = 1, catchMode = '', all = false, finishHits = 0, exitHits = hits, cooldown = 0) {
    const actions = Object.entries(stages)
    const focus = all ? targets : [main]
    const target = focus.length > 1 ? '任一计划开 Q 的队员' : name(main)
    const phases = actions.map(
      ([id, when]) =>
        name(id) +
        (when === 'exit'
          ? '离场前最多补 ' + hits + ' A'
          : when === 'before'
            ? '检查 Q 前最多补 ' + hits + ' A'
            : '检查 Q 前最多补 ' + hits + ' A，离场前最多补 ' + exitHits + ' A'),
    )
    const retry = actions.length
      ? '计入在途球后，若' + target + '仍缺能量，且持有者在场、西风可触发，' + phases.join('，') + '。每击后重新判断。'
      : ''
    const swap = catchMode
      ? (catchMode === 'early' ? '缺能时尝试提前切人接球。' : '仅在前台接球预计能补满、后台不够时尝试提前切人。') +
        '预计能靠在途球补满时，开 Q 前最多等 120 帧。'
      : ''
    const limit = finishHits
      ? name(main) +
        '在场且 Q 冷却结束、计入在途球后仍缺 2 点以内时，最多补 ' +
        finishHits +
        ' 次普攻。' +
        (cooldown ? '满能时可等最多 ' + cooldown + ' 帧冷却。' : '')
      : ''
    const title = [
      actions.length &&
        '西风补 A · ' +
          actions
            .map(
              ([id, s]) =>
                name(id) +
                (s === 'exit'
                  ? '离场×' + hits
                  : s === 'before'
                    ? 'Q 前×' + hits
                    : 'Q 前×' + hits + '、离场×' + exitHits),
            )
            .join(' / '),
      actions.length && focus.length > 1 && '全队查能量',
      catchMode && (catchMode === 'early' ? '提前接球' : '接球补满'),
      finishHits && '临界补 A×' + finishHits,
      cooldown && '等冷却',
    ]
      .filter(Boolean)
      .join(' · ')
    options.push({
      title,
      note: retry + swap + limit,
      policy: {
        stages,
        hits,
        exitHits,
        catch: catchMode,
        delay,
        targets: focus,
        receivers: targets,
        finish: finishHits ? main : null,
        finishHits,
        cooldown,
      },
    })
  }
  const stages = (when) => Object.fromEntries(holders.map((id) => [id, when]))
  if (holders.length) {
    add(stages('exit'), 2)
    add(stages('exit'), 1)
  }
  add({}, 1, 'critical', true)
  if (holders.length) {
    for (const [n, exit] of [
      [2, 1],
      [4, 2],
      [6, 2],
      [3, 1],
      [4, 1],
      [2, 2],
    ]) {
      for (const id of holders) {
        add({ ...stages('exit'), [id]: 'both' }, 2, 'critical', false, n, exit, n > 2 ? 90 : 0)
      }
    }
    add(stages('exit'), 2, 'critical', true)
    add(stages('both'), 2, '', false, 2)
    for (const id of holders) add({ ...stages('exit'), [id]: 'both' }, 2, '', false, 2, 1)
    add(stages('before'), 1)
    if (holders.length > 1) {
      for (const id of holders) add({ [id]: 'exit' }, 2)
      for (const id of holders) add({ ...stages('exit'), [id]: 'before' }, 1)
    }
    add(stages('exit'), 1, '', true)
    add(stages('before'), 2)
    add(stages('exit'), 2, '', false, 2)
    add(stages('both'), 1, 'critical', true)
    add(stages('exit'), 2, 'early')
    for (const id of holders) {
      add({ [id]: 'exit' }, 1)
      add({ [id]: 'before' }, 1)
    }
  }
  add({}, 1, 'early')
  add({}, 1, '', false, 2)
  add({}, 1, 'critical', true, 3, 1, 60)
  return options
}
