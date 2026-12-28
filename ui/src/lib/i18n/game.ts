// The engine, the planner and the shared rules describe a fight in Chinese, and
// that text is part of saved results. It is translated here, when it is shown.
import type { PhraseRow } from '../locales/game-phrases'
import { getLocale, setLocale, setValueLocalizer, type Locale } from './core'

type Translated = Exclude<Locale, 'zh-CN'>

export interface GameNames {
  names: Record<string, string>
  /** Effect name, its text with `{0}` for numbers, and the numbers of each refinement. */
  weapons: Record<string, [name: string, text: string, values: string[][]]>
  sets: Record<string, Record<string, string>>
  constellations: Record<string, [name: string, description: string][]>
}

interface Dictionary extends GameNames {
  exact: Map<string, string>
  templates: { pattern: RegExp; output: string; order: number[]; spans: boolean }[]
  longest: number
  cache: Map<string, string>
}

const column: Record<Translated, number> = { en: 1, ko: 2, ja: 3 }
const files: Record<Translated, () => Promise<{ default: unknown }>> = {
  en: () => import('../../../../data/i18n/en.json'),
  ko: () => import('../../../../data/i18n/ko.json'),
  ja: () => import('../../../../data/i18n/ja.json'),
}
const dictionaries: Partial<Record<Translated, Dictionary>> = {}

const han = /\p{Script=Han}/u
const placeholder = /\{(\d)\}/g
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function template([zh, ...rest]: PhraseRow, locale: Translated) {
  const order = [...zh.matchAll(placeholder)].map((m) => Number(m[1]))
  const pattern = new RegExp(
    '^' +
      zh
        .split(/\{\d\}/)
        .map(escape)
        .join('(.+?)') +
      '$',
    's',
  )
  return {
    pattern,
    output: rest[column[locale] - 1],
    order,
    spans: zh.includes(' · '),
    size: zh.replace(placeholder, '').length,
  }
}

export function addGameText(locale: Translated, data: GameNames, phrases: PhraseRow[]) {
  const exact = new Map(Object.entries(data.names))
  const templates: ReturnType<typeof template>[] = []
  for (const row of phrases) {
    if (/\{\d\}/.test(row[0])) templates.push(template(row, locale))
    else exact.set(row[0], row[column[locale]])
  }
  templates.sort((a, b) => b.size - a.size)
  const longest = Math.max(...[...exact.keys()].map((key) => key.length))
  dictionaries[locale] = { ...data, exact, templates, longest, cache: new Map() }
}

/** Fetches a language's game text. Without it the interface still works and keeps the Chinese names. */
export async function loadGameText(locale: Locale) {
  if (locale === 'zh-CN' || dictionaries[locale]) return
  try {
    const [data, { gamePhrases }] = await Promise.all([files[locale](), import('../locales/game-phrases')])
    addGameText(locale, data.default as GameNames, gamePhrases)
  } catch (error) {
    console.error(error)
  }
}

/** Switches the interface once the language's game text is there, so both change together. */
export async function switchLocale(locale: Locale) {
  await loadGameText(locale)
  setLocale(locale)
}

const quotes = (text: string, locale: Translated) =>
  locale === 'ja' ? text : text.replaceAll('「', '“').replaceAll('」', '”')

