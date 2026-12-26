import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n'
import '@/lib/locales/dialogs'

/** Shown above a dialog's footer when it is about to close with unsaved changes. */
export function DiscardPrompt({
  children,
  onKeep,
  onDiscard,
}: {
  children: ReactNode
  onKeep: () => void
  onDiscard: () => void
}) {
  const t = useT()
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-[var(--warning-soft)] px-5 py-2.5 text-xs text-[var(--warning)]"
    >
      <span>{children}</span>
      <div className="flex items-center gap-2">
        <Button size="xs" variant="outline" onClick={onKeep}>
          {t('edit.continueEdit')}
        </Button>
        <Button size="xs" variant="destructive" onClick={onDiscard}>
          {t('edit.discardChanges')}
        </Button>
      </div>
    </div>
  )
}
