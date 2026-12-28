import { afterAll, afterEach, beforeAll, test } from 'bun:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { presets } from '../shared/team/settings.ts'
import { matchingGear } from '../shared/team/gear.ts'
import { jsx } from '../ui/src/lib/i18n/jsx-runtime.ts'
import {
  gameText,
  loadGameText,
  localizeCatalog,
  localizePart,
  localizePreset,
  setLocale,
  translate,
} from '../ui/src/lib/i18n/index.ts'
import { gamePhrases } from '../ui/src/lib/locales/game-phrases.ts'

const han = /\p{Script=Han}/u
const foreign = ['en', 'ko', 'ja'] as const

beforeAll(() => Promise.all(foreign.map(loadGameText)))
afterEach(() => setLocale('zh-CN', false))
afterAll(() => setLocale('zh-CN', false))

test('every phrase is written in all four languages with the same placeholders', () => {
  const marks = (text: string) => [...text.matchAll(/\{\d\}/g)].map(String).sort().join()
  const seen = new Set<string>()
  for (const row of gamePhrases) {
    const [zh, en, ko, ja] = row
    assert.equal(row.length, 4, zh)
    assert.ok(!seen.has(zh), `written twice: ${zh}`)
    seen.add(zh)
    for (const text of [en, ko, ja]) {
      assert.ok(text?.trim(), `missing: ${zh}`)
      assert.equal(marks(text), marks(zh), zh)
    }
    assert.doesNotMatch(en + ko, han, zh)
  }
})

test('the catalog and presets show no Chinese in English and Korean', () => {
  for (const locale of ['en', 'ko'] as const) {
    const db = localizeCatalog(catalog as any, locale)
    for (const list of [db.characters, db.weapons, db.sets, db.enemies]) {
      for (const item of list) assert.doesNotMatch(item.name, han, `${locale} ${item.id}`)
    }
    for (const name of Object.keys(presets)) assert.doesNotMatch(localizePreset(name, locale), han, name)
  }
})

test('names keep their official spelling, inside longer labels too', () => {
  assert.equal(gameText('胡桃', 'en'), 'Hu Tao')
  assert.equal(gameText('雷电将军', 'ko'), '라이덴 쇼군')
  assert.equal(gameText('雷电将军', 'ja'), '雷電将軍')
  assert.equal(gameText('星超导', 'en'), 'Stellar-Conduct')
  assert.equal(gameText('奥黛塔 · 星超导', 'en'), 'Odette · Stellar-Conduct')
  assert.equal(gameText('胡桃', 'zh-CN'), '胡桃')
  // Anything unknown is shown as it is, never half translated or dropped.
  assert.equal(gameText('Lv.90 · 60s', 'en'), 'Lv.90 · 60s')
})

test('the localized catalog can still be searched by its Chinese names', () => {
  const { weapons } = localizeCatalog(catalog as any, 'en')
  // The server sends the Chinese descriptions to search in, by id.
  const index = Object.fromEntries(weapons.map((w: any) => [w.id, '说明']))
  const found = (query: string) => matchingGear(weapons, query, '', index).map((w: any) => w.name)
  assert.ok(found('护摩').includes('Staff of Homa'))
  assert.ok(found('homa').includes('Staff of Homa'))
  assert.equal((catalog as any).weapons.find((w: any) => w.id === 'staffofhoma').name, '护摩之杖')
})

test('character details use the translated descriptions', () => {
  const part = { id: 'hutao', name: '胡桃', constellations: [{ name: '赤团开时斜飞去', description: '中文' }] }
  const shown = localizePart('char-hutao', part, 'en') as any
  assert.equal(shown.name, 'Hu Tao')
  assert.doesNotMatch(JSON.stringify(shown.constellations), han)
})

test('elements translate their text and labels, and messages the names inside them', () => {
  const name = jsx('b', { title: '胡桃', children: ['胡桃', ' ', 90] })
  assert.equal(renderToStaticMarkup(name), '<b title="胡桃">胡桃 90</b>')
  setLocale('en', false)
  const shown = jsx('b', { title: '胡桃', children: ['胡桃', ' ', 90] })
  assert.equal(renderToStaticMarkup(shown), '<b title="Hu Tao">Hu Tao 90</b>')
  // Values that the code reads back must stay as they were given.
  assert.equal((jsx('option', { value: '胡桃', children: '胡桃' }).props as any).value, '胡桃')
  assert.match(translate('en', 'cmd.driverMode', { name: '胡桃' }), /Hu Tao/)
})
