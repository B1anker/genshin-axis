import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { loadEquipment } from '../lib/node/equipment.ts'
import { prepare } from '../lib/config.ts'
import { search } from '../lib/node/engine.ts'
import { initial } from '../shared/team/settings.ts'
import { aggregate } from '../shared/team/builds.ts'
import { parseImport } from '../shared/team/importer.ts'
import { applyTeamTier, buildMetrics, packSubstatRolls, suggestedRollsForChar } from '../shared/team/quick-build.ts'

const { catalog } = loadEquipment()

function makeStateWith(members) {
  const base = initial(catalog)
  const team = [...members]
  for (const c of base.team) {
    if (team.length >= 4) break
    if (!team.some((m) => m.id === c.id)) team.push(c)
  }
  return { ...base, team: team.slice(0, 4) }
}

test('GOOD JSON import maps characters, weapons, sets, artifacts and passes config validation', () => {
  const good = {
    format: 'GOOD',
    version: 2,
    characters: [
      { key: 'RaidenShogun', level: 90, constellation: 2, ascension: 6, talent: { auto: 6, skill: 9, burst: 10 } },
      { key: 'Bennett', level: 80, constellation: 6, ascension: 5, talent: { auto: 1, skill: 8, burst: 10 } },
      { key: 'TravelerAnemo', level: 90, constellation: 6, ascension: 6, talent: { auto: 9, skill: 9, burst: 9 } },
    ],
    weapons: [
      { key: 'EngulfingLightning', level: 90, ascension: 6, refinement: 1, location: 'RaidenShogun' },
      { key: 'SkywardBlade', level: 80, ascension: 5, refinement: 1, location: 'Bennett' },
    ],
    artifacts: [
      {
        setKey: 'EmblemOfSeveredFate',
        slotKey: 'flower',
        level: 20,
        rarity: 5,
        mainStatKey: 'hp',
        location: 'RaidenShogun',
        substats: [
          { key: 'critRate_', value: 10.5 },
          { key: 'critDMG_', value: 14.0 },
          { key: 'enerRech_', value: 11.0 },
          { key: 'atk_', value: 5.3 },
        ],
      },
      {
        setKey: 'EmblemOfSeveredFate',
        slotKey: 'plume',
        level: 20,
        rarity: 5,
        mainStatKey: 'atk',
        location: 'RaidenShogun',
        substats: [
          { key: 'critRate_', value: 7.0 },
          { key: 'critDMG_', value: 21.0 },
        ],
      },
      {
        setKey: 'EmblemOfSeveredFate',
        slotKey: 'sands',
        level: 20,
        rarity: 5,
        mainStatKey: 'enerRech_',
        location: 'RaidenShogun',
        substats: [
          { key: 'critRate_', value: 6.6 },
          { key: 'critDMG_', value: 13.2 },
        ],
      },
      {
        setKey: 'EmblemOfSeveredFate',
        slotKey: 'goblet',
        level: 20,
        rarity: 5,
        mainStatKey: 'electro_dmg_',
        location: 'RaidenShogun',
        substats: [
          { key: 'critRate_', value: 9.7 },
          { key: 'atk_', value: 9.9 },
        ],
      },
      {
        setKey: 'NoblesseOblige',
        slotKey: 'circlet',
        level: 20,
        rarity: 5,
        mainStatKey: 'critRate_',
        location: 'RaidenShogun',
        substats: [
          { key: 'critDMG_', value: 20.2 },
          { key: 'enerRech_', value: 10.4 },
        ],
      },
    ],
  }
  const res = parseImport(good, catalog)
  assert.equal(res.format, 'GOOD')
  assert.equal(res.characters.length, 3)

  const raiden = res.characters.find((c) => c.id === 'raidenshogun')
  assert.equal(raiden.build.cons, 2)
  assert.deepEqual(raiden.build.talents, [6, 9, 10])
  assert.equal(raiden.build.weapon, 'engulfinglightning')
  assert.deepEqual(raiden.build.sets, ['emblemofseveredfate', 'emblemofseveredfate'])
  assert.equal(raiden.build.pieces[2].main, 'er')
  assert.equal(raiden.build.pieces[3].main, 'electro%')

  const bennett = res.characters.find((c) => c.id === 'bennett')
  assert.ok(bennett.warnings.some((w) => w.includes('未突破')))
  assert.ok(bennett.warnings.some((w) => w.includes('武器为 80/80 未突破')))

  const traveler = res.characters.find((c) => c.id === 'aetheranemo')
  assert.ok(traveler)
  assert.ok(traveler.warnings.some((w) => w.includes('默认按开启处理')))

  // Must pass strict engine prepare() validation
  assert.doesNotThrow(() => prepare(makeStateWith(res.characters.map((c) => c.build))))
})

