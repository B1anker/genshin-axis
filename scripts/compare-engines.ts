import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import catalog from '../public/catalog.json' with { type: 'json' }
import { usesExtension } from '../public/roster.ts'
import { initial, presets } from '../public/settings.ts'
import { annotateHits } from '../lib/aura.ts'
import { prepare } from '../lib/config.ts'
import { summary } from '../lib/engine.ts'
import { plans } from '../lib/planner.ts'
import { parseSample } from '../lib/sample.ts'
import { version } from './setup.ts'
import { standardBinaries } from './trace.ts'
import { revision, rosterBinaries } from './kqm.ts'

const exec = promisify(execFile)

export interface EnginePair {
  runner: string
  observer?: string | null
}

export interface ComparisonCaseInput {
  id: string
  name: string
  originalRoute: 'standard' | 'kqm'
  driver: string
  title: string
  config: string
  sha256: string
  team: any[]
}

export const sha256Text = (text: string) => createHash('sha256').update(text).digest('hex')
export const sha256File = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')

export function parsePartyFromConfig(config: string) {
  const map = new Map<string, { id: string; weapon?: string; sets: string[]; cons?: number; level?: number; element?: string; name?: string }>()
  for (const [, id, consStr, lvlStr] of config.matchAll(/^([a-z0-9]+) char lvl=(\d+)\/\d+ cons=(\d+)/gm)) {
    const meta = catalog.characters.find(c => c.id === id)
    map.set(id, { id, sets: [], cons: Number(consStr), level: Number(lvlStr), element: meta?.element, name: meta?.name ?? id })
  }
  for (const [, id, kind, gear] of config.matchAll(/^([a-z0-9]+) add (weapon|set)="([a-z0-9]+)"/gm)) {
    const row = map.get(id)
    if (!row) continue
    if (kind === 'weapon') row.weapon = gear
    else row.sets.push(gear)
  }
  return [...map.values()]
}

export function loadCases(packDir?: string): ComparisonCaseInput[] {
  if (packDir) {
    const baselinePath = join(packDir, 'baseline.json')
    if (existsSync(baselinePath)) {
      const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
      return baseline.cases.map((c: any) => {
        const config = readFileSync(join(packDir, c.file), 'utf8')
        const hash = sha256Text(config)
        if (c.sha256 && c.sha256 !== hash) {
          throw Error(`输入哈希不匹配 ${c.id} (${c.file}): expected ${c.sha256}, got ${hash}`)
        }
        const team = c.state?.team
          ? c.state.team.map((m: any) => ({ ...catalog.characters.find(ch => ch.id === m.id), ...m }))
          : parsePartyFromConfig(config)
        return {
          id: c.id,
          name: c.name,
          originalRoute: usesExtension(team, catalog) ? 'kqm' : 'standard',
          driver: c.driver ?? '',
          title: c.title ?? '',
          config,
          sha256: hash,
          team,
        }
      })
    }
  }
  return Object.keys(presets).map((name, idx) => {
    const id = String(idx + 1).padStart(2, '0')
    const state = { ...initial(catalog, name), duration: 60, iterations: 160 }
    const { team, base } = prepare(state)
    const plan = plans(team, false)[0]
    const config = base + plan.script + '\n'
    return {
      id,
      name,
      originalRoute: usesExtension(team, catalog) ? 'kqm' : 'standard',
      driver: plan.driver,
      title: plan.title,
      config,
      sha256: sha256Text(config),
      team,
    }
  })
}

