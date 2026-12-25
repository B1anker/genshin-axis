import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/node/engine.ts'
import { hitEffects } from '../lib/hit-effects.ts'
import { verifyRuntime as verify } from '../lib/node/axis.ts'

verify()
const party = (preset) => prepare({ ...initial(catalog, preset), duration: 20 })

test('only accepted nonzero hit modifiers are shown, once per target', () => {
  const { team } = party('雷神国家队')
  const accepted = ['status: added', 'expiry_frame: -1', 'dmg%: 0.42']
  const logs = [1, 2].map((target) => ({
    frame: 123,
    event: 'damage',
    char_index: 3,
    logs: {
      target,
      damage: 700,
      ele: 'pyro',
      'pyro-res': accepted,
      pre_damage_mods: [
        'emblem-4pc',
        accepted,
        'the-catch',
        ['status: rejected', 'reason: conditions not met'],
        'raiden-e',
        ['status: added', 'expiry_frame: 200', 'dmg%: 0'],
        'unknown',
        accepted,
      ],
    },
  }))
  logs.push({ ...logs[0], event: 'calc' }, { ...logs[0], logs: { ...logs[0].logs, damage: 0 } })
  assert.deepEqual(
    hitEffects({ logs }, team),
    [1, 2].map((target) => ({
      start: 123,
      end: 124,
      source: 3,
      recipient: 3,
      target,
      key: 'emblem-4pc',
      kind: 'set',
      label: '绝缘之旗印 · 4件套',
      detail: '元素爆发伤害加成 +42%',
    })),
  )
  const nobLogs = [
    {
      frame: 201,
      event: 'damage',
      char_index: 2,
      logs: {
        target: 1,
        damage: 500,
        ele: 'pyro',
        pre_damage_mods: ['nob-2pc', ['status: added', 'expiry_frame: -1', 'dmg%: 0.2']],
      },
    },
  ]
  assert.equal(hitEffects({ logs: nobLogs }, team)[0].detail, '元素爆发伤害加成 +20%')
})

test('the same Pyronado hit records weapon, set and teammate bonuses independently', async () => {
  const { team, base } = party('雷神国家队')
  const sample = await simulate(base + 'active raidenshogun;\nraidenshogun skill;\nxiangling burst, attack:5;\n', true)
  const rows = hitEffects(sample, team)
  const catchBuff = rows.find((e) => e.key === 'the-catch')
  assert.equal(catchBuff.kind, 'weapon')
  assert.equal(catchBuff.source, 3)
  assert.equal(catchBuff.detail, '暴击率 +12% · 元素爆发伤害加成 +32%')
  // The first swing lands before the eye's bonus. Verify a later swing
  // separately so a continuous status is not mistaken for hit evidence.
  const eye = rows.find((e) => e.key === 'raiden-e' && e.recipient === 3)
  assert.ok(eye.start > catchBuff.start)
  const sameHit = rows.filter((e) => e.start === eye.start && e.recipient === 3 && e.target === 1)
  assert.ok(sameHit.some((e) => e.key === 'the-catch' && e.source === 3))
  assert.ok(sameHit.some((e) => e.key === 'emblem-4pc' && e.source === 3))
  assert.ok(
    sameHit.some(
      (e) => e.key === 'raiden-e' && e.kind === 'skill' && e.source === 0 && e.detail === '元素爆发伤害加成 +24%',
    ),
  )
  assert.ok(!rows.some((e) => e.key === 'emblem-2pc'))
})

test('Nahida A4 is absent on her first skill and applies to Tri-Karma Purification', async () => {
  const { team, base } = party('草行久超绽放')
  const sample = await simulate(base + 'active nahida;\nnahida skill;\nxingqiu skill, attack:5;\n', true)
  const rows = hitEffects(sample, team).filter((e) => e.key === 'nahida-a4')
  assert.ok(rows.length > 0)
  for (const row of rows) {
    assert.equal(row.source, 0)
    assert.equal(row.recipient, 0)
    assert.match(row.detail, /暴击率 \+17\.69% · 伤害加成 \+58\.97%/)
    assert.ok(
      sample.logs.some(
        (e) =>
          e.event === 'damage' &&
          e.frame === row.start &&
          e.logs.target === row.target &&
          e.logs.abil === 'Tri-Karma Purification',
      ),
    )
  }
})
