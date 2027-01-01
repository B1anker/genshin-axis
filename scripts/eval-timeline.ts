// Evaluate combat action timeline reconstruction accuracy:
// 1. Built-in real-recording & combo benchmark suite (comparing `no-keys` vs `obs-keys` under
//    both 100% ideal floating hits and realistic ~32% floating-hit occlusion dropout):
//      bun run eval:timeline [--dropout 0.32] [--out report.md|report.json]
// 2. Custom evaluation on any reconstructed timeline or `read:combat` output folder:
//      bun run eval:timeline --truth <truth.txt|actions.tsv> --pred <combatDir|combat.json|pred.txt> [--team <teamFile>] [--duration <sec>]

import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'
import catalog from '../public/catalog.json' with { type: 'json' }
import { prepare } from '../lib/config.ts'
import { verifyRuntime } from '../lib/node/axis.ts'
import { nativeRunner } from '../lib/node/engine.ts'
import { loadEquipment } from '../lib/node/equipment.ts'
import {
  type CombatFolderFiles,
  type CombatReportData,
  isCombatReportData,
  parseCombatFolderFiles,
} from '../lib/recording/combat-report.ts'
import {
  actionsFromAnnotatedTsv,
  actionsFromCombatReport,
  actionsFromReplay,
  evaluateTimeline,
  formatTimelineEvalMarkdown,
  type TimelineAction,
  type TimelineEvalResult,
} from '../lib/recording/timeline-eval.ts'
import { parseSample } from '../lib/sample.ts'
import { simulateWith } from '../lib/simulation/runtime.ts'
import { initial } from '../shared/team/settings.ts'
import { knownNames, parseFrames } from './read-log.ts'
import {
  attributeFloatingHits,
  type FloatingHit,
  needsNormalChargeIds,
  rescueCrossActorMatches,
  splitGluedFloatingHits,
} from './recording/combat.ts'
import {
  explain,
  fit,
  type LogHit,
  type ObservedCast,
  type ObservedInput,
  observedSteps,
  script,
  type Simulate,
} from './recording/fit.ts'
import { readHud, type Stretch } from './recording/hud.ts'
import { engine, loadTeam } from './recording/replay.ts'
import { verifiedRust } from './rust-build.ts'

const CHAR_ELEMENT = new Map<string, string>(catalog.characters.map((c) => [c.id, c.element.toLowerCase()]))
const CATALYST_IDS = new Set<string>(
  catalog.characters.filter((c) => c.weaponType.toLowerCase() === 'catalyst').map((c) => c.id),
)
const NEEDS_NORMAL_IDS = needsNormalChargeIds(catalog.characters)

function mkBenchFloat(index: number, frame: number, damage: number, element: string): FloatingHit {
  const pts = +(frame / 60).toFixed(4)
  return {
    tid: index + 1,
    first_frame: frame,
    last_frame: frame + 16,
    peak_frame: frame + 2,
    first_pts: pts,
    peak_pts: +(pts + 0.033).toFixed(4),
    damage,
    text: String(damage),
    element_est: element || 'physical',
    track_len: 8,
    match_votes: 6,
    vote_share: 0.9,
    det_conf: 0.88,
    ocr_conf: 0.95,
    confidence: 0.86,
  }
}

/** Deterministically drop ~dropout fraction of floating hits (prioritizing dense multi-hit clusters). */
function applyRealisticDropout(floats: FloatingHit[], dropout: number): FloatingHit[] {
  if (dropout <= 0 || floats.length <= 2) return floats
  const sorted = [...floats].sort((a, b) => a.first_frame - b.first_frame || a.damage - b.damage)
  const targetDrop = Math.min(sorted.length - 1, Math.round(sorted.length * dropout))
  if (targetDrop <= 0) return sorted

  // Score each hit by temporal crowding (overlapping hits within 12 frames are most often occluded in video)
  // with a deterministic hash tie-breaker so benchmarks are 100% reproducible.
  const scored = sorted.map((f, idx) => {
    let neighbors = 0
    for (let j = Math.max(0, idx - 6); j <= Math.min(sorted.length - 1, idx + 6); j++) {
      if (j !== idx && Math.abs(sorted[j].first_frame - f.first_frame) <= 12) neighbors++
    }
    const smallBonus = f.damage < 10_000 ? 0.6 : 0
    const hash = ((idx * 2654435761) >>> 0) / 4294967296
    return { idx, risk: neighbors * 1.2 + smallBonus + hash }
  })
  scored.sort((a, b) => b.risk - a.risk)
  const dropped = new Set(scored.slice(0, targetDrop).map((s) => s.idx))
  return sorted.filter((_, idx) => !dropped.has(idx))
}

