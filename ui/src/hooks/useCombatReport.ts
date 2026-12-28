import { useCallback, useEffect, useState } from 'react'
import type { CombatReportData, CombatReportListItem } from '@lib/recording/combat-report.ts'

export interface CatalogChar {
  id: string
  name: string
  element: string
  icon?: string
  image?: string
  rarity?: number
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? String(res.status))
  return body as T
}

export function useCombatReportList() {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; list: CombatReportListItem[] }>({
    status: 'loading',
    list: [],
  })
  const load = useCallback(() => {
    fetchJson<CombatReportListItem[]>('/combat-reports.json').then(
      (list) => setState({ status: 'ready', list }),
      () => setState({ status: 'error', list: [] }),
    )
  }, [])
  useEffect(load, [load])
  const reload = useCallback(() => {
    setState({ status: 'loading', list: [] })
    load()
  }, [load])
  return { ...state, reload }
}

export function useCombatReport(name: string | null) {
  const [data, setData] = useState<{ name: string; path: string; report: CombatReportData } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    if (!name) return
    let active = true
    fetchJson<{ name: string; path: string; report: CombatReportData }>(
      '/combat-reports/report.json?name=' + encodeURIComponent(name),
    ).then(
      (res) => {
        if (!active) return
        setData(res)
        setFailed(null)
      },
      () => {
        if (active) setFailed(name)
      },
    )
    return () => {
      active = false
    }
  }, [name])

  return {
    data: data?.name === name ? data : null,
    loading: name !== null && data?.name !== name && failed !== name,
    failed: name !== null && failed === name,
  }
}

export function useCatalogChars() {
  const [byId, setById] = useState<Map<string, CatalogChar>>(() => new Map())
  useEffect(() => {
    fetchJson<{ characters?: CatalogChar[] }>('/catalog.json')
      .then((cat) => {
        const map = new Map<string, CatalogChar>()
        for (const c of cat.characters ?? []) map.set(c.id, c)
        setById(map)
      })
      .catch(() => {})
  }, [])
  return byId
}
