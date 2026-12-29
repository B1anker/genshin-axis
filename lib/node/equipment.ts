import { lstatSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { brotliCompressSync, constants } from 'node:zlib'
import base from '../../public/catalog.json' with { type: 'json' }
import { gearSearchText, maxRefine, weaponInfo } from '../../shared/team/gear.ts'

const data = new URL('../../data/', import.meta.url)
const json = (file) => JSON.parse(readFileSync(new URL(file, data), 'utf8'))
const index = (file: string) =>
  new Map<string, any>(
    json(file)
      .filter((x: any) => x.inCatalog)
      .map((x: any) => [x.catalogId, x]),
  )

// Build a presentation-only catalog once at startup. The simulator continues
// to validate against the original identifiers in public/catalog.json.
export function loadEquipment() {
  const images = new Map()
  function image(folder, icon) {
    // Piece records can have an icon name but no downloaded file. Only expose
    // actual local PNGs referenced by the playable roster and its equipment.
    if (!icon?.name || !/^[A-Za-z0-9_-]+$/.test(icon.name)) return ''
    const path = '/icons/' + folder + '/' + icon.name + '.png'
    if (images.has(path)) return path
    const file = new URL('.' + path, data)
    if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) return ''
    images.set(path, file)
    return path
  }

  const characters = base.characters.map((c) => {
    const { yattaId, route, icon, skills, constellations } = json('characters/' + c.id + '.json')
    return {
      ...c,
      yattaId,
      route,
      image: image('characters', icon),
      skills: skills.map(({ kind, name, skillId, icon }) => ({ kind, name, skillId, image: image('skills', icon) })),
      constellations: constellations.map(({ level, name, description, icon }) => ({
        level,
        name,
        description,
        image: image('constellations', icon),
      })),
    }
  })
  const weaponData = index('weapons.json')
  const weapons = base.weapons.map((w) => {
    const { yattaId, route, icon, weaponTypeName, refinement, statsByLevel } = weaponData.get(w.id)
    const levels = {}
    for (const [level, { atk, substat }] of Object.entries<any>(statsByLevel)) {
      if (!/^\d+\+?$/.test(level)) continue
      levels[level] = {
        atk,
        substat: substat
          ? {
              name: substat.name,
              displayValue: substat.displayValue,
              isPercent: substat.isPercent,
            }
          : null,
      }
    }
    return {
      ...w,
      yattaId,
      route,
      image: image('weapons', icon),
      weaponTypeName,
      statsByLevel: levels,
      passive: refinement?.name ?? '',
      effects: refinement?.levels.map((l) => l.description) ?? [],
    }
  })
  const setData = index('artifacts.json')
  const sets = base.sets.map((s) => {
    const { yattaId, route, icon, rarities, bonuses, pieces } = setData.get(s.id)
    return {
      ...s,
      yattaId,
      route,
      image: image('artifacts', icon),
      rarities,
      bonuses,
      pieces: pieces.map(({ slot, slotName, name, icon }) => ({
        slot,
        slotName,
        name,
        image: image('artifacts', icon),
      })),
    }
  })
  return { catalog: { ...base, characters, weapons, sets }, images }
}

// The calculator needs a roster for the pickers and stable IDs to import
// arbitrary teams. Only the open panel/editor needs localized details.
export function splitEquipment(catalog: ReturnType<typeof loadEquipment>['catalog']) {
  const encode = (value: unknown) => {
    const raw = Buffer.from(JSON.stringify(value))
    const br = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })
    return { raw, br }
  }
  const parts = new Map<string, ReturnType<typeof encode>>()
  const hash = createHash('sha256')
  function add(key: string, value: unknown) {
    const data = encode(value)
    hash.update(key).update('\0').update(data.raw)
    parts.set(key + '.json', data)
  }
  const characters = catalog.characters.map(({ skills, constellations, ...item }) => {
    add('char-' + item.id, { skills, constellations })
    return {
      ...item,
      // The burst icon marks bursts in the results, where no detail part has been fetched.
      skills: skills.map(({ kind, skillId, image }) =>
        kind === 'burst' ? { kind, skillId, image } : { kind, skillId },
      ),
    }
  })
  const weapons = catalog.weapons.map((w) => {
    const { statsByLevel, passive, effects, ...item } = w
    const { level, stat } = weaponInfo(w)
    add('weapon-' + w.id, { statsByLevel: { [level]: statsByLevel[level] }, passive, effects })
    return { ...item, maxRefine: maxRefine(w), summary: stat }
  })
  const sets = catalog.sets.map(({ bonuses, pieces, ...item }) => {
    add('set-' + item.id, { bonuses, pieces })
    return { ...item, summary: bonuses.find((b) => b.count === 2)?.description ?? '' }
  })
  // Search matches all refinement ranks. Fetch the searchable text only
  // once a query is entered, scoped to the open picker.
  for (const type of new Set(weapons.map((w) => w.weaponType))) {
    const list = catalog.weapons.filter((w) => w.weaponType === type)
    add('search-' + type, Object.fromEntries(list.map((w) => [w.id, gearSearchText(w)])))
  }
  add('search-sets', Object.fromEntries(catalog.sets.map((s) => [s.id, gearSearchText(s)])))
  const partsPath = '/catalog-parts/' + hash.digest('hex') + '/'
  const index = encode({ ...catalog, characters, weapons, sets, partsPath })
  return { index, parts, partsPath }
}