/** Derive HUD stretches/casts and physical OBS LMB/RMB/SPACE inputs from an engine ground-truth action trace. */
function synthesizeObservationFromActions(
  initialActive: string,
  actions: { frame: number; id: string; action: string; variant?: string }[],
  untilSec: number,
  ids: string[],
): { stretches: Stretch[]; casts: ObservedCast[]; inputs: ObservedInput[] } {
  const maxFrame = Math.round(untilSec * 60)
  const slotOf = (id: string) => Math.max(1, ids.indexOf(id) + 1)
  const stretches: Stretch[] = [
    { slot: slotOf(initialActive), name: initialActive, id: initialActive, frame: 0, pts: 0, end: untilSec },
  ]
  const casts: ObservedCast[] = []
  const rawInputs: ObservedInput[] = []

  const filtered = actions.filter((a) => a.frame <= maxFrame && !a.variant?.endsWith('_entry'))
  for (let i = 0; i < filtered.length; i++) {
    const a = filtered[i]
    const pts = +(a.frame / 60).toFixed(4)
    if (a.action === 'swap') {
      if (stretches.at(-1)?.id === a.id) continue
      // In axis-rust, `swap` logs when swap completes (`swap_delay = 6` frames after key press).
      const pressPts = Math.max(0, +((a.frame - 6) / 60).toFixed(4))
      stretches.at(-1)!.end = pressPts
      stretches.push({
        slot: slotOf(a.id),
        name: a.id,
        id: a.id,
        frame: Math.max(0, a.frame - 6),
        pts: pressPts,
        end: untilSec,
      })
    } else if (a.action === 'skill' || a.action === 'hold' || /^unseal[1-4]$/.test(a.action)) {
      casts.push({
        action: 'E',
        slot: slotOf(a.id),
        name: a.id,
        id: a.id,
        frame: a.frame,
        pts,
        hold: a.action === 'hold',
        icon: a.action.startsWith('unseal') ? 2 : 1,
        cooldown: null,
        status: 'observed',
        reason: 'cooldown',
      })
    } else if (a.action === 'burst') {
      casts.push({
        action: 'Q',
        slot: slotOf(a.id),
        name: a.id,
        id: a.id,
        frame: a.frame,
        pts,
        icon: null,
        cooldown: null,
        status: 'observed',
        reason: 'cutscene',
      })
    } else if (a.action === 'dash') {
      rawInputs.push({ kind: 'dash', id: a.id, pts, duration: 0.12, frame: a.frame })
    } else if (a.action === 'jump') {
      rawInputs.push({ kind: 'jump', id: a.id, pts, duration: 0.12, frame: a.frame })
    } else if (a.action === 'high_plunge' || a.action === 'low_plunge') {
      rawInputs.push({ kind: 'attack', id: a.id, pts, duration: 0.1, frame: a.frame })
    } else if (a.action === 'attack') {
      // If a sword/polearm N1 immediately chains into `charge` with no separate player click (N1C single hold),
      // fold it into one physical LMB hold input when the character requires normal-before-charge.
      const next = filtered[i + 1]
      if (
        next &&
        next.id === a.id &&
        next.action === 'charge' &&
        NEEDS_NORMAL_IDS.has(a.id) &&
        next.frame - a.frame <= 28
      ) {
        const dur = Math.max(0.36, +((next.frame - a.frame + 18) / 60).toFixed(3))
        rawInputs.push({ kind: 'charge', id: a.id, pts, duration: dur, frame: a.frame })
        i++
        continue
      }
      rawInputs.push({ kind: 'attack', id: a.id, pts, duration: 0.09, frame: a.frame })
    } else if (a.action === 'charge') {
      // Coalesce consecutive Mavuika bike spins into a single continuous LMB hold input.
      if (a.id === 'mavuika') {
        let lastFrame = a.frame + 42
        while (
          i + 1 < filtered.length &&
          filtered[i + 1].id === 'mavuika' &&
          (filtered[i + 1].action === 'charge' || filtered[i + 1].action === 'final') &&
          filtered[i + 1].frame - lastFrame <= 20
        ) {
          i++
          lastFrame = filtered[i].frame + (filtered[i].action === 'final' ? 8 : 42)
        }
        rawInputs.push({
          kind: 'charge',
          id: a.id,
          pts,
          duration: Math.max(0.4, +((lastFrame - a.frame) / 60).toFixed(3)),
          frame: a.frame,
        })
        continue
      }
      rawInputs.push({ kind: 'charge', id: a.id, pts, duration: 0.42, frame: a.frame })
    }
  }
  return { stretches, casts, inputs: rawInputs }
}

