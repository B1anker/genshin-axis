// No React here: the engine worker translates its errors with this module.
import i18next from 'i18next'
import { zhCN, type Messages } from '../locales/zh-CN'
import { en } from '../locales/en'
import { ko } from '../locales/ko'
import { ja } from '../locales/ja'

export type Locale = 'zh-CN' | 'en' | 'ko' | 'ja'

export const LOCALE_KEY = 'teyvat.v1.locale'

export const LOCALES: { code: Locale; label: string; short: string }[] = [
  { code: 'zh-CN', label: '中文', short: '中' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'ko', label: '한국어', short: '한' },
  { code: 'ja', label: '日本語', short: '日' },
]

export const dictionaries: Record<Locale, Messages> = {
  'zh-CN': zhCN,
  en,
  ko,
  ja,
}

function isLocale(value: unknown): value is Locale {
  return value === 'zh-CN' || value === 'en' || value === 'ko' || value === 'ja'
}

export function normalizeLocale(value: unknown): Locale {
  if (isLocale(value)) return value
  if (typeof value === 'string') {
    const low = value.toLowerCase()
    if (low.startsWith('en')) return 'en'
    if (low.startsWith('ko')) return 'ko'
    if (low.startsWith('ja')) return 'ja'
  }
  return 'zh-CN'
}

export function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh-CN'
  try {
    const saved = localStorage.getItem(LOCALE_KEY)
    if (isLocale(saved)) return saved
  } catch {
    /* ignore storage errors */
  }
  return normalizeLocale(navigator.language)
}

export const i18n = i18next.createInstance()

i18n.init({
  resources: {
    'zh-CN': { translation: zhCN },
    en: { translation: en },
    ko: { translation: ko },
    ja: { translation: ja },
  },
  lng: detectInitialLocale(),
  fallbackLng: 'zh-CN',
  keySeparator: false,
  nsSeparator: false,
  interpolation: {
    escapeValue: false,
    prefix: '{',
    suffix: '}',
  },
  react: {
    useSuspense: false,
  },
})

export function applyLocale(locale: Locale) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale
  }
}

export function getLocale(): Locale {
  return normalizeLocale(i18n.resolvedLanguage ?? i18n.language)
}

export function setLocale(locale: Locale, persist = true) {
  if (getLocale() !== locale) {
    void i18n.changeLanguage(locale)
  }
  applyLocale(locale)
  if (persist && typeof window !== 'undefined') {
    try {
      localStorage.setItem(LOCALE_KEY, locale)
    } catch {
      /* ignore storage errors */
    }
  }
}

export function registerLocaleBundle(bundle: Record<Locale, Record<string, string>>) {
  for (const { code } of LOCALES) {
    if (bundle[code]) {
      i18n.addResourceBundle(code, 'translation', bundle[code], true, true)
    }
  }
}

type Vars = Record<string, string | number>

let localizeValue: (value: string, locale: Locale) => string = (value) => value

/** Lets ./game translate the names that callers put into a message, without the worker having to load it. */
export function setValueLocalizer(localize: typeof localizeValue) {
  localizeValue = localize
}

export function translate(locale: Locale, key: string, vars?: Vars): string {
  if (!vars || locale === 'zh-CN') return i18n.getFixedT(locale)(key, vars)
  const shown = Object.entries(vars).map(([name, value]) => [
    name,
    typeof value === 'string' ? localizeValue(value, locale) : value,
  ])
  return i18n.getFixedT(locale)(key, Object.fromEntries(shown) as Vars)
}