/** The translation, or null when some of the text is unknown. */
function convert(text: string, dict: Dictionary, locale: Translated): string | null {
  if (!han.test(text)) return text
  const trimmed = text.trim()
  if (trimmed !== text) {
    const inner = convert(trimmed, dict, locale)
    return inner === null ? null : text.replace(trimmed, () => inner)
  }
  const known = dict.exact.get(text)
  if (known !== undefined) return known

  // The parts of an `a · b` label are matched one by one, except by a phrase that spans several.
  const label = text.includes(' · ')
  for (const { pattern, output, order, spans } of dict.templates) {
    const match = spans === label && pattern.exec(text)
    if (!match) continue
    const values: string[] = []
    if (order.every((slot, i) => (values[slot] = convert(match[i + 1], dict, locale)) !== null)) {
      return output.replace(placeholder, (_, slot) => values[slot])
    }
  }

  for (const separator of [' · ', ' → ', ' / ', '\n']) {
    if (text.includes(separator)) return every(text.split(separator), separator, dict, locale)
  }
  const amount = /^(.+?)( [+−×-]?[\d.,]+[%U]?)$/.exec(text)
  if (amount) {
    const name = convert(amount[1], dict, locale)
    if (name !== null) return name + amount[2]
  }
  if (text.includes('·')) return joinTitle(text.split('·'), dict, locale)
  const bracket = /^(.+?)([（(])(.+)[）)]$/s.exec(text)
  if (bracket) {
    const outer = convert(bracket[1], dict, locale)
    const inner = convert(bracket[3], dict, locale)
    if (outer !== null && inner !== null) {
      return locale === 'ja' ? `${outer}（${inner}）` : `${outer.trimEnd()} (${inner})`
    }
  }
  const mark = /[：，、；。]/.exec(text)
  if (mark) {
    const plain = { '：': ': ', '，': ', ', '、': ', ', '；': '; ', '。': '. ' }[mark[0]]
    const pieces = text.split(mark[0])
    const joined = every(pieces, locale === 'ja' ? mark[0] : plain, dict, locale)
    return joined === null || locale === 'ja' ? joined : joined.trimEnd()
  }
  return segment(text, dict, locale) ?? (text.includes(' ') ? every(text.split(' '), ' ', dict, locale) : null)
}

function every(parts: string[], separator: string, dict: Dictionary, locale: Translated) {
  const done = parts.map((part) => convert(part, dict, locale))
  return done.includes(null) ? null : done.join(separator)
}

/** `疾板·苍羽一梦·斩击`: an official title may itself hold dots, so the longest known run goes first. */
function joinTitle(parts: string[], dict: Dictionary, locale: Translated): string | null {
  const out: string[] = []
  for (let i = 0; i < parts.length; ) {
    let end = parts.length
    let found: string | null = null
    for (; end > i; end--) {
      const run = parts.slice(i, end).join('·')
      found = dict.exact.get(run) ?? (end === i + 1 ? convert(run, dict, locale) : null)
      if (found !== null) break
    }
    if (found === null) return null
    out.push(found)
    i = end
  }
  return out.join(locale === 'ja' ? '・' : ' · ')
}

/** Covers every Chinese run with the fewest known phrases of two or more characters. */
function segment(text: string, dict: Dictionary, locale: Translated): string | null {
  const steps: ({ from: number; cost: number; known?: string } | undefined)[] = [{ from: 0, cost: 0 }]
  for (let end = 1; end <= text.length; end++) {
    if (steps[end - 1] && !han.test(text[end - 1])) steps[end] = { from: end - 1, cost: steps[end - 1].cost }
    for (let from = Math.max(0, end - dict.longest); from <= end - 2; from++) {
      if (!steps[from]) continue
      const cost = steps[from].cost + 1
      const known = dict.exact.get(text.slice(from, end))
      if (known !== undefined && !(steps[end]?.cost <= cost)) steps[end] = { from, cost, known }
    }
  }
  if (!steps[text.length]) return null
  let out = ''
  let next = false
  for (let at = text.length; at > 0; at = steps[at].from) {
    const { from, known } = steps[at]
    const piece = known ?? text.slice(from, at)
    // English and Korean phrases need a space where Chinese has none.
    const gap = locale !== 'ja' && (known !== undefined || next) && /[\p{L}\p{N}%]$/u.test(piece)
    out = piece + (gap && /^[\p{L}\p{N}“]/u.test(out) ? ' ' : '') + out
    next = known !== undefined
  }
  return out
}

