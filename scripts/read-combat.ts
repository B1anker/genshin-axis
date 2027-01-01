// Read a general 16:9 combat video (without requiring a dummy-stage damage log):
// runs v2 ONNX floating-damage extraction + HUD switches/E/Q, then bridges into
// the Rust engine replay and fit() to verify damage ratios and skill timings.
//   bun run read:combat <video.mp4 | vision.json> --team <file> [--enemy-level 110] [--stride N] [--out dir]
// Setup and limits: docs/recording-combat.md

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import catalog from '../public/catalog.json' with { type: 'json' }
import { engineDir } from '../lib/node/axis.ts'
import {
  type CombatAttack,
  type CombatCast,
  type CombatHit,
  type CombatObsKey,
  type CombatPartyMember,
  type CombatReportData,
  type CombatStretch,
  computeGearStats,
  computeSummary,
} from '../lib/recording/combat-report.ts'
import { knownNames } from './read-log.ts'
import {
  attributeFloatingHits,
  deduplicateFragments,
  detectCombatWindow,
  formatCombatReport,
  formatObsKeysTsv,
  inferSkillPlunges,
  needsNormalChargeIds,
  readNeuralHud,
  rescueCrossActorMatches,
  resolveObservedInputs,
  splitGluedFloatingHits,
  type VisionPayload,
} from './recording/combat.ts'
import { attacksTsv, explain, fit, observedSteps, script, skillsTsv } from './recording/fit.ts'
import { type Cast, castsTsv, fieldTsv, readHud } from './recording/hud.ts'
import { ensureCombatModels, requiredModelsForCombat } from './recording/models.ts'
import { resolveRecordingPython } from './recording/python.ts'
import { engine } from './recording/replay.ts'

const CHAR_ELEMENT = new Map<string, string>(catalog.characters.map((c) => [c.id, c.element.toLowerCase()]))
const CHAR_NAME = new Map<string, string>(catalog.characters.map((c) => [c.id, c.name]))
const CATALYST_IDS = new Set<string>(
  catalog.characters.filter((c) => c.weaponType.toLowerCase() === 'catalyst').map((c) => c.id),
)
const NEEDS_NORMAL_IDS = needsNormalChargeIds(catalog.characters)

