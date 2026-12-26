import { readFile } from 'node:fs/promises'
import { loadEquipment, splitEquipment } from '../../lib/node/equipment.ts'
import { acceptsBrotli } from '../../lib/node/wasm.ts'
import { immutable, type Route } from '../http.ts'

const { catalog, images } = loadEquipment()
const catalogBody = Buffer.from(JSON.stringify(catalog))
const sets = catalog.sets.map(({ id, rarities, bonuses }) => ({ id, rarities, bonuses }))

/** The calculator's small index, plus details fetched once a panel is opened. */
function splitCatalogRoute(): Route {
  const { index, parts, partsPath } = splitEquipment(catalog)
  return ({ path, url, acceptEncoding, respond, sendEncoded }) => {
    const isIndex = path === '/catalog.json' && url.searchParams.has('calculator')
    if (!isIndex && !path.startsWith('/catalog-parts/')) return false
    const asset = isIndex ? index : path.startsWith(partsPath) && parts.get(path.slice(partsPath.length))
    if (!asset) return respond(404, { error: '配装数据已更新，请刷新页面。' })
    const br = acceptsBrotli(acceptEncoding)
    sendEncoded(
      { bytes: br ? asset.br : asset.raw, br, type: 'application/json; charset=utf-8' },
      isIndex ? 'no-store' : immutable,
    )
  }
}

/** Characters, weapons, sets and their icons. */
export function catalogRoutes({ splitCatalog }: { splitCatalog?: boolean } = {}): Route[] {
  return [
    ...(splitCatalog ? [splitCatalogRoute()] : []),
    ({ path, respond }) => {
      if (path === '/catalog.json') return respond(200, catalogBody)
      if (path === '/sets.json') return respond(200, sets)
      return false
    },
    async ({ path, respond }) => {
      if (!images.has(path)) return false
      try {
        respond(200, await readFile(images.get(path)), 'image/png')
      } catch {
        respond(404, { error: '图标不存在' })
      }
    },
  ]
}
