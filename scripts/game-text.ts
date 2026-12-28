/**
 * Official game names and descriptions for the interface languages other than Chinese, taken from genshin-db
 * (MIT, https://www.npmjs.com/package/genshin-db). Everything is keyed by the Chinese text or by this catalog's ids.
 *
 *   npm pack genshin-db && tar xzf genshin-db-*.tgz
 *   bun scripts/game-text.ts package/src/min/data.min.json
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Glob } from 'bun'
import catalog from '../public/catalog.json' with { type: 'json' }
import { literal } from '../shared/combat/ability-data.ts'

const root = resolve(import.meta.dir, '..')
const source = process.argv[2]
if (!source) throw Error('Usage: bun scripts/game-text.ts <genshin-db data.min.json>')
const { data } = JSON.parse(readFileSync(source, 'utf8'))
const zh = data.ChineseSimplified
const languages = { en: 'English', ko: 'Korean', ja: 'Japanese' }

const isHan = (text: string) => /\p{Script=Han}/u.test(text)
const plain = (text = '') =>
  text
    .replace(/<[^>]+>|\{\/?LINK[^}]*\}|\*\*/g, '')
    .replace(/\\n/g, '\n')
    .trim()
const unquoted = (text: string) => plain(text).replace(/^[「『“"]+|[」』”"]+$/g, '')

/** Chinese phrases that the code can show, so only those of the many terms inside descriptions are kept. */
const used = new Set<string>()
const use = (text: string) => {
  for (const part of text.split(/\$\{[^}]*\}| · |[（）()：，。、；]/)) {
    used.add(part.trim())
    for (const piece of part.split('·')) used.add(piece.trim())
  }
}
for (const dir of ['shared', 'lib']) {
  for (const file of new Glob(dir + '/**/*.ts').scanSync(root)) {
    const code = readFileSync(resolve(root, file), 'utf8')
    for (const [, a, b, c] of code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
      const text = a ?? b ?? c
      if (isHan(text)) use(text)
    }
  }
}

/** Word order differs between languages, so highlighted words are paired by the descriptions they appear in. */
function matchTerms(pairs: [string[], string[]][]) {
  const [left, right, both] = [new Map(), new Map(), new Map<string, Map<string, number>>()]
  const count = (map: Map<string, number>, key: string, n = 1) => map.set(key, (map.get(key) ?? 0) + n)
  for (const [ours, others] of pairs) {
    for (const a of new Set(ours)) {
      count(left, a)
      if (!both.has(a)) both.set(a, new Map())
      // The same position settles ties.
      for (const b of new Set(others)) count(both.get(a), b, ours.indexOf(a) === others.indexOf(b) ? 1.01 : 1)
    }
    for (const b of new Set(others)) count(right, b)
  }
  const score = (a: string, b: string) => {
    const shared = both.get(a)?.get(b) ?? 0
    return shared / (left.get(a) + right.get(b) - shared)
  }
  const best = (options: Iterable<string>, rate: (option: string) => number) =>
    [...options].reduce((top, option) => (rate(option) > rate(top) ? option : top))
  return [...both].flatMap(([a, options]): [string, string][] => {
    if (!options.size) return []
    const b = best(options.keys(), (option) => score(a, option))
    return best(both.keys(), (option) => score(option, b)) === a ? [[a, b]] : []
  })
}

const travelers = { aether: 'aether', lumine: 'lumine' }
const elements = {
  en: { anemo: 'Anemo', cryo: 'Cryo', dendro: 'Dendro', electro: 'Electro', geo: 'Geo', hydro: 'Hydro', pyro: 'Pyro' },
  ko: { anemo: '바람', cryo: '얼음', dendro: '풀', electro: '번개', geo: '바위', hydro: '물', pyro: '불' },
  ja: { anemo: '風', cryo: '氷', dendro: '草', electro: '雷', geo: '岩', hydro: '水', pyro: '炎' },
}

