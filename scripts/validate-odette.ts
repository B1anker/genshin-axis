// Test a single A1 timing change against frozen recordings. The comparison
// uses an isolated axis_audit build. Neither released engine reads the flag.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { verifiedRust } from './rust-build.ts'
import { traceVideo } from './validate-video.ts'
import { recordings, seed } from './validation/danica-triggers.ts'
import { fieldControls } from './validation/field-controls.ts'
import { outputDir } from './validation/output.ts'
import { offline, type Observer } from './validation/probe.ts'

export function firstDanceSteps(binary: Observer) {
  return recordings()
    .filter((c) => c.id === 'old' || c.id === 'new')
    .map((c) => {
      const { logs } = traceVideo({ config: c.config, duration: c.duration, seed }, binary)
      const hits = logs.filter((e) => e.event === 'calc')
      const summons = hits.filter((e) => e.msg === 'Adagio: Phantom Night Dancers')
      const rounds = summons.map((s) => {
        const steps = hits.filter(
          (e) =>
            e.char_index === s.char_index &&
            e.frame > s.frame &&
            e.frame <= s.frame + 248 &&
            e.msg.endsWith('Dance Move (Stellar-Conduct)'),
        )
        return steps.map((e) => ({
          step: e.msg.split('"')[1],
          frame: e.frame,
          afterSummon: e.frame - s.frame,
          stacks: Math.round((e.logs.reaction_mods['odette-a1-buff'] ?? 0) / 0.15),
        }))
      })
      return { id: c.id, rounds }
    })
}

export function transferComparison() {
  const rust = verifiedRust()
  const current = offline({})
  const delayed = offline({ delayOdetteTransfer: true })
  const before = fieldControls(current)
  const after = fieldControls(delayed)
  // Verify the unmodified observer independently, including each error
  // (not just the number of hits that could be aligned).
  const original = fieldControls(rust.path)
  const teams = before.map((c, i) => {
    const candidate = after[i]
    assert.equal(c.id, candidate.id)
    assert.equal(c.source, candidate.source)
    assert.equal(c.config, candidate.config)
    assert.deepEqual(c.marks, original[i].marks, c.id + ' 原始逐击误差未复现')
    const changes = Object.entries(c.marks).flatMap(([key, value]) => {
      const shifted = candidate.marks[key]
      if (!key.endsWith('.damage')) {
        assert.equal(shifted, value, c.id + ' 非伤害指标变化 ' + key)
        return []
      }
      return value === shifted ? [] : [{ key, before: value, after: shifted }]
    })
    const improved = changes.filter((r) => r.after < r.before).length
    return { id: c.id, improved, worsened: changes.length - improved, changes }
  })
  const baseline = firstDanceSteps(current)
  assert.deepEqual(baseline, firstDanceSteps(rust.path))
  return { seed, source: rust.source, delayFrames: 8, baseline, delayed: firstDanceSteps(delayed), teams }
}

if (import.meta.main) {
  const report = transferComparison()
  const file = join(outputDir(), 'odette-transfer.json')
  writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
  for (const c of report.teams) console.log(c.id, '同档绝对伤害误差缩小', c.improved, '条，增大', c.worsened, '条')
  console.log('层数与逐条差异已写入', file)
}
