import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { RecordingApp } from '@/components/recording/RecordingApp'
import { Alert } from '@/components/ui/alert'
import { useT } from '@/lib/i18n'
import '@/lib/locales/audit'
import '@/styles/shadcn.css'

function RecordingRoot() {
  const t = useT()
  const [state, setState] = useState({
    status: 'loading',
    base: null,
    cross: null,
    checks: null,
    catalog: null,
    timing: null,
  })

  useEffect(() => {
    fetch('/recording.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(t('audit.rec.dataUnavailable')))))
      .then(async (base) => {
        const [cross, checks, catalog, timing] = await Promise.all([
          fetch('/recording-cross.json')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          fetch('/recording-checks.json')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          fetch('/catalog.json')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          fetch('/recording-timing.json')
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ])
        setState({ status: 'ready', base, cross, checks, catalog, timing })
      })
      .catch(() => setState({ status: 'error', base: null, cross: null, checks: null, catalog: null, timing: null }))
  }, [])

  if (state.status === 'loading') {
    return (
      <div className="mx-auto w-[min(1152px,93%)] py-16 text-center text-sm text-primary" role="status">
        {t('audit.rec.loading')}
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="mx-auto w-[min(1152px,93%)] py-10">
        <Alert variant="warning">{t('audit.rec.loadError')}</Alert>
      </div>
    )
  }
  return (
    <RecordingApp
      base={state.base}
      cross={state.cross}
      checks={state.checks}
      catalog={state.catalog}
      timing={state.timing}
    />
  )
}

createRoot(document.getElementById('root')).render(<RecordingRoot />)
