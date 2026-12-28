import { useCallback, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { MessageKey } from '../locales/zh-CN'
import { applyLocale, i18n, normalizeLocale, translate, type Locale } from './core'
import { switchLocale } from './game'

export function useLocale(): [Locale, (next: Locale) => void] {
  const { i18n: instance } = useTranslation(undefined, { i18n })
  const locale = normalizeLocale(instance.resolvedLanguage ?? instance.language)
  useEffect(() => {
    applyLocale(locale)
  }, [locale])
  return [locale, switchLocale]
}

export function useT() {
  const [locale] = useLocale()
  return useCallback((key: string, vars?: Record<string, string | number>) => translate(locale, key, vars), [locale])
}

export function useDocumentTitle(key: MessageKey) {
  const [locale] = useLocale()
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = translate(locale, key)
    }
  }, [locale, key])
}
