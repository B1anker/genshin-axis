import { writeFile } from 'node:fs/promises'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { search } from '../lib/node/engine.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()
const deep = process.argv.includes('--deep')
const prefix = deep ? 'deep-' : ''
const rows = []
for (const variant of ['常规', '三精通']) {
  const input = { ...initial(catalog, '雷神绫人 · ' + variant), iterations: 128, deep }
  const { best, ranking, failed, config, version } = await search(input)
  if (failed.length) throw Error(JSON.stringify(failed))
  const leaders = ranking.filter((r, i) => ranking.findIndex((x) => x.driver === r.driver) === i)
  const raiden = best.characters[0]
  const report = {
    variant,
    version,
    candidates: ranking.length,
    seconds: best.duration,
    iterations: best.iterations,
    leaders,
    fields: best.characters.map((c) => [c.id, c.field]),
    hyperbloom: raiden.reactions.hyperbloom,
    hyperbloomDps: raiden.sources.hyperbloom,
  }
  console.log(variant, best.driver, Math.round(best.dps), raiden.field, report.hyperbloom, report.hyperbloomDps)
  rows.push(report)
  await writeFile(
    new URL('../examples/' + prefix + (variant === '常规' ? 'standard' : 'mastery') + '.txt', import.meta.url),
    config,
  )
}
await writeFile(
  new URL('../examples/' + prefix + 'comparison.json', import.meta.url),
  JSON.stringify(rows, null, 2) + '\n',
)
