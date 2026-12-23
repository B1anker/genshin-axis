// Each trial uses the same private binary and an isolated probe configuration.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { outputDir } from './validation/output.ts'
import { fileURLToPath } from 'node:url'
import { configs, batch, observations, runSample, align, withPreviousObserver } from './validate-recording.ts'
import { traceVideo } from './validate-video.ts'
import { offline, type Observer } from './validation/probe.ts'

function buildProbe({ dance, horn, field, normal, dual, cd, swap, contact, fifth }) {
  return offline({
    oldHonor: true,
    oldHorn: true,
    oldPlume: true,
    oldAnchorContact: true,
    oldHonorHits: true,
    oldICD: true,
    oldHandoff: true,
    oldDance: dance,
    finishHorn: horn,
    longField: field,
    fourth: normal,
    dual,
    shortGate: cd,
    swap,
    contact,
    fifth,
  })
}

const video = observations()
const honor = readFileSync(new URL('../examples/validation/recording/honor.tsv', import.meta.url), 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t').map(Number))
function applications(rows, logs) {
  return honor.map(([ordinal, t, units]) => {
    const hit = rows.find((r) => r.ordinal === ordinal)
    if (hit?.id !== 'anastasya' || hit.t !== t || hit.element !== '冰') throw Error('普攻标注错位 ' + ordinal)
    const frame = hit.frame
    const damage = logs.find(
      (l) => l.frame === frame && l.char_index === 2 && l.event === 'damage' && /^Normal [134]$/.test(l.msg),
    )
    const applied = damage
      ? Number(
          logs.some(
            (l) => l.frame === frame && l.char_index === 2 && l.msg === 'application' && l.logs.abil === damage.msg,
          ),
        )
      : null
    return { ordinal, t, units, frame, applied }
  })
}
function inspect(binary: Observer, script: string): Record<string, any> {
  const { hits, events } = runSample(1, binary, script)
  const rows = align(video, hits)
  const key = [23.64, 23.73, 26.25, 29.16, 29.61, 47.43, 53.64, 54.24, 56.85, 73.29]
  const trace = traceVideo({ config: script, duration: 73.29, seed: 1 }, binary)
  return {
    honor: applications(rows, trace.logs),
    matched: rows.filter((r) => r.status === 'matched').length,
    missing: rows.filter((r) => r.status === 'missing').map((r) => r.t),
    extra: rows.filter((r) => r.status === 'extra').map((r) => [r.frame, r.skill, r.raw]),
    nearby: rows
      .filter((r) => key.includes(r.t))
      .map(({ ordinal, t, observed, frame, skill, raw, normal, critical, layers }) => ({
        ordinal,
        t,
        observed,
        frame,
        skill,
        raw,
        normal,
        critical,
        layers,
      })),
    late: trace.logs
      .filter((l) => l.event === 'damage' && l.frame > 73.29 * 60 && l.char_index === 1)
      .map((l) => [l.frame, l.msg]),
    pulses: events.pulses.filter(([f]) => f >= 2900),
    switchIn: events.actions.find(([f, index, code]) => f > 1390 && index === 0 && code === 'swap')?.[0],
    shatter: events.shatter,
    aura: events.aura.filter((a) => (a.frame >= 1300 && a.frame <= 1760) || (a.frame >= 2800 && a.frame <= 3260)),
    anchor: hits.filter((h) => h.ability === 'Skill (Coordinated)').map((h) => h.frame),
  }
}

export function probe() {
  return withPreviousObserver(runProbes)
}
function runProbes(standard) {
  const results: Record<string, any> = {}
  const launch = { normal: true, dual: true, dance: true, horn: true, field: true, swap: true, contact: true }
  const variants = {
    strict: [standard, configs.team],
    clock: [standard, configs.calibrated],
    revised: [standard, configs.revised],
    laterSkill: [standard, configs.team.replace('wait(2504 ', 'wait(2508 ')],
    fasterDance: [{ dance: true }, configs.calibrated],
    finishHorn: [{ horn: true }, configs.team],
    longerField: [{ field: true }, configs.revised],
    earlierAnchor: [{ cd: true }, configs.team],
    fourthNormal: [{ normal: true }, configs.team],
    bothAuras: [{ normal: true, dual: true }, configs.team],
    combined: [{ normal: true, dual: true, dance: true, horn: true, field: true }, configs.revised],
    timingHypothesis: [launch, configs.revised],
    // Sensitivity only. These inputs are within the recording's resolution.
    oneFrame: [
      { ...launch, fifth: true },
      configs.revised.replace('wait(2989 ', 'wait(2990 ').replace('wait(3104 ', 'wait(3103 '),
    ],
  } as Record<string, [any, string]>
  for (const [name, [mode, script]] of Object.entries(variants)) {
    const bin = mode === standard ? standard : buildProbe(mode)
    const result = inspect(bin, script)
    console.log(
      name,
      result.matched,
      result.missing,
      result.extra.map((x) => x[0]),
    )
    if (name === 'timingHypothesis' || name === 'oneFrame') {
      const { mean, p10, p90, critical, completeCount, samples, rows } = batch(160, bin, script)
      result.trial = { mean, p10, p90, critical, completeCount, samples }
      result.hits = rows.map(({ ordinal, frame, skill, raw, normal, critical, avg, avgCount, c6Mean, c6Count }) => ({
        ordinal,
        frame,
        skill,
        raw,
        normal,
        critical,
        avg,
        avgCount,
        c6Mean,
        c6Count,
      }))
    }
    results[name] = result
  }
  return results
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(join(outputDir(), 'checks.json'), JSON.stringify(probe(), null, 2) + '\n')
}
