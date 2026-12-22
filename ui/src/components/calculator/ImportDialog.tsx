import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, Download, Globe, Loader2, Trash2, Upload, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input, Textarea } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Alert } from '@/components/ui/alert'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useT } from '@/lib/i18n'
import '@/lib/locales/dialogs'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar } from '@/components/common/GenshinMedia'
import { parseImport } from '@public/importer.ts'
import { buildMetrics } from '@public/quick-build.ts'

const MAX_IMPORT_BYTES = 5 * 1024 * 1024
const travelerGroup = (id) => (/^(aether|lumine)/.test(id) ? 'traveler' : id)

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
  const t = useT()
  const [tab, setTab] = useState(initialTab)
  const [rawText, setRawText] = useState('')
  const [uid, setUid] = useState('')
  const [fetchingUid, setFetchingUid] = useState(false)
  const [parseError, setParseError] = useState('')
  const [parsed, setParsed] = useState(null)
  const [selectedIds, setSelectedIds] = useState([])
  const [dragOver, setDragOver] = useState(false)
  const [rosterQuery, setRosterQuery] = useState('')
  const fileRef = useRef(null)

  useEffect(() => {
    if (open) {
      setTab(initialTab)
      setParseError('')
    }
  }, [open, initialTab])

  const findChar = (id) => db.characters.find((c) => c.id === id)
  const findWeapon = (id) => db.weapons.find((w) => w.id === id)
  const findSet = (id) => db.sets.find((s) => s.id === id)

  function runParse(content) {
    setParseError('')
    try {
      const res = parseImport(content, db)
      if (!res.characters.length) {
        throw new Error(t('import.err.noChars'))
      }
      setParsed(res)
      setSelectedIds(res.characters.map((c) => c.id))
    } catch (e) {
      setParsed(null)
      setSelectedIds([])
      setParseError(e.message || t('import.err.parseFailed'))
    }
  }

  function handleFile(file) {
    if (!file) return
    if (file.size > MAX_IMPORT_BYTES) {
      setParseError(t('import.err.tooLarge'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result ?? '')
      setRawText(text.length > 60000 ? text.slice(0, 60000) + t('import.truncated') : text)
      runParse(text)
    }
    reader.onerror = () => setParseError(t('import.err.readFailed'))
    reader.readAsText(file)
  }

  async function handleFetchEnka() {
    const clean = uid.trim()
    if (!/^\d{9,10}$/.test(clean)) {
      setParseError(t('import.err.invalidUid'))
      return
    }
    setFetchingUid(true)
    setParseError('')
    try {
      const res = await fetch(`/import/enka?uid=${encodeURIComponent(clean)}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('import.err.fetchFailed'))
      setRawText('')
      runParse(data)
    } catch (e) {
      setParseError(e.message || t('import.err.enkaOffline'))
    } finally {
      setFetchingUid(false)
    }
  }

  const chosenEntries = useMemo(
    () => (parsed?.characters ?? []).filter((c) => selectedIds.includes(c.id)),
    [parsed, selectedIds],
  )

  const canLoadAsTeam = useMemo(() => {
    if (chosenEntries.length !== 4) return false
    const groups = new Set(chosenEntries.map((c) => travelerGroup(c.id)))
    return groups.size === 4
  }, [chosenEntries])

  const teamMatchedCount = useMemo(
    () => chosenEntries.filter((c) => team.some((m) => m.id === c.id)).length,
    [chosenEntries, team],
  )

  function toggleSelect(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  function handleImportAction(mode) {
    if (!chosenEntries.length) return
    const sourceLabel = parsed.label
    onSaveRoster(chosenEntries.map((e) => ({ id: e.id, build: e.build, source: sourceLabel })))
    if (mode === 'team' && canLoadAsTeam) {
      onApplyToTeam(
        chosenEntries.map((e) => e.build),
        parsed.options,
      )
      onOpenChange(false)
    } else if (mode === 'sync' && teamMatchedCount > 0) {
      const map = new Map<string, any>(chosenEntries.map((e) => [e.id, e.build]))
      onApplyToTeam(
        team.map((m) => (map.has(m.id) ? { ...map.get(m.id), ...(m.technique ? { technique: m.technique } : {}) } : m)),
      )
      onOpenChange(false)
    } else {
      setTab('roster')
    }
  }

  const rosterEntries = useMemo(() => {
    const q = rosterQuery.trim().toLowerCase()
    return Object.entries((roster ?? {}) as Record<string, any>)
      .map(([id, entry]) => ({ id, ...entry, char: findChar(id) }))
      .filter((e) => e.char)
      .filter((e) => !q || e.char.name.toLowerCase().includes(q) || e.id.includes(q))
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  }, [roster, rosterQuery, db.characters])

  function setLabel(sets) {
    const [a, b] = (sets ?? []).filter(Boolean)
    if (!a) return t('card.noSet')
    if (a === b) return `${findSet(a)?.name ?? a} ×4`
    if (b) return `${findSet(a)?.name ?? a} + ${findSet(b)?.name ?? b}`
    return `${findSet(a)?.name ?? a} ×2`
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(96vw,780px)]">
        <DialogHeader>
          <DialogTitle>{t('import.title')}</DialogTitle>
        </DialogHeader>

        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-0">
          <div className="border-b border-border bg-muted/30 px-5 py-2">
            <TabsList>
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

          <DialogBody className="space-y-4 pt-4">
            <TabsContent value="import" className="m-0 space-y-4">
              {/* Dropzone & file upload */}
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
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-sm font-semibold text-foreground">
                      {t('import.dropTitle')}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t('import.dropDesc')}
                    </p>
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
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    className="min-h-[72px] flex-1"
                  />
                </div>
                <div className="mt-2 flex items-center justify-end gap-2">
                  {rawText && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setRawText('')
                        setParsed(null)
                        setParseError('')
                      }}
                    >
                      {t('import.clear')}
                    </Button>
                  )}
                  <Button size="sm" disabled={!rawText.trim()} onClick={() => runParse(rawText)}>
                    {t('import.parseText')}
                  </Button>
                </div>
              </div>

              {/* Optional Enka UID fetch */}
              <div className="rounded-xl border border-border bg-card p-3.5 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Globe className="size-4 text-primary" />
                  <strong className="text-xs font-semibold text-foreground">
                    {t('import.enkaTitle')}
                  </strong>
                  <Badge variant="secondary" className="text-[11px]">
                    {t('import.enkaBadge')}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    value={uid}
                    onChange={(e) => setUid(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
                    onKeyDown={(e) => e.key === 'Enter' && handleFetchEnka()}
                    placeholder={t('import.uidInputPlaceholder')}
                    aria-label={t('import.uidAria')}
                    className="h-8 w-48"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={fetchingUid || uid.length < 9}
                    onClick={handleFetchEnka}
                  >
                    {fetchingUid ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                    {fetchingUid ? t('import.fetching') : t('import.fetchShowcase')}
                  </Button>
                  <span className="text-[11px] text-muted-foreground">
                    {t('import.enkaNote')}
                  </span>
                </div>
              </div>

              {parseError && (
                <Alert variant="destructive" className="text-xs">
                  {parseError}
                </Alert>
              )}

              {/* Preview List */}
              {parsed && (
                <div className="space-y-3 rounded-xl border border-border bg-card p-3.5">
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
                        onClick={() => setSelectedIds(parsed.characters.map((c) => c.id))}
                        className="text-primary hover:underline"
                      >
                        {t('import.selectAll')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedIds([])}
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

                  <div className="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border thin-scrollbar">
                    {parsed.characters.map((entry) => {
                      const c = findChar(entry.id)
                      const checked = selectedIds.includes(entry.id)
                      const metrics = buildMetrics(entry.build.pieces)
                      return (
                        <label
                          key={entry.id}
                          className={cn(
                            'flex cursor-pointer items-start gap-3 px-3 py-2.5 text-xs transition-colors hover:bg-muted/50',
                            checked && 'bg-accent/35',
                          )}
                        >
                          <Checkbox checked={checked} onCheckedChange={() => toggleSelect(entry.id)} className="mt-1" />
                          <Avatar char={c} className="size-9" />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <strong className="text-sm text-foreground">{c.name}</strong>
                              <span className="text-muted-foreground">
                                Lv.{entry.build.level} · {t('card.consShort', { cons: entry.build.cons })} · {entry.build.talents.join('/')}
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
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#a65618]">
                                <AlertTriangle className="size-3 shrink-0" />
                                <span>{entry.warnings.join('；')}</span>
                              </div>
                            )}
                          </div>
                        </label>
                      )
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!chosenEntries.length}
                      onClick={() => handleImportAction('roster')}
                    >
                      <Check className="size-3.5" />
                      {t('import.saveRosterCount', { count: chosenEntries.length })}
                    </Button>
                    {teamMatchedCount > 0 && (
                      <Button size="sm" variant="secondary" onClick={() => handleImportAction('sync')}>
                        {t('import.syncTeam', { count: teamMatchedCount })}
                      </Button>
                    )}
                    {canLoadAsTeam && (
                      <Button size="sm" onClick={() => handleImportAction('team')} className="ml-auto">
                        {t('import.loadAsTeam')}
                      </Button>
                    )}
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
                <span className="text-xs text-muted-foreground">
                  {t('import.rosterHint')}
                </span>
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
                <div className="max-h-[400px] divide-y divide-border overflow-y-auto rounded-xl border border-border bg-card thin-scrollbar">
                  {rosterEntries.map((entry) => {
                    const w = findWeapon(entry.build.weapon)
                    const metrics = buildMetrics(entry.build.pieces)
                    const inTeamIdx = team.findIndex((m) => m.id === entry.id)
                    return (
                      <div key={entry.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-xs">
                        <Avatar char={entry.char} className="size-9" />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2">
                            <strong className="text-sm text-foreground">{entry.char.name}</strong>
                            <Badge variant="muted" className="text-[10px]">
                              {entry.source || t('import.customSource')}
                            </Badge>
                            {inTeamIdx >= 0 && (
                              <Badge className="text-[10px]">
                                {t('import.inTeamSlot', { slot: inTeamIdx + 1 })}
                              </Badge>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-x-2.5 text-muted-foreground">
                            <span>
                              Lv.{entry.build.level} · {t('card.consShort', { cons: entry.build.cons })} · {entry.build.talents.join('/')}
                            </span>
                            <span>
                              {w?.name} {t('card.refineShort', { refine: entry.build.refine })}
                            </span>
                            <span>{setLabel(entry.build.sets)}</span>
                            <span>{t('import.subCv', { cv: metrics.subCv })}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {inTeamIdx >= 0 ? (
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => {
                                onAssignSlot(inTeamIdx, entry.build)
                                onOpenChange(false)
                              }}
                            >
                              {t('import.applyToTeam')}
                            </Button>
                          ) : (
                            <Select
                              value=""
                              onValueChange={(slotStr) => {
                                if (!slotStr) return
                                onAssignSlot(Number(slotStr), entry.build)
                                onOpenChange(false)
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
                <div className="rounded-xl border border-dashed border-border py-12 text-center text-xs text-muted-foreground">
                  {t('import.emptyRosterFull')}
                </div>
              )}
            </TabsContent>
          </DialogBody>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t('common.close')}
            </Button>
          </DialogFooter>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