function makeSimulatorFromBase(
  ids: string[],
  baseConfig: string,
  runtime: ReturnType<typeof verifyRuntime>,
  runner: ReturnType<typeof nativeRunner>,
): Simulate {
  const cleanBase = baseConfig
    .replace(/\s+ignore_burst_energy=\w+/, '')
    .replace(/^\s*options /m, 'options ignore_burst_energy=true ')
  return async (rotScript, seconds) => {
    const cfg = cleanBase.replace(/\bduration=[\d.]+/, `duration=${seconds}`) + '\n' + rotScript
    const sample = parseSample(await simulateWith(runtime, runner, 'replay', cfg, 1))
    return {
      hits: sample.hits.map((h: any) => ({
        ...h,
        id: h.tag >= 17 && h.tag <= 29 && h.ability !== 'bloom' ? 'reaction' : ids[h.index],
      })),
      actions: sample.actions.map((a: any) => ({ ...a, id: ids[a.index] })),
    }
  }
}

async function runReconstructionCase(params: {
  name: string
  duration: number
  truthInitialActive: string
  truthActions: TimelineAction[]
  truthDps: number
  floats: FloatingHit[]
  stretches: Stretch[]
  casts: ObservedCast[]
  simulate: Simulate
  inputs?: ObservedInput[]
}): Promise<TimelineEvalResult> {
  const { name, duration, truthInitialActive, truthActions, truthDps, stretches, casts, simulate, inputs } = params
  let floats = params.floats
  if (stretches[0]?.id) {
    const probe = await simulate(
      script(observedSteps(stretches, casts, 0), stretches[0].id),
      Math.ceil(duration) + 2,
    ).catch(() => null)
    if (probe) {
      floats = splitGluedFloatingHits(floats, probe.hits, 0).floats
    }
  }
  const useKeys = Boolean(inputs?.length)
  const { log } = await attributeFloatingHits(floats, stretches, casts, 0, duration, simulate, CHAR_ELEMENT, {
    observedInputs: inputs,
    needsNormal: NEEDS_NORMAL_IDS,
    catalystIds: CATALYST_IDS,
  })
  const fitRes = await fit(log, stretches, casts, 0, duration, simulate, undefined, [], {
    inputs,
    needsNormal: NEEDS_NORMAL_IDS,
    trustCastHold: useKeys,
  })
  const explained = explain(log, fitRes)
  rescueCrossActorMatches(floats, log, explained.hits, fitRes.replay.hits, fitRes.pairs, fitRes.sources)

  const predActions = actionsFromReplay(fitRes.replay.actions, duration)
  const predTotalDmg = fitRes.replay.hits
    .filter((h) => h.frame <= Math.round((duration + 0.3) * 60))
    .reduce((sum, h) => sum + h.damage, 0)
  const predDps = predTotalDmg / duration

  return evaluateTimeline({
    name,
    duration,
    truthInitialActive,
    predInitialActive: stretches[0].id,
    truthActions,
    predActions,
    truthDps,
    predDps,
  })
}

