import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import labels from '../engine/tools/catalog/zh.json' with { type: 'json' }
import { extraCharacters } from '../shared/team/roster.ts'

// Ordered Chinese names pin the public ID list, including legacy save order.
const tables = JSON.parse(
  execFileSync('go', ['run', '-mod=readonly', './tools/catalog'], {
    cwd: new URL('../engine/', import.meta.url),
    env: { ...process.env, GOWORK: 'off' },
    encoding: 'utf8',
  }),
)
const elements = {
  Fire: 'pyro',
  Water: 'hydro',
  Ice: 'cryo',
  Electric: 'electro',
  Grass: 'dendro',
  Rock: 'geo',
  Wind: 'anemo',
  Physical: 'physical',
}
const catalog = Object.fromEntries(
  Object.entries(labels).map(([kind, names]) => {
    const items = Object.entries(names).map(([id, name]) => {
      const row = tables[kind][id]
      if (!row || !name || !/^[a-z0-9]+$/.test(id)) throw Error('目录缺失 ' + id)
      const { weaponType, rarity, icon } = row
      switch (kind) {
        case 'characters': {
          const element = elements[row.element]
          if (!element) throw Error('角色元素缺失 ' + id)
          return extraCharacters.includes(id)
            ? { id, name, weaponType, rarity, element, icon }
            : { id, name, weaponType, element, icon, rarity }
        }
        case 'weapons':
          return { id, name, weaponType, rarity }
        case 'sets':
          return { id, name }
        case 'enemies':
          return {
            id,
            name,
            res: Object.fromEntries(
              Object.entries(elements).map(([key, ele]) => [
                ele,
                Math.round(100 * (row.res[key.toLowerCase() + '_resist'] ?? 0)),
              ]),
            ),
          }
        default:
          throw Error(kind)
      }
    })
    console.log(kind, items.length)
    return [kind, items]
  }),
)
writeFileSync(new URL('../public/catalog.json', import.meta.url), JSON.stringify(catalog, null, 2) + '\n')
