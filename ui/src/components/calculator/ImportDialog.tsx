import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, Download, Globe, Loader2, Trash2, Upload, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Alert } from '@/components/ui/alert'
import { Empty } from '@/components/common/Themed'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useLocale, useT } from '@/lib/i18n'
import { pickerGroup } from '@/lib/party-picker'
import { matchesRosterQuery, rosterTarget } from '@/lib/roster-filter'
import '@/lib/locales/dialogs'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar } from '@/components/common/GenshinMedia'
import { parseImport } from '@shared/team/importer.ts'
import { buildMetrics } from '@shared/team/quick-build.ts'

const MAX_IMPORT_BYTES = 5 * 1024 * 1024

type ImportMode = 'roster' | 'sync' | 'team'
type ImportSource = 'local' | 'uid'

export function ImportSourcePicker({
  source,
  onChange,
}: {
  source: ImportSource
  onChange: (source: ImportSource) => void
}) {
  const t = useT()
  return (
    <RadioGroup
      aria-label={t('import.sourceLabel')}
      value={source}
      onValueChange={onChange}
      className="grid-cols-1 sm:grid-cols-2"
    >
      {(['local', 'uid'] as const).map((value) => (
        <label
          key={value}
          className={cn(
            'flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium',
            value === source ? 'border-primary bg-accent text-accent-foreground' : 'border-border hover:bg-muted',
          )}
        >
          <RadioGroupItem value={value} className="shrink-0" />
          {value === 'local' ? t('import.localSource') : t('import.uidSource')}
        </label>
      ))}
    </RadioGroup>
  )
}

export function ImportActions({
  selectedIds,
  teamMatchedCount,
  onAction,
}: {
  selectedIds: string[]
  teamMatchedCount: number
  onAction: (mode: ImportMode) => void
}) {
  const t = useT()
  const statusId = React.useId()
  const count = selectedIds.length
  const groups = selectedIds.map(pickerGroup)
  const duplicate = new Set(groups).size < count
  const canLoad = count === 4 && !duplicate
  const selectionHint = () => {
    if (groups.filter((group) => group === 'traveler').length > 1) return t('import.teamTraveler')
    if (duplicate) return t('import.teamDuplicate')
    if (count < 4) return t('import.teamNeedMore', { count: 4 - count })
    if (count > 4) return t('import.teamNeedFewer', { count: count - 4 })
    return t('import.teamReady')
  }

  return (
    <DialogFooter className="block max-h-[42dvh] space-y-2 overflow-y-auto px-3 py-3 sm:px-5">
      <div className="space-y-1">
        <p role="status" id={statusId} className="text-sm font-semibold">
          {t('import.selectedCount', { count })} · {selectionHint()}
        </p>
        <p className="text-xs text-muted-foreground">{t('import.saveNotice')}</p>
      </div>
      <div className="flex flex-wrap gap-2 max-sm:[&_button]:min-h-10 max-sm:[&_button]:flex-auto max-sm:[&_button]:px-2">
        <Button size="sm" variant="outline" disabled={!count} onClick={() => onAction('roster')}>
          <Check className="size-3.5" />
          {t('import.saveRosterCount', { count })}
        </Button>
        {teamMatchedCount > 0 && (
          <Button size="sm" variant="secondary" onClick={() => onAction('sync')}>
            {t('import.syncTeam', { count: teamMatchedCount })}
          </Button>
        )}
        <Button
          size="sm"
          disabled={!canLoad}
          aria-describedby={statusId}
          onClick={() => onAction('team')}
          className="sm:ml-auto"
        >
          {t('import.loadAsTeam')}
        </Button>
      </div>
    </DialogFooter>
  )
}