async function runBuiltinSuite(dropout: number): Promise<TimelineEvalResult[]> {
  verifiedRust()
  const runtime = verifyRuntime()
  const runner = nativeRunner(runtime)
  const results: TimelineEvalResult[] = []

  // --- Case 1: Six-Constellation Anastasya real recording (round 1, 25s, real HUD + real logged hits + hand-annotated actions.tsv) ---
  {
    const recDir = new URL('../examples/validation/recording/', import.meta.url)
    const start = 6.556267
    const until = 25
    const tsvText = readFileSync(new URL('actions.tsv', recDir), 'utf8')
    const { initialActive: truthInit, actions: truthActions } = actionsFromAnnotatedTsv(tsvText, knownNames(), until)
    const rows = JSON.parse(readFileSync(new URL('../../../public/recording.json', recDir), 'utf8')).rows
    const reference = rows.filter((r: any) => r.ordinal && r.t <= until).sort((a: any, b: any) => a.ordinal - b.ordinal)
    const rawLog: LogHit[] = readFileSync(new URL('hits.tsv', recDir), 'utf8')
      .split('\n')
      .slice(1, reference.length + 1)
      .map((l) => l.split('\t'))
      .map((r) => ({ time: +r[0], id: r[1], element: r[2], damage: +r[3] }))

    const hudRaw = gunzipSync(readFileSync(new URL('hud.jsonl.gz', recDir))).toString()
    const field = readHud(parseFrames(hudRaw).hud, knownNames(), start, start + until)
    const team = engine(fileURLToPath(new URL('../../../public/recording-team.json', recDir)))
    const { simulate } = team(field.party.map((n) => ({ id: knownNames().get(n!)!, name: n! })))
    const duration = rawLog.at(-1)!.time
    const truthDps = rawLog.reduce((s, h) => s + h.damage, 0) / duration

    const allFloats = rawLog.map((h, idx) => mkBenchFloat(idx, Math.round(h.time * 60), h.damage, h.element))
    const droppedFloats = applyRealisticDropout(allFloats, dropout)
    const normStretches = field.stretches.map((s) => ({
      ...s,
      pts: Math.max(0, +(s.pts - start).toFixed(4)),
      end: Math.max(0, +(s.end - start).toFixed(4)),
    }))
    const normCasts: ObservedCast[] = field.casts.map((c) => ({
      ...c,
      pts: Math.max(0, +(c.pts - start).toFixed(4)),
      hold: truthActions.some(
        (a) => a.kind === 'E' && a.id === c.id && a.hold && Math.abs(a.time - (c.pts - start)) < 0.35,
      ),
    }))
    const obsInputs: ObservedInput[] = truthActions
      .filter((a) => a.kind === 'attack' || a.kind === 'charge')
      .map((a) => ({
        kind: a.kind as 'attack' | 'charge',
        id: a.id,
        pts: a.time,
        duration: a.kind === 'charge' ? 0.4 : 0.1,
      }))

    results.push(
      await runReconstructionCase({
        name: '六命冰神实录 · 无键显 (100% 飘字)',
        duration,
        truthInitialActive: truthInit,
        truthActions,
        truthDps,
        floats: allFloats,
        stretches: normStretches,
        casts: normCasts,
        simulate,
      }),
      await runReconstructionCase({
        name: `六命冰神实录 · 无键显 (${Math.round((1 - dropout) * 100)}% 飘字)`,
        duration,
        truthInitialActive: truthInit,
        truthActions,
        truthDps,
        floats: droppedFloats,
        stretches: normStretches,
        casts: normCasts,
        simulate,
      }),
      await runReconstructionCase({
        name: `六命冰神实录 · OBS按键先验 (${Math.round((1 - dropout) * 100)}% 飘字)`,
        duration,
        truthInitialActive: truthInit,
        truthActions,
        truthDps,
        floats: droppedFloats,
        stretches: normStretches,
        casts: normCasts,
        simulate,
        inputs: obsInputs,
      }),
    )
  }

  // --- Helper for full GCSL config benchmarks ---
  const runGcslBenchmark = async (label: string, fullConfigText: string, untilSec: number) => {
    const activeMatch = fullConfigText.match(/^\s*active\s+(\w+)\s*;/m)
    const initialActive = activeMatch ? activeMatch[1] : ''
    const ids = [...fullConfigText.matchAll(/^\s*(\w+) char /gm)].map((m) => m[1])
    const basePart = fullConfigText.replace(/^\s*active\s[\s\S]*$/m, '')
    const rotPart = fullConfigText.slice(fullConfigText.search(/^\s*active\s/m))
    const simulate = makeSimulatorFromBase(ids, basePart, runtime, runner)

    const truthReplay = await simulate(rotPart, Math.ceil(untilSec) + 1)
    const truthHits = truthReplay.hits.filter((h) => h.damage > 0 && h.frame <= Math.round(untilSec * 60))
    const truthActions = actionsFromReplay(truthReplay.actions, untilSec)
    const truthDps = truthHits.reduce((s, h) => s + h.damage, 0) / untilSec

    const { stretches, casts, inputs } = synthesizeObservationFromActions(
      initialActive,
      truthReplay.actions,
      untilSec,
      ids,
    )
    const allFloats = truthHits.map((h, idx) => mkBenchFloat(idx, h.frame, Math.round(h.damage), h.element))
    const droppedFloats = applyRealisticDropout(allFloats, dropout)

    results.push(
      await runReconstructionCase({
        name: `${label} · 无键显 (100% 飘字)`,
        duration: untilSec,
        truthInitialActive: initialActive,
        truthActions,
        truthDps,
        floats: allFloats,
        stretches,
        casts,
        simulate,
      }),
      await runReconstructionCase({
        name: `${label} · 无键显 (${Math.round((1 - dropout) * 100)}% 飘字)`,
        duration: untilSec,
        truthInitialActive: initialActive,
        truthActions,
        truthDps,
        floats: droppedFloats,
        stretches,
        casts,
        simulate,
      }),
      await runReconstructionCase({
        name: `${label} · OBS按键先验 (${Math.round((1 - dropout) * 100)}% 飘字)`,
        duration: untilSec,
        truthInitialActive: initialActive,
        truthActions,
        truthDps,
        floats: droppedFloats,
        stretches,
        casts,
        simulate,
        inputs,
      }),
    )
  }

  // --- Case 2: Dec 24 Skirk Frost recording (N2C / N3C / N5 + out-of-flash N1C, 46s) ---
  const frostTxt = readFileSync(new URL('../examples/validation/field/dec24/frost.txt', import.meta.url), 'utf8')
  await runGcslBenchmark('丝柯克实录(frost)', frostTxt, 46)

  // --- Case 3: Hu Tao Double Hydro (Polearm N1CD dash-cancel + dense Xingqiu/Yelan coordinated rain swords, 22s) ---
  {
    const { catalog: eqCatalog } = loadEquipment()
    const state = initial(eqCatalog, '胡桃双水')
    const { base } = prepare({ ...state, delay: 6, duration: 24 })
    const hutaoRot = [
      'active zhongli;',
      'wait(12 - f()); zhongli skill[hold=1];',
      'wait(82 - f()); xingqiu swap;',
      'wait(92 - f()); xingqiu burst;',
      'wait(148 - f()); xingqiu skill;',
      'wait(195 - f()); yelan swap;',
      'wait(205 - f()); yelan burst;',
      'wait(268 - f()); yelan skill;',
      'wait(312 - f()); hutao swap;',
      'wait(322 - f()); hutao skill;',
      'wait(342 - f()); hutao attack; hutao charge;',
      'wait(402 - f()); hutao dash;',
      'wait(426 - f()); hutao attack; hutao charge;',
      'wait(486 - f()); hutao dash;',
      'wait(510 - f()); hutao attack; hutao charge;',
      'wait(575 - f()); hutao jump;',
      'wait(612 - f()); hutao attack; hutao charge;',
      'wait(675 - f()); hutao dash;',
      'wait(700 - f()); hutao attack; hutao charge;',
      'wait(770 - f()); hutao burst;',
    ].join('\n')
    await runGcslBenchmark('胡桃双水(N1CD闪/跳取消)', base + '\n' + hutaoRot, 15)
  }

  // --- Case 4: Mavuika Melt (Hold CA spin + dash[charge_cancel=1] 双玛头, 18s) ---
  {
    const { catalog: eqCatalog } = loadEquipment()
    const state = initial(eqCatalog, '火神融化')
    const { base } = prepare({ ...state, delay: 6, duration: 20 })
    const mavRot = [
      'active mavuika;',
      'wait(12 - f()); mavuika skill;',
      'wait(48 - f()); xilonen swap;',
      'wait(58 - f()); xilonen skill;',
      'wait(82 - f()); xilonen attack:2;',
      'wait(135 - f()); bennett swap;',
      'wait(145 - f()); bennett skill;',
      'wait(172 - f()); bennett burst;',
      'wait(232 - f()); citlali swap;',
      'wait(242 - f()); citlali skill;',
      'wait(275 - f()); citlali burst;',
      'wait(345 - f()); mavuika swap;',
      'wait(355 - f()); mavuika burst;',
      'wait(470 - f()); mavuika charge;',
      'wait(520 - f()); mavuika dash[charge_cancel=1];',
      'wait(532 - f()); mavuika charge;',
      'wait(582 - f()); mavuika dash[charge_cancel=1];',
      'wait(594 - f()); mavuika charge:2;',
    ].join('\n')
    await runGcslBenchmark('火神融化(双玛头闪重取消)', base + '\n' + mavRot, 13)
  }

  return results
}

