import { useEffect, useState } from 'react'

// Native and full-WASM catalogs have no partsPath. A split catalog's URLs
// include their content version, so the browser can reuse any earlier preview.
export function useCatalogPart(partsPath?: string, key?: string) {
  const url = partsPath && key ? partsPath + key + '.json' : ''
  const [loaded, setLoaded] = useState<{ url: string; data?: any }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!url) return
    const ctrl = new AbortController()
    fetch(url, { signal: ctrl.signal })
      .then((response) => {
        if (!response.ok) throw Error('配装数据不可用')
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

  if (!url) return {}
  if (loaded?.url !== url) return { status: <span role="status">正在加载配装数据…</span> }
  if (loaded.data) return { data: loaded.data }
  return {
    status: (
      <span role="alert">
        配装数据加载失败，
        <button
          type="button"
          className="underline"
          onClick={() => {
            setLoaded(undefined)
            setAttempt((n) => n + 1)
          }}
        >
          重试
        </button>
      </span>
    ),
  }
}
