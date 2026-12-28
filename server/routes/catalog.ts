import { readFile } from 'node:fs/promises'
import { loadEquipment, splitEquipment } from '../../lib/node/equipment.ts'
import { acceptsBrotli } from '../../lib/node/wasm.ts'
import { acceptEncoding, createRoutes, fail, immutable, sendEncoded, sendFile } from '../http.ts'

const { catalog, images } = loadEquipment()
const jsonType = 'application/json; charset=utf-8'
const catalogBody = Buffer.from(JSON.stringify(catalog))
const sets = catalog.sets.map(({ id, rarities, bonuses }) => ({ id, rarities, bonuses }))

/** The calculator's small index, plus details fetched once a panel is opened. */
function splitCatalogRoutes() {
  const { index, parts, partsPath } = splitEquipment(catalog)
  const app = createRoutes()
  app.get('/catalog.json', async (c, next) => {
    if (c.req.query('calculator') === undefined) return next()
    const br = acceptsBrotli(acceptEncoding(c))
    return sendEncoded(c, { bytes: br ? index.br : index.raw, br, type: jsonType }, 'no-store')
  })
  app.get('/catalog-parts/*', (c) => {
    const { path } = c.req
    const part = path.startsWith(partsPath) && parts.get(path.slice(partsPath.length))
    if (!part) return fail(c, 404, '配装数据已更新，请刷新页面。')
    const br = acceptsBrotli(acceptEncoding(c))
    return sendEncoded(c, { bytes: br ? part.br : part.raw, br, type: jsonType }, immutable)
  })
  return app
}

/** Characters, weapons, sets and their icons. */
export function catalogRoutes({ splitCatalog }: { splitCatalog?: boolean } = {}) {
  const app = createRoutes()
  if (splitCatalog) app.route('/', splitCatalogRoutes())
  app.get('/catalog.json', (c) => sendFile(c, catalogBody))
  app.get('/sets.json', (c) => c.json(sets))
  app.get('/icons/*', async (c, next) => {
    const file = images.get(c.req.path)
    if (!file) return next()
    let bytes: Buffer
    try {
      bytes = await readFile(file)
    } catch {
      return fail(c, 404, '图标不存在')
    }
    return sendFile(c, bytes, 'image/png')
  })
  return app
}
