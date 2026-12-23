import { createHash } from 'node:crypto'
import { align, decisions, nativeTrace, recordings, seed, tolerance, type Recording } from './danica-triggers.ts'
import { clockInputs } from './danica-clock.ts'
import { fieldControls } from './field-controls.ts'

export type Limits = { input: string; metrics: Record<string, number>; extras?: number[] }
export type Baseline = Record<string, Limits>
const hash = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex')
export function regressionErrors(before: Baseline, after: Baseline) {
  const errors: string[] = []
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[id],
      b = after[id]
    if (!a || !b || a.input !== b.input) {
      errors.push(id + ' 录像、配置或验证参数发生变更，须单独核对输入')
      continue
    }
    for (const key of new Set([...Object.keys(a.metrics), ...Object.keys(b.metrics)])) {
      const old = a.metrics[key],
        now = b.metrics[key]
      if (![old, now].every((x) => Number.isFinite(x) && x >= 0) || now > old)
        errors.push(id + ' ' + key + ' ' + old + ' → ' + now)
    }
    const prev = [...(a.extras ?? [])]
    for (const frame of b.extras ?? []) {
      const i = prev.findIndex((f) => Math.abs(f - frame) <= tolerance)
      if (i === -1) errors.push(id + ' 新增协同 F' + frame)
      else prev.splice(i, 1)
    }
  }
  return errors
}

export function replayField(binary: string, cases: Recording[] = recordings()) {
  const limits: Baseline = { clock: { input: hash(clockInputs()), metrics: {} } }
  const clips = cases.map((c) => {
    const { releases, nearby } = nativeTrace(c, binary)
    const result = align(c.rows, releases)
    const metrics: Record<string, number> = {}
    for (const m of result.matches) {
      // A missing event can improve to any in-window match. Existing
      // matches each have their own ceiling; a new match cannot offset a loss.
      const key = (m.observed / 100).toFixed(2) + 's'
      metrics[key] = m.actual ? Math.abs(m.errorFrames) : tolerance + 1
      // Guard the source frame separately. Moving the trigger and changing
      // the contact delay in opposite directions can leave damage unchanged.
      metrics[key + '.trigger'] = m.actual ? Math.abs(m.actual.trigger * 100 - m.hit * 60) / 100 : tolerance + 16
    }
    limits[c.id] = { input: hash([seed, tolerance, c]), metrics, extras: result.extras.map((e) => e.frame) }
    return {
      id: c.id,
      split: c.split,
      path: c.path,
      ...result,
      decisions: decisions(c.rows).map((d) => ({ ...d, nearby: nearby(d) })),
    }
  })
  const controls = fieldControls(binary).map(({ id, source, config, metrics, marks, details }) => {
    // Per-contact limits cover timing/damage. A successful recovery of a
    // missing hit must be allowed to add its residual to the reported sum.
    const guarded = Object.fromEntries(
      Object.entries(metrics).filter(([key]) => !/^(?!round)\w+\.(?:frames|maxFrames|damage|maxDamage)$/.test(key)),
    )
    limits[id] = { input: hash([source, config]), metrics: { ...guarded, ...marks } }
    return { id, source, metrics, details }
  })
  return { limits, clips, controls }
}