function loadCombatReportFromPath(targetPath: string): CombatReportData | null {
  if (statSync(targetPath).isDirectory()) {
    const jsonFile = join(targetPath, 'combat.json')
    if (existsSync(jsonFile)) {
      const parsed = JSON.parse(readFileSync(jsonFile, 'utf8'))
      if (isCombatReportData(parsed)) return parsed
    }
    const readOpt = (f: string) =>
      existsSync(join(targetPath, f)) ? readFileSync(join(targetPath, f), 'utf8') : undefined
    const files: CombatFolderFiles = {
      fieldTsv: readOpt('field.tsv'),
      castsTsv: readOpt('casts.tsv'),
      attacksTsv: readOpt('attacks.tsv'),
      skillsTsv: readOpt('skills.tsv'),
      floatingHitsTsv: readOpt('floating-hits.tsv'),
      obsKeysTsv: readOpt('obs_keys.tsv'),
      reconstructedTxt: readOpt('reconstructed.txt'),
      reportMd: readOpt('report.md'),
    }
    if (files.fieldTsv || files.reconstructedTxt) return parseCombatFolderFiles(targetPath, files)
    return null
  }
  if (extname(targetPath) === '.json') {
    const parsed = JSON.parse(readFileSync(targetPath, 'utf8'))
    if (isCombatReportData(parsed)) return parsed
  }
  return null
}

