import assert from 'node:assert/strict'
import { test } from 'bun:test'
import catalog from '../public/catalog.json' with { type: 'json' }
import { aggregate, build, mainOptions, subOptions } from '../shared/team/builds.ts'
import { initial } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'

function preset(id) {
  return build(
    catalog.characters.find((c) => c.id === id),
    catalog,
  )
}

test('all suggested gear matches the catalog, weapon class and artifact slot', () => {
  const input = initial(catalog)
  for (const c of catalog.characters) {
    const b = build(c, catalog)
    assert.equal(b.id, c.id)
    assert.ok(
      catalog.weapons.some((w) => w.id === b.weapon && w.weaponType === c.weaponType),
      c.id,
    )
    assert.equal(b.sets.length, 2)
    for (const name of b.sets)
      assert.ok(
        catalog.sets.some((s) => s.id === name),
        name,
      )
    assert.equal(b.pieces.length, 5)
    b.pieces.forEach(({ main, value, subs }, i) => {
      assert.ok(value > 0, c.id)
      assert.equal(value, mainOptions[i][main], c.id)
      assert.equal(subs.length, 4)
      assert.equal(new Set([main, ...subs.map(([k]) => k)]).size, 5, c.id + ' / ' + i)
      for (const [stat, amount] of subs) {
        assert.ok(subOptions.includes(stat) && amount > 0 && Number.isFinite(amount), c.id)
      }
    })
    const team = [b, ...input.team.filter((other) => other.id !== c.id).slice(0, 3)]
    assert.deepEqual(prepare({ ...input, team }).team[0].stats, aggregate(b.pieces), c.id)
  }
})

test('stellar and lunar presets use the stat their abilities scale with', () => {
  for (const id of [
    'odette',
    'aethercryo',
    'luminecryo',
    'sandrone',
    'anastasya',
    'danica',
    'vesna',
    'flins',
    'ineffa',
  ]) {
    assert.equal(preset(id).pieces[3].main, 'atk%', id)
  }
  for (const [id, cup] of Object.entries({
    mitya: 'em',
    columbina: 'hp%',
    linnea: 'def%',
    zibai: 'def%',
    lohen: 'cryo%',
  }))
    assert.equal(preset(id).pieces[3].main, cup, id)
  assert.deepEqual(preset('vesna').sets, ['scarletproof', 'scarletproof'])
  assert.deepEqual(preset('sandrone').sets, ['disenchantmentindeepshadow', 'disenchantmentindeepshadow'])
})

test('Odette swaps goblet main stats without changing total substats or rewriting a custom cup', () => {
  const cfg = initial(catalog, '冰神双冰双雷')
  const odette = cfg.team.find((c) => c.id === 'odette')
  assert.equal(odette.weapon, 'favoniussword')
  assert.deepEqual(
    odette.pieces.slice(2).map((p) => p.main),
    ['er', 'atk%', 'cr'],
  )
  assert.deepEqual(aggregate(odette.pieces.map(({ subs }) => ({ subs }))), {
    atk: 33,
    'atk%': 29.7,
    def: 19,
    em: 61,
    er: 33,
    cd: 85.4,
    cr: 33,
  })
  odette.pieces[3].main = 'cryo%'
  const stats = prepare(cfg).team.find((c) => c.id === 'odette').stats
  assert.equal(stats['cryo%'], 46.6)
  assert.equal(stats['atk%'], 29.7)
  assert.equal(preset('odette').pieces[3].main, 'atk%')
})

test('aggregation keeps percentage points separate from flat values and ignores empty lines', () => {
  assert.deepEqual(
    aggregate([
      {
        main: 'atk',
        value: 311,
        subs: [
          ['atk%', 5.3],
          ['cr', 3.1],
          ['', 0],
        ],
      },
      {
        main: 'atk%',
        value: 46.6,
        subs: [
          ['atk', 16],
          ['cr', 6.6],
        ],
      },
    ]),
    { atk: 327, 'atk%': 51.9, cr: 9.7 },
  )
})

test('different builds reflect distinct scaling and energy needs', () => {
  const stats = (id) => aggregate(preset(id).pieces)
  assert.ok(stats('raidenshogun').er > 65)
  assert.equal(stats('raidenshogun')['electro%'], 46.6)
  assert.ok(stats('kukishinobu').em >= 600)
  assert.ok(stats('hutao').em >= 187)
  assert.ok(stats('neuvillette')['hp%'] > 46.6)
  assert.ok(stats('xilonen')['def%'] > 100)
  assert.ok(!stats('sangonomiyakokomi').cr)
  assert.equal(stats('eula')['phys%'], 58.3)
  for (const id of ['mavuika', 'skirk']) assert.equal(stats(id).er, undefined)
  const prune = preset('prune')
  assert.deepEqual(
    prune.pieces.slice(2).map((p) => p.main),
    ['atk%', 'atk%', 'atk%'],
  )
  assert.equal(prune.sets[0], 'viridescentvenerer')
})

test('crit allocation allows for the preset weapon, passive and set on key hits', () => {
  // Bonuses below exclude the default 5% and artifact main/substats.
  const bonuses = {
    chasca: 19.2 + 40,
    mualani: 19.2 + 40,
    wriothesley: 22.1 + 36,
    clorinde: 19.2 + 20,
    columbina: 19.2 + 15,
    furina: 19.2 + 16,
    sandrone: 19.2 + 16,
  }
  for (const [id, bonus] of Object.entries(bonuses)) {
    const { cr, cd } = aggregate(preset(id).pieces)
    assert.ok(5 + bonus + cr <= 100 && cd >= 120, id)
  }
})

test('editing a preset does not mutate later builds or the two-piece template', () => {
  const first = preset('nilou')
  const reference = preset('nilou')
  first.sets[0] = ''
  first.pieces[0].subs[0][1] = 99
  first.talents[0] = 1
  assert.deepEqual(preset('nilou'), reference)
})
