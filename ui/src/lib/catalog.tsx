import { useEffect, useMemo, useState } from 'react'
import { localizePart, useLocale, useT } from '@/lib/i18n'

// Native and full-WASM catalogs have no partsPath. A split catalog's URLs
// include their content version, so the browser can reuse any earlier preview.
export function useCatalogPart(partsPath?: string, key?: string) {
  const t = useT()
  const [locale] = useLocale()
  const url = partsPath && key ? partsPath + key + '.json' : ''
  const [loaded, setLoaded] = useState<{ url: string; data?: any }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!url) return
    const ctrl = new AbortController()
    fetch(url, { signal: ctrl.signal })
      .then((response) => {
        if (!response.ok) throw Error(t('common.catalogError'))
        return response.json()
      })
      .then((data) => {
        if (!ctrl.signal.aborted) setLoaded({ url, data })
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setLoaded({ url })
      })
    return () => ctrl.abort()
  }, [url, attempt])

  const data = useMemo(
    () => (loaded?.url === url ? localizePart(key, loaded?.data, locale) : undefined),
    [loaded, url, key, locale],
  )

  if (!url) return {}
  if (loaded?.url !== url) return { status: <span role="status">{t('common.catalogLoading')}</span> }
  if (data) return { data }
  return {
    status: (
      <span role="alert">
        {t('common.catalogFailed')}
        <button
          type="button"
          className="underline"
          onClick={() => {
            setLoaded(undefined)
            setAttempt((n) => n + 1)
          }}
        >
          {t('common.retry')}
        </button>
      </span>
    ),
  }
}