/** Translates game text for display. Anything unknown stays as it is, part by part. */
export function gameText(text: string, locale: Locale = getLocale()): string {
  if (locale === 'zh-CN' || !text || !han.test(text)) return text
  const dict = dictionaries[locale]
  if (!dict) return text
  const cached = dict.cache.get(text)
  if (cached !== undefined) return cached
  const parts = (value: string) =>
    value
      .split(' · ')
      .map((part) => convert(part, dict, locale) ?? part)
      .join(' · ')
  const out = quotes(convert(text, dict, locale) ?? parts(text), locale)
  if (dict.cache.size > 20000) dict.cache.clear()
  dict.cache.set(text, out)
  return out
}

setValueLocalizer(gameText)

const textProps = ['title', 'aria-label', 'aria-description', 'aria-valuetext', 'alt', 'content', 'placeholder']

/** An element's props with its text and its text attributes translated. */
export function localizeProps<P>(props: P): P {
  const locale = getLocale()
  if (locale === 'zh-CN' || !dictionaries[locale] || !props) return props
  let out: any = props
  const put = (name: string, value: unknown) => {
    if (out === props) out = { ...props }
    out[name] = value
  }
  const { children } = props as { children?: unknown }
  if (typeof children === 'string') {
    if (han.test(children)) put('children', gameText(children, locale))
  } else if (Array.isArray(children) && children.some((child) => typeof child === 'string' && han.test(child))) {
    put(
      'children',
      children.map((child) => (typeof child === 'string' ? gameText(child, locale) : child)),
    )
  }
  for (const name of textProps) {
    const value = (props as Record<string, unknown>)[name]
    if (typeof value === 'string' && han.test(value)) put(name, gameText(value, locale))
  }
  return out
}

type Part = Record<string, any>

/** The names and descriptions of a character, a weapon or an artifact set. */
export function localizePart(key: string, part: Part | undefined, locale: Locale = getLocale()): Part | undefined {
  const dict = locale === 'zh-CN' ? undefined : dictionaries[locale]
  if (!dict || !part) return part
  const id = key.slice(key.indexOf('-') + 1)
  const named = (item: Part) => ({ ...item, name: gameText(item.name, locale) })
  const out: Part = part.name ? { ...named(part), keywords: [part.name] } : { ...part }
  if (key.startsWith('char-')) {
    const official = dict.constellations[id]
    if (part.skills) out.skills = part.skills.map(named)
    if (part.constellations) {
      out.constellations = part.constellations.map((c: Part, i: number) =>
        official?.[i] ? { ...c, name: official[i][0], description: official[i][1] } : named(c),
      )
    }
  } else if (key.startsWith('weapon-')) {
    const stat = Object.values<Part>(part.statsByLevel ?? {})[0]?.substat?.name
    if (stat) out.keywords.push(gameText(stat, locale))
    if (part.weaponTypeName) out.weaponTypeName = gameText(part.weaponTypeName, locale)
    const official = dict.weapons[id]
    if (official && part.passive) out.passive = official[0]
    if (official && part.effects) {
      out.effects = part.effects.map((text: string, rank: number) =>
        official[2][rank] || !official[2].length
          ? official[1].replace(/\{(\d+)\}/g, (_, slot) => official[2][rank]?.[slot] ?? '')
          : text,
      )
    }
  } else if (key.startsWith('set-')) {
    const official = dict.sets[id]
    if (part.pieces)
      out.pieces = part.pieces.map((p: Part) => ({ ...named(p), slotName: gameText(p.slotName, locale) }))
    if (part.bonuses) {
      out.bonuses = part.bonuses.map((b: Part) => ({ ...b, description: official?.[b.count] ?? b.description }))
    }
  }
  return out
}

/** The catalog as shown. `keywords` keeps the Chinese names, so searching for them still works. */
export function localizeCatalog<T extends Part>(db: T, locale: Locale = getLocale()): T {
  if (locale === 'zh-CN' || !dictionaries[locale]) return db
  const all = (prefix: string, items: Part[]) => items?.map((item) => localizePart(prefix + item.id, item, locale))
  return {
    ...db,
    characters: all('char-', db.characters),
    weapons: all('weapon-', db.weapons),
    sets: all('set-', db.sets),
    enemies: all('enemy-', db.enemies),
  }
}
