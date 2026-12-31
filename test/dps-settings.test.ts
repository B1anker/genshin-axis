import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { ImportSourcePicker } from '../ui/src/components/calculator/ImportDialog.tsx'
import {
  BattleSettingsFields,
  battleSettingsForm,
  validateBattleSettings,
} from '../ui/src/components/calculator/TeamDialogs.tsx'

const state = initial(catalog, '冰神双冰双雷')
const members = state.team.map(({ id }) => catalog.characters.find((member) => member.id === id))
const defaults = battleSettingsForm(state, catalog.enemies)

function fields(changes: Partial<typeof defaults> = {}) {
  const form = { ...defaults, ...changes }
  const html = renderToStaticMarkup(
    createElement(BattleSettingsFields, {
      form,
      validation: validateBattleSettings(form),
      db: catalog,
      teamMembers: members,
      updateForm() {},
    }),
  )
  const [basic, advanced, enemy] = html.split('<details')
  return { basic, advanced, enemy }
}

test('import offers file or text and public UID choices with only the active source checked', () => {
  for (const source of ['local', 'uid'] as const) {
    const html = renderToStaticMarkup(createElement(ImportSourcePicker, { source, onChange() {} }))
    assert.match(html, /我有文件或面板文本/)
    assert.match(html, /用 UID 读取公开展柜/)
    const selected = [...html.matchAll(/<button [^>]*aria-checked="true"[^>]*>/g)]
    assert.equal(selected.length, 1)
    assert.ok(selected[0][0].includes(`value="${source}"`))
  }
})

test('battle settings lead with target count, duration and starting energy before the two closed sections', () => {
  const { basic, advanced, enemy } = fields()
  assert.match(basic, /目标数量.*id="bs-duration".*起始能量/)
  assert.doesNotMatch(basic, /搜索范围|微粒飞行|基础抗性模板|起始资源/)
  assert.doesNotMatch(advanced, /^[^>]*\bopen\b/)
  assert.doesNotMatch(enemy, /^[^>]*\bopen\b/)
  assert.match(advanced, /高级设置.*搜索范围.*id="bs-delay".*id="bs-pdelay"/)
  assert.match(enemy, /敌人属性.*基础抗性模板.*id="bs-res-pyro"/)
  assert.doesNotMatch(enemy, /id="bs-spacing"/)
  const mixed = fields({ energyMode: 'mixed' })
  assert.equal(mixed.basic.match(/起始资源"/g)?.length, 4)
})

test('closed battle sections summarize the selected driver, search settings and enemy properties', () => {
  const { advanced, enemy } = fields({
    driver: members[1].id,
    depth: 'deep',
    iterations: '128',
    delay: '19',
    particleDelay: '120',
    particles: '50000',
    enemyLvl: '98',
    freeze: 'n',
    count: '2',
    spacing: '4.5',
  })
  const summary = advanced.split('</summary>')[0]
  assert.ok(summary.includes(members[1].name))
  assert.match(summary, /深度排轴.*每套 128 次.*切人 19 帧.*微粒飞行 120 帧.*每 50000 伤害/)
  assert.match(enemy.split('</summary>')[0], /敌人等级 98.*免疫冻结.*4\.5 米/)
  assert.match(enemy, /id="bs-spacing"/)
})

test('invalid values in closed battle sections remain identifiable for focus on submission', () => {
  const { advanced, enemy } = fields({ delay: '0', res: { ...defaults.res, pyro: '301' } })
  assert.match(advanced, /id="bs-delay"[^>]*aria-invalid="true"/)
  assert.match(enemy, /id="bs-res-pyro"[^>]*aria-invalid="true"/)
})
