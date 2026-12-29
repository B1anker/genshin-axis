import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import original from '../public/catalog.json' with { type: 'json' }
import { loadEquipment, splitEquipment } from '../lib/node/equipment.ts'
import { matchingGear, maxRefine, weaponInfo } from '../shared/team/gear.ts'
import { parseImport } from '../shared/team/importer.ts'
import { initial, presets } from '../shared/team/settings.ts'

const { catalog, images } = loadEquipment()

test('the split calculator index preserves presets, import IDs and refinements without detail records', () => {
  const { index, parts } = splitEquipment(catalog)
  const db = JSON.parse(index.raw.toString())
  const read = (key) => JSON.parse(parts.get(key + '.json').raw.toString())
  assert.ok(index.raw.length < Buffer.byteLength(JSON.stringify(catalog)) / 5)
  assert.ok(db.characters.every((c) => !c.constellations && c.skills.every((s) => !s.name)))
  // Results mark bursts with these before any detail part is fetched.
  assert.ok(db.characters.every((c) => images.has(c.skills.find((s) => s.kind === 'burst').image)))
  assert.ok(db.weapons.every((w) => !w.effects && !w.statsByLevel))
  assert.ok(db.sets.every((s) => !s.bonuses && !s.pieces))
  for (const name of Object.keys(presets)) assert.deepEqual(initial(db, name), initial(catalog, name))
  for (const c of catalog.characters) {
    assert.deepEqual(read('char-' + c.id), { skills: c.skills, constellations: c.constellations })
  }
  for (const [i, w] of catalog.weapons.entries()) {
    const detail = read('weapon-' + w.id)
    assert.deepEqual(weaponInfo({ ...db.weapons[i], ...detail }), weaponInfo(w))
    assert.equal(maxRefine(db.weapons[i]), maxRefine(w))
    assert.deepEqual(detail.effects, w.effects)
  }
  for (const s of catalog.sets) {
    assert.deepEqual(read('set-' + s.id), { bonuses: s.bonuses, pieces: s.pieces })
  }
  const c = catalog.characters.find((c) => c.id === 'raidenshogun')
  const w = catalog.weapons.find((w) => w.id === 'engulfinglightning')
  const enka = {
    avatarId: Number(c.yattaId),
    skillLevelMap: Object.fromEntries(c.skills.map((s, i) => [s.skillId, 2 + i])),
    equipList: [{ itemId: Number(w.yattaId), weapon: { level: 90, affixMap: { 113509: 4 } } }],
  }
  assert.deepEqual(parseImport(enka, db), parseImport(enka, catalog))
  assert.equal(parseImport(enka, db).characters[0].build.refine, 5)
  for (const [key, query] of [
    ['sword', '顺风而行'],
    ['polearm', '爆伤'],
    ['sets', '充能'],
  ]) {
    const list = (data) => (key === 'sets' ? data.sets : data.weapons.filter((w) => w.weaponType === key))
    const search = read('search-' + key)
    assert.deepEqual(
      Object.keys(search),
      list(db).map((item) => item.id),
    )
    assert.deepEqual(
      matchingGear(list(db), query, '', search).map((item) => item.id),
      matchingGear(list(catalog), query, '').map((item) => item.id),
    )
  }
})

test('local metadata preserves the playable catalog and exposes only its referenced PNGs', () => {
  const used = new Set()
  for (const kind of ['characters', 'weapons', 'sets']) {
    assert.equal(catalog[kind].length, original[kind].length)
    for (const [i, item] of catalog[kind].entries()) {
      const base = original[kind][i]
      for (const key in base) assert.deepEqual(item[key], base[key])
      used.add(item.image)
      for (const x of [...(item.skills ?? []), ...(item.constellations ?? [])]) used.add(x.image)
      for (const piece of item.pieces ?? []) if (piece.image) used.add(piece.image)
    }
  }
  assert.deepEqual(new Set(images.keys()), used)
  for (const [path, file] of images) {
    assert.match(path, /^\/icons\/(characters|skills|constellations|weapons|artifacts)\/[A-Za-z0-9_-]+\.png$/)
    assert.equal(file.href, new URL('../data' + path, import.meta.url).href)
    assert.equal(readFileSync(file).subarray(0, 8).toString('hex'), '89504e470d0a1a0a', path)
  }
})

test('the local character sheet retains skill kinds and the original C3 description', () => {
  for (const c of catalog.characters) {
    for (const kind of ['normal', 'skill', 'burst']) assert.ok(c.skills.find((s) => s.kind === kind)?.name, c.id)
    assert.deepEqual(
      c.constellations.map((v) => v.level),
      [1, 2, 3, 4, 5, 6],
    )
  }
  const xilonen = catalog.characters.find((c) => c.id === 'xilonen')
  const c3 = xilonen.constellations[2]
  assert.equal(c3.name, '献予日炎的巡行式')
  assert.match(c3.description, /音火锻淬的技能等级提高3级/)
})

test('weapon metadata preserves ascensions, passive ranks and weapons without refinements', () => {
  for (const w of catalog.weapons) {
    const high = w.rarity > 2
    const stats = w.statsByLevel[high ? 90 : 70]
    assert.ok(stats.atk > 0 && w.weaponTypeName)
    assert.ok(w.statsByLevel['20+'].atk > w.statsByLevel[20].atk)
    if (high) {
      assert.ok(stats.substat.name && Number.isFinite(stats.substat.displayValue))
      assert.ok(w.passive && [1, 5].includes(w.effects.length))
      assert.ok(w.effects.every((s) => s && !/[<>]/.test(s)))
    } else {
      assert.equal(stats.substat, null)
      assert.deepEqual(w.effects, [])
    }
  }
  const sword = catalog.weapons.find((w) => w.id === 'favoniussword')
  assert.equal(sword.statsByLevel[90].substat.name, '元素充能效率')
  assert.match(sword.effects[0], /60%/)
  assert.match(sword.effects[4], /100%/)
})

test('artifact slots keep their own names without substituting the flower for missing images', () => {
  for (const s of catalog.sets) {
    assert.deepEqual(
      s.bonuses.map((b) => b.count),
      [2, 4],
    )
    assert.deepEqual(
      s.pieces.map((p) => p.slot),
      ['flower', 'plume', 'sands', 'goblet', 'circlet'],
    )
    assert.equal(s.pieces[0].image, s.image)
    assert.ok(s.pieces.slice(1).every((p) => p.name && p.slotName && p.image !== s.image))
  }
})
