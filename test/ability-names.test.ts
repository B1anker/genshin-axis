import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { readFileSync } from 'node:fs'
import catalog from '../public/catalog.json' with { type: 'json' }
import { literal } from '../shared/combat/ability-data.ts'
import { abilityName, englishAbilityName } from '../shared/combat/ability-names.ts'

test('Mavuika and Citlali retain the names of each individual damage source', () => {
  assert.equal(abilityName('mavuika', 'Rings of Searing Radiance', 4), '焚曜之环')
  assert.equal(abilityName('mavuika', 'Sunfell Slice', 6), '坠日斩')
  assert.equal(abilityName('citlali', 'Obsidian Tzitzimitl DMG', 4), '黑曜星魔')
  assert.equal(abilityName('citlali', 'Ice Storm DMG', 6), '冰风暴')
  assert.equal(abilityName('citlali', 'Frostfall Storm DMG', 4), '霜陨风暴')
  assert.equal(abilityName('citlali', 'Spiritvessel Skull DMG', 6), '宿灵之髑')
  assert.notEqual(
    abilityName('mavuika', 'Flamestrider Charged Attack (Cyclic)'),
    abilityName('mavuika', 'Flamestrider Charged Attack (Final)'),
  )
})

test('generic attacks use the Chinese talents for every catalog character, including both travelers', () => {
  for (const { id } of catalog.characters) {
    const { skills } = JSON.parse(readFileSync(new URL('../data/characters/' + id + '.json', import.meta.url), 'utf8'))
    assert.equal(abilityName(id, 'Unrecognized', 1), skills[0].name, id)
    assert.equal(abilityName(id, 'Skill'), skills[1].name, id)
    assert.equal(abilityName(id, 'Burst'), skills.at(-1).name, id)
  }
  assert.notEqual(abilityName('mitya', 'Special Charge'), abilityName('valeriy', 'Special Charge'))
})

test('every weapon and named attack has a Chinese display label', () => {
  for (const { id, name } of catalog.weapons) assert.equal(abilityName('', id, 8), name, id)
  for (const [key, label] of Object.entries(literal)) {
    assert.equal(abilityName('', key), label, key)
    assert.match(label, /\p{Script=Han}/u, key)
    assert.doesNotMatch(label, /[a-z]/i, key)
  }
  assert.equal(abilityName('fischl', 'Skyward Harp Proc', 8), '天空之翼')
  assert.equal(abilityName('barbara', 'Sea-Dyed Foam', 7), '海染泡沫')
})

test('dynamic names preserve the action, hit number, infusion and reaction variant', () => {
  assert.equal(abilityName('xingqiu', 'Guhua Sword: Fatal Rainscreen 1'), '古华剑·画雨笼山 · 第 2 段')
  assert.equal(abilityName('raidenshogun', 'Musou Isshin (Charge Attack 0)'), '梦想一心 · 重击 · 第 1 段')
  assert.equal(abilityName('wriothesley', 'Normal 1 (Enhanced)', 1), '第 1 段 · 强化')
  assert.equal(abilityName('danica', 'Storm Anchor Normal 1 (Stellar-Conduct)'), '准雷定锚 · 第 1 段 · 星超导')
  assert.equal(abilityName('odette', '"Wing" Dance Move (Stellar-Swirl)'), '旋翼舞步 · 星扩散')
  assert.equal(abilityName('anastasya', 'Doom 3 (C6) (Stellar Conduct)'), '六命 · 额外裁灭 3 · 星超导')
  assert.equal(abilityName('columbina', 'Gravity Interference (Lunar-Crystallize)'), '引力干涉·月结晶')
  assert.equal(abilityName('chasca', 'Shining Shadowhunt Shell (hydro)'), '焕光追影弹 · 水')
  assert.equal(abilityName('kaedeharakazuha', 'swirl-electro (aoe)'), '雷扩散 · 范围')
  assert.equal(abilityName('anastasya', '长 E 命中'), '长按战技命中')
  // Reaction-modified source keys emitted by batch stats in output.rs must not fall back to 未分类伤害.
  assert.equal(abilityName('mavuika', 'Flamestrider Charged Attack (Cyclic) (melt)'), '驰轮车重击·循环 · 融化')
  assert.equal(abilityName('mavuika', 'Sunfell Slice (melt)'), '坠日斩 · 融化')
  assert.equal(abilityName('hutao', 'Charge Attack (vaporize)'), '重击 · 蒸发')
  assert.equal(abilityName('nahida', 'Tri-Karma Purification (spread)'), '灭净三业 · 蔓激化')
  assert.equal(abilityName('keqing', 'Normal 0 (aggravate)'), '第 1 段 · 超激化')
})

test('fallback uses the category without exposing IDs, changing the source or guessing an ability', () => {
  const hit = Object.freeze({ ability: 'New Proc (Stellar-Swirl)', tag: 8 })
  assert.equal(abilityName('unknown', hit.ability, hit.tag), '武器效果 · 星扩散')
  assert.equal(hit.ability, 'New Proc (Stellar-Swirl)')
  assert.equal(abilityName('mavuika', 'Other Hit', 6), '燔天之时')
  assert.equal(abilityName('unknown', 'Other Hit', 29), '超绽放')
  assert.equal(abilityName('unknown', '__proto__'), '未分类伤害')
  assert.equal(abilityName('odette', '自定义舞步'), '自定义舞步')
})

test('English names count combos from 1 and stay safe in a table', () => {
  assert.equal(englishAbilityName('odette', 'Normal 0'), 'Normal 1')
  assert.equal(englishAbilityName('anastasya', 'Normal 3 (Stellar-Conduct)'), 'Normal 4 (Stellar-Conduct)')
  assert.equal(englishAbilityName('danica', 'Storm Anchor Normal 1'), 'Storm Anchor Normal 1')
  assert.equal(englishAbilityName('wriothesley', 'Normal 1'), 'Normal 1')
  assert.equal(englishAbilityName('anastasya', 'Doom 3 (C6)'), 'Doom 3 (C6)')
  assert.equal(englishAbilityName('odette', '"Plume" Dance Move'), 'Plume Dance Move')
})
