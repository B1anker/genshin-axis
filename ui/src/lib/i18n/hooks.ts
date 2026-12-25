import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { MessageKey } from '../locales/zh-CN'
import { applyLocale, i18n, normalizeLocale, setLocale, translate, type Locale } from './core'

export function useLocale(): [Locale, (next: Locale) => void] {
  const { i18n: instance } = useTranslation(undefined, { i18n })
  const locale = normalizeLocale(instance.resolvedLanguage ?? instance.language)
  useEffect(() => {
    applyLocale(locale)
  }, [locale])
  return [locale, setLocale]
}

export function useT() {
  const { t } = useTranslation(undefined, { i18n })
  return (key: string, vars?: Record<string, string | number>): string => t(key, vars)
}

export function useDocumentTitle(key: MessageKey) {
  const [locale] = useLocale()
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = translate(locale, key)
    }
  }, [locale, key])
}