test('Enka.Network JSON import maps yattaId, skillIds, affixMap +1, relic icons and pads incomplete sets', () => {
  const raidenMeta = catalog.characters.find((c) => c.id === 'raidenshogun')
  const skills = Object.fromEntries(raidenMeta.skills.map((s, i) => [String(s.skillId), [6, 9, 10][i]]))
  const enka = {
    avatarInfoList: [
      {
        avatarId: Number(raidenMeta.yattaId),
        propMap: { '4001': { val: '90' }, '1002': { val: '6' } },
        talentIdList: [1, 2, 3],
        skillLevelMap: skills,
        equipList: [
          {
            itemId: Number(catalog.weapons.find((w) => w.id === 'engulfinglightning').yattaId),
            weapon: { level: 90, promoteLevel: 6, affixMap: { 113509: 0 } },
            flat: { itemType: 'ITEM_WEAPON' },
          },
          {
            flat: {
              itemType: 'ITEM_RELIQUARY',
              equipType: 'EQUIP_BRACER',
              icon: `UI_RelicIcon_${catalog.sets.find((s) => s.id === 'emblemofseveredfate').yattaId}_4`,
              reliquaryMainstat: { mainPropId: 'FIGHT_PROP_HP', statValue: 4780 },
              reliquarySubstats: [
                { appendPropId: 'FIGHT_PROP_CRITICAL', statValue: 10.1 },
                { appendPropId: 'FIGHT_PROP_CRITICAL_HURT', statValue: 14.8 },
              ],
            },
          },
          {
            flat: {
              itemType: 'ITEM_RELIQUARY',
              equipType: 'EQUIP_NECKLACE',
              icon: `UI_RelicIcon_${catalog.sets.find((s) => s.id === 'emblemofseveredfate').yattaId}_2`,
              reliquaryMainstat: { mainPropId: 'FIGHT_PROP_ATTACK', statValue: 311 },
              reliquarySubstats: [{ appendPropId: 'FIGHT_PROP_CHARGE_EFFICIENCY', statValue: 16.2 }],
            },
          },
        ],
      },
    ],
  }

  const res = parseImport(enka, catalog)
  assert.equal(res.format, 'ENKA')
  assert.equal(res.characters.length, 1)
  const r = res.characters[0]
  assert.equal(r.id, 'raidenshogun')
  assert.equal(r.build.cons, 3)
  assert.deepEqual(r.build.talents, [6, 9, 10])
  assert.equal(r.build.refine, 1)
  assert.deepEqual(r.build.sets, ['emblemofseveredfate', ''])
  assert.ok(r.warnings.some((w) => w.includes('仅装备了 2 件')))
  assert.doesNotThrow(() => prepare(makeStateWith([r.build])))
})

test('gcsim text import parses real video fixture and preserves aggregate totals', async () => {
  const { originalConfig } = await import('../scripts/validation/ice.ts')
  const res = parseImport(originalConfig, catalog)
  assert.equal(res.format, 'GCSIM')
  assert.equal(res.characters.length, 4)
  assert.equal(res.options.duration, 120)
  assert.equal(res.options.enemyLevel, 105)
  assert.equal(res.options.empty, true)

  const ice = res.characters.find((c) => c.id === 'anastasya')
  assert.equal(ice.build.weapon, 'chainbreaker')
  assert.equal(ice.build.refine, 5)
  const agg = aggregate(ice.build.pieces)
  assert.ok(Math.abs(agg.cr - 61.04) < 0.1, `cr=${agg.cr}`)
  assert.ok(Math.abs(agg.cd - 81.6) < 0.1, `cd=${agg.cd}`)
  assert.ok(Math.abs(agg.er - 38.21) < 0.1, `er=${agg.er}`)
  assert.doesNotThrow(() => prepare(makeStateWith(res.characters.map((c) => c.build))))
})

test('quick-build packs substat rolls legally and team tiers pass engine validation', () => {
  const base = initial(catalog, '火神融化')
  const tiered = applyTeamTier(base.team, 'c2_30', catalog)
  assert.ok(tiered.every((m) => m.cons === 2))
  assert.doesNotThrow(() => prepare({ ...base, team: tiered }))

  const mavuika = catalog.characters.find((c) => c.id === 'mavuika')
  const mains = ['hp', 'atk', 'em', 'pyro%', 'cd']
  const rolls = suggestedRollsForChar(mavuika, mains, 24, catalog)
  const { pieces, warnings } = packSubstatRolls(mains, rolls)
  assert.deepEqual(warnings, [])
  const metrics = buildMetrics(pieces)
  assert.ok(metrics.totalRolls >= 22 && metrics.totalRolls <= 26, `rolls=${metrics.totalRolls}`)
  assert.ok(metrics.subCv > 50, `subCv=${metrics.subCv}`)
})

test('search emits stage progress events with monotonic done/total and live bestDps', async () => {
  const cfg = { ...initial(catalog), duration: 30, iterations: 8, driver: 'raidenshogun' }
  const events = []
  const res = await search(cfg, undefined, (ev) => events.push(ev))
  assert.ok(events.length >= 4, `expected progress events, got ${events.length}`)
  const stages = new Set(events.map((e) => e.stage))
  assert.ok(stages.has('initial'))
  assert.ok(stages.has('sample'))
  assert.ok(events.some((e) => e.bestDps > 0))
  assert.ok(res.best.dps > 0)
})
