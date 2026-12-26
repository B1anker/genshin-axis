/** Dialogs that are open now. One that is fading out no longer counts. */
const openDialog = '[data-slot="dialog-content"][data-state="open"], [role="alertdialog"][data-state="open"]'
/** Menus and selects handle Enter themselves. */
const openMenu = '[role="menu"][data-state="open"], [role="listbox"][data-state="open"]'

/**
 * Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z on the team, and Ctrl/Cmd+Enter to simulate
 * it. Ignored while any dialog is open, where the team is out of sight. Undo
 * and redo are left to the field while typing.
 */
export function pageShortcut(
  e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'shiftKey' | 'key'>,
  page: Pick<Document, 'activeElement' | 'querySelector'>,
): 'undo' | 'redo' | 'run' | null {
  if (!(e.metaKey || e.ctrlKey)) return null
  if (e.key === 'Enter') return page.querySelector(`${openDialog}, ${openMenu}`) ? null : 'run'
  if (e.key.toLowerCase() !== 'z') return null
  const focused = page.activeElement as HTMLElement | null
  if (focused?.tagName === 'INPUT' || focused?.tagName === 'TEXTAREA' || focused?.isContentEditable) return null
  if (page.querySelector(openDialog)) return null
  return e.shiftKey ? 'redo' : 'undo'
}
