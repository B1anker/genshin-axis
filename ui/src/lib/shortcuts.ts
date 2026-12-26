/** Dialogs that are open now. One that is fading out no longer counts. */
const openDialog = '[data-slot="dialog-content"][data-state="open"], [role="alertdialog"][data-state="open"]'

/**
 * Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z on the team. Ignored while typing, and while
 * any dialog is open, where the team it would change is out of sight.
 */
export function historyShortcut(
  e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'shiftKey' | 'key'>,
  page: Pick<Document, 'activeElement' | 'querySelector'>,
): 'undo' | 'redo' | null {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return null
  const focused = page.activeElement as HTMLElement | null
  if (focused?.tagName === 'INPUT' || focused?.tagName === 'TEXTAREA' || focused?.isContentEditable) return null
  if (page.querySelector(openDialog)) return null
  return e.shiftKey ? 'redo' : 'undo'
}
