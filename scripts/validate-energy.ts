// Reproduce the historical failure, separate engine and input changes, then
// replay one observed crit at a time. No part of ranking uses these overrides.
import { writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve, join } from 'node:path'
import { outputDir } from './validation/output.ts'
import { fileURLToPath } from 'node:url'
import { cases, originalConfig, withNormals } from './validation/ice.ts'
import { cycles, skills } from './validation/ice-evidence.ts'
import { observedFavonius as favonius } from './validation/observed-favonius.ts'
import { energyLedger } from './validation/energy-ledger.ts'
import { energyMarkdown } from './validation/energy-report.ts'
import { critReplay, filmReplay } from './validation/crit-replay.ts'
import { critMarks } from './validation/observed-crits.ts'
import { measureConfig, observerBinary, seed } from './impact/run.ts'
import { traceVideo } from './validate-video.ts'
import { parseSample } from '../lib/sample.ts'

const [clip] = cases
const legacy = { ...clip, config: originalConfig }
const hash = (s) => createHash('sha256').update(s).digest('hex')
const archon = 'anastasya'
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length

export function summarizeEnergy(c: any, trace: any, id: string, title: string, note: string, condition: any = null) {
  const ledger = energyLedger(trace, c.config, { seconds: c.duration })
  if (ledger.warnings.length) throw Error(id + ' ' + ledger.warnings.join('\n'))
  const { hits } = parseSample(trace)
  const windows = cycles.map(({ cycle, from, to }) => {
    const checks = ledger.decisions.filter((d) => d.id === archon && d.t >= from && d.t < to)
    const cast = checks.filter((d) => d.cast)
    if (cast.length > 1 || !checks.length) throw Error('Q 窗口错位 ' + cycle)
    const q = cast[0] ?? checks.at(-1)
    const first = checks[0]
    return {
      cycle,
      value: q.value,
      need: q.need,
      cast: q.cast,
      frame: q.frame,
      first: first.frame,
      cd: q.cdFrames,
      checks: checks.filter((d) => !d.cast).length,
      deficit: q.deficit,
    }
  })
  // This fixture has a single target. Keep even non-crits and off-field
  // damage so a missing proc can be checked against the weapon's conditions.
  const attempts = []
  const weapons = ledger.team.filter((m) => m.weapon.startsWith('favonius'))
  for (const h of hits) {
    const member = weapons.find((m) => m.index === h.index)
    if (!member || h.frame >= ledger.endFrame) continue
    const active = ledger.swaps.findLast((s) => s.frame <= h.frame)?.id
    const procs = ledger.events.filter((e) => e.favonius && e.sourceId === member.id)
    const last = procs.findLast((e) => e.produced < h.frame)
    const icd = last ? Math.max(0, last.produced + 360 - h.frame) : 0
    const batch = procs.find((e) => e.produced === h.frame)
    attempts.push({
      id: member.id,
      frame: h.frame,
      active,
      ability: h.ability,
      damage: h.damage,
      crit: h.crit,
      icd,
      procFrame: batch?.produced ?? null,
    })
  }
  const dps = hits.filter((h) => h.frame < ledger.endFrame).reduce((n, h) => n + h.damage, 0) / c.duration
  return { id, title, note, seed: c.seed, configSha256: hash(c.config), condition, windows, dps, attempts, ledger }
}

async function distribution(engine, config) {
  const rows = await measureConfig(engine, config, 160, { seconds: clip.duration })
  const counts = {}
  for (const row of rows) {
    const q = row[archon + '.Q'] ?? 0
    counts[q] = (counts[q] ?? 0) + 1
  }
  return {
    engine,
    seed,
    count: rows.length,
    configSha256: hash(config),
    counts,
    meanDps: avg(rows.map((r) => r.dps)),
    meanQ: avg(rows.map((r) => r[archon + '.Q'] ?? 0)),
    sixDps: avg(rows.filter((r) => r[archon + '.Q'] === 6).map((r) => r.dps)),
  }
}

