import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial, presets } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { modifierName } from '../lib/modifier-names.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

const party = (name) => prepare(initial(catalog, name)).team

test('labels resonance, character talent, constellation and equipment from the catalog', () => {
  const team = party('雷神国家队')
  const name = (key) => modifierName(key, team[0], team)
  assert.equal(name('pyro-res'), '双火共鸣')
  assert.equal(name('hydro-res-hpp'), '双水共鸣')
  assert.equal(name('dendro-res-50'), '双草共鸣')
  assert.equal(name('raiden-a4'), '雷电将军 · 4阶突破天赋 · 殊胜之御体')
  assert.equal(name('bennett-a1'), '班尼特 · 1阶突破天赋 · 热情复燃')
  assert.equal(name('xiangling-c6'), '香菱 · 6命 · 大龙卷旋火轮')
  assert.equal(name('engulfing-lightning'), '薙草之稻光')
  assert.equal(name('emblem-2pc'), '绝缘之旗印 · 2件套')
})

test('distinguishes off-field sources, mixed sets and unrecognized keys', () => {
  const team = party('那维莱特双水')
  const name = (key) => modifierName(key, team[0], team)
  assert.equal(name('xiphos-kaedeharakazuha'), '枫原万叶 · 西福斯的月光')
  assert.equal(name('eternalflow-hpp'), '万世流涌大典')
  for (const key of ['xiphos-furina', 'homa-hp', 'unlisted-a4', 'other-2pc', 'vv-2pc', 'constructor', '__proto__']) {
    assert.equal(name(key), key)
  }
  const nilou = party('菈乌玛月绽放').find((c) => c.id === 'nilou')
  assert.equal(modifierName('tom-2pc', nilou), '千岩牢固 · 2件套')
  assert.equal(modifierName('vg-2pc', nilou), '花海甘露之光 · 2件套')
  assert.equal(modifierName('tom-4pc', nilou), 'tom-4pc')
})

test('translates all applied frame-zero modifiers in real preset logs', async () => {
  verify()
  for (const name of Object.keys(presets)) {
    const { base, team } = prepare(initial(catalog, name))
    const sample = await simulate(base + 'active ' + team[0].id + ';\nsleep(1);\n', true)
    const checks = sample.logs.filter((e) => e.event === 'snapshot' && e.frame === 0 && e.msg === 'stats-check')
    assert.equal(checks.length, 4, name)
    for (const { logs, char_index } of checks) {
      for (const [key, v] of Object.entries(logs)) {
        if (!Array.isArray(v) || v[0] !== 'status: added') continue
        const label = modifierName(key, team[char_index], team)
        assert.match(label, /\p{Script=Han}/u, name + ' ' + key)
      }
    }
  }
})
