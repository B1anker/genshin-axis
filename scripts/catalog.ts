import { readFileSync, writeFileSync } from 'node:fs'
import labels from '../data/catalog-zh.json' with { type: 'json' }
import monstersFile from '../rust/axis-data/data/monsters.json' with { type: 'json' }
import { extraCharacters } from '../shared/team/roster.ts'

const dataDir = new URL('../data/', import.meta.url)
const readJson = (path: string) => JSON.parse(readFileSync(new URL(path, dataDir), 'utf8'))

const charIndex = new Map<string, any>(
  readJson('characters.json')
    .filter((x: any) => x.inCatalog)
    .map((x: any) => [x.catalogId, x]),
)
const weaponIndex = new Map<string, any>(
  readJson('weapons.json')
    .filter((x: any) => x.inCatalog)
    .map((x: any) => [x.catalogId, x]),
)
const setIndex = new Map<string, any>(
  readJson('artifacts.json')
    .filter((x: any) => x.inCatalog)
    .map((x: any) => [x.catalogId, x]),
)
const monsters = monstersFile.monsters as Record<string, { resist: Record<string, number> }>
const resistOrder = ['pyro', 'hydro', 'cryo', 'electro', 'dendro', 'geo', 'anemo', 'physical'] as const

// Ordered Chinese names pin the public ID list, including legacy save order.
const catalog = Object.fromEntries(
  Object.entries(labels).map(([kind, names]) => {
    const items = Object.entries(names).map(([id, name]) => {
      if (!name || !/^[a-z0-9]+$/.test(id)) throw Error('目录缺失 ' + id)
      switch (kind) {
        case 'characters': {
          const entry = charIndex.get(id)
          if (!entry) throw Error('目录缺失 ' + id)
          const detail = readJson('characters/' + entry.id + '.json')
          const { weaponType, rarity, element } = detail
          const icon = detail.icon?.name
          if (!element) throw Error('角色元素缺失 ' + id)
          return extraCharacters.includes(id)
            ? { id, name, weaponType, rarity, element, icon }
            : { id, name, weaponType, element, icon, rarity }
        }
        case 'weapons': {
          const row = weaponIndex.get(id)
          if (!row) throw Error('目录缺失 ' + id)
          return { id, name, weaponType: row.weaponType, rarity: row.rarity }
        }
        case 'sets': {
          if (!setIndex.has(id)) throw Error('目录缺失 ' + id)
          return { id, name }
        }
        case 'enemies': {
          const row = monsters[id]
          if (!row) throw Error('目录缺失 ' + id)
          return {
            id,
            name,
            res: Object.fromEntries(resistOrder.map((ele) => [ele, Math.round(100 * (row.resist[ele] ?? 0))])),
          }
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
