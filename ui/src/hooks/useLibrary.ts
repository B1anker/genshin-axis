import { useState } from 'react'
import { useT } from '@/lib/i18n'
import { readLocal, writeLocal } from '@/lib/storage'
import { isRecord, readBaseline } from '@shared/team/schema.ts'

const readSaved = (list: any): any[] => (Array.isArray(list) ? list.filter(isRecord) : [])

/** What the user keeps in this browser: saved teams, character builds and the pinned baseline. */
export function useLibrary(db: any) {
  const t = useT()
  const [saved, setSaved] = useState<any[]>(() => readSaved(readLocal('saved', [])))
  const [roster, setRoster] = useState<Record<string, any>>(() => {
    const stored = readLocal('roster', {})
    return isRecord(stored) ? stored : {}
  })
  const [baseline, setBaseline] = useState<any>(() => readBaseline(readLocal('baseline', null), db))
  const [notice, setNotice] = useState('')

  function persist(key: string, data: any) {
    const ok = writeLocal(key, data)
    setNotice(ok ? '' : t('app.storageUnavailable'))
    return ok
  }

  function updateRoster(next: Record<string, any>) {
    const saved = persist('roster', next)
    if (saved) setRoster(next)
    return saved
  }

  return {
    saved,
    roster,
    baseline,
    /** Set while the browser refuses to store anything. */
    notice,
    persist,

    /** The list on screen only ever shows what was really stored. */
    updateSaved(next: any[]) {
      const ok = persist('saved', next)
      if (ok) setSaved(next)
      return ok
    },
    updateBaseline(value: any) {
      // An archive can bring in a baseline from an older version or an edited backup.
      const next = readBaseline(value, db)
      setBaseline(next)
      if (persist('baseline', next) || !next) return
      // Short of space, keep at least the numbers. Loading or retesting the team then needs a new baseline.
      const { state: _state, ...lean } = next
      persist('baseline', lean)
    },
    saveBuilds(entries: { id: string; build: any; source?: string }[]) {
      const next = { ...roster }
      const now = Date.now()
      for (const { id, build, source } of entries) {
        if (!id || !build) continue
        next[id] = { build: structuredClone(build), source: source || t('app.customSource'), updatedAt: now }
      }
      return updateRoster(next)
    },
    deleteBuild(id: string) {
      const { [id]: _removed, ...next } = roster
      updateRoster(next)
    },
    clearRoster: () => updateRoster({}),
  }
}

export type Library = ReturnType<typeof useLibrary>
