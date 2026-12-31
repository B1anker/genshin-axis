import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, Layers, Pencil, Pin, Play, Trash2, Upload, UserRoundSearch, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { getLocale, localizeElement, translate, useLocale, useT } from '@/lib/i18n'
import { fillPartySlot, isTravelerId, pickerGroup } from '@/lib/party-picker'
import '@/styles/party-picker.css'
import '@/lib/locales/dialogs'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar } from '@/components/common/GenshinMedia'
import { Empty, Hint } from '@/components/common/Themed'
import { ElementIcon } from './PartyArt'
import { elementNames } from '@shared/labels.ts'
import { fmt } from '@shared/format.ts'
import { aliases, recentCharacters } from '@shared/team/roster.ts'
import { enablesStellarConduct, enablesStellarSwirl, switches } from '@shared/team/mechanics.ts'
import { startFlags, startSettings } from '@shared/team/settings.ts'
import { build } from '@shared/team/builds.ts'
import { DiscardPrompt } from './DiscardPrompt'

/** The team's portraits, in slot order. */
function Party({ team, db, className }: { team: { id: string }[]; db: any; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('lab-party', className)}>
      {team.map(({ id }) => (
        <Avatar key={id} char={db.characters.find((c) => c.id === id)} />
      ))}
    </span>
  )
}

