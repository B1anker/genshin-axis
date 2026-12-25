import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { initialPanel } from '../lib/node/panel.ts'
import { initial, presets } from '../shared/team/settings.ts'
import { build } from '../shared/team/builds.ts'
import { Invalid } from '../lib/config.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()
const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b)
const party = (name?: string): any => initial(catalog, name)
const item = (id) =>
  build(
    catalog.characters.find((c) => c.id === id),
    catalog,
  )

test('pre-action stats include the weapon, set, ascension passive and team resonance exactly once', async () => {
  const cfg = party('雷神国家队')
  const { active, characters } = await initialPanel(cfg)
  const p = characters[0],
    s = p.stats
  assert.equal(active, 'raidenshogun')
  assert.deepEqual(
    characters.map((c) => c.id),
    cfg.team.map((c) => c.id),
  )
  near(s.hp, 17687.18973314, 1e-3)
  near(s.atk, 2314.41538926, 1e-3)
  near(s.def, 808.30533799, 1e-3)
  near(s.cr, 0.691)
  near(s.cd, 1.354)
  near(s.er, 2.91928)
  near(s['electro%'], 1.233712)
  const mods = Object.fromEntries(p.sources.map(({ key, stats }) => [key, stats]))
  near(mods['pyro-res']['atk%'], 0.25)
  near(mods['emblem-2pc'].er, 0.2)
  near(mods['raiden-a4']['electro%'], 0.767712)
  near(mods['engulfing-lightning']['atk%'], 0.537398)
  cfg.team[2] = item('barbara')
  const changed = (await initialPanel(cfg)).characters[0].stats
  near(s.atk - changed.atk, 0.25 * s.base_atk)
  near(changed.hp - s.hp, 0.25 * s.base_hp)
})

test('artifact changes, talent bonuses and starting HP follow the live loadout', async () => {
  const cfg = party('胡桃双水')
  const first = (await initialPanel(cfg)).characters[0]
  cfg.team[0].hp = 40
  const low = (await initialPanel(cfg)).characters[0]
  near(first.stats.hp, low.stats.hp)
  near(low.currentHP, low.stats.hp * 0.4)
  assert.ok(low.stats.atk > first.stats.atk)
  near(low.stats['pyro%'] - first.stats['pyro%'], 0.33)
  cfg.team[0].pieces[0].value -= 1000
  const modified = (await initialPanel(cfg)).characters[0]
  near(modified.stats.hp, first.stats.hp - 1000)
  near(modified.currentHP, modified.stats.hp * 0.4)
  cfg.team = ['xingqiu', 'tartaglia', 'skirk', 'furina'].map(item)
  cfg.team[0].cons = 6
  const panel = await initialPanel(cfg)
  assert.deepEqual(panel.characters[0].levels, [10, 13, 12])
  assert.deepEqual(cfg.team[0].talents, [9, 9, 9])
})

test('conditional cryo resonance is excluded. A teammate weapon with a passive ER share is included', async () => {
  const cfg = party('奥黛塔星扩散')
  const first = (await initialPanel(cfg)).characters[0]
  cfg.team[3] = item('barbara')
  const next = (await initialPanel(cfg)).characters[0]
  near(first.stats.cr, next.stats.cr)
  cfg.team[1].weapon = 'favoniussword'
  const last = (await initialPanel(cfg)).characters[0]
  near(next.stats.er - last.stats.er, 0.20295, 1e-5)
})

test('pre-action sources reconstruct the final stats in every preset', async () => {
  for (const key of Object.keys(presets)) {
    for (const { stats, sources, currentHP } of (await initialPanel(party(key))).characters) {
      const sum = {}
      for (const effect of sources) {
        for (const [k, v] of Object.entries(effect.stats)) sum[k] = (sum[k] ?? 0) + v
      }
      for (const k of ['hp', 'atk', 'def']) {
        sum[k] = (sum[k] ?? 0) + sum['base_' + k] * (1 + (sum[k + '%'] ?? 0))
        sum[k + '%'] = 0
      }
      near(currentHP, stats.hp)
      // Independent modifier logs use 6 decimal places.
      for (const [k, s] of Object.entries(stats)) near(s, sum[k] ?? 0, 0.02)
    }
  }
})

test('the preview uses the same config validation as simulation', async () => {
  const cfg = party()
  cfg.team[0].id = 'bad;'
  await assert.rejects(initialPanel(cfg), Invalid)
})