for (const [locale, language] of Object.entries(languages)) {
  const theirs = data[language]
  const names: Record<string, string> = {}
  const name = (from: string | undefined, to: string | undefined) => {
    if (from && to && isHan(from) && !Object.hasOwn(names, from.trim())) names[from.trim()] = to.trim()
  }

  // Travelers are listed once per element here, and once per person there.
  for (const { id, name: title } of catalog.characters) {
    const match = /^(aether|lumine)(\w+)$/.exec(id)
    if (match) name(title, `${theirs.characters[travelers[match[1]]].name} (${elements[locale][match[2]]})`)
  }
  for (const folder of ['characters', 'weapons', 'artifacts', 'enemies']) {
    for (const [key, item] of Object.entries<any>(zh[folder])) name(item.name, theirs[folder][key]?.name)
  }
  for (const folder of ['talents', 'constellations', 'artifacts']) {
    for (const [key, item] of Object.entries<any>(zh[folder])) {
      for (const [part, value] of Object.entries<any>(item)) name(value?.name, theirs[folder][key]?.[part]?.name)
    }
  }
  // Named effects inside the descriptions: linked terms, highlighted words and the rows of the talent tables.
  const link = /\{LINK#(\w+)\}(.*?)\{\/LINK\}/g
  const highlight = /<color=[^>]*>(.*?)<\/color>/g
  const term = (from: string, to: string) => {
    if (used.has(from)) name(from, to)
  }
  const highlights: [string[], string[]][] = []
  for (const folder of ['talents', 'constellations']) {
    for (const [key, item] of Object.entries<any>(zh[folder])) {
      for (const [part, value] of Object.entries<any>(item)) {
        const other = theirs[folder][key]?.[part]
        if (!value?.descriptionRaw || !other?.descriptionRaw) continue
        const links = new Map([...other.descriptionRaw.matchAll(link)].map((m: string[]) => [m[1], m[2]]))
        for (const [, id, text] of value.descriptionRaw.matchAll(link)) {
          if (links.has(id)) term(unquoted(text), unquoted(links.get(id)))
        }
        const [ours, others] = [value, other].map((v) =>
          [...v.descriptionRaw.matchAll(highlight)].map((m) => unquoted(m[1])),
        )
        highlights.push([ours, others])
        const [rows, otherRows] = [value, other].map((v) => v.attributes?.labels ?? [])
        if (rows.length === otherRows.length) {
          rows.forEach((row, i) => term(row.split('|')[0], otherRows[i].split('|')[0]))
        }
      }
    }
  }
  for (const [from, to] of matchTerms(highlights)) term(from, to)
  // The combat log names its hits in English. Those names also serve where a language has none of its own.
  for (const [ability, title] of Object.entries<string>(literal)) {
    if (locale === 'en' || !title.includes('·')) name(title, ability.replaceAll('"', ''))
  }

  const weapons: Record<string, unknown> = {}
  for (const { id, name: title } of catalog.weapons) {
    const key = Object.keys(zh.weapons).find((k) => zh.weapons[k].name === title)
    const weapon = theirs.weapons[key]
    if (weapon?.effectName) {
      const values = [1, 2, 3, 4, 5].map((r) => weapon['r' + r]?.values).filter(Boolean)
      weapons[id] = [weapon.effectName, plain(weapon.effectTemplateRaw), values]
    }
  }
  const sets: Record<string, unknown> = {}
  for (const { id, name: title } of catalog.sets) {
    const key = Object.keys(zh.artifacts).find((k) => zh.artifacts[k].name === title)
    const set = theirs.artifacts[key]
    sets[id] = Object.fromEntries(
      [1, 2, 4].flatMap((n) => (set[`effect${n}Pc`] ? [[n, plain(set[`effect${n}Pc`])]] : [])),
    )
  }
  const constellations: Record<string, unknown> = {}
  for (const { id, name: title } of catalog.characters) {
    const key = /^(aether|lumine)/.test(id)
      ? id.replace(/^(aether|lumine)/, 'traveler')
      : Object.keys(zh.characters).find((k) => zh.characters[k].name === title)
    const list = theirs.constellations[key]
    if (list) constellations[id] = [1, 2, 3, 4, 5, 6].map((n) => [list['c' + n].name, plain(list['c' + n].description)])
  }

  const file = resolve(root, `data/i18n/${locale}.json`)
  writeFileSync(file, JSON.stringify({ names, weapons, sets, constellations }) + '\n')
  const count = (item: object) => Object.keys(item).length
  console.log(
    locale,
    count(names),
    'names',
    count(weapons),
    'weapons',
    count(sets),
    'sets',
    count(constellations),
    'kits',
  )
}
