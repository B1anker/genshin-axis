// Offline comparison. Respects the complete 60s inputs and all 160 paired
// seeds, even when a rotation does not exercise the disputed action.
import { readFileSync } from 'node:fs'
import { parseSample } from '../../lib/sample.ts'
import { axisExecutable } from '../../lib/node/axis.ts'
import { measureTrials, offline, replayTrace, type Probe } from './probe.ts'

const cases: [string, (keyof Probe)[]][] = [
  [
    '19',
    [
      'linneaCancel',
      'linneaWindow',
      'linneaFourthFeed',
      'linneaResummon',
      'linneaFirst',
      'linneaCycle',
      'linneaGap',
      'linneaNearby',
    ],
  ],
  ['04', ['mavuikaWheel', 'mavuikaDash']],
]
function events(trace: any) {
  const { actions, hits } = parseSample(trace)
  return [
    ...actions.map((a) => [a.frame, a.index, a.action]),
    ...hits.map((h) => [h.frame, h.index, h.ability, h.damage]),
  ].sort((a, b) => Number(a[0]) - Number(b[0]))
}
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
for (const [id, probes] of cases) {
  const config = readFileSync(new URL('../../docs/engine/inputs/' + id + '.txt', import.meta.url), 'utf8')
  const baseline = await measureTrials(config, 160, { firstSeed: 1 })
  const live = replayTrace(axisExecutable(), config, 1)
  if (Math.abs(live.dps - baseline[0].dps) > 1e-5) throw Error(id + ' 生产与无开关的批量试验不一致')
  const original = events(live)
  for (const key of probes) {
    const probe = { [key]: true }
    const trial = await measureTrials(config, 160, { firstSeed: 1, probe })
    const modified = events(replayTrace(offline(probe), config, 1))
    const i = Array.from({ length: Math.max(original.length, modified.length) }, (_, i) => i).find(
      (i) => JSON.stringify(original[i]) !== JSON.stringify(modified[i]),
    )
    const delta = trial.map((r, j) => r.dps - baseline[j].dps)
    console.log(
      JSON.stringify({
        id,
        key,
        original: mean(baseline.map((r) => r.dps)),
        trial: mean(trial.map((r) => r.dps)),
        paired: mean(delta),
        changed: delta.filter((x) => x !== 0).length,
        first: i === undefined ? null : [original[i], modified[i]],
      }),
    )
  }
}
