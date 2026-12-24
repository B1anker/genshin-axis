// Offline comparison only. Use the same 22 input files as docs/engine/check.py.
// Optional --standard-observer and --kqm-observer take archived, read-only
// executables. The application and its test suite only need Axis.
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs, promisify } from 'node:util'
import catalog from '../public/catalog.json' with { type: 'json' }
import { annotateHits } from '../lib/aura.ts'
import { hashFile, verifyRuntime } from '../lib/node/axis.ts'
import { summary } from '../lib/simulation/summary.ts'
import { parseSample } from '../lib/sample.ts'

const exec = promisify(execFile)
const frozenDir = fileURLToPath(new URL('../docs/engine/', import.meta.url))
const observerHashes = {
  standard: '6507bd2d12045a0fdfc1be5ad75e1097cd4b7f4de2f18886966cd9fcf263429d',
  kqm: 'b0d81cdc4de342c60fce7373304337a9d92b1386970cc3bccaad8e84737c4a35',
}

export const sha256Text = (text: string) => createHash('sha256').update(text).digest('hex')
export function parsePartyFromConfig(config: string) {
  const map = new Map<
    string,
    { id: string; weapon?: string; sets: string[]; cons?: number; level?: number; element?: string; name?: string }
  >()
  for (const [, id, lvlStr, consStr] of config.matchAll(/^([a-z0-9]+) char lvl=(\d+)\/\d+ cons=(\d+)/gm)) {
    const meta = catalog.characters.find((c) => c.id === id)
    map.set(id, {
      id,
      sets: [],
      cons: Number(consStr),
      level: Number(lvlStr),
      element: meta?.element,
      name: meta?.name ?? id,
    })
  }
  for (const [, id, kind, gear] of config.matchAll(/^([a-z0-9]+) add (weapon|set)="([a-z0-9]+)"/gm)) {
    const row = map.get(id)
    if (!row) continue
    if (kind === 'weapon') row.weapon = gear
    else row.sets.push(gear)
  }
  return [...map.values()]
}

function table(dir: string, file: string) {
  const [head, ...rows] = readFileSync(join(dir, file), 'utf8').trim().split(/\r?\n/)
  const names = head.split('\t')
  const byId = new Map<string, Record<string, string>>()
  for (const line of rows) {
    const fields = line.split('\t')
    const id = fields[0]
    if (!/^\d{2}$/.test(id) || byId.has(id) || fields.length !== names.length)
      throw Error(`冻结记录无效或重复 ${file} ${id}`)
    byId.set(id, Object.fromEntries(names.map((key, i) => [key, fields[i]])))
  }
  return byId
}

function baseline(mean: string, sd: string, hits: string) {
  if (!(+mean > 0 && +sd >= 0 && +hits > 0) || ![+mean, +sd, +hits].every(Number.isFinite))
    throw Error('冻结记录缺少均值、标准差或命中数')
  return { mean: +mean, sd: +sd, hits: +hits }
}

export function loadCases(dir = frozenDir) {
  const teams = table(dir, 'teams.tsv')
  const results = table(dir, 'results.tsv')
  const standard = table(dir, 'standard.tsv')
  if (teams.size !== 22 || results.size !== 22 || standard.size !== 17)
    throw Error('需要 22 个固定输入和 17 份标准版参考值')
  return [...teams].map(([id, row]) => {
    const k = results.get(id)
    const g = standard.get(id)
    const name = row['队伍']
    const originalRoute = row['原路由'] === '标准' ? 'standard' : 'kqm'
    if (!k || !name || (g ? g.team !== name || originalRoute !== 'standard' : row['原路由'] !== 'KQM'))
      throw Error(`冻结队伍与参考记录不符 ${id}`)
    const config = readFileSync(join(dir, 'inputs', id + '.txt'), 'utf8')
    const sha256 = sha256Text(config)
    if (sha256 !== k['输入SHA256']) throw Error(`输入哈希不匹配 ${id}`)
    return {
      id,
      name,
      originalRoute,
      config,
      sha256,
      team: parsePartyFromConfig(config),
      standard: g ? baseline(g.mean, g.sd, g.hits) : null,
      kqm: baseline(k['参考均值'], k['参考标准差'], k['参考命中']),
    }
  })
}

