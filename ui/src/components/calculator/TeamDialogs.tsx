import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, Pencil, Pin, Play, Trash2, Upload } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { getLocale, localizeElement, translate, useLocale, useT } from '@/lib/i18n'
import '@/lib/locales/dialogs'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar } from '@/components/common/GenshinMedia'
import { elementNames } from '@shared/labels.ts'
import { fmt } from '@shared/format.ts'
import { recentCharacters } from '@shared/team/roster.ts'
import { enablesStellarConduct, enablesStellarSwirl, switches } from '@shared/team/mechanics.ts'
import { startFlags, startSettings } from '@shared/team/settings.ts'
import { build } from '@shared/team/builds.ts'
import { DiscardPrompt } from './DiscardPrompt'
import { gridStep, matchRank } from './picker-search'

export function SaveTeamDialog({ open, onOpenChange, defaultName, result, existingNames = [], onSave }) {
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
              {result ? t('save.dpsHint', { dps: fmt(result.best.dps) }) : ''}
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
  const dialogRef = useRef<HTMLDivElement>(null)

  /** Back to the list, with the focus where the rename started. */
  function stopRename() {
    const idx = editingIdx
    setEditingIdx(null)
    requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLElement>(`[data-rename="${idx}"]`)?.focus())
  }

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
      <DialogContent
        ref={dialogRef}
        onEscapeKeyDown={(e) => {
          if (editingIdx === null) return
          e.preventDefault()
          if (!e.isComposing) stopRename()
        }}
        className="w-[min(94vw,40rem)]"
      >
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
            <div className="divide-y divide-border">
              {indexed.map(({ item, idx }) => (
                <div key={idx} className="flex flex-wrap items-center gap-2 py-3">
                  <div className="min-w-0 flex-1">
                    {editingIdx === idx ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          const nextName = editName.trim()
                          if (nextName) onRename?.(idx, nextName)
                          stopRename()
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
                        data-rename={idx}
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
            <p className="py-6 text-center text-sm text-muted-foreground">
              {list.length ? t('archive.noMatch') : t('archive.empty')}
            </p>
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
            <h3 className="text-[0.9375rem] font-semibold text-foreground mb-1">{t('help.s1.title')}</h3>
            <p>{t('help.s1.body')}</p>
          </section>
          <section>
            <h3 className="text-[0.9375rem] font-semibold text-foreground mb-1">{t('help.s2.title')}</h3>
            <p>{t('help.s2.body')}</p>
          </section>
          <section>
            <h3 className="text-[0.9375rem] font-semibold text-foreground mb-1">{t('help.s3.title')}</h3>
            <p>{t('help.s3.body')}</p>
          </section>
          <section>
            <h3 className="text-[0.9375rem] font-semibold text-foreground mb-1">{t('help.s4.title')}</h3>
            <p>{t('help.s4.body')}</p>
          </section>
          <section>
            <h3 className="text-[0.9375rem] font-semibold text-foreground mb-1">{t('help.s5.title')}</h3>
            <p>{t('help.s5.body')}</p>
          </section>
          <section>
            <h3 className="text-[0.9375rem] font-semibold text-foreground mb-1">{t('help.s6.title')}</h3>
            <p>{t('help.s6.body')}</p>
          </section>
          <section>
            <h3 className="text-[0.9375rem] font-semibold text-foreground mb-1">{t('help.s7.title')}</h3>
            <p>{t('help.s7.body')}</p>
          </section>
          <section>
            <h3 className="text-[0.9375rem] font-semibold text-foreground mb-1">{t('help.s8.title')}</h3>
            <p>{t('help.s8.body')}</p>
          </section>
          <section>
            <h3 className="text-[0.9375rem] font-semibold text-foreground mb-1">{t('help.s9.title')}</h3>
            <p>{t('help.s9.body')}</p>
          </section>
          <section>
            <h3 className="text-[0.9375rem] font-semibold text-foreground mb-1">{t('help.s10.title')}</h3>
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
            <h3 className="text-[0.9375rem] font-semibold text-foreground mb-1">{t('help.s11.title')}</h3>
            <p>{t('help.s11.body')}</p>
          </section>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

const weaponTypeKeys = ['sword', 'claymore', 'polearm', 'bow', 'catalyst'] as const
const moonsignIds = new Set(['flins', 'ineffa', 'aino', 'lauma', 'columbina', 'jahoda', 'illuga', 'zibai', 'linnea'])

export function CharacterPickerDialog({ open, onOpenChange, team, slotIndex, db, roster = {}, onPick }) {
  const [locale] = useLocale()
  const t = useT()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [weaponFilter, setWeaponFilter] = useState('')
  const [rarityFilter, setRarityFilter] = useState('')
  const [mechFilter, setMechFilter] = useState('')
  const [preferRoster, setPreferRoster] = useState(true)
  const inputRef = useRef(null)
  const gridRef = useRef(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setFilter('')
      setWeaponFilter('')
      setRarityFilter('')
      setMechFilter('')
      setTimeout(() => inputRef.current?.focus(), 40)
    }
  }, [open, slotIndex])

  const groupOf = (id) => (/^(aether|lumine)/.test(id) ? 'traveler' : id)
  const currentId = team[slotIndex]?.id
  const used = useMemo(() => team.map((b, j) => (j === slotIndex ? '' : groupOf(b.id))), [team, slotIndex])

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
      return matchRank(c, q) >= 0
    })
    if (filter === 'recent') {
      items.sort((a, b) => recentCharacters.indexOf(a.id) - recentCharacters.indexOf(b.id))
    }
    // Enter picks the first one, so names that start with the query go first.
    return q ? items.sort((a, b) => matchRank(a, q) - matchRank(b, q)) : items
  }, [db.characters, filter, weaponFilter, rarityFilter, mechFilter, query, roster])

  useEffect(() => {
    if (gridRef.current) gridRef.current.scrollTop = 0
  }, [filter, weaponFilter, rarityFilter, mechFilter, query])

  const available = list.filter((c) => !used.includes(groupOf(c.id)))
  /** What Enter picks from the search box. Without a query that would be a random character. */
  const enterPick = query.trim() || available.length === 1 ? available[0] : undefined

  function handleGridKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
    const from = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (from < 0) return
    const columns = buttons.filter((b) => b.offsetTop === buttons[0].offsetTop).length
    const to = gridStep(
      e.key,
      from,
      columns,
      buttons.map((b) => !b.disabled),
    )
    if (to === null) return
    e.preventDefault()
    if (to < 0) inputRef.current?.focus()
    else buttons[to].focus()
  }

  function chooseChar(c) {
    if (used.includes(groupOf(c.id))) return
    onOpenChange(false)
    if (c.id === currentId) return
    const saved = preferRoster && roster[c.id]?.build ? structuredClone(roster[c.id].build) : build(c, db)
    onPick(saved)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,45rem)]">
        <DialogHeader>
          <DialogTitle>{t('dlg.picker.title', { slot: slotIndex + 1 })}</DialogTitle>
        </DialogHeader>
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
                  if (enterPick) chooseChar(enterPick)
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
                {t('picker.preferRoster')}
              </label>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {filterTabs.map(([k, n]) => {
              const active = filter === k
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(k)}
                  className={cn(
                    k,
                    'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-all duration-150',
                    active
                      ? 'bg-[var(--tone,var(--primary))] text-white shadow-xs'
                      : 'bg-muted text-[var(--tone,var(--foreground))] hover:bg-accent',
                  )}
                >
                  {n}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-28">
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
            <div className="w-24">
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
            <div className="w-28">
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
            <span className="ml-auto text-xs text-muted-foreground">{t('picker.count', { count: list.length })}</span>
          </div>
          <div
            ref={gridRef}
            onKeyDown={handleGridKey}
            className="grid h-[min(26.25rem,48dvh)] grid-cols-4 content-start gap-2 overflow-y-auto pr-1 sm:grid-cols-6 thin-scrollbar"
          >
            {list.length ? (
              list.map((c) => {
                const disabled = used.includes(groupOf(c.id))
                const isCurrent = currentId === c.id
                const hasSaved = Boolean(roster[c.id])
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={disabled}
                    aria-label={c.name}
                    onClick={() => chooseChar(c)}
                    className={cn(
                      'relative flex flex-col items-center gap-1 rounded-xl border border-transparent py-2 px-1 text-xs transition-all duration-150',
                      disabled
                        ? 'cursor-not-allowed opacity-40'
                        : 'cursor-pointer hover:border-primary/30 hover:bg-accent/50 active:scale-[0.97]',
                      isCurrent && 'border-primary/40 bg-accent font-medium text-primary',
                      query.trim() && c === enterPick && 'border-primary/60',
                    )}
                  >
                    {hasSaved && (
                      <span
                        title={t('picker.savedTitle')}
                        className="absolute top-1 right-1 rounded bg-primary/90 px-1 text-[0.5625rem] font-medium text-primary-foreground"
                      >
                        {t('picker.savedBadge')}
                      </span>
                    )}
                    <Avatar char={c} lazy className="size-14 text-base" />
                    <span className="max-w-full truncate px-0.5">{c.name}</span>
                  </button>
                )
              })
            ) : (
              <p className="col-span-full py-12 text-center text-sm text-muted-foreground">{t('picker.empty')}</p>
            )}
          </div>
        </DialogBody>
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

export function BattleSettingsDialog({ open, onOpenChange, state, db, onApply }) {
  const [locale] = useLocale()
  const t = useT()
  const keys = Object.keys(elementNames)
  const [form, setForm] = useState(null)
  const [submitError, setSubmitError] = useState('')
  const [discardConfirm, setDiscardConfirm] = useState(false)
  const formRef = useRef(null)

  useEffect(() => {
    if (!open || !state) return
    setForm(battleSettingsForm(state, db.enemies))
    setDiscardConfirm(false)
    setSubmitError('')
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

  function commitSettings(andRun) {
    if (validation.firstError) {
      setSubmitError(validation.firstError)
      return
    }
    setSubmitError('')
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
        className="w-[min(94vw,40rem)]"
      >
        <DialogHeader>
          <DialogTitle>{t('dlg.settings.title')}</DialogTitle>
        </DialogHeader>
        <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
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

              <div className="flex flex-col gap-1.5">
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

              <p className="text-xs leading-relaxed text-muted-foreground sm:col-span-2">
                {t('bs.depthDesc')}
                {teamMembers.some((c) => c.id === 'danica') && !form.driver && t('bs.depthDanicaHint')}
              </p>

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
                    setSubmitError('')
                    updateForm((f) => ({ ...f, duration: e.target.value }))
                  }}
                />
                {validation.errors.duration && (
                  <p className="text-[0.6875rem] leading-tight text-destructive">{validation.errors.duration}</p>
                )}
              </div>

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
                    setSubmitError('')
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
                    setSubmitError('')
                    updateForm((f) => ({ ...f, particleDelay: e.target.value }))
                  }}
                />
                {validation.errors.particleDelay && (
                  <p className="text-[0.6875rem] leading-tight text-destructive">{validation.errors.particleDelay}</p>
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

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bs-particles">{t('bs.particlesLabel')}</Label>
                <Input
                  id="bs-particles"
                  type="number"
                  min={0}
                  max={5000000}
                  aria-invalid={Boolean(validation.errors.particles) || undefined}
                  value={form.particles}
                  onChange={(e) => {
                    setSubmitError('')
                    updateForm((f) => ({ ...f, particles: e.target.value }))
                  }}
                />
                {validation.errors.particles && (
                  <p className="text-[0.6875rem] leading-tight text-destructive">{validation.errors.particles}</p>
                )}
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

            <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
              <p>{t('bs.particleNote1')}</p>
              <p>{t('bs.particleNote2')}</p>
            </div>

            <div className="border-t border-border pt-3">
              <h3 className="mb-3 text-[0.9375rem] font-semibold text-foreground">{t('bs.enemySection')}</h3>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label>{t('bs.enemyPresetLabel')}</Label>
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
                  <Label htmlFor="bs-elvl">{t('dlg.settings.enemyLevel')}</Label>
                  <Input
                    id="bs-elvl"
                    type="number"
                    min={1}
                    max={200}
                    aria-invalid={Boolean(validation.errors.enemyLvl) || undefined}
                    value={form.enemyLvl}
                    onChange={(e) => {
                      setSubmitError('')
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
                        setSubmitError('')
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
                  <div key={k} className="space-y-1">
                    <Label htmlFor={`bs-res-${k}`}>{t('bs.resLabel', { elem: localizeElement(k, locale) })}</Label>
                    <Input
                      id={`bs-res-${k}`}
                      type="number"
                      min={-100}
                      max={300}
                      step="any"
                      aria-invalid={Boolean(validation.resErrors[k]) || undefined}
                      value={form.res[k]}
                      onChange={(e) => {
                        setSubmitError('')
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

              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{t('bs.enemyNote')}</p>
              {(submitError || validation.firstError) && (
                <p role="alert" className="mt-3 text-xs font-medium text-destructive">
                  {submitError || validation.firstError}
                </p>
              )}
            </div>
          </DialogBody>
          {discardConfirm && (
            <DiscardPrompt onKeep={() => setDiscardConfirm(false)} onDiscard={() => onOpenChange(false)}>
              {t('bs.discardPrompt')}
            </DiscardPrompt>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={requestClose}>
              {t('common.cancel')}
            </Button>
            <Button variant="secondary" onClick={() => commitSettings(false)}>
              {t('bs.applyOnly')}
            </Button>
            <Button type="submit">
              <Play className="size-3.5 fill-current" />
              {t('bs.applyAndRun')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