async function runCustomComparison(params: {
  truthPath: string
  predPath: string
  teamPath?: string
  durationSec?: number
}): Promise<TimelineEvalResult> {
  const { truthPath, predPath, teamPath, durationSec } = params
  verifiedRust()
  const runtime = verifyRuntime()
  const runner = nativeRunner(runtime)
  const known = knownNames()

  const parseTimelineSource = async (
    filePath: string,
  ): Promise<{ initialActive: string; actions: TimelineAction[]; duration: number; dps?: number }> => {
    const report = loadCombatReportFromPath(filePath)
    if (report) {
      if (report.reconstructed && teamPath) {
        const pick = loadTeam(readFileSync(teamPath, 'utf8'))
        const team = pick(report.party.map((p) => ({ id: p.id, name: p.name })))
        const sim = makeSimulatorFromBase(team.ids, team.base, runtime, runner)
        const dur = durationSec ?? report.meta.duration
        const rep = await sim(report.reconstructed, Math.ceil(dur) + 1)
        const activeMatch = report.reconstructed.match(/^\s*active\s+(\w+)\s*;/m)
        const init = activeMatch?.[1] ?? report.stretches[0]?.id ?? ''
        const dps =
          rep.hits.filter((h) => h.frame <= Math.round(dur * 60)).reduce((s, h) => s + h.damage, 0) / Math.max(0.1, dur)
        return { initialActive: init, actions: actionsFromReplay(rep.actions, dur), duration: dur, dps }
      }
      const { initialActive, actions } = actionsFromCombatReport(report)
      return { initialActive, actions, duration: durationSec ?? report.meta.duration }
    }

    const text = readFileSync(filePath, 'utf8')
    if (extname(filePath) === '.tsv') {
      const { initialActive, actions } = actionsFromAnnotatedTsv(text, known, durationSec)
      const dur = durationSec ?? Math.max(1, (actions.at(-1)?.time ?? 1) + 0.5)
      return { initialActive, actions, duration: dur }
    }

    // GCSL script (either full config+script, or rotation-only script paired with --team)
    let fullText = text
    let ids = [...fullText.matchAll(/^\s*(\w+) char /gm)].map((m) => m[1])
    if (!ids.length) {
      if (!teamPath) throw Error(`${filePath} 仅含动作脚本，请通过 --team 提供配装文件以执行引擎回放归一化`)
      const teamRaw = readFileSync(teamPath, 'utf8')
      const baseOnly = teamRaw.replace(/^\s*active\s[\s\S]*$/m, '')
      ids = [...baseOnly.matchAll(/^\s*(\w+) char /gm)].map((m) => m[1])
      if (!ids.length) throw Error('--team 需要包含 4 名角色定义的 axis-team.txt 配置')
      fullText = baseOnly + '\n' + text
    }
    const durMatch = fullText.match(/\bduration=([\d.]+)/)
    const dur = durationSec ?? (durMatch ? Number(durMatch[1]) : 30)
    const activeMatch = fullText.match(/^\s*active\s+(\w+)\s*;/m)
    const initialActive = activeMatch ? activeMatch[1] : ids[0]
    const basePart = fullText.replace(/^\s*active\s[\s\S]*$/m, '')
    const rotPart = fullText.slice(fullText.search(/^\s*active\s/m))
    const sim = makeSimulatorFromBase(ids, basePart, runtime, runner)
    const rep = await sim(rotPart, Math.ceil(dur) + 1)
    const dps =
      rep.hits.filter((h) => h.frame <= Math.round(dur * 60)).reduce((s, h) => s + h.damage, 0) / Math.max(0.1, dur)
    return { initialActive, actions: actionsFromReplay(rep.actions, dur), duration: dur, dps }
  }

  const truth = await parseTimelineSource(truthPath)
  const pred = await parseTimelineSource(predPath)
  const duration = durationSec ?? truth.duration

  return evaluateTimeline({
    name: `${predPath} vs ${truthPath}`,
    duration,
    truthInitialActive: truth.initialActive,
    predInitialActive: pred.initialActive,
    truthActions: truth.actions.filter((a) => a.time <= duration),
    predActions: pred.actions.filter((a) => a.time <= duration),
    truthDps: truth.dps,
    predDps: pred.dps,
  })
}