export function SaveTeamDialog({ open, onOpenChange, team, db, defaultName, result, existingNames = [], onSave }) {
  const t = useT()
  const [name, setName] = useState(defaultName)
  const inputRef = useRef(null)

  useEffect(() => {
    if (open) {
      setName(defaultName)
      setTimeout(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, 40)
    }
  }, [open, defaultName])

  const trimmed = name.trim() || defaultName
  const duplicateIndex = existingNames.findIndex((n) => n === trimmed)

  function handleSubmit(e) {
    e.preventDefault()
    if (!inputRef.current?.reportValidity()) return
    onSave(trimmed, duplicateIndex >= 0 ? 'overwrite' : 'new')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,28.75rem)]">
        <DialogHeader>
          <DialogTitle>{t('dlg.save.title')}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <DialogBody className="space-y-3">
            <Party team={team} db={db} className="is-large" />
            <div className="space-y-1.5">
              <Label htmlFor="save-team-name">{t('save.nameLabel')}</Label>
              <Input
                ref={inputRef}
                id="save-team-name"
                maxLength={42}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t('save.browserHint')}
              {result ? ' ' + t('save.dpsHint', { dps: fmt(result.best.dps) }) : ''}
            </p>
            {duplicateIndex >= 0 && (
              <p className="rounded-lg bg-accent/50 px-2.5 py-1.5 text-xs text-primary">
                {t('save.duplicateHint', { name: trimmed })}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            {duplicateIndex >= 0 && (
              <Button variant="secondary" onClick={() => onSave(trimmed, 'new')}>
                {t('save.saveAsNew')}
              </Button>
            )}
            <Button type="submit">{duplicateIndex >= 0 ? t('save.overwrite') : t('common.save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ArchiveDialog({
  open,
  onOpenChange,
  list,
  db,
  onSaveCurrent,
  onLoad,
  onDelete,
  onRename,
  onPinBaseline,
  onImportArchives,
}) {
  const t = useT()
  const [confirmIdx, setConfirmIdx] = useState(null)
  const [query, setQuery] = useState('')
  const [editingIdx, setEditingIdx] = useState(null)
  const [editName, setEditName] = useState('')
  const [importMsg, setImportMsg] = useState('')
  const importFileRef = useRef(null)

  useEffect(() => {
    if (!open) {
      setConfirmIdx(null)
      setEditingIdx(null)
      setImportMsg('')
    }
  }, [open])

  const indexed = useMemo(() => {
    const q = query.trim().toLowerCase()
    return list
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => !q || item.name?.toLowerCase().includes(q) || item.names?.toLowerCase().includes(q))
  }, [list, query])

  function handleExportAll() {
    const payload = { format: 'teyvat-archives', version: 1, exportedAt: new Date().toISOString(), saved: list }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
    a.download = 'teyvat-saved-teams.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  function handleImportFile(file) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result ?? ''))
        const entries = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.saved) ? parsed.saved : null
        if (!entries) throw new Error(t('archive.invalidBackup'))
        const valid = entries.filter((e) => e?.name && Array.isArray(e?.state?.team) && e.state.team.length === 4)
        if (!valid.length) throw new Error(t('archive.noValidTeams'))
        onImportArchives?.(valid)
        setImportMsg(t('archive.importedCount', { count: valid.length }))
      } catch (e) {
        setImportMsg(e.message || t('archive.importFailed'))
      }
    }
    reader.readAsText(file)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,40rem)]">
        <DialogHeader>
          <DialogTitle>
            {t('dlg.archive.title')} ({list.length})
          </DialogTitle>
          <Button size="sm" onClick={onSaveCurrent}>
            {t('dlg.archive.saveCurrent')}
          </Button>
        </DialogHeader>
        <DialogBody className="space-y-3 pt-4">
          {list.length > 0 && (
            <Input
              type="search"
              placeholder={t('archive.searchPlaceholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-8"
            />
          )}
          {importMsg && <div className="text-xs font-medium text-primary">{importMsg}</div>}
          {indexed.length ? (
            <div className="mo-cascade space-y-2">
              {indexed.map(({ item, idx }) => (
                <div
                  key={idx}
                  className={cn('lab-saved', db.characters.find((c) => c.id === item.state?.team?.[0]?.id)?.element)}
                >
                  <Party team={item.state?.team ?? []} db={db} />
                  <div className="min-w-0 flex-1">
                    {editingIdx === idx ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          const nextName = editName.trim()
                          if (nextName) onRename?.(idx, nextName)
                          setEditingIdx(null)
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <Input
                          value={editName}
                          maxLength={42}
                          autoFocus
                          onChange={(e) => setEditName(e.target.value)}
                          className="h-7 text-xs"
                        />
                        <Button type="submit" size="xs">
                          <Check className="size-3.5" />
                        </Button>
                      </form>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-sm text-foreground break-words">
                        <span>{item.name}</span>
                        {item.dps ? (
                          <span className="text-xs font-medium text-primary">· {fmt(item.dps)} DPS</span>
                        ) : null}
                      </div>
                    )}
                    <div className="mt-0.5 text-xs text-muted-foreground truncate">{item.names}</div>
                  </div>
                  <div className="flex items-center gap-1">
                    {item.dps && onPinBaseline && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title={t('archive.pinTitle')}
                        aria-label={t('archive.pinAria', { name: item.name })}
                        onClick={() => {
                          onPinBaseline(item)
                          onOpenChange(false)
                        }}
                        className="text-muted-foreground hover:text-primary"
                      >
                        <Pin className="size-3.5" />
                      </Button>
                    )}
                    {onRename && editingIdx !== idx && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title={t('common.rename')}
                        aria-label={t('archive.renameAria', { name: item.name })}
                        onClick={() => {
                          setEditingIdx(idx)
                          setEditName(item.name)
                        }}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        onLoad(item.state)
                        onOpenChange(false)
                      }}
                    >
                      {t('common.load')}
                    </Button>
                    {confirmIdx === idx ? (
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => {
                          onDelete(idx)
                          setConfirmIdx(null)
                        }}
                      >
                        {t('archive.confirmDelete')}
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('archive.deleteAria')}
                        onClick={() => setConfirmIdx(idx)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty icon={Layers}>{list.length ? t('archive.noMatch') : t('archive.empty')}</Empty>
          )}
        </DialogBody>
        <DialogFooter className="justify-between">
          <div className="flex items-center gap-2">
            <input
              ref={importFileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                handleImportFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <Button variant="outline" size="sm" onClick={() => importFileRef.current?.click()}>
              <Upload className="size-3.5" />
              {t('archive.importBackup')}
            </Button>
            <Button variant="outline" size="sm" disabled={!list.length} onClick={handleExportAll}>
              <Download className="size-3.5" />
              {t('archive.exportBackup')}
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function HelpDialog({ open, onOpenChange, db }) {
  const t = useT()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,40rem)]">
        <DialogHeader>
          <DialogTitle>{t('dlg.help.title')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4 text-sm leading-7 text-foreground/85">
          <section>
            <h3 className="lab-title mb-1 text-foreground">{t('help.s1.title')}</h3>
            <p>{t('help.s1.body')}</p>
          </section>
          <section>
            <h3 className="lab-title mb-1 text-foreground">{t('help.s2.title')}</h3>
            <p>{t('help.s2.body')}</p>
          </section>
          <section>
            <h3 className="lab-title mb-1 text-foreground">{t('help.s3.title')}</h3>
            <p>{t('help.s3.body')}</p>
          </section>
          <section>
            <h3 className="lab-title mb-1 text-foreground">{t('help.s4.title')}</h3>
            <p>{t('help.s4.body')}</p>
          </section>
          <section>
            <h3 className="lab-title mb-1 text-foreground">{t('help.s5.title')}</h3>
            <p>{t('help.s5.body')}</p>
          </section>
          <section>
            <h3 className="lab-title mb-1 text-foreground">{t('help.s6.title')}</h3>
            <p>{t('help.s6.body')}</p>
          </section>
          <section>
            <h3 className="lab-title mb-1 text-foreground">{t('help.s7.title')}</h3>
            <p>{t('help.s7.body')}</p>
          </section>
          <section>
            <h3 className="lab-title mb-1 text-foreground">{t('help.s8.title')}</h3>
            <p>{t('help.s8.body')}</p>
          </section>
          <section>
            <h3 className="lab-title mb-1 text-foreground">{t('help.s9.title')}</h3>
            <p>{t('help.s9.body')}</p>
          </section>
          <section>
            <h3 className="lab-title mb-1 text-foreground">{t('help.s10.title')}</h3>
            <p>
              {t('help.s10.body1', {
                chars: db.characters.length,
                weapons: db.weapons.length,
                sets: db.sets.length,
              })}
            </p>
            <p className="mt-2">{t('help.s10.body2')}</p>
          </section>
          <section>
            <h3 className="lab-title mb-1 text-foreground">{t('help.s11.title')}</h3>
            <p>{t('help.s11.body')}</p>
          </section>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

const weaponTypeKeys = ['sword', 'claymore', 'polearm', 'bow', 'catalyst'] as const
const moonsignIds = new Set(['flins', 'ineffa', 'aino', 'lauma', 'columbina', 'jahoda', 'illuga', 'zibai', 'linnea'])
const travelerTwinOf = (id: string): 'aether' | 'lumine' => (id.startsWith('lumine') ? 'lumine' : 'aether')

export type PickerEntry = { kind: 'char'; char: any } | { kind: 'traveler'; variants: any[]; primary: any }

/** Collapses multiple Traveler elemental forms into a single picker entry (except in the saved roster tab). */
export function buildPickerEntries(list: any[], filter: string, currentId?: string): PickerEntry[] {
  if (filter === 'roster') return list.map((char) => ({ kind: 'char', char }))
  const travelers = list.filter((c) => isTravelerId(c.id))
  if (travelers.length <= 1) return list.map((char) => ({ kind: 'char', char }))
  const primary = travelers.find((c) => c.id === currentId) ?? travelers[0]
  const entries: PickerEntry[] = []
  let inserted = false
  for (const c of list) {
    if (isTravelerId(c.id)) {
      if (!inserted) {
        entries.push({ kind: 'traveler', variants: travelers, primary })
        inserted = true
      }
      continue
    }
    entries.push({ kind: 'char', char: c })
  }
  return entries
}

export function CharacterPickerDialog({
  comparing = false,
  composing = false,
  onCompose,
  onPickTeam,
  open,
  onOpenChange,
  team,
  slotIndex,
  db,
  roster = {},
  onPick,
}) {
  const [locale] = useLocale()
  const t = useT()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [weaponFilter, setWeaponFilter] = useState('')
  const [rarityFilter, setRarityFilter] = useState('')
  const [mechFilter, setMechFilter] = useState('')
  const [preferRoster, setPreferRoster] = useState(true)
  const [picks, setPicks] = useState<string[]>(['', '', '', ''])
  const [travelerOpen, setTravelerOpen] = useState(false)
  const [travelerTwin, setTravelerTwin] = useState<'aether' | 'lumine'>('aether')
  const inputRef = useRef(null)
  const gridRef = useRef(null)

  const currentId = composing ? undefined : team[slotIndex]?.id
  const used = composing ? picks.map(pickerGroup) : team.map((b, j) => (j === slotIndex ? '' : pickerGroup(b.id)))
  const nextSlot = picks.indexOf('')
  const complete = nextSlot < 0

  useEffect(() => {
    if (open) {
      setPicks(['', '', '', ''])
      setQuery('')
      setFilter('')
      setWeaponFilter('')
      setRarityFilter('')
      setMechFilter('')
      setTravelerOpen(false)
      if (currentId && isTravelerId(currentId)) setTravelerTwin(travelerTwinOf(currentId))
      if (!composing || matchMedia('(pointer: fine)').matches) {
        const focus = setTimeout(() => inputRef.current?.focus(), 40)
        return () => clearTimeout(focus)
      }
    }
  }, [open, slotIndex, currentId, composing])

  const rosterCount = Object.keys(roster).length
  const filterTabs = useMemo(
    () =>
      Object.entries({
        '': t('common.all'),
        ...(rosterCount ? { roster: t('picker.tabRoster', { count: rosterCount }) } : {}),
        recent: t('picker.tabRecent'),
        ...Object.fromEntries(
          Object.keys(elementNames)
            .filter((k) => k !== 'physical')
            .map((k) => [k, localizeElement(k, locale)]),
        ),
      }),
    [rosterCount, locale, t],
  )

  const list = useMemo(() => {
    const q = query.toLowerCase().replace(/\s+/g, '')
    const items = db.characters.filter((c) => {
      if (filter === 'recent') {
        if (!recentCharacters.includes(c.id)) return false
      } else if (filter === 'roster') {
        if (!roster[c.id]) return false
      } else if (filter && c.element !== filter) {
        return false
      }
      if (weaponFilter && c.weaponType !== weaponFilter) return false
      if (rarityFilter && String(c.rarity) !== rarityFilter) return false
      if (mechFilter === 'moonsign' && !moonsignIds.has(c.id)) return false
      if (mechFilter === 'hexerei' && !switches(c.id).hexerei) return false
      if (mechFilter === 'stellar' && !enablesStellarConduct([c]) && !enablesStellarSwirl([c])) return false
      const names = [c.name, c.id, ...(c.keywords ?? [])].join('\n').toLowerCase().replaceAll(' ', '')
      return names.includes(q) || aliases[c.id]?.includes(q)
    })
    if (filter === 'recent') {
      items.sort((a, b) => recentCharacters.indexOf(a.id) - recentCharacters.indexOf(b.id))
    }
    return items
  }, [db.characters, filter, weaponFilter, rarityFilter, mechFilter, query, roster])

  const entries = useMemo(() => buildPickerEntries(list, filter, currentId), [list, filter, currentId])
  const travelerEntry = useMemo(
    () => entries.find((e): e is Extract<PickerEntry, { kind: 'traveler' }> => e.kind === 'traveler') ?? null,
    [entries],
  )

  useEffect(() => {
    if (gridRef.current) gridRef.current.scrollTop = 0
    setTravelerOpen(false)
  }, [filter, weaponFilter, rarityFilter, mechFilter, query])

  function chooseChar(c) {
    if (used.includes(pickerGroup(c.id))) return
    if (composing) {
      if (complete) return
      setPicks((slots) => fillPartySlot(slots, c.id))
      setQuery('')
      setTravelerOpen(false)
      if (query && matchMedia('(pointer: fine)').matches) inputRef.current?.focus()
      return
    }
    onOpenChange(false)
    if (c.id === currentId) return
    const saved = preferRoster && roster[c.id]?.build ? structuredClone(roster[c.id].build) : build(c, db)
    onPick(saved)
  }

  const travelerTwins = useMemo(() => {
    if (!travelerEntry) return [] as ('aether' | 'lumine')[]
    const hasAether = travelerEntry.variants.some((c) => travelerTwinOf(c.id) === 'aether')
    const hasLumine = travelerEntry.variants.some((c) => travelerTwinOf(c.id) === 'lumine')
    return [...(hasAether ? (['aether'] as const) : []), ...(hasLumine ? (['lumine'] as const) : [])]
  }, [travelerEntry])
  const activeTwin = travelerTwins.includes(travelerTwin) ? travelerTwin : (travelerTwins[0] ?? 'aether')
  const activeTwinVariants = useMemo(
    () => (travelerEntry ? travelerEntry.variants.filter((c) => travelerTwinOf(c.id) === activeTwin) : []),
    [travelerEntry, activeTwin],
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn('w-[min(94vw,45rem)]', composing && 'lab-assemble')}>
        <DialogHeader>
          <DialogTitle>
            {comparing && t('compare.currentLabel') + ' · '}
            {composing ? t('compose.title') : t('dlg.picker.title', { slot: slotIndex + 1 })}
          </DialogTitle>
          {!composing && onCompose && (
            <Button variant="outline" size="sm" className="ml-auto" onClick={onCompose}>
              {t('compose.title')}
            </Button>
          )}
        </DialogHeader>
        {composing && (
          <div className="lab-picks">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span role="status" className="font-semibold">
                {t(complete ? 'compose.ready' : 'compose.progress', { count: picks.filter(Boolean).length })}
              </span>
              <button type="button" disabled={!picks.some(Boolean)} onClick={() => setPicks(['', '', '', ''])}>
                {t('compose.clear')}
              </button>
            </div>
            <ol>
              {picks.map((id, index) => {
                const char = id && db.characters.find((c) => c.id === id)
                return (
                  <li key={index} className={cn(char?.element, nextSlot === index && 'is-next')}>
                    {char ? (
                      <button
                        type="button"
                        aria-label={t('compose.remove', { slot: index + 1, name: char.name })}
                        onClick={() => setPicks((slots) => slots.with(index, ''))}
                      >
                        <Avatar char={char} />
                        <span>{char.name}</span>
                        <X aria-hidden="true" />
                      </button>
                    ) : (
                      <span>{t('compose.slot', { slot: index + 1 })}</span>
                    )}
                  </li>
                )
              })}
            </ol>
          </div>
        )}
        <DialogBody className="space-y-3 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              ref={inputRef}
              type="search"
              placeholder={t('picker.searchPlaceholder')}
              aria-label={t('picker.searchAria')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter') {
                  const avail = list.filter((c) => !used.includes(pickerGroup(c.id)))
                  if (avail.length === 1) chooseChar(avail[0])
                }
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  gridRef.current?.querySelector('button:not(:disabled)')?.focus()
                }
              }}
              className="flex-1 min-w-[12.5rem]"
            />
            {rosterCount > 0 && (
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground select-none whitespace-nowrap">
                <Checkbox checked={preferRoster} onCheckedChange={(v) => setPreferRoster(Boolean(v))} />
                {t(composing ? 'compose.preferRoster' : 'picker.preferRoster')}
              </label>
            )}
          </div>
          <div className="flex flex-wrap gap-0.5">
            {filterTabs.map(([k, n]) => {
              const active = filter === k
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(k)}
                  className={cn(k, 'hud-element')}
                >
                  {elementNames[k] && <ElementIcon element={k} />}
                  {n}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36">
              <Select value={weaponFilter} onValueChange={setWeaponFilter}>
                <SelectTrigger size="sm" aria-label={t('picker.weaponFilterAria')} className="h-7 text-xs">
                  <SelectValue placeholder={t('dlg.picker.allWeapons')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">{t('dlg.picker.allWeapons')}</SelectItem>
                  {weaponTypeKeys.map((k) => (
                    <SelectItem key={k} value={k}>
                      {t(`weaponType.${k}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="w-32">
              <Select value={rarityFilter} onValueChange={setRarityFilter}>
                <SelectTrigger size="sm" aria-label={t('picker.rarityFilterAria')} className="h-7 text-xs">
                  <SelectValue placeholder={t('picker.allRarities')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">{t('picker.allRarities')}</SelectItem>
                  <SelectItem value="5">{t('gear.star', { n: 5 })}</SelectItem>
                  <SelectItem value="4">{t('gear.star', { n: 4 })}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="w-40">
              <Select value={mechFilter} onValueChange={setMechFilter}>
                <SelectTrigger size="sm" aria-label={t('picker.mechFilterAria')} className="h-7 text-xs">
                  <SelectValue placeholder={t('picker.allMechs')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">{t('picker.allMechs')}</SelectItem>
                  <SelectItem value="stellar">{t('picker.mechStellar')}</SelectItem>
                  <SelectItem value="moonsign">{t('picker.mechMoonsign')}</SelectItem>
                  <SelectItem value="hexerei">{t('picker.mechHexerei')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <span className="ml-auto text-xs text-muted-foreground">
              {t('picker.count', { count: entries.length })}
            </span>
          </div>
          {travelerOpen && travelerEntry && (
            <div className="rounded-xl border border-primary/35 bg-muted/55 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-foreground">{t('picker.travelerChoose')}</span>
                {travelerEntry.variants.length > 2 && travelerTwins.length > 1 && (
                  <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs">
                    {travelerTwins.map((twin) => (
                      <button
                        key={twin}
                        type="button"
                        aria-pressed={activeTwin === twin}
                        onClick={() => setTravelerTwin(twin)}
                        className={cn(
                          'rounded-md px-2.5 py-0.5 font-medium transition-colors',
                          activeTwin === twin
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {t(twin === 'aether' ? 'picker.twinAether' : 'picker.twinLumine')}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  aria-label={t('common.close')}
                  onClick={() => setTravelerOpen(false)}
                  className="ml-auto inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(travelerEntry.variants.length <= 2 ? travelerEntry.variants : activeTwinVariants).map((c) => {
                  const isCurrent = currentId === c.id
                  const hasSaved = Boolean(roster[c.id])
                  const twinName = t(travelerTwinOf(c.id) === 'aether' ? 'picker.twinAether' : 'picker.twinLumine')
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => chooseChar(c)}
                      className={cn(
                        c.element,
                        'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
                        isCurrent
                          ? 'border-primary bg-primary/15 text-primary'
                          : 'border-border bg-card text-foreground hover:border-primary/50 hover:bg-accent/50',
                      )}
                    >
                      <ElementIcon element={c.element} className="size-3.5" />
                      <span>
                        {travelerEntry.variants.length <= 2
                          ? `${twinName} · ${localizeElement(c.element, locale)}`
                          : localizeElement(c.element, locale)}
                      </span>
                      {isCurrent && (
                        <span className="rounded bg-foreground px-1 text-[0.5625rem] text-background">
                          {t('picker.currentBadge')}
                        </span>
                      )}
                      {!isCurrent && hasSaved && (
                        <span className="rounded bg-primary/90 px-1 text-[0.5625rem] text-primary-foreground">
                          {t('picker.savedBadge')}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          <div
            ref={gridRef}
            className="grid h-[min(26.25rem,48dvh)] grid-cols-4 content-start gap-2 overflow-y-auto pr-1 sm:grid-cols-6 thin-scrollbar"
          >
            {entries.length ? (
              entries.map((entry) => {
                if (entry.kind === 'traveler') {
                  const disabled = used.includes('traveler')
                  const isCurrent = Boolean(currentId && isTravelerId(currentId))
                  const hasSaved = entry.variants.some((v) => Boolean(roster[v.id]))
                  const elemFilter = elementNames[filter] ? localizeElement(filter, locale) : ''
                  const label = elemFilter
                    ? t('picker.travelerElementLabel', { elem: elemFilter })
                    : t('picker.travelerLabel')
                  return (
                    <button
                      key="traveler-group"
                      type="button"
                      disabled={disabled || (composing && complete)}
                      aria-expanded={travelerOpen}
                      aria-label={label}
                      onClick={() => setTravelerOpen((v) => !v)}
                      className={cn(entry.primary.element, 'lab-tile', (isCurrent || travelerOpen) && 'is-current')}
                    >
                      {isCurrent ? (
                        <span className="absolute top-1 right-1 rounded bg-foreground px-1 text-[0.5625rem] font-medium text-background">
                          {t('picker.currentBadge')}
                        </span>
                      ) : disabled ? (
                        <span className="absolute top-1 right-1 rounded bg-muted-foreground/85 px-1 text-[0.5625rem] font-medium text-background">
                          {t('picker.inTeamBadge')}
                        </span>
                      ) : hasSaved ? (
                        <span
                          title={t('picker.savedTitle')}
                          className="absolute top-1 right-1 rounded bg-primary/90 px-1 text-[0.5625rem] font-medium text-primary-foreground"
                        >
                          {t('picker.savedBadge')}
                        </span>
                      ) : null}
                      <Avatar char={entry.primary} lazy />
                      <span className="line-clamp-2 max-w-full">{label}</span>
                    </button>
                  )
                }
                const c = entry.char
                const disabled = used.includes(pickerGroup(c.id))
                const isCurrent = currentId === c.id
                const hasSaved = Boolean(roster[c.id])
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={disabled || (composing && complete)}
                    aria-label={c.name}
                    onClick={() => chooseChar(c)}
                    className={cn(c.element, 'lab-tile', isCurrent && 'is-current')}
                  >
                    {isCurrent ? (
                      <span className="absolute top-1 right-1 rounded bg-foreground px-1 text-[0.5625rem] font-medium text-background">
                        {t('picker.currentBadge')}
                      </span>
                    ) : disabled ? (
                      <span className="absolute top-1 right-1 rounded bg-muted-foreground/85 px-1 text-[0.5625rem] font-medium text-background">
                        {t('picker.inTeamBadge')}
                      </span>
                    ) : hasSaved ? (
                      <span
                        title={t('picker.savedTitle')}
                        className="absolute top-1 right-1 rounded bg-primary/90 px-1 text-[0.5625rem] font-medium text-primary-foreground"
                      >
                        {t('picker.savedBadge')}
                      </span>
                    ) : null}
                    <Avatar char={c} lazy />
                    <span className="line-clamp-2 max-w-full">{c.name}</span>
                  </button>
                )
              })
            ) : (
              <div className="col-span-full">
                <Empty icon={UserRoundSearch}>{t('picker.empty')}</Empty>
              </div>
            )}
          </div>
        </DialogBody>
        {composing && (
          <DialogFooter>
            <span className="mr-auto text-xs text-muted-foreground max-sm:w-full">{t('compose.hint')}</span>
            <Button variant="outline" disabled={!complete} onClick={() => onPickTeam(picks, preferRoster, false)}>
              {t('bs.applyOnly')}
            </Button>
            <Button disabled={!complete} onClick={() => onPickTeam(picks, preferRoster, true)}>
              <Play className="size-3.5 fill-current" />
              {t(comparing ? 'compare.applyRun' : 'bs.applyAndRun')}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}

function parseBattleInt(raw: string | number): number | null {
  const s = String(raw ?? '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isInteger(n) ? n : null
}

function parseBattleFinite(raw: string | number): number | null {
  const s = String(raw ?? '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export function validateBattleSettings(form) {
  const locale = getLocale()
  const errors: Record<string, string> = {}
  const resErrors: Record<string, string> = {}
  const keys = Object.keys(elementNames)

  const duration = parseBattleInt(form.duration)
  if (duration === null || duration < 20 || duration > 120) {
    errors.duration = translate(locale, 'bs.err.duration')
  }
  const delay = parseBattleInt(form.delay)
  if (delay === null || delay < 1 || delay > 60) {
    errors.delay = translate(locale, 'bs.err.delay')
  }
  const particleDelay = parseBattleInt(form.particleDelay)
  if (particleDelay === null || particleDelay < 1 || particleDelay > 180) {
    errors.particleDelay = translate(locale, 'bs.err.particleDelay')
  }
  const particles = parseBattleInt(form.particles)
  if (particles === null || particles < 0 || particles > 5000000) {
    errors.particles = translate(locale, 'bs.err.particles')
  }
  const enemyLvl = parseBattleInt(form.enemyLvl)
  if (enemyLvl === null || enemyLvl < 1 || enemyLvl > 200) {
    errors.enemyLvl = translate(locale, 'bs.err.enemyLvl')
  }
  if (String(form.count) !== '1') {
    const spacing = parseBattleFinite(form.spacing)
    if (spacing === null || spacing < 1.5 || spacing > 12) {
      errors.spacing = translate(locale, 'bs.err.spacing')
    }
  }
  for (const k of keys) {
    const r = parseBattleFinite(form.res?.[k])
    if (r === null || r < -100 || r > 300) {
      resErrors[k] = translate(locale, 'bs.err.res', { elem: localizeElement(k, locale) })
    }
  }
  const firstError = Object.values(errors)[0] ?? Object.values(resErrors)[0] ?? ''
  return { errors, resErrors, firstError }
}

/** The dialog's fields for the battle settings a team has now. */
export function battleSettingsForm(state, enemies) {
  const keys = Object.keys(elementNames)
  const e = state.enemy
  const starts = startFlags(state)
  const matchedEnemy = enemies.find((m) => m.id === e.preset && keys.every((k) => m.res[k] === e.res[k]))
  return {
    driver: state.driver ?? '',
    iterations: String(state.iterations ?? 48),
    depth: state.deep ? 'deep' : 'quick',
    duration: String(state.duration ?? 60),
    delay: String(state.delay ?? 12),
    particleDelay: String(state.particleDelay ?? 100),
    energyMode: starts.every(Boolean) ? 'empty' : starts.some(Boolean) ? 'mixed' : 'full',
    starts: starts.map((f) => (f ? 'empty' : 'full')),
    particles: String(e.particles ?? 0),
    enemyPreset: matchedEnemy?.id ?? (keys.every((k) => e.res[k] === 10) ? 'default' : 'custom'),
    count: String(e.count ?? 1),
    enemyLvl: String(e.level ?? 100),
    freeze: e.immune ? 'n' : 'y',
    spacing: String(e.spacing ?? 1.5),
    res: Object.fromEntries(keys.map((k) => [k, String(e.res[k] ?? 10)])),
  }
}

export function BattleSettingsFields({ form, updateForm, validation, teamMembers, db }) {
  const [locale] = useLocale()
  const t = useT()
  const keys = Object.keys(elementNames)
  const driver = teamMembers.find((member) => member.id === form.driver)
  const advancedSummary = [
    driver ? t('cmd.driverMode', { name: driver.name }) : t('bs.driverAuto'),
    t(form.depth === 'deep' ? 'cmd.deepMode' : 'cmd.autoMode'),
    t('dlg.settings.perRotation', { count: form.iterations }),
    t('dlg.settings.delays', { delay: form.delay || '—', particleDelay: form.particleDelay || '—' }),
    Number(form.particles) > 0 && t('dlg.settings.drops', { damage: form.particles }),
  ]
    .filter(Boolean)
    .join(' · ')
  const enemyName =
    db.enemies.find((enemy) => enemy.id === form.enemyPreset)?.name ??
    t(form.enemyPreset === 'default' ? 'bs.enemyDefault' : 'bs.enemyCustom')
  const enemySummary =
    [
      enemyName,
      t('dlg.settings.enemyLevel') + ' ' + (form.enemyLvl || '—'),
      t(form.freeze === 'y' ? 'bs.freezeYes' : 'bs.freezeNo'),
    ].join(' · ') + (form.count !== '1' ? t('cmd.spacing', { spacing: form.spacing || '—' }) : '')

  function handleEnemyPreset(val) {
    if (val === 'custom') {
      updateForm((f) => ({ ...f, enemyPreset: 'custom' }))
      return
    }
    const m = db.enemies.find((x) => x.id === val)
    updateForm((f) => ({
      ...f,
      enemyPreset: val,
      res: Object.fromEntries(keys.map((k) => [k, String(m?.res[k] ?? 10)])),
    }))
  }

  return (
    <DialogBody className="space-y-4 px-4 py-4 sm:px-6">
      <div className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label>{t('bs.enemyCountLabel')}</Label>
          <Select value={form.count} onValueChange={(v) => updateForm((f) => ({ ...f, count: v }))}>
            <SelectTrigger aria-label={t('bs.enemyCountLabel')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">{t('cmd.target1')}</SelectItem>
              <SelectItem value="2">{t('cmd.target2')}</SelectItem>
              <SelectItem value="3">{t('cmd.target3')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="bs-duration">{t('bs.durationLabel')}</Label>
          <Input
            id="bs-duration"
            type="number"
            min={20}
            max={120}
            aria-invalid={Boolean(validation.errors.duration) || undefined}
            value={form.duration}
            onChange={(e) => {
              updateForm((f) => ({ ...f, duration: e.target.value }))
            }}
          />
          {validation.errors.duration && (
            <p className="text-[0.6875rem] leading-tight text-destructive">{validation.errors.duration}</p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>{t('bs.energyModeLabel')}</Label>
          <Select value={form.energyMode} onValueChange={(v) => updateForm((f) => ({ ...f, energyMode: v }))}>
            <SelectTrigger aria-label={t('bs.energyModeLabel')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="full">{t('bs.energyFull')}</SelectItem>
              <SelectItem value="empty">{t('bs.energyEmpty')}</SelectItem>
              <SelectItem value="mixed">{t('bs.energyMixed')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {form.energyMode === 'mixed' && (
        <div className="grid grid-cols-1 gap-3 rounded-xl bg-muted/70 p-3 sm:grid-cols-2">
          {teamMembers.map((c, i) => (
            <div key={c.id} className="space-y-1.5">
              <Label>
                {c.name}
                {c.id === 'mavuika' ? t('bs.mavuikaResource') : c.id === 'skirk' ? t('bs.skirkResource') : ''}
              </Label>
              <Select
                value={form.starts[i]}
                onValueChange={(v) =>
                  updateForm((f) => {
                    const next = [...f.starts]
                    next[i] = v
                    return { ...f, starts: next }
                  })
                }
              >
                <SelectTrigger aria-label={t('bs.charStartAria', { name: c.name })}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="full">{t('bs.resourceFull')}</SelectItem>
                  <SelectItem value="empty">{t('bs.energyEmpty')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      )}

      <details className="border-t border-border pt-2">
        <summary className="cursor-pointer py-1.5 text-sm font-semibold hover:text-primary">
          {t('dlg.settings.advanced')}
          <span className="mt-1 block text-xs font-normal leading-relaxed text-muted-foreground">
            {advancedSummary}
          </span>
        </summary>
        <div className="space-y-3 pt-3">
          <h3 className="lab-title">
            {t('bs.rotationSection')}
            <Hint label={t('common.details')}>
              {t('bs.depthDesc')}
              {teamMembers.some((c) => c.id === 'danica') && !form.driver && ' ' + t('bs.depthDanicaHint')}
            </Hint>
          </h3>
          <div className="grid grid-cols-1 items-end gap-3.5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label>{t('bs.driverLabel')}</Label>
              <Select value={form.driver} onValueChange={(v) => updateForm((f) => ({ ...f, driver: v }))}>
                <SelectTrigger aria-label={t('bs.driverLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">{t('bs.driverAuto')}</SelectItem>
                  {teamMembers.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>{t('bs.iterationsLabel')}</Label>
              <Select value={form.iterations} onValueChange={(v) => updateForm((f) => ({ ...f, iterations: v }))}>
                <SelectTrigger aria-label={t('bs.iterationsLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="16">{t('bs.iter16')}</SelectItem>
                  <SelectItem value="48">{t('bs.iter48')}</SelectItem>
                  <SelectItem value="128">{t('bs.iter128')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label>{t('bs.depthLabel')}</Label>
              <Select value={form.depth} onValueChange={(v) => updateForm((f) => ({ ...f, depth: v }))}>
                <SelectTrigger aria-label={t('bs.depthLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="quick">{t('bs.depthQuick')}</SelectItem>
                  <SelectItem value="deep">{t('bs.depthDeep')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <h3 className="lab-title">
            {t('bs.fightSection')}
            <Hint label={t('common.details')}>
              {t('bs.particleNote1')} {t('bs.particleNote2')}
            </Hint>
          </h3>
          <div className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bs-delay">{t('bs.delayLabel')}</Label>
              <Input
                id="bs-delay"
                type="number"
                min={1}
                max={60}
                aria-invalid={Boolean(validation.errors.delay) || undefined}
                value={form.delay}
                onChange={(e) => {
                  updateForm((f) => ({ ...f, delay: e.target.value }))
                }}
              />
              {validation.errors.delay && (
                <p className="text-[0.6875rem] leading-tight text-destructive">{validation.errors.delay}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bs-pdelay">{t('bs.particleDelayLabel')}</Label>
              <Input
                id="bs-pdelay"
                type="number"
                min={1}
                max={180}
                aria-invalid={Boolean(validation.errors.particleDelay) || undefined}
                value={form.particleDelay}
                onChange={(e) => {
                  updateForm((f) => ({ ...f, particleDelay: e.target.value }))
                }}
              />
              {validation.errors.particleDelay && (
                <p className="text-[0.6875rem] leading-tight text-destructive">{validation.errors.particleDelay}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="bs-particles">{t('bs.particlesLabel')}</Label>
              <Input
                id="bs-particles"
                type="number"
                min={0}
                max={5000000}
                aria-invalid={Boolean(validation.errors.particles) || undefined}
                value={form.particles}
                onChange={(e) => {
                  updateForm((f) => ({ ...f, particles: e.target.value }))
                }}
              />
              {validation.errors.particles ? (
                <p className="text-[0.6875rem] leading-tight text-destructive">{validation.errors.particles}</p>
              ) : (
                <p className="text-[0.6875rem] leading-tight text-muted-foreground">{t('bs.particlesHint')}</p>
              )}
            </div>
          </div>
        </div>
      </details>

      <details className="border-t border-border pt-2">
        <summary className="cursor-pointer py-1.5 text-sm font-semibold hover:text-primary">
          {t('bs.enemySection')}
          <span className="mt-1 block text-xs font-normal leading-relaxed text-muted-foreground">{enemySummary}</span>
        </summary>
        <div className="grid grid-cols-1 gap-3.5 pt-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <div className="flex items-center gap-1.5">
              <Label>{t('bs.enemyPresetLabel')}</Label>
              <Hint label={t('common.details')}>{t('bs.enemyNote')}</Hint>
            </div>
            <Select value={form.enemyPreset} onValueChange={handleEnemyPreset}>
              <SelectTrigger aria-label={t('bs.enemyPresetLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="custom">{t('bs.enemyCustom')}</SelectItem>
                <SelectItem value="default">{t('bs.enemyDefault')}</SelectItem>
                {db.enemies.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bs-elvl">{t('dlg.settings.enemyLevel')}</Label>
            <Input
              id="bs-elvl"
              type="number"
              min={1}
              max={200}
              aria-invalid={Boolean(validation.errors.enemyLvl) || undefined}
              value={form.enemyLvl}
              onChange={(e) => {
                updateForm((f) => ({ ...f, enemyLvl: e.target.value }))
              }}
            />
            {validation.errors.enemyLvl && (
              <p className="text-[0.6875rem] leading-tight text-destructive">{validation.errors.enemyLvl}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>{t('bs.freezeLabel')}</Label>
            <Select value={form.freeze} onValueChange={(v) => updateForm((f) => ({ ...f, freeze: v }))}>
              <SelectTrigger aria-label={t('bs.freezeLabel')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="y">{t('bs.freezeYes')}</SelectItem>
                <SelectItem value="n">{t('bs.freezeNo')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {form.count !== '1' && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 items-end">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="bs-spacing">{t('bs.spacingLabel')}</Label>
              <Input
                id="bs-spacing"
                type="number"
                min={1.5}
                max={12}
                step="any"
                aria-invalid={Boolean(validation.errors.spacing) || undefined}
                value={form.spacing}
                onChange={(e) => {
                  updateForm((f) => ({ ...f, spacing: e.target.value }))
                }}
              />
              {validation.errors.spacing && (
                <p className="text-[0.6875rem] leading-tight text-destructive">{validation.errors.spacing}</p>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{t('bs.spacingNote')}</p>
          </div>
        )}

        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {keys.map((k) => (
            <div key={k} className={cn(k, 'hud-resist space-y-1')}>
              <Label htmlFor={`bs-res-${k}`} className="flex items-center gap-1.5">
                <ElementIcon element={k} />
                {t('bs.resLabel', { elem: localizeElement(k, locale) })}
              </Label>
              <Input
                id={`bs-res-${k}`}
                type="number"
                min={-100}
                max={300}
                step="any"
                aria-invalid={Boolean(validation.resErrors[k]) || undefined}
                value={form.res[k]}
                onChange={(e) => {
                  updateForm((f) => ({
                    ...f,
                    enemyPreset: 'custom',
                    res: { ...f.res, [k]: e.target.value },
                  }))
                }}
              />
              {validation.resErrors[k] && (
                <p className="text-[0.6875rem] leading-tight text-destructive">{validation.resErrors[k]}</p>
              )}
            </div>
          ))}
        </div>
      </details>
    </DialogBody>
  )
}

export function BattleSettingsDialog({ comparing = false, open, onOpenChange, state, db, onApply }) {
  const t = useT()
  const keys = Object.keys(elementNames)
  const [form, setForm] = useState(null)
  const [discardConfirm, setDiscardConfirm] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!open || !state) return
    setForm(battleSettingsForm(state, db.enemies))
    setDiscardConfirm(false)
  }, [open, state, db.enemies])

  if (!form) return null

  const validation = validateBattleSettings(form)
  const hasUnsaved = JSON.stringify(form) !== JSON.stringify(battleSettingsForm(state, db.enemies))
  const teamMembers = state.team.map((b) => db.characters.find((c) => c.id === b.id))

  function updateForm(updater) {
    setDiscardConfirm(false)
    setForm(updater)
  }

  /** Asks once before dropping changes, as the character dialog does. */
  function requestClose() {
    if (hasUnsaved && !discardConfirm) setDiscardConfirm(true)
    else onOpenChange(false)
  }

  function commitSettings(andRun) {
    if (validation.firstError) {
      const invalid = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
      const section = invalid?.closest('details')
      if (section) section.open = true
      invalid?.focus()
      return
    }
    // Older teams can hold a settlement period that this dialog resets.
    if (!hasUnsaved && (state.polestarMs ?? 4000) === 4000) {
      if (andRun) onApply({}, true)
      onOpenChange(false)
      return
    }
    const flags = form.starts.map((v) => (form.energyMode === 'mixed' ? v : form.energyMode) === 'empty')
    const countNum = Number(form.count)
    onApply(
      {
        driver: form.driver,
        deep: form.depth === 'deep',
        delay: Number(form.delay),
        particleDelay: Number(form.particleDelay),
        polestarMs: 4000,
        duration: Number(form.duration),
        iterations: Number(form.iterations),
        ...startSettings(state, flags),
        enemy: {
          level: Number(form.enemyLvl),
          count: countNum,
          spacing: countNum === 1 ? 1.5 : Number(form.spacing),
          immune: form.freeze === 'n',
          particles: Number(form.particles),
          preset: form.enemyPreset,
          res: Object.fromEntries(keys.map((k) => [k, Number(form.res[k])])),
        },
      },
      andRun,
    )
    onOpenChange(false)
  }

  function handleSubmit(e) {
    e.preventDefault()
    commitSettings(true)
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => (nextOpen ? onOpenChange(true) : requestClose())}>
      <DialogContent
        onPointerDownOutside={(e) => {
          if (!hasUnsaved) return
          e.preventDefault()
          setDiscardConfirm(true)
        }}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus()
        }}
        className="w-[min(94vw,40rem)]"
      >
        <DialogHeader>
          <DialogTitle>
            {comparing && t('compare.currentLabel') + ' · '}
            {t('dlg.settings.title')}
          </DialogTitle>
        </DialogHeader>
        <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <BattleSettingsFields
            form={form}
            updateForm={updateForm}
            validation={validation}
            teamMembers={teamMembers}
            db={db}
          />
          {discardConfirm && (
            <DiscardPrompt onKeep={() => setDiscardConfirm(false)} onDiscard={() => onOpenChange(false)}>
              {t('bs.discardPrompt')}
            </DiscardPrompt>
          )}
          <DialogFooter className="max-sm:gap-2 max-sm:px-3 max-sm:[&_button]:px-2">
            {validation.firstError && (
              <p role="alert" className="w-full text-xs font-medium text-destructive">
                {validation.firstError}
              </p>
            )}
            <Button variant="outline" onClick={requestClose}>
              {t('common.cancel')}
            </Button>
            <Button variant="secondary" onClick={() => commitSettings(false)}>
              {t('bs.applyOnly')}
            </Button>
            <Button type="submit">
              <Play className="size-3.5 fill-current" />
              {t(comparing ? 'compare.applyRun' : 'bs.applyAndRun')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