export async function runBatchEngine(runnerPath: string, config: string, firstSeed = 1) {
  const dir = await mkdtemp(join(tmpdir(), 'teyvat-cmp-batch-'))
  try {
    await writeFile(join(dir, 'team.txt'), config)
    await exec(runnerPath, ['batch', String(firstSeed)], { cwd: dir, timeout: 45000, windowsHide: true })
    const raw = JSON.parse(await readFile(join(dir, 'out.json'), 'utf8'))
    const s = summary(raw)
    return {
      ok: true as const,
      mean: s.dps,
      sd: s.sd,
      total: s.total,
      q1: s.q1,
      q3: s.q3,
      n: s.iterations,
      seconds: s.duration,
      seedRange: [firstSeed, firstSeed + s.iterations - 1] as [number, number],
      warnings: s.warnings,
      incomplete: s.incomplete,
      chars: s.characters.map((c: any) => ({
        id: c.id,
        dps: c.dps,
        field: c.field,
        burst: c.actions.burst ?? 0,
        actions: c.actions,
        reactions: c.reactions,
        sources: c.sources,
      })),
    }
  } catch (e: any) {
    const detail = (e.stderr || e.stdout || e.message || '').trim().split('\n').slice(0, 3).join(' ')
    return { ok: false as const, error: detail.slice(0, 320) || '引擎执行失败' }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function runObserverSeed(observerPath: string, config: string, seed = 1) {
  const dir = await mkdtemp(join(tmpdir(), 'teyvat-cmp-obs-'))
  try {
    await writeFile(join(dir, 'team.txt'), config)
    await exec(observerPath, [String(seed)], { cwd: dir, timeout: 45000, windowsHide: true })
    return JSON.parse(await readFile(join(dir, 'trace.json'), 'utf8'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function relClose(a?: number, b?: number, rel = 1e-4, abs = 1e-2) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return a === b
  return Math.abs(a - b) <= Math.max(abs, rel * Math.max(Math.abs(a), Math.abs(b)))
}

function modsEqual(a: Record<string, number> = {}, b: Record<string, number> = {}) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const k of keys) {
    if (!relClose(a[k] ?? 0, b[k] ?? 0, 1e-4, 1e-4)) return false
  }
  return true
}

// Chronological sequence alignment per (actor, target, ability) without using damage size.
function alignGroupHits(stdHits: any[], kqmHits: any[]) {
  const n = stdHits.length
  const m = kqmHits.length
  const skip = 25 // frame penalty for unmatched hit
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  for (let i = 0; i <= n; i++) dp[i][0] = i * skip
  for (let j = 0; j <= m; j++) dp[0][j] = j * skip
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const dt = Math.abs(stdHits[i - 1].frame - kqmHits[j - 1].frame)
      dp[i][j] = Math.min(dp[i - 1][j] + skip, dp[i][j - 1] + skip, dp[i - 1][j - 1] + dt)
    }
  }
  const out: [any | null, any | null][] = []
  for (let i = n, j = m; i > 0 || j > 0;) {
    if (j > 0 && i > 0 && dp[i][j] === dp[i - 1][j - 1] + Math.abs(stdHits[i - 1].frame - kqmHits[j - 1].frame)) {
      out.push([stdHits[--i], kqmHits[--j]])
    } else if (i > 0 && (!j || dp[i][j] === dp[i - 1][j] + skip)) {
      out.push([stdHits[--i], null])
    } else {
      out.push([null, kqmHits[--j]])
    }
  }
  return out.reverse()
}

function summarizeTimelineEvents(sample: any, team: any[]) {
  const actor = (idx: number) => team[idx]?.id ?? String(idx)
  const items = [
    ...sample.actions.map((a: any, seq: number) => ({
      frame: a.frame,
      seq,
      type: 'action',
      actor: actor(a.index),
      label: a.action,
    })),
    ...sample.hits.map((h: any, seq: number) => ({
      frame: h.frame,
      seq: 10000 + seq,
      type: 'hit',
      actor: actor(h.index),
      label: h.ability,
      target: h.target,
      reaction: h.reaction || undefined,
      damage: Number(h.damage.toFixed(2)),
      crit: h.crit,
    })),
  ]
  return items.sort((a, b) => a.frame - b.frame || a.seq - b.seq)
}

function contextAround(events: any[], frame: number, radius = 4) {
  let pivot = events.findIndex(e => e.frame >= frame)
  if (pivot < 0) pivot = events.length
  return {
    before: events.slice(Math.max(0, pivot - radius), pivot),
    atOrAfter: events.slice(pivot, pivot + radius),
  }
}

interface ActionResourceSnapshot {
  energy: number | null
  needEnergy: number | null
  maxEnergy: number | null
  energyOk: boolean
  cdLeft: number
  charges: number
  ready: boolean
}

function normalizeCooldownType(actionName: string): string {
  if (actionName === 'hold' || actionName.startsWith('unseal')) return 'skill'
  if (actionName === 'final') return 'charge'
  return actionName
}

function readBurstStateEnteringFrame(trace: any, charIndex: number, checkFrame: number): any | null {
  const sameFrameDecision = (trace.decisions ?? []).find(
    (d: any) => d.index === charIndex && d.frame === checkFrame
  )
  if (sameFrameDecision) return sameFrameDecision

  const series = trace.bursts?.[charIndex]
  if (Array.isArray(series) && series.length > 0) {
    let chosen: any = null
    for (const entry of series) {
      if (entry.frame < checkFrame || (checkFrame === 0 && entry.frame === 0)) chosen = entry.data
      else break
    }
    if (chosen) return chosen
  }

  let fallbackDecision: any = null
  for (const d of trace.decisions ?? []) {
    if (d.index !== charIndex) continue
    if (d.frame < checkFrame && !d.cast) fallbackDecision = d
  }
  return fallbackDecision
}

export function inspectActionResources(
  trace: any,
  charIndex: number,
  actionName: string,
  checkFrame: number
): ActionResourceSnapshot {
  const cdType = normalizeCooldownType(actionName)
  const burstSnap = readBurstStateEnteringFrame(trace, charIndex, checkFrame)

  let cdEvt: any = null
  for (const e of trace.logs ?? []) {
    if (e.event !== 'cooldown' || e.char_index !== charIndex || e.logs?.type !== cdType) continue
    const isTriggeredOnFrame = e.frame === checkFrame && String(e.msg ?? '').endsWith('cooldown triggered')
    if (e.frame < checkFrame || (e.frame === checkFrame && !isTriggeredOnFrame)) {
      cdEvt = e
    }
  }

  let cdLeft = 0
  let charges = 1
  if (cdEvt) {
    const queueHead = cdEvt.logs?.cooldown_queue
      ? Number(String(cdEvt.logs.cooldown_queue).split(',')[0]) || 0
      : 0
    const rawDur = typeof cdEvt.logs?.expiry === 'number' ? cdEvt.logs.expiry : queueHead
    const expiryFrame = rawDur > 0 ? cdEvt.frame + rawDur : 0
    charges = typeof cdEvt.logs?.charges_remain === 'number' ? cdEvt.logs.charges_remain : expiryFrame > checkFrame ? 0 : 1
    if (charges === 0 && expiryFrame > 0 && expiryFrame <= checkFrame) charges = 1
    cdLeft = charges > 0 ? 0 : Math.max(0, expiryFrame - checkFrame)
  }

  if (cdType === 'burst' && burstSnap) {
    const until = Number(burstSnap.until ?? 0)
    let burstCharges = typeof burstSnap.charges === 'number' ? burstSnap.charges : until > checkFrame ? 0 : 1
    if (burstCharges === 0 && until > 0 && until <= checkFrame) burstCharges = 1
    const burstCdLeft = burstCharges > 0 ? 0 : Math.max(0, until - checkFrame)
    const energy = Number(burstSnap.value ?? 0)
    const needEnergy = Number(burstSnap.need ?? burstSnap.max ?? 0)
    const maxEnergy = Number(burstSnap.max ?? needEnergy)
    const energyOk = energy + 1e-6 >= needEnergy
    const ready = energyOk && burstCdLeft === 0 && burstCharges > 0
    return {
      energy,
      needEnergy,
      maxEnergy,
      energyOk,
      cdLeft: burstCdLeft,
      charges: burstCharges,
      ready,
    }
  }

  return {
    energy: burstSnap && Number.isFinite(burstSnap.value) ? Number(burstSnap.value) : null,
    needEnergy: cdType === 'burst' ? 0 : null,
    maxEnergy: burstSnap && Number.isFinite(burstSnap.max) ? Number(burstSnap.max) : null,
    energyOk: true,
    cdLeft,
    charges,
    ready: cdLeft === 0 && charges > 0,
  }
}

export function findFirstDivergence(stdTrace: any, kqmTrace: any, team: any[]) {
  const stdSample = parseSample(stdTrace, team)
  const kqmSample = parseSample(kqmTrace, team)
  annotateHits(stdSample.hits, stdTrace)
  annotateHits(kqmSample.hits, kqmTrace)
  const actorId = (idx: number) => team[idx]?.id ?? `slot${idx}`

  const candidates: Array<{
    frame: number
    priority: number
    stage: string
    actor: string
    ability: string
    detail: string
    standard: any
    kqm: any
    checks?: any
  }> = []

  // 1 & 2. Actions (按键/释放时间/动作锁定) + Independent Resource/CD checks (能量/冷却/可用次数)
  const maxActions = Math.max(stdSample.actions.length, kqmSample.actions.length)
  for (let i = 0; i < maxActions; i++) {
    const a = stdSample.actions[i]
    const b = kqmSample.actions[i]
    if (!a || !b || a.frame !== b.frame || a.index !== b.index || a.action !== b.action) {
      const frame = Math.min(a?.frame ?? Infinity, b?.frame ?? Infinity)
      const primary = (a && a.frame === frame ? a : b)!
      let checkChar = primary.index
      let checkAction = primary.action
      let checkStd = inspectActionResources(stdTrace, checkChar, checkAction, frame)
      let checkKqm = inspectActionResources(kqmTrace, checkChar, checkAction, frame)

      const hasResourceGateMismatch = (s: ActionResourceSnapshot, k: ActionResourceSnapshot) =>
        s.energyOk !== k.energyOk || (s.cdLeft > 0) !== (k.cdLeft > 0) || (s.charges > 0) !== (k.charges > 0)

      // When two different actions were chosen on the same frame (e.g. swap to cast Q vs stay on field),
      // also check any character whose burst readiness condition was evaluated on this frame.
      if (!hasResourceGateMismatch(checkStd, checkKqm) && (!a || !b || a.index !== b.index || a.action !== b.action)) {
        const checkedIndices = new Set<number>([
          ...(stdTrace.decisions ?? []).filter((d: any) => d.frame === frame).map((d: any) => d.index),
          ...(kqmTrace.decisions ?? []).filter((d: any) => d.frame === frame).map((d: any) => d.index),
        ])
        for (const idx of checkedIndices) {
          const sB = inspectActionResources(stdTrace, idx, 'burst', frame)
          const kB = inspectActionResources(kqmTrace, idx, 'burst', frame)
          if (hasResourceGateMismatch(sB, kB)) {
            checkChar = idx
            checkAction = 'burst'
            checkStd = sB
            checkKqm = kB
            break
          }
        }
      }

      const sameMoveShifted = Boolean(a && b && a.index === b.index && a.action === b.action && a.frame !== b.frame)
      let cause: 'energy' | 'cooldown' | 'charges' | 'action_lock' | 'action_order'
      let stage: string
      let priority: number
      if (checkStd.energyOk !== checkKqm.energyOk) {
        cause = 'energy'
        stage = 'resource_cd'
        priority = 2
      } else if ((checkStd.cdLeft > 0) !== (checkKqm.cdLeft > 0)) {
        cause = 'cooldown'
        stage = 'resource_cd'
        priority = 2
      } else if ((checkStd.charges > 0) !== (checkKqm.charges > 0)) {
        cause = 'charges'
        stage = 'resource_cd'
        priority = 2
      } else if (sameMoveShifted) {
        cause = 'action_lock'
        stage = 'action_lock'
        priority = 1
      } else {
        cause = 'action_order'
        stage = 'action'
        priority = 1
      }

      const prev = i > 0 ? stdSample.actions[i - 1] : null
      const fmtEnergy = (snap: ActionResourceSnapshot) =>
        snap.energy !== null
          ? `${Number(snap.energy.toFixed(2))}/${snap.needEnergy ?? snap.maxEnergy ?? 0}`
          : null
      const checks = {
        cause,
        targetActor: actorId(checkChar),
        targetAction: checkAction,
        castFrame: { standard: a?.frame ?? null, kqm: b?.frame ?? null },
        energy: {
          standard: fmtEnergy(checkStd),
          kqm: fmtEnergy(checkKqm),
          standardOk: checkStd.energyOk,
          kqmOk: checkKqm.energyOk,
        },
        cooldown: { standard: checkStd.cdLeft, kqm: checkKqm.cdLeft },
        charges: { standard: checkStd.charges, kqm: checkKqm.charges },
        ready: { standard: checkStd.ready, kqm: checkKqm.ready },
        actionLock: sameMoveShifted
          ? {
              prevAction: prev ? `${actorId(prev.index)} ${prev.action} @F${prev.frame}` : null,
              standardFrames: prev ? a.frame - prev.frame : a.frame,
              kqmFrames: prev ? b.frame - prev.frame : b.frame,
            }
          : null,
      }

      const detail =
        cause === 'energy'
          ? `第 ${i + 1} 个动作处 ${actorId(checkChar)} ${checkAction} 能量不同 @F${frame}: 标准版 ${checks.energy.standard} vs KQM ${checks.energy.kqm}`
          : cause === 'cooldown'
            ? `第 ${i + 1} 个动作处 ${actorId(checkChar)} ${checkAction} 冷却剩余不同 @F${frame}: 标准版 ${checkStd.cdLeft}f vs KQM ${checkKqm.cdLeft}f`
            : cause === 'charges'
              ? `第 ${i + 1} 个动作处 ${actorId(checkChar)} ${checkAction} 可用次数不同 @F${frame}: 标准版 ${checkStd.charges} vs KQM ${checkKqm.charges}`
              : cause === 'action_lock'
                ? `第 ${i + 1} 个动作释放时间受动作锁定影响: 标准版 ${actorId(a.index)} ${a.action} @F${a.frame} vs KQM ${actorId(b.index)} ${b.action} @F${b.frame}（F${frame} 时能量${checks.energy.standard ? ' ' + checks.energy.standard : ''}、冷却 ${checkStd.cdLeft}f、可用次数 ${checkStd.charges} 均已就绪）`
                : !a
                  ? `KQM 多出动作 ${actorId(b.index)} ${b.action} @F${b.frame}`
                  : !b
                    ? `KQM 缺少动作 ${actorId(a.index)} ${a.action} @F${a.frame}`
                    : `第 ${i + 1} 个动作不一致: 标准版 ${actorId(a.index)} ${a.action} @F${a.frame} vs KQM ${actorId(b.index)} ${b.action} @F${b.frame}`

      candidates.push({
        frame,
        priority,
        stage,
        actor: actorId((a ?? b).index),
        ability: (a ?? b).action,
        detail,
        checks,
        standard: a ? { ...a, actor: actorId(a.index), resources: checkStd } : null,
        kqm: b ? { ...b, actor: actorId(b.index), resources: checkKqm } : null,
      })
      break
    }
  }

  // Normalize Wriothesley 1-based normal name in standard engine so same segment aligns
  const normAbil = (h: any) => {
    if (actorId(h.index) === 'wriothesley') {
      const m = /^Normal (\d+)(.*)$/.exec(h.ability)
      if (m && h._std && Number(m[1]) > 0) return `Normal ${Number(m[1]) - 1}${m[2]}`
    }
    return h.ability
  }
  const stdMarked = stdSample.hits.map((h: any) => ({ ...h, _std: true }))
  const kqmMarked = kqmSample.hits.map((h: any) => ({ ...h, _std: false }))
  const groupKey = (h: any) => `${h.index}:${h.target}:${normAbil(h)}`
  const stdGroups = Map.groupBy(stdMarked, groupKey)
  const kqmGroups = Map.groupBy(kqmMarked, groupKey)
  const allKeys = new Set([...stdGroups.keys(), ...kqmGroups.keys()])

  for (const key of allKeys) {
    const pairs = alignGroupHits(stdGroups.get(key) ?? [], kqmGroups.get(key) ?? [])
    for (const [a, b] of pairs) {
      if (!a || !b) {
        const h = a ?? b
        candidates.push({
          frame: h.frame,
          priority: 3,
          stage: !b ? 'missing_hit' : 'extra_hit',
          actor: actorId(h.index),
          ability: h.ability,
          detail: !b
            ? `KQM 缺失命中 ${actorId(h.index)} ${h.ability} @F${h.frame}`
            : `KQM 额外命中 ${actorId(h.index)} ${h.ability} @F${h.frame}`,
          standard: a ? { frame: a.frame, damage: a.damage, reaction: a.reaction } : null,
          kqm: b ? { frame: b.frame, damage: b.damage, reaction: b.reaction } : null,
        })
        break
      }
      const frame = Math.min(a.frame, b.frame)
      // 3. Hit frame (命中帧)
      if (a.frame !== b.frame) {
        candidates.push({
          frame,
          priority: 3,
          stage: 'hit_frame',
          actor: actorId(a.index),
          ability: a.ability,
          detail: `命中帧偏移 ${actorId(a.index)} ${a.ability}: 标准版 F${a.frame} vs KQM F${b.frame}`,
          standard: { frame: a.frame, damage: a.damage },
          kqm: { frame: b.frame, damage: b.damage },
        })
        break
      }
      // 4. Aura & application (元素底与附着)
      const auraA = JSON.stringify([a.aura?.before ?? [], a.aura?.after ?? [], Math.round((a.aura?.applied ?? 0) * 1000)])
      const auraB = JSON.stringify([b.aura?.before ?? [], b.aura?.after ?? [], Math.round((b.aura?.applied ?? 0) * 1000)])
      if (auraA !== auraB) {
        candidates.push({
          frame,
          priority: 4,
          stage: 'aura',
          actor: actorId(a.index),
          ability: a.ability,
          detail: `元素底或附着不同 ${actorId(a.index)} ${a.ability} @F${frame}`,
          standard: a.aura,
          kqm: b.aura,
        })
        break
      }
      // 5. Reaction ownership / triggers / contributors (反应归属)
      const contribA = (a.contributors ?? []).map((c: any) => `${c.index}:${c.mult}`).join(',')
      const contribB = (b.contributors ?? []).map((c: any) => `${c.index}:${c.mult}`).join(',')
      if (a.reaction !== b.reaction || contribA !== contribB) {
        candidates.push({
          frame,
          priority: 5,
          stage: 'reaction',
          actor: actorId(a.index),
          ability: a.ability,
          detail: `反应或贡献归属不同 ${actorId(a.index)} ${a.ability} @F${frame}: 标准版 ${a.reaction || 'none'}(${contribA}) vs KQM ${b.reaction || 'none'}(${contribB})`,
          standard: { reaction: a.reaction, contributors: a.contributors },
          kqm: { reaction: b.reaction, contributors: b.contributors },
        })
        break
      }
      // 6. Gain / non-crit modifier sources (增益/乘区来源)
      const rModsA = a.calc?.reaction_mods ?? {}
      const rModsB = b.calc?.reaction_mods ?? {}
      const modDiffs: string[] = []
      const checkScalarMod = (label: string, va: number, vb: number) => {
        if (!relClose(va, vb)) modDiffs.push(`${label} ${va} vs ${vb}`)
      }
      checkScalarMod('def_mod', a.calc?.def_mod ?? 0, b.calc?.def_mod ?? 0)
      checkScalarMod('ignore_def', a.calc?.ignore_def ?? 0, b.calc?.ignore_def ?? 0)
      checkScalarMod('res', a.calc?.res ?? 0, b.calc?.res ?? 0)
      checkScalarMod('res_mod', a.calc?.res_mod ?? 0, b.calc?.res_mod ?? 0)
      checkScalarMod('elevation_bonus', a.calc?.elevation_bonus ?? 0, b.calc?.elevation_bonus ?? 0)
      checkScalarMod('damage_grp_mult', a.calc?.damage_grp_mult ?? 1, b.calc?.damage_grp_mult ?? 1)
      if (!a.shared && !b.shared) {
        checkScalarMod('bonus_dmg', a.calc?.bonus_dmg ?? 0, b.calc?.bonus_dmg ?? 0)
        checkScalarMod('ele_per', a.calc?.ele_per ?? 0, b.calc?.ele_per ?? 0)
        checkScalarMod('amp_mult_total', a.calc?.amp_mult_total ?? 0, b.calc?.amp_mult_total ?? 0)
        checkScalarMod('react_bonus', a.calc?.react_bonus ?? 0, b.calc?.react_bonus ?? 0)
        checkScalarMod(
          'base_dmg_bonus',
          a.calc?.react_base_dmg_bonus ?? a.calc?.base_dmg_bonus ?? 0,
          b.calc?.react_base_dmg_bonus ?? b.calc?.base_dmg_bonus ?? 0
        )
        if (!modsEqual(rModsA, rModsB)) modDiffs.push('reaction_mods')
      } else {
        const listA = a.contributors ?? []
        const listB = b.contributors ?? []
        for (let ci = 0; ci < Math.min(listA.length, listB.length); ci++) {
          const ca = listA[ci]
          const cb = listB[ci]
          const tag = actorId(ca.index)
          checkScalarMod(`${tag}.em`, ca.em ?? 0, cb.em ?? 0)
          checkScalarMod(`${tag}.react_bonus`, ca.react_bonus ?? 0, cb.react_bonus ?? 0)
          checkScalarMod(`${tag}.base_damage_bonus`, ca.base_damage_bonus ?? 0, cb.base_damage_bonus ?? 0)
          checkScalarMod(`${tag}.elevation`, ca.elevation ?? 0, cb.elevation ?? 0)
          if (!modsEqual(ca.reaction_mods ?? {}, cb.reaction_mods ?? {})) modDiffs.push(`${tag}.reaction_mods`)
        }
      }
      if (modDiffs.length > 0) {
        candidates.push({
          frame,
          priority: 6,
          stage: 'modifiers',
          actor: actorId(a.index),
          ability: a.ability,
          detail: `增益来源不同 ${actorId(a.index)} ${a.ability} @F${frame}: ${modDiffs.join(', ')}`,
          standard: {
            bonus_dmg: a.calc?.bonus_dmg,
            ele_per: a.calc?.ele_per,
            react_bonus: a.calc?.react_bonus,
            def_mod: a.calc?.def_mod,
            res_mod: a.calc?.res_mod,
            reaction_mods: rModsA,
            damage: a.damage,
          },
          kqm: {
            bonus_dmg: b.calc?.bonus_dmg,
            ele_per: b.calc?.ele_per,
            react_bonus: b.calc?.react_bonus,
            def_mod: b.calc?.def_mod,
            res_mod: b.calc?.res_mod,
            reaction_mods: rModsB,
            damage: b.damage,
          },
        })
        break
      }
      // 7. Pre-crit damage (暴击前伤害)
      if (!a.shared && !b.shared) {
        const hasPreA = Number.isFinite(a.calc?.pre_crit_dmg)
        const hasPreB = Number.isFinite(b.calc?.pre_crit_dmg)
        if (hasPreA && hasPreB && !relClose(a.calc.pre_crit_dmg, b.calc.pre_crit_dmg)) {
          candidates.push({
            frame,
            priority: 7,
            stage: 'pre_crit_dmg',
            actor: actorId(a.index),
            ability: a.ability,
            detail: `暴击前伤害不同 ${actorId(a.index)} ${a.ability} @F${frame}: 标准版 ${a.calc.pre_crit_dmg.toFixed(2)} vs KQM ${b.calc.pre_crit_dmg.toFixed(2)}`,
            standard: { pre_crit_dmg: a.calc.pre_crit_dmg, flat_dmg: a.calc?.flat_dmg, total_scaling: a.calc?.total_scaling, damage: a.damage },
            kqm: { pre_crit_dmg: b.calc.pre_crit_dmg, flat_dmg: b.calc?.flat_dmg, total_scaling: b.calc?.total_scaling, damage: b.damage },
          })
          break
        }
      }
      // 8. Crit roll & CRIT Rate / CRIT DMG stats (判暴与暴击属性)
      if (!a.shared && !b.shared) {
        if (a.crit !== b.crit) {
          candidates.push({
            frame,
            priority: 8,
            stage: 'crit',
            actor: actorId(a.index),
            ability: a.ability,
            detail: `判暴不同 ${actorId(a.index)} ${a.ability} @F${frame}: 标准版 ${a.crit} vs KQM ${b.crit}`,
            standard: { crit: a.crit, cr: a.calc?.cr, cd: a.calc?.cd, damage: a.damage },
            kqm: { crit: b.crit, cr: b.calc?.cr, cd: b.calc?.cd, damage: b.damage },
          })
          break
        }
        const cdDiff = Number.isFinite(a.calc?.cd) && Number.isFinite(b.calc?.cd) && !relClose(a.calc.cd, b.calc.cd)
        const crDiff = Number.isFinite(a.calc?.cr) && Number.isFinite(b.calc?.cr) && !relClose(a.calc.cr, b.calc.cr)
        if (cdDiff || crDiff) {
          const parts: string[] = []
          if (cdDiff) parts.push(`cd ${(a.calc.cd * 100).toFixed(2)}% vs ${(b.calc.cd * 100).toFixed(2)}%`)
          if (crDiff) parts.push(`cr ${(a.calc.cr * 100).toFixed(2)}% vs ${(b.calc.cr * 100).toFixed(2)}%`)
          if (!relClose(a.damage, b.damage)) parts.push(`damage ${a.damage.toFixed(2)} vs ${b.damage.toFixed(2)}`)
          candidates.push({
            frame,
            priority: 8,
            stage: cdDiff ? 'crit_dmg' : 'crit',
            actor: actorId(a.index),
            ability: a.ability,
            detail: `暴击属性不同 ${actorId(a.index)} ${a.ability} @F${frame}: ${parts.join(', ')}`,
            standard: { crit: a.crit, cr: a.calc?.cr, cd: a.calc?.cd, pre_crit_dmg: a.calc?.pre_crit_dmg, damage: a.damage },
            kqm: { crit: b.crit, cr: b.calc?.cr, cd: b.calc?.cd, pre_crit_dmg: b.calc?.pre_crit_dmg, damage: b.damage },
          })
          break
        }
      } else {
        const listA = a.contributors ?? []
        const listB = b.contributors ?? []
        const contribCritDiffs: string[] = []
        let hasCdDiff = false
        for (let ci = 0; ci < Math.min(listA.length, listB.length); ci++) {
          const ca = listA[ci]
          const cb = listB[ci]
          const tag = actorId(ca.index)
          if (ca.crit !== cb.crit) contribCritDiffs.push(`${tag}.crit ${ca.crit} vs ${cb.crit}`)
          if (Number.isFinite(ca.cd) && Number.isFinite(cb.cd) && !relClose(ca.cd, cb.cd)) {
            hasCdDiff = true
            contribCritDiffs.push(`${tag}.cd ${(ca.cd * 100).toFixed(2)}% vs ${(cb.cd * 100).toFixed(2)}%`)
          }
          if (Number.isFinite(ca.cr) && Number.isFinite(cb.cr) && !relClose(ca.cr, cb.cr)) {
            contribCritDiffs.push(`${tag}.cr ${(ca.cr * 100).toFixed(2)}% vs ${(cb.cr * 100).toFixed(2)}%`)
          }
        }
        if (contribCritDiffs.length > 0) {
          candidates.push({
            frame,
            priority: 8,
            stage: hasCdDiff ? 'crit_dmg' : 'crit',
            actor: actorId(a.index),
            ability: a.ability,
            detail: `反应参与者暴击不同 ${actorId(a.index)} ${a.ability} @F${frame}: ${contribCritDiffs.join(', ')}`,
            standard: { contributors: listA, damage: a.damage },
            kqm: { contributors: listB, damage: b.damage },
          })
          break
        }
      }
      // 9. Final damage guard (最终伤害兜底校验，确保任何伤害差异绝不返回 matched: true)
      if (!relClose(a.damage, b.damage)) {
        candidates.push({
          frame,
          priority: 9,
          stage: 'final_dmg',
          actor: actorId(a.index),
          ability: a.ability,
          detail: `最终伤害不同 ${actorId(a.index)} ${a.ability} @F${frame}: 标准版 ${a.damage.toFixed(2)} vs KQM ${b.damage.toFixed(2)}`,
          standard: { crit: a.crit, cd: a.calc?.cd, pre_crit_dmg: a.calc?.pre_crit_dmg, flat_dmg: a.calc?.flat_dmg, damage: a.damage },
          kqm: { crit: b.crit, cd: b.calc?.cd, pre_crit_dmg: b.calc?.pre_crit_dmg, flat_dmg: b.calc?.flat_dmg, damage: b.damage },
        })
        break
      }
    }
  }

  candidates.sort((x, y) => x.frame - y.frame || x.priority - y.priority)
  const first = candidates[0] ?? null
  const stdEvents = summarizeTimelineEvents(stdSample, team)
  const kqmEvents = summarizeTimelineEvents(kqmSample, team)
  return {
    matched: !first,
    stdActionCount: stdSample.actions.length,
    kqmActionCount: kqmSample.actions.length,
    stdHitCount: stdSample.hits.length,
    kqmHitCount: kqmSample.hits.length,
    firstDivergence: first
      ? {
          ...first,
          standardContext: contextAround(stdEvents, first.frame),
          kqmContext: contextAround(kqmEvents, first.frame),
        }
      : null,
  }
}

export async function compareAll(options: {
  packDir?: string
  outDir?: string
  standard?: EnginePair | null
  kqm?: EnginePair | null
  firstSeed?: number
  traceSeed?: number
  traceCases?: string[]
  onlyCases?: string[]
} = {}) {
  const std = options.standard !== undefined ? options.standard : standardBinaries()
  const kqm = options.kqm !== undefined ? options.kqm : rosterBinaries()
  if (!kqm?.runner) throw Error('未找到校验通过的 KQM 引擎，请先编译引擎。')

  const allCases = loadCases(options.packDir)
  const cases = options.onlyCases?.length
    ? allCases.filter(c => options.onlyCases!.includes(c.id))
    : allCases
  const firstSeed = options.firstSeed ?? 1
  const traceSeed = options.traceSeed ?? 1
  const requestedTrace = new Set(options.traceCases ?? ['01', '04', '17', '19'])

  const results: any[] = new Array(cases.length)
  let cursor = 0
  async function worker() {
    while (cursor < cases.length) {
      const idx = cursor++
      const item = cases[idx]
      const [stdRes, kqmRes] = await Promise.all([
        std?.runner ? runBatchEngine(std.runner, item.config, firstSeed) : Promise.resolve({ ok: false as const, error: '未提供标准版引擎' }),
        runBatchEngine(kqm!.runner, item.config, firstSeed),
      ])
      const changePercent = stdRes.ok && kqmRes.ok
        ? (kqmRes.mean / stdRes.mean - 1) * 100
        : null
      let seedDiff = null
      const shouldTrace = std?.observer && kqm?.observer && stdRes.ok && kqmRes.ok &&
        (requestedTrace.has(item.id) || (changePercent !== null && Math.abs(changePercent) > 0.1))
      if (shouldTrace) {
        const [stdTrace, kqmTrace] = await Promise.all([
          runObserverSeed(std!.observer!, item.config, traceSeed),
          runObserverSeed(kqm!.observer!, item.config, traceSeed),
        ])
        seedDiff = { seed: traceSeed, ...findFirstDivergence(stdTrace, kqmTrace, item.team) }
      }
      results[idx] = {
        id: item.id,
        name: item.name,
        originalRoute: item.originalRoute,
        driver: item.driver,
        title: item.title,
        sha256: item.sha256,
        config: item.config,
        standard: stdRes,
        kqm: kqmRes,
        changePercent,
        seedDiff,
      }
    }
  }
  await Promise.all([worker(), worker(), worker()])

  const report = {
    generatedAt: new Date().toISOString(),
    bun: process.versions.bun ?? process.version,
    platform: `${process.platform}/${process.arch}`,
    version,
    revision,
    firstSeed,
    artifacts: {
      standard: std?.runner
        ? {
            runner: sha256File(std.runner),
            observer: std.observer && existsSync(std.observer) ? sha256File(std.observer) : null,
          }
        : null,
      kqm: {
        runner: sha256File(kqm.runner),
        observer: kqm.observer && existsSync(kqm.observer) ? sha256File(kqm.observer) : null,
      },
    },
    cases: results,
  }

  if (options.outDir) {
    await mkdir(options.outDir, { recursive: true })
    await writeFile(join(options.outDir, 'comparison.json'), JSON.stringify(report, null, 2) + '\n')
    const header = ['编号', '队伍', '原路由', '手法', '标准版均值', 'KQM均值', '相对变化(%)', '标准版标准差', 'KQM标准差', '标准版状态/错误'].join('\t')
    const lines = results.map(r => {
      const route = r.originalRoute === 'kqm' ? 'KQM' : '标准'
      const stdMean = r.standard.ok ? r.standard.mean.toFixed(5) : ''
      const kqmMean = r.kqm.ok ? r.kqm.mean.toFixed(5) : ''
      const pct = r.changePercent != null ? r.changePercent.toFixed(5) : ''
      const stdSd = r.standard.ok ? r.standard.sd.toFixed(4) : ''
      const kqmSd = r.kqm.ok ? r.kqm.sd.toFixed(4) : ''
      const status = r.standard.ok ? 'ok' : r.standard.error
      return [r.id, r.name, route, r.title, stdMean, kqmMean, pct, stdSd, kqmSd, status].join('\t')
    })
    await writeFile(join(options.outDir, 'summary.tsv'), [header, ...lines].join('\n') + '\n')
  }
  return report
}

function parseArgs(argv: string[]) {
  const out: Record<string, string> = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--') && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      out[a.slice(2)] = argv[++i]
    }
  }
  return out
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2))
  const outDir = args.out ?? await mkdtemp(join(tmpdir(), 'teyvat-engine-compare-'))
  const stdOverride = args['standard-dir']
    ? { runner: join(args['standard-dir'], 'run'), observer: join(args['standard-dir'], 'observe') }
    : undefined
  const kqmOverride = args['kqm-dir']
    ? { runner: join(args['kqm-dir'], 'run'), observer: join(args['kqm-dir'], 'observe') }
    : undefined
  const onlyCases = args.cases ? args.cases.split(',').map(s => s.trim()).filter(Boolean) : undefined
  const traceCases = args['trace-cases'] ? args['trace-cases'].split(',').map(s => s.trim()).filter(Boolean) : undefined
  const report = await compareAll({
    packDir: args.pack,
    outDir,
    standard: stdOverride,
    kqm: kqmOverride,
    firstSeed: args.seed ? Number(args.seed) : 1,
    traceSeed: args['trace-seed'] ? Number(args['trace-seed']) : 1,
    onlyCases,
    traceCases,
  })
  for (const r of report.cases) {
    const stdText = r.standard.ok ? r.standard.mean.toFixed(1) : `ERR(${r.standard.error.slice(0, 36)})`
    const kqmText = r.kqm.ok ? r.kqm.mean.toFixed(1) : `ERR(${r.kqm.error.slice(0, 36)})`
    const diffText = r.changePercent != null ? `${r.changePercent >= 0 ? '+' : ''}${r.changePercent.toFixed(4)}%` : '—'
    const first = r.seedDiff?.firstDivergence
      ? ` | firstDiff: F${r.seedDiff.firstDivergence.frame} [${r.seedDiff.firstDivergence.stage}] ${r.seedDiff.firstDivergence.detail}`
      : ''
    console.log(`${r.id} ${r.name} [${r.originalRoute}] std=${stdText} kqm=${kqmText} diff=${diffText}${first}`)
  }
  console.log('报告输出目录:', outDir)
}
