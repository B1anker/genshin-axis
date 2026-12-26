import React from 'react'
import { CheckCircle2, RotateCcw, RotateCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n'

export interface ToastMessage {
  id: number
  text: string
  action?: 'undo' | 'redo'
}

export function ActionToast({
  toast,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onDismiss,
  onPauseChange,
}: {
  toast: ToastMessage | null
  canUndo?: boolean
  canRedo?: boolean
  onUndo?: () => void
  onRedo?: () => void
  onDismiss: () => void
  onPauseChange?: (paused: boolean) => void
}) {
  const t = useT()
  const showUndo = toast?.action === 'undo' && canUndo && Boolean(onUndo)
  const showRedo = toast?.action === 'redo' && canRedo && Boolean(onRedo)

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex justify-center px-3 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:justify-end sm:px-0"
    >
      {toast && (
        <div
          key={toast.id}
          role="status"
          data-slot="action-toast"
          onMouseEnter={() => onPauseChange?.(true)}
          onMouseLeave={() => onPauseChange?.(false)}
          onFocus={() => onPauseChange?.(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              onPauseChange?.(false)
            }
          }}
          className="pointer-events-auto flex w-auto max-w-[min(92vw,28rem)] items-center gap-2.5 rounded-xl border border-border border-l-[3px] border-l-[var(--lab-gold,var(--primary))] bg-popover px-3.5 py-2.5 text-[0.8125rem] text-popover-foreground ring-1 ring-foreground/8 shadow-[0_10px_28px_-6px_rgba(29,45,80,0.2),0_2px_8px_-2px_rgba(29,45,80,0.1)] dark:shadow-[0_12px_32px_-6px_rgba(0,0,0,0.55)] animate-in fade-in slide-in-from-bottom-2 duration-150"
        >
          <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1 font-medium leading-snug">{toast.text}</span>
          {showUndo && (
            <Button variant="outline" size="xs" onClick={onUndo} className="shrink-0">
              <RotateCcw className="size-3" />
              {t('common.undo')}
            </Button>
          )}
          {showRedo && (
            <Button variant="outline" size="xs" onClick={onRedo} className="shrink-0">
              <RotateCw className="size-3" />
              {t('common.redo')}
            </Button>
          )}
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={onDismiss}
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}
