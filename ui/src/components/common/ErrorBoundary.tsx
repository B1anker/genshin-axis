import { Component, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n'

/** Shown in place of a page that could not be drawn. `onReset` forgets stored data that may be the cause. */
export function CrashNotice({ error, onReset }: { error: Error; onReset?: () => void }) {
  const t = useT()
  return (
    <main className="mx-auto w-[min(720px,93%)] py-16">
      <Alert variant="destructive" className="flex-col">
        <strong>{t('crash.title')}</strong>
        <p>{t(onReset ? 'crash.bodyReset' : 'crash.body')}</p>
        <code className="text-xs break-all">{error.message}</code>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => location.reload()}>
            {t('crash.reload')}
          </Button>
          {onReset && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                onReset()
                location.reload()
              }}
            >
              {t('crash.reset')}
            </Button>
          )}
        </div>
      </Alert>
    </main>
  )
}

export class ErrorBoundary extends Component<{ children: ReactNode; onReset?: () => void }, { error: Error | null }> {
  state = { error: null }

  static getDerivedStateFromError(thrown: unknown) {
    return { error: thrown instanceof Error ? thrown : Error(String(thrown)) }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    const { error } = this.state
    return error ? <CrashNotice error={error} onReset={this.props.onReset} /> : this.props.children
  }
}

/** Every page starts here, so none of them can fail into an empty screen. */
export function mountPage(page: ReactNode, onReset?: () => void) {
  createRoot(document.getElementById('root')).render(<ErrorBoundary onReset={onReset}>{page}</ErrorBoundary>)
}