export async function compareEnergy() {
  const baseline = traceVideo(legacy, observerBinary('preEnergy'))
  const current = traceVideo(legacy, observerBinary('video'))
  const revised = traceVideo(clip, observerBinary('video'))
  // F23 to F54 (Danica), F2536 to F2571 (Alyosha). Gauge flashes are
  // only time proxies. Do not transfer these estimates to other teams.
  const travel = {
    ...clip,
    config: clip.config.replace('"alyosha",34', '"alyosha",70').replace('"danica",34', '"danica",62'),
  }
  const delayed = traceVideo(travel, observerBinary('video'))
  const annotated = (c, trace, id, title) => {
    const result = filmReplay(c, trace, critMarks)
    const n = result.anchors.filter((m) => m.matched).length
    return summarizeEnergy(
      c,
      result.trace,
      id,
      title,
      (c === clip ? '修订轴' : '延长辅助飞行时间的修订轴') +
        '，按录像判暴匹配 ' +
        n +
        ' / ' +
        critMarks.length +
        ' 击。其余命中自然判定。受录像条件约束的单场结果不计入平均 DPS。',
      result.anchors,
    )
  }
  const isolate = (id, title, note, c, trace, condition) => {
    const replay = critReplay(c, trace, condition, { energy: c === clip })
    const row = summarizeEnergy(c, replay, id, title, note, condition)
    if (!row.ledger.events.some((e) => e.favonius && e.sourceId === condition.id && e.produced === condition.frame))
      throw Error('未触发预期的西风，检查冷却和前后台 ' + id)
    return row
  }
  const runs = [
    summarizeEnergy(legacy, baseline, 'baseline', '历史原轴', '复现原始漏 Q。种子 730003，飞行 34 帧，双雷即时到账。'),
    summarizeEnergy(
      legacy,
      current,
      'current',
      '仅修正引擎',
      '原配装、原轴、相同种子。双雷球按飞行延迟到账，普重击离场不再给后台角色回能。',
    ),
    isolate(
      'paired',
      '原轴 · 阿罗夏 E',
      '仅将历史第 5 轮阿罗夏 E 改为录像所示暴击，西风按实际条件判定。',
      legacy,
      baseline,
      { id: 'alyosha', ability: 'Skill', frame: 5069, crit: true },
    ),
    isolate(
      'danica',
      '原轴 · 达妮卡 Q',
      '仅将历史第 5 轮达妮卡 Q 首击中的普通雷伤改为暴击，未改星超导段。',
      legacy,
      baseline,
      { id: 'danica', ability: 'Burst', frame: 5494, crit: true },
    ),
    summarizeEnergy(
      clip,
      revised,
      'revised',
      '修订录像轴',
      '当前引擎，补入达妮卡 3 段普攻，按最后一次蓄能闪光估计冰神微粒飞行 62 帧，其他角色 34 帧。保留自然暴击。',
    ),
    isolate(
      'entry',
      '修订轴 · 入场暴击',
      '在修订录像轴上，仅对齐第 6 轮达妮卡入场暴击，按正常武器冷却和接球条件复跑。',
      clip,
      revised,
      { id: 'danica', ability: 'Skill Entry', frame: 6516, crit: true },
    ),
    annotated(clip, revised, 'film', '修订轴 · 录像判暴'),
    summarizeEnergy(
      travel,
      delayed,
      'travel',
      '延长辅助飞行',
      '用槽闪间隔估算飞行。达妮卡 62 帧、阿罗夏 70 帧，保留自然暴击。该假设下第三轮达妮卡的球晚于最后一次检查。',
    ),
    annotated(travel, delayed, 'travelFilm', '延长飞行 · 录像判暴'),
  ]
  const experiments = {
    baseline: await distribution('preEnergy', originalConfig),
    current: await distribution('video', originalConfig),
    normals: await distribution('video', withNormals),
    revised: await distribution('video', clip.config),
    travel: await distribution('video', travel.config),
  }
  for (const run of runs)
    console.log(run.id, run.windows.map((w) => (w.cast ? 'Q' : w.value.toFixed(5))).join(' '), Math.round(run.dps))
  for (const [k, v] of Object.entries(experiments)) console.log(k, v.counts, Math.round(v.meanDps))
  return {
    url: clip.url,
    fps: clip.fps,
    simulationFps: 60,
    duration: clip.duration,
    cycles,
    skills,
    favonius,
    supportCasts: { alyosha: [121, 747, 1362, 1942, 2538, 3123], danica: [292, 915, 1510, 2077, 2682, 3260] },
    originalConfig,
    config: clip.config,
    travelConfig: travel.config,
    experiments,
    runs,
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await compareEnergy()
  writeFileSync(join(outputDir(), 'energy.json'), JSON.stringify(result) + '\n')
  writeFileSync(join(outputDir(), 'energy.md'), energyMarkdown(result))
}
