import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  hitActionLabel,
  hitsMatchingEffect,
  matchHitEffects,
  resolveHitEffects,
} from '../ui/src/components/calculator/hitEffects.ts'
import { HitBreakdownCard } from '../ui/src/components/calculator/HitBreakdownCard.tsx'

const chars = [
  { id: 'anastasya', name: '安娜丝塔夏' },
  { id: 'odette', name: '奥黛塔' },
]
const attack = { key: 'silverdawn-atkp', source: 0, kind: 'weapon', label: '银昼', detail: '攻击力 +40%' }
const crit = { ...attack, key: 'silverdawn-cd', detail: '暴击伤害 +40%' }
const silver = {
  rowKey: 'weapon/0/银昼',
  kind: 'weapon',
  row: {
    source: 0,
    label: '银昼',
    items: [
      { key: attack.key, start: 615, end: 3600 },
      { key: crit.key, start: 786, end: 787 },
    ],
  },
}
const damage = {
  frame: 786,
  index: 0,
  target: 1,
  element: 'cryo',
  tag: 36,
  reaction: 'stellar-conduct',
}
const first = {
  ...damage,
  ability: 'The Evernight Yields to Dawn (Stellar-Conduct)',
  damage: 177743,
  applied: [attack],
}
const second = {
  ...damage,
  ability: 'Normal 0 (Stellar-Conduct)',
  damage: 110872,
  applied: [attack, crit],
}

test('same-frame hits keep different modifiers on one weapon track without duplicating the track', () => {
  const before = matchHitEffects(first, [silver], chars)
  const after = matchHitEffects(second, [silver], chars)
  assert.equal(before.get(silver.rowKey)?.detail, attack.detail)
  assert.equal(after.size, 1)
  assert.deepEqual(after.get(silver.rowKey)?.details, [attack.detail, crit.detail])
  assert.equal(after.get(silver.rowKey)?.detail, '攻击力 +40% · 暴击伤害 +40%')
  assert.equal(after.get(silver.rowKey)?.isSnapshot, false)
})

test('a hit with no matching tracks still reports its static modifiers', () => {
  const deepwood = { source: 0, key: 'dm-2pc', kind: 'set', label: '深林的记忆 · 2件套', detail: '草伤加成 +15%' }
  const hit = { frame: 14, applied: [deepwood] }
  for (const rows of [[], [silver]]) {
    const { matched, unmatched } = resolveHitEffects(hit, rows, chars)
    assert.equal(matched.size, 0)
    assert.deepEqual(unmatched, [deepwood])
  }
  assert.deepEqual(resolveHitEffects(undefined, [silver], chars).unmatched, [])
})

test('known owners take precedence over anonymous rows and ambiguous owners stay unassigned', () => {
  const anonymous = { ...silver, rowKey: 'weapon//银昼', row: { ...silver.row, source: null } }
  const other = { ...silver, rowKey: 'weapon/1/银昼', row: { ...silver.row, source: 1 } }
  const rows = [anonymous, other, silver]
  const frame = [{ frame: 786, data: [first, second] }]
  assert.deepEqual([...matchHitEffects(first, rows, chars).keys()], [silver.rowKey])
  const aliased = { ...silver, row: { ...silver.row, items: [silver.row.items[1]] } }
  assert.deepEqual([...matchHitEffects(first, [anonymous, aliased], chars).keys()], [silver.rowKey])
  assert.equal(hitsMatchingEffect(frame, 786, 787, anonymous, chars, rows), null)
  assert.equal(hitsMatchingEffect(frame, 786, 787, silver, chars, rows)?.size, 2)
  assert.equal(hitsMatchingEffect(frame, 785, 786, silver, chars, rows), null)
  const unknown = { ...attack, source: null }
  const hit = { frame: 786, applied: [unknown] }
  assert.deepEqual(resolveHitEffects(hit, [silver, other], chars).unmatched, [unknown])
  assert.deepEqual([...matchHitEffects(hit, [silver], chars).keys()], [silver.rowKey])
})

test('shared hits include contributors, normalize set names and deduplicate repeated records per source', () => {
  const set = {
    rowKey: 'set/1/炉火融炼之心 4件',
    kind: 'set',
    row: {
      source: 1,
      label: '奥黛塔 · 炉火融炼之心 4件',
      items: [{ key: 'furnace-4pc-atk', start: 100, end: 786 }],
    },
  }
  const bonus = {
    source: 1,
    key: 'furnace-4pc-react',
    kind: 'set',
    label: '炉火融炼之心 · 4件套',
    detail: '星反应增伤 +50%',
  }
  const talent = { source: 0, kind: 'skill', label: '星反应天赋', detail: '基础伤害加成 +14%' }
  const hit = {
    frame: 786,
    shared: true,
    applied: [attack],
    contributors: [{ applied: [bonus, talent] }, { applied: [bonus, talent, { ...talent, source: 1 }] }],
  }
  const rows = [silver, set]
  const { matched, unmatched } = resolveHitEffects(hit, rows, chars)
  assert.equal(matched.size, 2)
  assert.deepEqual(matched.get(set.rowKey)?.details, [bonus.detail])
  assert.equal(matched.get(set.rowKey)?.isSnapshot, true)
  assert.deepEqual(
    unmatched.map((mod) => mod.source),
    [0, 1],
  )
  assert.equal(hitsMatchingEffect([{ frame: 786, data: [hit] }], 760, 810, set, chars, rows)?.has(hit), true)
})

test('switching hits names their actual attacks and identifies the previous hit on empty frames', () => {
  assert.equal(hitActionLabel(first, chars[0]), '永夜将明')
  assert.equal(hitActionLabel(second, chars[0]), '普攻第一段')
  assert.equal(hitActionLabel({ ability: 'Normal 1', tag: 1 }, { id: 'wriothesley' }), '普攻第一段')
  assert.equal(hitActionLabel({ ability: 'hyperbloom', tag: 29, reaction: 'hyperbloom' }), '超绽放')
  const html = renderToStaticMarkup(
    createElement(HitBreakdownCard, {
      hit: second,
      hits: [first, second],
      selectedHit: 1,
      chars,
      names: chars.map((c) => c.name),
      isPrevious: true,
      onSelectHit() {},
      onDetail() {},
    }),
  )
  assert.match(html, /回看上一击 · 13.10s · 786 帧/)
  assert.match(html, /1 · 永夜将明 177,743/)
  assert.match(html, /2 · 普攻第一段 110,872/)
  assert.match(html, /aria-pressed="true" aria-label="安娜丝塔夏 · 普攻第一段 · 星超导 · 目标 1 · 110,872"/)
})