async function extractVision(video: string, outJson: string, extraArgs: string[]) {
  const python = resolveRecordingPython()
  const scriptPath = fileURLToPath(new URL('./recording/combat_vision.py', import.meta.url))
  const child = Bun.spawn([python, scriptPath, video, '--out', outJson, ...extraArgs], {
    stdout: 'inherit',
    stderr: 'inherit',
  })
  const code = await child.exited
  if (code)
    throw Error('画面识别失败。请先运行 bun run setup:ocr 安装录像识别 Python 依赖（详见 docs/recording-combat.md）')
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      team: { type: 'string' },
      out: { type: 'string' },
      'enemy-level': { type: 'string', default: '110' },
      'enemy-count': { type: 'string', default: '1' },
      'enemy-res': { type: 'string' },
      'min-conf': { type: 'string', default: '0.42' },
      stride: { type: 'string' },
      conf: { type: 'string', default: '0.35' },
      'hud-mode': { type: 'string', default: 'auto' },
      'hud-encoder': { type: 'string' },
      'hud-temporal': { type: 'string' },
      yolo: { type: 'string' },
      ocr: { type: 'string' },
      'verify-ocr': { type: 'string' },
      temporal: { type: 'string' },
      'start-sec': { type: 'string' },
      'end-sec': { type: 'string' },
      name: { type: 'string', multiple: true },
    },
  })

  if (positionals.length !== 1) {
    throw Error(
      '用法：bun run read:combat <录像.mp4 或 vision.json> --team <配装文件> [--enemy-level 110] [--stride N] [--hud-mode auto|obs|nn|rules]',
    )
  }
  const input = resolve(positionals[0])
  if (!existsSync(input)) throw Error('找不到文件 ' + input)

  if (values.temporal && extname(input) === '.json') {
    throw Error('--temporal 需要原始录像文件，请用视频重新提取')
  }
  if (values['verify-ocr'] && extname(input) === '.json') {
    throw Error('--verify-ocr 需要原始录像文件，请用视频重新提取')
  }

  const enemyLevel = Number(values['enemy-level'])
  const enemyCount = Number(values['enemy-count'])
  const enemyRes = values['enemy-res'] !== undefined ? Number(values['enemy-res'].replace(/%$/, '')) : undefined
  const minConf = Number(values['min-conf'])
  const hudMode = values['hud-mode']
  if (!Number.isFinite(enemyLevel) || enemyLevel <= 0) throw Error('--enemy-level 需要正数')
  if (!Number.isInteger(enemyCount) || enemyCount < 1 || enemyCount > 3) throw Error('--enemy-count 仅支持 1 到 3')
  if (enemyRes !== undefined && (!Number.isFinite(enemyRes) || enemyRes < -100 || enemyRes > 300)) {
    throw Error('--enemy-res 需要在 -100 到 300（百分比）之间')
  }
  if (!Number.isFinite(minConf) || minConf < 0 || minConf > 1) throw Error('--min-conf 需要在 0 到 1 之间')
  if (!['auto', 'obs', 'nn', 'rules'].includes(hudMode)) {
    throw Error('--hud-mode 仅支持 auto、obs、nn 或 rules')
  }

  const known = knownNames(values.name)
  const replay = values.team
    ? engine(values.team, enemyLevel, {
        enemyCount: enemyCount > 1 ? enemyCount : undefined,
        enemyRes,
      })
    : null

  const clipStem = basename(input, extname(input))
  const outDir = resolve(values.out ?? join(engineDir(), 'recordings', `${clipStem}-combat`))
  mkdirSync(outDir, { recursive: true })

  const visionPath = extname(input) === '.json' ? input : join(outDir, 'vision.json')
  if (extname(input) !== '.json') {
    const neededModels = requiredModelsForCombat({
      hudMode,
      yolo: values.yolo,
      ocr: values.ocr,
      hudEncoder: values['hud-encoder'],
      hudTemporal: values['hud-temporal'],
    })
    const cached = neededModels.length ? (await ensureCombatModels({ keys: neededModels })).paths : null
    const yoloPath = values.yolo ?? cached?.yolo
    const ocrPath = values.ocr ?? cached?.ocr
    const hudEncoderPath = values['hud-encoder'] ?? (hudMode !== 'rules' ? cached?.hudEncoder : undefined)
    const hudTemporalPath = values['hud-temporal'] ?? (hudMode !== 'rules' ? cached?.hudTemporal : undefined)

    await extractVision(input, visionPath, [
      '--conf',
      values.conf,
      '--hud-mode',
      hudMode,
      ...(values.stride ? ['--stride', values.stride] : []),
      ...(hudEncoderPath ? ['--hud-encoder', hudEncoderPath] : []),
      ...(hudTemporalPath ? ['--hud-temporal', hudTemporalPath] : []),
      ...(yoloPath ? ['--yolo', yoloPath] : []),
      ...(ocrPath ? ['--ocr', ocrPath] : []),
      ...(values.temporal ? ['--temporal', values.temporal] : []),
      ...(values['verify-ocr'] ? ['--verify-ocr', values['verify-ocr']] : []),
      ...(values['start-sec'] ? ['--start-sec', values['start-sec']] : []),
      ...(values['end-sec'] ? ['--end-sec', values['end-sec']] : []),
    ])
  }

  const vision: VisionPayload = JSON.parse(readFileSync(visionPath, 'utf8'))
  // 旧版 vision.json 没有记录帧率，按 60 帧处理
  const fps = typeof vision.meta.fps === 'number' && vision.meta.fps > 0 ? vision.meta.fps : 60
  const rawFloats = vision.floating_hits
    .filter((h) => h.confidence >= minConf && h.damage >= 100)
    .sort((a, b) => a.first_pts - b.first_pts)
  const { kept: floatsAll, dropped: droppedFrags } = deduplicateFragments(rawFloats, { fps })
  if (!floatsAll.length) throw Error('过滤后没有可用的飘字命中，请检查 --min-conf 或画面内容')

  const getHud = (from = -Infinity, to = Infinity) =>
    vision.hud_nn ? readNeuralHud(vision.hud_nn, known, from, to) : readHud(vision.hud, known, from, to)
  const fullHud = getHud()
  const hudLayout = typeof vision.hud_nn?.meta?.layout === 'string' ? vision.hud_nn.meta.layout : undefined
  if (hudLayout === 'non-pc') {
    console.warn('警告：未检测到 PC 键鼠 HUD 按键框（可能为手机触屏或手柄界面），当前 HUD 模型仅支持 PC 键鼠布局。')
  }
  if (!fullHud.stretches.length) {
    throw Error('未从右侧队伍栏识别出站场信息。目前仅支持 PC 键鼠四人界面（16:9 / 16:10 / 21:9 或窗口化录像）')
  }

  const { start, end, duration } = detectCombatWindow(floatsAll, fullHud.casts)
  const field = getHud(start, end)
  let floats = floatsAll.filter((h) => h.first_pts >= start && h.first_pts <= end)
  const resolvedHudMode = typeof vision.meta.hud_mode === 'string' ? vision.meta.hud_mode : undefined

  console.log(`\n=== 无战报实战识别：${clipStem} ===`)
  if (resolvedHudMode) console.log(`HUD 识别模式：${resolvedHudMode}`)
  if (droppedFrags) console.log(`去重剔除同窗口截断碎片：${droppedFrags} 条`)
  console.log(`自动定位战斗窗口：${start.toFixed(2)}s ~ ${end.toFixed(2)}s（时长 ${duration.toFixed(2)}s）`)
  console.log(`右侧队伍栏识别：${field.party.map((n, i) => `${i + 1}.${n ?? '?'}`).join('  ')}`)
  console.log(
    `站场 ${field.stretches.length} 段，HUD 观测施放 ${field.casts.filter((c) => c.status === 'observed').length} 次，高置信飘字 ${floats.length} 击（conf>=${minConf}）`,
  )

  const writeFloatingHitsTsv = () => {
    const lines = [
      'first_frame\tpeak_frame\tseconds\tdamage\telement_est\tconfidence\ttrack_len',
      ...floats.map(
        (f) =>
          `${f.first_frame}\t${f.peak_frame}\t${Math.max(0, f.first_pts - start).toFixed(3)}\t${f.damage}\t${f.element_est}\t${f.confidence.toFixed(3)}\t${f.track_len}`,
      ),
    ]
    writeFileSync(join(outDir, 'floating-hits.tsv'), lines.join('\n') + '\n')
  }
  writeFloatingHitsTsv()
  if (vision.hud_nn?.input_actions?.length) {
    writeFileSync(join(outDir, 'obs_keys.tsv'), formatObsKeysTsv(vision.hud_nn.input_actions, field.party, start, end))
  }

  if (!replay) {
    writeFileSync(join(outDir, 'field.tsv'), fieldTsv(field.stretches, start, []))
    writeFileSync(join(outDir, 'casts.tsv'), castsTsv(field.casts, start))
    console.log('\n未提供 --team，仅写出 floating-hits.tsv、field.tsv 和 casts.tsv：' + outDir)
    return
  }

  const party = field.party.flatMap((name, i) => {
    const id = known.get(name ?? '') ?? field.stretches.find((s) => s.slot === i + 1)?.id
    return id ? [{ id, name: name ?? id }] : []
  })
  const { simulate, notes } = replay(party)
  for (const note of notes) console.log('配装 ' + note)

  console.log('\n[1/3] 运行 Rust 基础回放（切人 + E/Q）归属后台与技能飘字…')
  const observed = inferSkillPlunges(field.casts, field.stretches, floats, vision.hud_nn?.input_actions)
  if (field.stretches[0]?.id) {
    const probe = await simulate(
      script(observedSteps(field.stretches, observed, start), field.stretches[0].id),
      Math.ceil(duration) + 2,
    ).catch(() => null)
    if (probe) {
      const glued = splitGluedFloatingHits(floats, probe.hits, start)
      if (glued.splitCount || glued.rescuedCount) {
        floats = glued.floats
        writeFloatingHitsTsv()
        console.log(`  引擎伤害档位拆分叠字粘连：拆开 ${glued.splitCount} 条，去粘连修正 ${glued.rescuedCount} 条`)
      }
    }
  }
  const observedInputs = resolveObservedInputs(
    vision.hud_nn?.input_actions,
    field.stretches,
    field.party,
    known,
    start,
    end,
  )
  const { log, matchedBase, activeFallback } = await attributeFloatingHits(
    floats,
    field.stretches,
    observed,
    start,
    duration,
    simulate,
    CHAR_ELEMENT,
    {
      inputActions: vision.hud_nn?.input_actions,
      observedInputs,
      needsNormal: NEEDS_NORMAL_IDS,
      catalystIds: CATALYST_IDS,
    },
  )
  console.log(`  基础回放直接归属 ${matchedBase} 击，余下 ${activeFallback} 击送入 fit()`)

  console.log(
    observedInputs.length
      ? `[2/3] 运行 fit() 结合 ${observedInputs.length} 次物理按键先验校准普攻、重击、冲刺与技能来源…`
      : '[2/3] 运行 fit() 反推普攻、重击、E 点/长按与技能来源…',
  )
  const fitRes = await fit(log, field.stretches, observed, start, duration, simulate, undefined, field.taps, {
    inputs: observedInputs,
    needsNormal: NEEDS_NORMAL_IDS,
    trustCastHold: resolvedHudMode === 'obs',
  })
  const explained = explain(log, fitRes)

  console.log('[3/3] 执行终轮跨角色核验与误差归因…')
  const rescued = rescueCrossActorMatches(floats, log, explained.hits, fitRes.replay.hits, fitRes.pairs, fitRes.sources)
  const { hits, attacks, entries, presses } = explained

  const landed = field.casts.map((_, i) => log.filter((_, j) => hits[j].source?.cast === i))
  const row = (action: 'E' | 'Switch-in') => (e: { frame: number; id: string; hits: number[] }) => ({
    seconds: e.frame / 60,
    id: e.id,
    action,
    hits: e.hits.map((i) => log[i]),
  })
  const inferred = [
    ...entries.map(row('Switch-in')),
    ...presses.filter((p) => p.cast === undefined && p.hits.length).map(row('E')),
  ]
  const settled = new Set(presses.filter((p) => p.hits.length).map((p) => p.cast))
  const finalCasts = field.casts.map((c, i): Cast => (settled.has(i) ? { ...c, status: 'inferred' } : c))

  const reconstructedText = script(fitRes.steps, field.stretches[0].id)
  writeFileSync(join(outDir, 'field.tsv'), fieldTsv(field.stretches, start, log))
  writeFileSync(join(outDir, 'casts.tsv'), castsTsv(finalCasts, start, landed, inferred))
  writeFileSync(join(outDir, 'attacks.tsv'), attacksTsv(log, attacks))
  writeFileSync(join(outDir, 'skills.tsv'), skillsTsv(log, hits))
  writeFileSync(join(outDir, 'reconstructed.txt'), reconstructedText)

  const report = formatCombatReport({
    clipStem,
    start,
    end,
    duration,
    hudMode: resolvedHudMode,
    hudLayout,
    party,
    stretches: field.stretches,
    casts: finalCasts,
    attacksCount: attacks.length,
    floats,
    log,
    hits,
    rescued,
    charName: CHAR_NAME,
  })
  writeFileSync(join(outDir, 'report.md'), report)

  const partyMembers: CombatPartyMember[] = field.party.flatMap((name, i) => {
    const id = known.get(name ?? '') ?? field.stretches.find((s) => s.slot === i + 1)?.id
    return id ? [{ slot: i + 1, id, name: CHAR_NAME.get(id) ?? name ?? id }] : []
  })
  const stretchRows: CombatStretch[] = field.stretches.map((s) => {
    const segStart = Math.max(0, +(s.pts - start).toFixed(3))
    const segEnd = Math.max(segStart, +(s.end - start).toFixed(3))
    const segHits = log.filter((h) => h.id === s.id && h.time >= segStart - 0.05 && h.time <= segEnd + 0.05)
    return {
      slot: s.slot,
      id: s.id ?? 'unknown',
      name: s.id ? (CHAR_NAME.get(s.id) ?? s.name ?? s.id) : s.name,
      start: segStart,
      end: segEnd,
      duration: +(segEnd - segStart).toFixed(3),
      frame: s.frame,
      pts: s.pts,
      damage: segHits.reduce((sum, h) => sum + h.damage, 0),
      hitCount: segHits.length,
    }
  })
  const castRows: CombatCast[] = [
    ...finalCasts.map((c, i): CombatCast => {
      const ch = landed[i] ?? []
      return {
        time: Math.max(0, +(c.pts - start).toFixed(3)),
        id: c.id ?? 'unknown',
        action: c.action,
        status: c.status,
        reason: c.reason,
        hold: Boolean((c as { hold?: boolean }).hold),
        icon: c.icon ?? null,
        cooldown: c.cooldown ?? null,
        frame: c.frame,
        pts: c.pts,
        damage: ch.reduce((sum, h) => sum + h.damage, 0),
        hitCount: ch.length,
      }
    }),
    ...inferred.map(
      (c): CombatCast => ({
        time: +c.seconds.toFixed(3),
        id: c.id,
        action: c.action,
        status: 'inferred',
        damage: c.hits.reduce((sum, h) => sum + h.damage, 0),
        hitCount: c.hits.length,
      }),
    ),
  ].sort((a, b) => a.time - b.time)
  const attackRows: CombatAttack[] = attacks.map((a) => ({
    time: +(a.frame / 60).toFixed(3),
    id: a.id,
    name: a.name,
    damage: a.hits.reduce((sum, idx) => sum + (log[idx]?.damage ?? 0), 0),
    hitCount: a.hits.length,
  }))
  const obsKeyRows: CombatObsKey[] = (vision.hud_nn?.input_actions ?? [])
    .filter((a) => a.pts >= start && a.pts <= end)
    .map((a) => ({
      time: +(a.pts - start).toFixed(3),
      frame: a.frame,
      slot: a.slot,
      char: field.party[a.slot - 1] ?? `slot${a.slot}`,
      action: a.kind,
      key: a.key,
      durationMs: Math.round(a.duration * 1000),
    }))
  const hitRows: CombatHit[] = log.map((l, i) => {
    const h = hits[i]
    const f = floats[i]
    return {
      index: i,
      time: l.time,
      firstFrame: f?.first_frame ?? null,
      peakFrame: f?.peak_frame ?? null,
      pts: f ? +f.first_pts.toFixed(3) : +(start + l.time).toFixed(3),
      id: l.id,
      element: l.element,
      elementEst: f?.element_est ?? l.element,
      damage: l.damage,
      simDamage: h.ratio && h.ratio > 0 ? Math.round(l.damage / h.ratio) : null,
      skill: h.skill ?? null,
      action: h.source?.kind ?? null,
      pressed: h.source ? +(h.source.frame / 60).toFixed(2) : null,
      crit: h.crit,
      status: h.status,
      ratio: h.ratio,
      confidence: f ? +f.confidence.toFixed(3) : null,
      trackLen: f?.track_len ?? null,
    }
  })
  const combatData: CombatReportData = {
    version: 1,
    clipStem,
    meta: {
      start,
      end,
      duration,
      hudMode: resolvedHudMode,
      fps: typeof vision.meta.fps === 'number' ? vision.meta.fps : undefined,
      width: typeof vision.meta.width === 'number' ? vision.meta.width : undefined,
      height: typeof vision.meta.height === 'number' ? vision.meta.height : undefined,
      droppedFragments: droppedFrags,
      matchedBase,
      activeFallback,
      rescued,
    },
    party: partyMembers,
    summary: computeSummary({
      hits: hitRows,
      stretches: stretchRows,
      casts: castRows,
      attacks: attackRows,
      obsKeys: obsKeyRows,
    }),
    gear: computeGearStats(
      hitRows,
      partyMembers.map((p) => p.id),
    ),
    stretches: stretchRows,
    casts: castRows,
    attacks: attackRows,
    obsKeys: obsKeyRows,
    hits: hitRows,
    reconstructed: reconstructedText,
    reportMarkdown: report,
  }
  writeFileSync(join(outDir, 'combat.json'), JSON.stringify(combatData, null, 2) + '\n')

  console.log('\n' + report)
  console.log('已写入 ' + outDir)
  console.log('可视化报告：http://127.0.0.1:4371/combat.html?name=' + encodeURIComponent(basename(outDir)))
}

if (import.meta.main)
  await main().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
