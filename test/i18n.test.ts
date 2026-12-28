import { afterEach, test } from 'bun:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial, presets, startFlags } from '../shared/team/settings.ts'
import { teamTierPresets } from '../shared/team/quick-build.ts'
import { TeamCards } from '../ui/src/components/calculator/TeamCards.tsx'
import { StatGrid } from '../ui/src/components/common/GenshinMedia.tsx'
import {
  LOCALES,
  dictionaries,
  getLocale,
  i18n,
  localizeElement,
  localizePreset,
  localizeReaction,
  localizeTier,
  setLocale,
  translate,
} from '../ui/src/lib/i18n/index.ts'
import { dialogsBundle } from '../ui/src/lib/locales/dialogs.ts'
import { analysisBundle } from '../ui/src/lib/locales/analysis.ts'
import { auditBundle } from '../ui/src/lib/locales/audit.ts'
import { compareBundle } from '../ui/src/lib/locales/compare.ts'
import { combatBundle } from '../ui/src/lib/locales/combat.ts'
import { reviewBundle } from '../ui/src/lib/locales/review.ts'

afterEach(() => {
  setLocale('zh-CN', false)
})

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

test('all locale bundles share identical keys, non-empty values, and matching placeholders', () => {
  const bundles = [
    ['core', dictionaries],
    ['dialogs', dialogsBundle],
    ['analysis', analysisBundle],
    ['audit', auditBundle],
    ['compare', compareBundle],
    ['combat', combatBundle],
    ['review', reviewBundle],
  ] as const
  for (const [name, bundle] of bundles) {
    const baseKeys = Object.keys(bundle['zh-CN']).sort()
    for (const { code } of LOCALES) {
      const dict = bundle[code]
      const keys = Object.keys(dict).sort()
      assert.deepEqual(keys, baseKeys, `key mismatch for ${name}:${code}`)
      for (const key of baseKeys) {
        assert.ok(typeof dict[key] === 'string' && dict[key].length > 0, `empty string for ${name}:${code}:${key}`)
        assert.deepEqual(
          placeholders(dict[key]),
          placeholders(bundle['zh-CN'][key]),
          `placeholder mismatch for ${name}:${code}:${key}`,
        )
      }
    }
  }
})

test('every key written in the interface exists', () => {
  const known = new Set(
    [dictionaries, dialogsBundle, analysisBundle, auditBundle, compareBundle, combatBundle, reviewBundle].flatMap((b) =>
      Object.keys(b['zh-CN']),
    ),
  )
  const root = new URL('../ui/src/', import.meta.url)
  let used = 0
  for (const file of new Bun.Glob('**/*.{ts,tsx}').scanSync(root.pathname)) {
    const source = readFileSync(new URL(file, root), 'utf8')
    const calls = source.matchAll(
      /(?<![\w.])(?:t|useDocumentTitle|translate)\(\s*(?:getLocale\(\),\s*|locale,\s*)?'([^']+)'\s*[,)]/g,
    )
    for (const [, key] of calls) {
      used++
      assert.ok(known.has(key), `${file}: ${key}`)
    }
  }
  assert.ok(used > 500, `only ${used} keys found`)
})

test('i18next instance interpolates variables and switches languages synchronously', () => {
  assert.equal(i18n.isInitialized, true)
  assert.equal(getLocale(), 'zh-CN')
  assert.equal(translate('zh-CN', 'card.consShort', { cons: 6 }), '6命')
  assert.equal(translate('en', 'card.consShort', { cons: 6 }), 'C6')
  assert.equal(translate('ko', 'card.consShort', { cons: 6 }), '6돌')
  assert.equal(translate('ja', 'card.consShort', { cons: 6 }), '6凸')

  setLocale('en', false)
  assert.equal(getLocale(), 'en')
  assert.equal(i18n.t('nav.roster'), 'Roster')
  setLocale('ko', false)
  assert.equal(getLocale(), 'ko')
  assert.equal(i18n.t('nav.roster'), '캐릭터함')
  setLocale('ja', false)
  assert.equal(getLocale(), 'ja')
  assert.equal(i18n.t('nav.roster'), 'キャラ庫')
})

test('domain localizers cover elements, reactions, presets, and tiers', () => {
  assert.equal(localizeElement('cryo', 'en'), 'Cryo')
  assert.equal(localizeElement('cryo', 'ko'), '얼음')
  assert.equal(localizeElement('cryo', 'ja'), '氷')

  assert.equal(localizeReaction('vaporize', 'en'), 'Vaporize')
  assert.equal(localizeReaction('vaporize', 'ko'), '증발')
  assert.equal(localizeReaction('vaporize', 'ja'), '蒸発')

  assert.equal(localizeReaction('swirl-pyro', 'en'), 'Pyro Swirl')
  assert.equal(localizeReaction('swirl-pyro', 'ko'), '불확산')
  assert.equal(localizeReaction('swirl-pyro', 'ja'), '炎拡散')

  for (const presetName of Object.keys(presets)) {
    for (const code of ['en', 'ko', 'ja'] as const) {
      assert.notEqual(localizePreset(presetName, code), presetName, `missing preset translation ${code}:${presetName}`)
    }
  }

  for (const tier of teamTierPresets) {
    for (const code of ['en', 'ko', 'ja'] as const) {
      assert.notEqual(
        localizeTier(tier.id, tier.label, code),
        tier.label,
        `missing tier translation ${code}:${tier.id}`,
      )
    }
  }
})

test('TeamCards and StatGrid render localized labels via i18next across all locales', () => {
  const state = initial(catalog, '雷神国家队')
  const members = state.team.map((m) => catalog.characters.find((c) => c.id === m.id))
  const render = () =>
    renderToStaticMarkup(
      createElement(TeamCards, {
        db: catalog,
        state,
        members,
        starts: startFlags(state),
        panelsState: { status: 'idle', panels: [] },
        panelsExpanded: true,
        onMove() {},
        onEdit() {},
        onSwap() {},
        onPanel() {},
        onRetry() {},
      }),
    )

  const panel = { stats: { hp: 20000, atk: 1800, def: 800, em: 100, cr: 0.65, cd: 1.4, er: 2.2, 'electro%': 0.466 } }
  const renderStats = () => renderToStaticMarkup(createElement(StatGrid, { char: members[0], panel }))

  setLocale('zh-CN', false)
  assert.ok(render().includes('查看初始面板'))
  assert.ok(renderStats().includes('暴击'))

  setLocale('en', false)
  assert.ok(render().includes('View Initial Stats'))
  assert.ok(renderStats().includes('CRIT Rate'))

  setLocale('ko', false)
  assert.ok(render().includes('초기 스탯 보기'))
  assert.ok(renderStats().includes('치확'))

  setLocale('ja', false)
  assert.ok(render().includes('初期ステータス'))
  assert.ok(renderStats().includes('会心'))
})