export async function runBatchEngine(runnerPath: string, config: string, firstSeed = 1) {
  const dir = await mkdtemp(join(tmpdir(), 'teyvat-cmp-batch-'))
  try {
    await writeFile(join(dir, 'team.txt'), config)
    await exec(resolve(runnerPath), ['batch', String(firstSeed)], { cwd: dir, timeout: 45000, windowsHide: true })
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

async function replayAt(path: string, config: string, seed: number, archived = false) {
  const dir = await mkdtemp(join(tmpdir(), 'axis-compare-'))
  try {
    await writeFile(join(dir, 'team.txt'), config)
    const args = archived ? [String(seed)] : ['replay', String(seed)]
    await exec(resolve(path), args, { cwd: dir, timeout: 45000, windowsHide: true })
    const trace = JSON.parse(await readFile(join(dir, 'trace.json'), 'utf8'))
    if ((!archived && trace.seed !== String(seed)) || !trace.logs?.length) throw Error('回放记录缺失或种子不符')
    return trace
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export function runObserverSeed(axisPath: string, config: string, seed = 1) {
  return replayAt(axisPath, config, seed)
}

function contextAround(events: any[], frame: number, radius = 4) {
  let pivot = events.findIndex((e) => e.frame >= frame)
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
  const sameFrameDecision = (trace.decisions ?? []).find((d: any) => d.index === charIndex && d.frame === checkFrame)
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
  checkFrame: number,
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
    const queueHead = cdEvt.logs?.cooldown_queue ? Number(String(cdEvt.logs.cooldown_queue).split(',')[0]) || 0 : 0
    const rawDur = typeof cdEvt.logs?.expiry === 'number' ? cdEvt.logs.expiry : queueHead
    const expiryFrame = rawDur > 0 ? cdEvt.frame + rawDur : 0
    charges =
      typeof cdEvt.logs?.charges_remain === 'number' ? cdEvt.logs.charges_remain : expiryFrame > checkFrame ? 0 : 1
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

// Keep the original within-frame order, including equal simultaneous hits.
// Grouping by ability first can hide swapped targets or miss an earlier event.
function timeline(trace: any, team: any[]) {
  const sample = parseSample(trace, team)
  annotateHits(sample.hits, trace)
  const events: any[] = []
  let action = 0
  let hit = 0
  for (const { event, frame, char_index: index, logs, msg } of trace.logs) {
    if (!logs) continue
    if (event === 'energy') {
      events.push({ kind: event, frame, index, ability: msg, logs })
    } else if (Number.isInteger(index) && index >= 0) {
      if (event === 'action' && logs.action) events.push({ kind: event, ...sample.actions[action++] })
      if (event === 'damage' && logs.target > 0 && !('damage_pre_shield' in logs) && Number.isFinite(logs.damage))
        events.push({ kind: event, ...sample.hits[hit++] })
    }
  }
  if (action !== sample.actions.length || hit !== sample.hits.length) throw Error('回放事件数量不匹配')
  return { events, actionCount: action, hitCount: hit }
}

function actionDifference(left: any, right: any, a: any, b: any, frame: number) {
  const primary = a?.frame === frame ? a : b
  const checksFor = (index: number, action: string) => {
    const reference = inspectActionResources(left, index, action, frame)
    const candidate = inspectActionResources(right, index, action, frame)
    const cause =
      reference.energyOk !== candidate.energyOk
        ? 'energy'
        : reference.cdLeft > 0 !== candidate.cdLeft > 0
          ? 'cooldown'
          : reference.charges > 0 !== candidate.charges > 0
            ? 'charges'
            : undefined
    return { index, action, reference, candidate, cause }
  }
  let checks = checksFor(primary.index, primary.action)
  const sameMove = a && b && a.index === b.index && a.action === b.action
  if (!checks.cause && !sameMove) {
    const decisions = [...(left.decisions ?? []), ...(right.decisions ?? [])]
    for (const d of decisions) {
      if (d.frame !== frame) continue
      const burst = checksFor(d.index, 'burst')
      if (burst.cause) {
        checks = burst
        break
      }
    }
  }
  const cause = checks.cause ?? (sameMove ? 'action_lock' : 'action_order')
  return {
    stage: checks.cause ? 'resource_cd' : sameMove ? 'action_lock' : 'action',
    checks: { ...checks, cause, castFrame: { reference: a?.frame, candidate: b?.frame } },
  }
}

function hitDifference(a: any, b: any) {
  if (a.frame !== b.frame) return 'hit_frame'
  if (
    a.index !== b.index ||
    a.target !== b.target ||
    a.ability !== b.ability ||
    a.tag !== b.tag ||
    a.element !== b.element
  )
    return 'hit_order'
  if (!isDeepStrictEqual(a.aura, b.aura)) return 'aura'
  if (a.reaction !== b.reaction || (a.trigger != null && b.trigger != null && a.trigger !== b.trigger))
    return 'reaction'
  const different = (x: any, y: any, fields: string[]) => fields.some((k) => !isDeepStrictEqual(x?.[k], y?.[k]))
  const modifiers = [
    'def_mod',
    'ignore_def',
    'res',
    'res_mod',
    'elevation_bonus',
    'damage_grp_mult',
    'bonus_dmg',
    'ele_per',
    'amp_mult_total',
    'react_bonus',
    'base_dmg_bonus',
    'react_base_dmg_bonus',
    'em',
    'reaction_mods',
    'base_damage_mods',
    'reaction_flat_mods',
  ]
  if (different(a.calc, b.calc, modifiers)) return 'modifiers'
  if (a.shared || b.shared) {
    const first = a.contributors,
      second = b.contributors
    if (!first || !second || first.length !== second.length) return 'reaction'
    for (const [i, x] of first.entries()) {
      const y = second[i]
      if (different(x, y, ['index', 'mult'])) return 'reaction'
      if (
        different(x, y, [
          'em',
          'react_bonus',
          'base_damage_bonus',
          'elevation',
          'flat_dmg',
          'reaction_mods',
          'base_damage_mods',
        ])
      )
        return 'modifiers'
      if (x.crit !== y.crit || x.cr !== y.cr) return 'crit'
      if (x.cd !== y.cd) return 'crit_dmg'
      if (x.damage !== y.damage) return 'contribution'
    }
  } else {
    if (a.calc?.pre_crit_dmg !== b.calc?.pre_crit_dmg) return 'pre_crit_dmg'
    if (a.crit !== b.crit || a.calc?.cr !== b.calc?.cr) return 'crit'
    if (a.calc?.cd !== b.calc?.cd) return 'crit_dmg'
  }
  if (a.damage !== b.damage) return 'final_dmg'
  if (a.sourceFrame !== b.sourceFrame) return 'source_frame'
  return null
}

function firstActionDifference(reference: any, candidate: any, left: any[], right: any[]) {
  const before = left.filter((e) => e.kind === 'action')
  const after = right.filter((e) => e.kind === 'action')
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    const a = before[i],
      b = after[i]
    if (isDeepStrictEqual(a, b)) continue
    const frame = Math.min(a?.frame ?? Infinity, b?.frame ?? Infinity)
    return { frame, ...actionDifference(reference, candidate, a, b, frame) }
  }
  return null
}

export function findFirstDivergence(reference: any, candidate: any, team: any[]) {
  const left = timeline(reference, team)
  const right = timeline(candidate, team)
  const actor = (i: number) => team[i]?.id ?? String(i)
  const counts = {
    referenceActionCount: left.actionCount,
    candidateActionCount: right.actionCount,
    referenceHitCount: left.hitCount,
    candidateHitCount: right.hitCount,
    firstActionDivergence: firstActionDifference(reference, candidate, left.events, right.events),
  }
  for (let i = 0; i < Math.max(left.events.length, right.events.length); i++) {
    const a = left.events[i],
      b = right.events[i]
    const frame = Math.min(a?.frame ?? Infinity, b?.frame ?? Infinity)
    const primary = a?.frame === frame ? a : b
    let stage: string, checks
    if (a?.kind !== b?.kind && primary.kind === 'energy' && a?.frame !== b?.frame) {
      stage = 'energy'
    } else if (a?.kind !== b?.kind) {
      stage = !a ? 'extra_event' : !b ? 'missing_event' : 'event_order'
    } else if (primary.kind === 'action') {
      if (isDeepStrictEqual(a, b)) continue
      const diff = actionDifference(reference, candidate, a, b, frame)
      stage = diff.stage
      checks = diff.checks
    } else if (primary.kind === 'energy') {
      if (isDeepStrictEqual(a, b)) continue
      stage = 'energy'
    } else {
      stage = hitDifference(a, b)
      if (!stage) continue
    }
    return {
      matched: false,
      ...counts,
      firstDivergence: {
        frame,
        stage,
        actor: primary.index < 0 ? primary.logs?.source : actor(primary.index),
        ability: primary.action ?? primary.ability,
        checks,
        reference: a ?? null,
        candidate: b ?? null,
        referenceContext: contextAround(left.events, frame),
        candidateContext: contextAround(right.events, frame),
      },
    }
  }
  return { matched: true, ...counts, firstDivergence: null }
}

function checkedObserver(path: string | undefined, kind: keyof typeof observerHashes) {
  if (!path) return null
  const digest = hashFile(path)
  if (digest !== observerHashes[kind]) throw Error(`旧版 ${kind} 回放程序与冻结版本不符`)
  return digest
}

function delta(baseline: { mean: number; sd: number }, current: { mean: number; sd: number }) {
  return {
    dps: current.mean - baseline.mean,
    percent: (current.mean / baseline.mean - 1) * 100,
    sd: current.sd - baseline.sd,
  }
}

export async function compareAll(
  options: {
    outDir?: string
    onlyCases?: string[]
    traceCases?: string[]
    traceSeed?: number
    standardObserver?: string
    kqmObserver?: string
  } = {},
) {
  const { runner, version, buildId } = verifyRuntime()
  const artifacts = {
    axis: buildId,
    standardObserver: checkedObserver(options.standardObserver, 'standard'),
    kqmObserver: checkedObserver(options.kqmObserver, 'kqm'),
  }
  const all = loadCases()
  const cases = all.filter((c) => !options.onlyCases || options.onlyCases.includes(c.id))
  const traceSeed = options.traceSeed ?? 1
  if (!Number.isSafeInteger(traceSeed) || traceSeed < 1 || traceSeed > 160) throw Error('回放种子须为 1 至 160 的整数')
  if (
    !cases.length ||
    options.onlyCases?.some((id) => !cases.some((c) => c.id === id)) ||
    options.traceCases?.some((id) => !cases.some((c) => c.id === id))
  )
    throw Error('请使用已选范围内的两位队伍编号')

  async function compare(item: (typeof cases)[number]) {
    const { id, name, originalRoute, sha256, config, standard, kqm, team } = item
    const axis = await runBatchEngine(runner, config, 1)
    if (axis.ok === false) throw Error(`${id} ${axis.error}`)
    if (axis.n !== 160 || axis.seconds !== 60 || !Number.isFinite(axis.mean) || !Number.isFinite(axis.sd))
      throw Error(`${id} 未返回完整的 160 场、60 秒统计`)
    const trace = async () => {
      const current = await runObserverSeed(runner, config, traceSeed)
      const read = async (file: string, expected: number) => {
        if (!file) return null
        const archived = await replayAt(file, config, traceSeed, true)
        if (traceSeed === 1 && parseSample(archived).hits.length !== expected)
          throw Error(`${id} 旧版回放命中数与冻结记录不符`)
        return archived
      }
      const g = standard && (await read(options.standardObserver, standard.hits))
      const k = await read(options.kqmObserver, kqm.hits)
      const hits = parseSample(current).hits
      if (!hits.length || !current.decisions?.length || !current.bursts?.length || hits.some((h) => !h.calc))
        throw Error(`${id} 回放缺少命中、计算项或爆发决策数据`)
      return {
        seed: traceSeed,
        hits: hits.length,
        standardToKqm: g && k ? findFirstDivergence(g, k, team) : null,
        standardToAxis: g ? findFirstDivergence(g, current, team) : null,
        kqmToAxis: k ? findFirstDivergence(k, current, team) : null,
      }
    }
    return {
      id,
      name,
      originalRoute,
      sha256,
      standard,
      kqm,
      axis,
      standardToKqm: standard && delta(standard, kqm),
      standardToAxis: standard && delta(standard, axis),
      kqmToAxis: delta(kqm, axis),
      replay: !options.traceCases || options.traceCases.includes(id) ? await trace() : null,
    }
  }

  const results: Awaited<ReturnType<typeof compare>>[] = []
  for (let i = 0; i < cases.length; i += 3) results.push(...(await Promise.all(cases.slice(i, i + 3).map(compare))))
  const report = { generatedAt: new Date().toISOString(), version, artifacts, cases: results }
  if (options.outDir) {
    await mkdir(options.outDir, { recursive: true })
    await writeFile(join(options.outDir, 'comparison.json'), JSON.stringify(report, null, 2) + '\n')
    const rows = results.map((r) =>
      [
        r.id,
        r.name,
        r.originalRoute,
        r.standard?.mean,
        r.kqm.mean,
        r.axis.mean,
        r.standard?.sd,
        r.kqm.sd,
        r.axis.sd,
        r.standardToAxis?.percent,
        r.kqmToAxis.percent,
        r.replay?.seed,
        r.replay?.hits,
        r.replay?.standardToAxis?.firstDivergence?.frame,
        r.replay?.kqmToAxis?.firstDivergence?.frame,
      ].join('\t'),
    )
    const header = [
      '编号',
      '队伍',
      '原路由',
      '标准均值',
      'K均值',
      'Axis均值',
      '标准差G',
      '标准差K',
      '标准差Axis',
      '相对标准变化(%)',
      '相对K变化(%)',
      '回放种子',
      'Axis命中',
      '标准至Axis首差帧',
      'K至Axis首差帧',
    ]
    await writeFile(join(options.outDir, 'summary.tsv'), [header.join('\t'), ...rows].join('\n') + '\n')
  }
  return report
}

if (import.meta.main) {
  const { values: args } = parseArgs({
    options: {
      out: { type: 'string' },
      cases: { type: 'string' },
      'trace-cases': { type: 'string' },
      'trace-seed': { type: 'string' },
      'standard-observer': { type: 'string' },
      'kqm-observer': { type: 'string' },
    },
  })
  const outDir = args.out ?? (await mkdtemp(join(tmpdir(), 'axis-compare-')))
  const report = await compareAll({
    outDir,
    onlyCases: args.cases?.split(','),
    traceCases: args['trace-cases']?.split(','),
    traceSeed: Number(args['trace-seed'] ?? 1),
    standardObserver: args['standard-observer'],
    kqmObserver: args['kqm-observer'],
  })
  for (const r of report.cases) {
    const g = r.standard?.mean.toFixed(2) ?? '—'
    console.log(`${r.id} ${r.name}   G ${g}   K ${r.kqm.mean.toFixed(2)}   Axis ${r.axis.mean.toFixed(2)}`)
  }
  console.log('比较结果', outDir)
}