export function ImportDialog({
  open,
  onOpenChange,
  initialTab = 'import',
  db,
  team,
  roster,
  onSaveRoster,
  onDeleteRosterChar,
  onClearRoster,
  onApplyToTeam,
  onAssignSlot,
}) {
  const [locale] = useLocale()
  const t = useT()
  const [activeTab, setTab] = useState<string | null>(null)
  const tab = activeTab ?? initialTab
  const [source, setSource] = useState<ImportSource>('local')
  const [{ rawText, preview }, setLocalInput] = useState({ rawText: '', preview: '' })
  const [uid, setUid] = useState('')
  const [fetchingUid, setFetchingUid] = useState(false)
  const [parseError, setParseError] = useState('')
  const [parsed, setParsed] = useState(null)
  const [selectedRows, setSelectedRows] = useState<number[]>([])
  const [dragOver, setDragOver] = useState(false)
  const [rosterQuery, setRosterQuery] = useState('')
  const fileRef = useRef(null)
  const pending = useRef<AbortController | null>(null)
  const previewRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!parsed) return
    previewRef.current?.focus({ preventScroll: true })
    previewRef.current?.scrollIntoView({ block: 'start' })
  }, [parsed])

  function handleOpenChange(next: boolean) {
    if (!next) {
      pending.current?.abort()
      setFetchingUid(false)
      setTab(null)
      setParseError('')
      setRosterQuery('')
    }
    onOpenChange(next)
  }

  const findChar = React.useCallback((id) => db.characters.find((c) => c.id === id), [db.characters])
  const findWeapon = (id) => db.weapons.find((w) => w.id === id)
  const findSet = (id) => db.sets.find((s) => s.id === id)

  function resetPreview() {
    pending.current?.abort()
    setFetchingUid(false)
    setParsed(null)
    setParseError('')
  }

  function runParse(content) {
    setParseError('')
    try {
      const res = parseImport(content, db)
      if (!res.characters.length) {
        throw new Error(t('import.err.noChars'))
      }
      setParsed(res)
      setSelectedRows(res.characters.map((_, index) => index))
    } catch (e) {
      setParsed(null)
      setSelectedRows([])
      setParseError(e.message || t('import.err.parseFailed'))
    }
  }

  async function handleFile(file: File) {
    if (!file) return
    resetPreview()
    if (file.size > MAX_IMPORT_BYTES) {
      setParseError(t('import.err.tooLarge'))
      return
    }
    pending.current = new AbortController()
    const { signal } = pending.current
    try {
      const text = await file.text()
      if (signal.aborted) return
      // Switching back from UID must allow parsing the original file, even when the textarea is shortened.
      setLocalInput({ rawText: text, preview: text.length > 60000 ? text.slice(0, 60000) + t('import.truncated') : '' })
      runParse(text)
    } catch {
      if (!signal.aborted) setParseError(t('import.err.readFailed'))
    }
  }

  async function handleFetchEnka() {
    if (fetchingUid) return
    resetPreview()
    const clean = uid.trim()
    if (!/^\d{9,10}$/.test(clean)) {
      setParseError(t('import.err.invalidUid'))
      return
    }
    pending.current = new AbortController()
    const { signal } = pending.current
    setFetchingUid(true)
    try {
      const res = await fetch(`/import/enka?uid=${encodeURIComponent(clean)}`, { signal })
      const data = await res.json()
      if (signal.aborted) return
      if (!res.ok) throw new Error(data.error || t('import.err.fetchFailed'))
      runParse(data)
    } catch (e) {
      if (!signal.aborted) setParseError(e.message || t('import.err.enkaOffline'))
    } finally {
      if (!signal.aborted) setFetchingUid(false)
    }
  }

  const chosenEntries = useMemo(
    () => (parsed?.characters ?? []).filter((_, index) => selectedRows.includes(index)),
    [parsed, selectedRows],
  )

  const teamMatchedCount = useMemo(
    () => team.filter((m) => chosenEntries.some((c) => c.id === m.id)).length,
    [chosenEntries, team],
  )

  function toggleSelect(index: number) {
    setSelectedRows((prev) => (prev.includes(index) ? prev.filter((x) => x !== index) : [...prev, index]))
  }

  function handleImportAction(mode: ImportMode) {
    if (!chosenEntries.length) return
    const sourceLabel = parsed.label
    const saved = onSaveRoster(chosenEntries.map((e) => ({ id: e.id, build: e.build, source: sourceLabel })))
    if (!saved && mode === 'roster') return
    if (mode === 'team') {
      onApplyToTeam(
        chosenEntries.map((e) => e.build),
        parsed.options,
        saved,
      )
      handleOpenChange(false)
    } else if (mode === 'sync' && teamMatchedCount > 0) {
      const map = new Map<string, any>(chosenEntries.map((e) => [e.id, e.build]))
      onApplyToTeam(
        team.map((m) => (map.has(m.id) ? { ...map.get(m.id), ...(m.technique ? { technique: m.technique } : {}) } : m)),
        undefined,
        saved,
      )
      handleOpenChange(false)
    } else {
      setTab('roster')
    }
  }

  const rosterEntries = useMemo(() => {
    return Object.entries((roster ?? {}) as Record<string, any>)
      .map(([id, entry]) => ({ id, ...entry, char: findChar(id) }))
      .filter((e) => e.char && matchesRosterQuery(e.char, rosterQuery, locale))
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  }, [roster, rosterQuery, findChar, locale])

  function setLabel(sets) {
    const [a, b] = (sets ?? []).filter(Boolean)
    if (!a) return t('card.noSet')
    if (a === b) return `${findSet(a)?.name ?? a} ×4`
    if (b) return `${findSet(a)?.name ?? a} + ${findSet(b)?.name ?? b}`
    return `${findSet(a)?.name ?? a} ×2`
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="w-[min(96vw,48.75rem)]">
        <DialogHeader>
          <DialogTitle>{t('import.title')}</DialogTitle>
        </DialogHeader>

        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-0">
          <div className="border-b border-border bg-muted/30 px-3 py-2 sm:px-5">
            <TabsList className="max-sm:[&_button]:px-2 max-sm:[&_button]:text-xs">
              <TabsTrigger value="import">
                <Upload className="size-3.5" />
                {t('import.tabImport')}
              </TabsTrigger>
              <TabsTrigger value="roster">
                <Users className="size-3.5" />
                {t('import.tabRosterCount', { count: Object.keys(roster ?? {}).length })}
              </TabsTrigger>
            </TabsList>
          </div>

          <DialogBody className="space-y-4 px-3 pt-4 sm:px-6">
            <TabsContent value="import" className="m-0 space-y-4">
              <ImportSourcePicker
                source={source}
                onChange={(value) => {
                  resetPreview()
                  setSource(value)
                }}
              />
              {source === 'local' ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDragOver(true)
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDragOver(false)
                    handleFile(e.dataTransfer.files?.[0])
                  }}
                  className={cn(
                    'rounded-xl border-2 border-dashed p-4 transition-colors',
                    dragOver ? 'border-primary bg-accent/50' : 'border-border bg-muted/40',
                  )}
                >
                  <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-sm font-semibold text-foreground">{t('import.dropTitle')}</div>
                      <p className="text-xs text-muted-foreground">{t('import.dropDesc')}</p>
                    </div>
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".json,.txt,application/json,text/plain"
                      className="hidden"
                      onChange={(e) => {
                        handleFile(e.target.files?.[0])
                        e.target.value = ''
                      }}
                    />
                    <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                      <Upload className="size-3.5" />
                      {t('import.chooseFile')}
                    </Button>
                  </div>

                  <div className="mt-3 flex gap-2">
                    <Textarea
                      rows={3}
                      placeholder={t('import.pastePlaceholder')}
                      value={preview || rawText}
                      aria-label={t('import.pasteLabel')}
                      onChange={(e) => {
                        setLocalInput({ rawText: e.target.value, preview: '' })
                        resetPreview()
                      }}
                      className="min-h-[4.5rem] flex-1"
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-end gap-2">
                    {rawText && (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          setLocalInput({ rawText: '', preview: '' })
                          resetPreview()
                        }}
                      >
                        {t('import.clear')}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      disabled={!rawText.trim()}
                      onClick={() => {
                        resetPreview()
                        runParse(rawText)
                      }}
                    >
                      {t('import.parseText')}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-border bg-card p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Globe className="size-4 text-primary" />
                    <strong className="text-xs font-semibold text-foreground">{t('import.enkaTitle')}</strong>
                    <Badge variant="secondary" className="text-[0.6875rem]">
                      {t('import.enkaBadge')}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={uid}
                      onChange={(e) => {
                        setUid(e.target.value.replace(/[^\d]/g, '').slice(0, 10))
                        resetPreview()
                      }}
                      inputMode="numeric"
                      onKeyDown={(e) => e.key === 'Enter' && handleFetchEnka()}
                      placeholder={t('import.uidInputPlaceholder')}
                      aria-label={t('import.uidAria')}
                      className="h-8 w-48"
                    />
                    <Button size="sm" disabled={fetchingUid || uid.length < 9} onClick={handleFetchEnka}>
                      {fetchingUid ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                      {fetchingUid ? t('import.fetching') : t('import.fetchShowcase')}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">{t('import.enkaNote')}</p>
                </div>
              )}

              {parseError && (
                <Alert variant="destructive" className="text-xs">
                  {parseError}
                </Alert>
              )}

              {/* Preview List */}
              {parsed && (
                <div
                  ref={previewRef}
                  tabIndex={-1}
                  className="scroll-mt-3 space-y-3 rounded-xl border border-border bg-card p-3.5 outline-none"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{parsed.label}</Badge>
                    <strong className="text-sm">{t('import.recognized', { count: parsed.characters.length })}</strong>
                    {parsed.skipped.length > 0 && (
                      <span className="text-xs text-muted-foreground">
                        {t('import.skipped', {
                          list: parsed.skipped.slice(0, 5).join('、'),
                          ellipsis: parsed.skipped.length > 5 ? '…' : '',
                        })}
                      </span>
                    )}
                    <div className="ml-auto flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setSelectedRows(parsed.characters.map((_, index) => index))}
                        className="text-primary hover:underline"
                      >
                        {t('import.selectAll')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedRows([])}
                        className="text-muted-foreground hover:underline"
                      >
                        {t('import.deselectAll')}
                      </button>
                    </div>
                  </div>

                  {parsed.globalWarnings?.map((w, i) => (
                    <div key={i} className="text-xs text-muted-foreground">
                      · {w}
                    </div>
                  ))}

                  <div className="divide-y divide-border rounded-lg border border-border">
                    {parsed.characters.map((entry, index) => {
                      const c = findChar(entry.id)
                      const checked = selectedRows.includes(index)
                      const metrics = buildMetrics(entry.build.pieces)
                      return (
                        <label
                          key={index}
                          className={cn(
                            'flex cursor-pointer items-start gap-3 px-3 py-2.5 text-xs transition-colors hover:bg-muted/50',
                            checked && 'bg-accent/35',
                          )}
                        >
                          <Checkbox checked={checked} onCheckedChange={() => toggleSelect(index)} className="mt-1" />
                          <Avatar char={c} className="size-9" />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <strong className="text-sm text-foreground">{c.name}</strong>
                              <span className="text-muted-foreground">
                                Lv.{entry.build.level} · {t('card.consShort', { cons: entry.build.cons })} ·{' '}
                                {entry.build.talents.join('/')}
                              </span>
                              <span className="text-foreground/85">
                                {entry.weaponName} {t('card.refineShort', { refine: entry.build.refine })}
                              </span>
                              <span className="text-primary font-medium">{setLabel(entry.build.sets)}</span>
                              <span className="ml-auto text-muted-foreground">
                                {t('import.subStats', { cv: metrics.subCv, rolls: metrics.totalRolls })}
                              </span>
                            </div>
                            {entry.warnings.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem] text-[#a65618]">
                                <AlertTriangle className="size-3 shrink-0" />
                                <span>{entry.warnings.join('；')}</span>
                              </div>
                            )}
                          </div>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}
            </TabsContent>

            <TabsContent value="roster" className="m-0 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="search"
                  placeholder={t('import.searchRosterPlaceholder')}
                  value={rosterQuery}
                  onChange={(e) => setRosterQuery(e.target.value)}
                  className="h-8 max-w-xs"
                />
                <span className="text-xs text-muted-foreground">{t('import.rosterHint')}</span>
                {rosterEntries.length > 0 && (
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={onClearRoster}
                    className="ml-auto text-destructive hover:text-destructive"
                  >
                    {t('import.clearRoster')}
                  </Button>
                )}
              </div>

              {rosterEntries.length ? (
                <div className="max-h-[25rem] divide-y divide-border overflow-y-auto rounded-xl border border-border bg-card thin-scrollbar">
                  {rosterEntries.map((entry) => {
                    const w = findWeapon(entry.build.weapon)
                    const metrics = buildMetrics(entry.build.pieces)
                    const target = rosterTarget(team, entry.id)
                    return (
                      <div key={entry.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-xs">
                        <Avatar char={entry.char} className="size-9" />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2">
                            <strong className="text-sm text-foreground">{entry.char.name}</strong>
                            <Badge variant="muted" className="text-[0.625rem]">
                              {entry.source || t('import.customSource')}
                            </Badge>
                            {target?.current && (
                              <Badge className="text-[0.625rem]">
                                {t('import.inTeamSlot', { slot: target.slot + 1 })}
                              </Badge>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-x-2.5 text-muted-foreground">
                            <span>
                              Lv.{entry.build.level} · {t('card.consShort', { cons: entry.build.cons })} ·{' '}
                              {entry.build.talents.join('/')}
                            </span>
                            <span>
                              {w?.name} {t('card.refineShort', { refine: entry.build.refine })}
                            </span>
                            <span>{setLabel(entry.build.sets)}</span>
                            <span>{t('import.subCv', { cv: metrics.subCv })}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {target ? (
                            <Button
                              size="xs"
                              variant="outline"
                              className="h-auto min-h-7 whitespace-normal"
                              onClick={() => {
                                onAssignSlot(target.slot, entry.build)
                                handleOpenChange(false)
                              }}
                            >
                              {target.current
                                ? t('import.applyToTeam')
                                : t('import.replaceSlot', {
                                    slot: target.slot + 1,
                                    name: findChar(team[target.slot].id)?.name,
                                  })}
                            </Button>
                          ) : (
                            <Select
                              value=""
                              onValueChange={(slotStr) => {
                                if (!slotStr) return
                                onAssignSlot(Number(slotStr), entry.build)
                                handleOpenChange(false)
                              }}
                            >
                              <SelectTrigger size="sm" className="h-7 w-28 text-xs">
                                <SelectValue placeholder={t('import.putInTeam')} />
                              </SelectTrigger>
                              <SelectContent>
                                {team.map((m, idx) => (
                                  <SelectItem key={idx} value={String(idx)}>
                                    {t('import.replaceSlot', { slot: idx + 1, name: findChar(m.id)?.name })}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t('import.removeAria', { name: entry.char.name })}
                            onClick={() => onDeleteRosterChar(entry.id)}
                            className="text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <Empty icon={Users}>{rosterQuery.trim() ? t('import.noMatch') : t('import.emptyRosterFull')}</Empty>
              )}
            </TabsContent>
          </DialogBody>

          {tab === 'import' && parsed ? (
            <ImportActions
              selectedIds={chosenEntries.map((entry) => entry.id)}
              teamMatchedCount={teamMatchedCount}
              onAction={handleImportAction}
            />
          ) : (
            <DialogFooter>
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                {t('common.close')}
              </Button>
            </DialogFooter>
          )}
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
