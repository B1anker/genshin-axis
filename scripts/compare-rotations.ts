// Compare against the regular rotations inside one run of the same search.
// Keep the actual winning scripts so the comparison can be inspected offline.
import { writeFile } from 'node:fs/promises'
import { verifyRuntime } from '../lib/node/axis.ts'
import { initial } from '../shared/team/settings.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { search } from '../lib/node/engine.ts'
import { plans } from '../lib/planner.ts'
import { prepare } from '../lib/config.ts'

const { version } = verifyRuntime()
const cases = []
for (const preset of ['奥黛塔星扩散', '菲林斯月感电', '兹白月结晶', '菈乌玛月绽放']) {
  const input = initial(catalog, preset)
  const { ranking, failed, best, config } = await search(input)
  if (failed.length) throw Error(JSON.stringify(failed))
  const { base, team } = prepare(input)
  const regular = plans(team).slice(0, 16)
  const baseline = ranking.find((row) => regular.some((p) => p.driver === row.driver && p.title === row.title))
  const plan = regular.find((p) => p.driver === baseline.driver && p.title === baseline.title)
  cases.push({
    preset,
    team: team.map((c) => c.name),
    seconds: best.duration,
    iterations: best.iterations,
    candidates: ranking.length,
    baseline,
    selected: ranking[0],
    baselineConfig: base + plan.script + '\n',
    config,
  })
  console.log(preset, Math.round(baseline.dps), Math.round(best.dps), best.title)
}
await writeFile(
  new URL('../examples/rotations.json', import.meta.url),
  JSON.stringify({ version, cases }, null, 2) + '\n',
)
