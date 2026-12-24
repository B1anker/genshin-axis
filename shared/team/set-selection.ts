// Editing state for a character's artifact sets. Each mode keeps its own
// unfinished draft, so switching back and forth never loses a choice.
export type SetMode = 'four' | 'mixed' | 'two' | 'none'
export type SetSelection = { mode: SetMode; drafts: Partial<Record<SetMode, string[]>> }

export function parseSets(sets: string[]): SetSelection {
  const worn = (sets ?? []).filter(Boolean)
  const [first, second] = worn
  const mode = !first ? 'none' : !second ? 'two' : first === second ? 'four' : 'mixed'
  return { mode, drafts: { [mode]: [...new Set(worn)] } }
}

export const selectedSets = ({ mode, drafts }: SetSelection) => drafts[mode] ?? []

export function readSets(selection: SetSelection) {
  const [a = '', b = ''] = selectedSets(selection)
  return selection.mode === 'four' ? [a, a] : [a, b]
}

export function switchSetMode({ mode, drafts }: SetSelection, next: SetMode): SetSelection {
  const primary = drafts[mode]?.[0] || drafts.four?.[0] || drafts.mixed?.[0] || drafts.two?.[0] || ''
  const blank = next === 'none' ? [] : next === 'mixed' ? [primary, ''] : [primary]
  return { mode: next, drafts: { ...drafts, [next]: drafts[next] ?? blank } }
}

/** Two 2-piece slots can never hold the same set; such a choice changes nothing. */
export function chooseSet(selection: SetSelection, slot: number, id: string): SetSelection {
  const sets = [...selectedSets(selection)]
  if (id && sets[1 - slot] === id) return selection
  sets[slot] = id
  return { ...selection, drafts: { ...selection.drafts, [selection.mode]: sets } }
}