async function main() {
  const { values } = parseArgs({
    options: {
      truth: { type: 'string' },
      pred: { type: 'string' },
      team: { type: 'string' },
      duration: { type: 'string' },
      dropout: { type: 'string', default: '0.32' },
      out: { type: 'string' },
    },
  })

  let results: TimelineEvalResult[]
  if (values.truth || values.pred) {
    if (!values.truth || !values.pred) {
      throw Error('自定义对比需同时指定 --truth <真值文件> 与 --pred <预测文件或目录>')
    }
    const truthPath = resolve(values.truth)
    const predPath = resolve(values.pred)
    if (!existsSync(truthPath)) throw Error('找不到真值文件 ' + truthPath)
    if (!existsSync(predPath)) throw Error('找不到预测文件 ' + predPath)
    const durationSec = values.duration ? Number(values.duration) : undefined
    results = [
      await runCustomComparison({
        truthPath,
        predPath,
        teamPath: values.team ? resolve(values.team) : undefined,
        durationSec,
      }),
    ]
  } else {
    const dropout = Number(values.dropout)
    if (!Number.isFinite(dropout) || dropout < 0 || dropout >= 0.95) {
      throw Error('--dropout 需在 [0, 0.95) 范围内')
    }
    results = await runBuiltinSuite(dropout)
  }

  const md = formatTimelineEvalMarkdown(results)
  console.log('\n' + md)

  if (values.out) {
    const outPath = resolve(values.out)
    if (extname(outPath) === '.json') {
      writeFileSync(outPath, JSON.stringify(results, null, 2) + '\n')
    } else {
      writeFileSync(outPath, md)
    }
    console.log('已写入 ' + outPath)
  }
}

if (import.meta.main) {
  await main().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
}
