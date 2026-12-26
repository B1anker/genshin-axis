import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { verifiedRust } from '../scripts/rust-build.ts'
import { dec24Baseline, replayDec24, scoreClip } from '../scripts/validation/dec24.ts'
import { regressionErrors } from '../scripts/validation/field.ts'
import { replayTrace } from '../scripts/validation/probe.ts'

test('field gate covers every recorded hit and refuses changed inputs', () => {
  const { clips, limits } = replayDec24(verifiedRust().path)
  expect(clips.map((c) => c.observed + c.harmony.observed)).toEqual([307, 348, 432])
  const frozen = dec24Baseline(limits)
  expect(regressionErrors(frozen, limits)).toEqual([])
  limits.geo.input += 'changed'
  expect(regressionErrors(frozen, limits)).toHaveLength(1)
})

test('a repeated total cannot hide a missing hit, a reversed pair or a different contributor', () => {
  const load = (ext: string) =>
    readFileSync(join(import.meta.dir, '../examples/validation/field/dec24/geo.' + ext), 'utf8')
  const trace = replayTrace(verifiedRust().path, load('txt'), 1)
  const lines = load('tsv').trimEnd().split('\n')
  const score = (input: string[]) => scoreClip(input.join('\n'), trace).metrics
  const reference = score(lines)
  const changed = [...lines]
  // Counterfactual readings, never passed into the simulator.
  ;[changed[4], changed[5]] = [changed[5], changed[4]]
  changed[1] = changed[1].replace('\tSkill\t', '\tUnknown attack\t')
  changed[3] = changed[3].replace('\t11609\t', '\t5804\t')
  changed[10] = changed[10].replace('\tzibai\t', '\tlinnea\t')
  const errors = score(changed)
  for (const key of ['#1.missing', '#3.damage', '#5.order', 'harmony.1.owner']) {
    expect(errors[key]).toBeGreaterThan(reference[key])
  }
})
