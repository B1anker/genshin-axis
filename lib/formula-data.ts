import { readFileSync } from 'node:fs'
import catalog from '../public/catalog.json' with { type: 'json' }

const read = (path: string) => JSON.parse(readFileSync(new URL('../data/' + path, import.meta.url), 'utf8'))

// The worker only needs names and the exact crit rolls used to explain hits.
// Keep the same projection for the CLI and the snapshot embedded by Vite.
function critByLevel(stats: Record<string, any>, field: 'ascensionStat' | 'substat') {
  const levels: Record<string, { key: string; value: number }> = {}
  for (const [level, row] of Object.entries(stats ?? {})) {
    const stat = row[field]
    if (stat?.key === 'FIGHT_PROP_CRITICAL' || stat?.key === 'FIGHT_PROP_CRITICAL_HURT') {
      levels[level] = { key: stat.key, value: stat.value }
    }
  }
  return levels
}

const characters = Object.fromEntries(
  catalog.characters.map(({ id }) => {
    const { passives, constellations, statsByLevel } = read('characters/' + id + '.json')
    return [
      id,
      {
        passives: passives.map((p) => p?.name ?? ''),
        constellations: constellations.map((c) => c?.name ?? ''),
        ascension: critByLevel(statsByLevel, 'ascensionStat'),
      },
    ]
  }),
)
const weapons: Record<string, ReturnType<typeof critByLevel>> = {}
for (const weapon of read('weapons.json')) {
  const levels = critByLevel(weapon.statsByLevel, 'substat')
  if (Object.keys(levels).length) weapons[weapon.id] = levels
}

export default { characters, weapons }
