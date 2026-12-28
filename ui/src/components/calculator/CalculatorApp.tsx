import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildSummariesFromState, diffBuilds } from '@lib/compare.ts'
import { ActionToast } from '@/components/common/ActionToast'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { EngineClient } from '@/engine/client'
import { httpClient } from '@/engine/http-client'
import { createWasmClient } from '@/engine/wasm-client'
import { useLibrary } from '@/hooks/useLibrary'
import { usePanels } from '@/hooks/usePanels'
import { useSimulation } from '@/hooks/useSimulation'
import { useToast } from '@/hooks/useToast'
import { commit, redo, startHistory, undo } from '@/lib/history'
import { localizePreset, localizeTier, useDocumentTitle, useLocale, useT } from '@/lib/i18n'
import '@/lib/locales/compare'
import '@/lib/locales/dialogs'
import { makeBaselineSnapshot } from '@/lib/results'
import { historyShortcut } from '@/lib/shortcuts'
import { readLocal } from '@/lib/storage'
import { cn } from '@/lib/utils'
import { applyTeamTier, teamTierPresets } from '@shared/team/quick-build.ts'
import { isTeamState, restoreTeam } from '@shared/team/schema.ts'
import { initial, presets, startFlags, type TeamState } from '@shared/team/settings.ts'
import { conditionsOf, moveMember, presetNameOf, recordingName, replaceMember } from '@shared/team/state.ts'
import { CalculatorHeader } from './CalculatorHeader'
import { CharacterEditDialog } from './CharacterEditDialog'
import { CommandBar } from './CommandBar'
import { CompareBar } from './CompareBar'
import { ImportDialog } from './ImportDialog'
import { PanelDetailDialog } from './PanelDetailDialog'
import { ReportView } from './ReportView'
import { SearchTheatre, useCurtain } from './SearchTheatre'
import { SimulationStatus } from './SimulationStatus'
import { TeamCards } from './TeamCards'
import { ArchiveDialog, BattleSettingsDialog, CharacterPickerDialog, HelpDialog, SaveTeamDialog } from './TeamDialogs'
import { TeamMechanics } from './TeamMechanics'
import { TeamToolbar } from './TeamToolbar'
import { TechniquePicker } from './TechniquePicker'
import { UpgradeCompareDialog } from './UpgradeCompareDialog'

interface CalculatorProps {
  db: any
  /** The team of the bundled recording. */
  recording: TeamState
  /** A team linked from the video page. */
  videoTeam: TeamState | null
  runtime: any
  /** Run the engine in this browser instead of on the local server. */
  wasm: boolean
}

/** The team to open with, and whether some of the stored one had to be left out. */
function firstTeam({ db, recording, videoTeam }: CalculatorProps): { team: TeamState; unreadable?: boolean } {
  if (videoTeam) return { team: videoTeam }
  const preset = new URLSearchParams(location.search).get('preset')
  if (preset === 'recording') return { team: structuredClone(recording) }
  if (preset && Object.hasOwn(presets, preset)) return { team: initial(db, preset) }
  const stored = readLocal('current', null)
  const team = restoreTeam(stored, db, initial(db, '冰神双冰双雷'))
  return { team, unreadable: stored !== null && team !== stored }
}

/** Once edited, a shared example should reload the user's changes. */
function forgetSharedExample() {
  const url = new URL(location.href)
  const preset = url.searchParams.get('preset')
  if (url.searchParams.has('video') || preset === 'recording' || Object.hasOwn(presets, preset)) {
    url.searchParams.delete('video')
    url.searchParams.delete('preset')
    history.replaceState(history.state, '', url)
  }
}

export function CalculatorApp(props: CalculatorProps) {
  const { db, recording, videoTeam, runtime, wasm } = props
  const [locale] = useLocale()
  const t = useT()
  useDocumentTitle('page.title.app')
  const [client] = useState<EngineClient>(() => (wasm ? createWasmClient(runtime.wasm) : httpClient))
  const library = useLibrary(db)
  const { baseline, updateBaseline } = library
  const toast = useToast()

  const [opened] = useState(() => firstTeam(props))
  const [teams, setTeams] = useState(() => startHistory(opened.team))
  const state = teams.present
  const findChar = useCallback((id: string) => db.characters.find((c) => c.id === id), [db.characters])
  const membersOf = useCallback((s: TeamState) => s.team.map((c) => findChar(c.id)), [findChar])
  const members = useMemo(() => membersOf(state), [state.team, membersOf])
  const partyLabel = members.map((c) => c.name).join(' / ')
  const presetName = useMemo(() => presetNameOf(state, recording), [state.team, recording])
  const conditionsKey = useMemo(() => conditionsOf(state), [state])
  const starts = startFlags(state)

  const [panelsExpanded, setPanelsExpanded] = useState(false)
  const [reportTab, setReportTab] = useState('compare')
  const [saveOpen, setSaveOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importTab, setImportTab] = useState('import')
  const [swapSlot, setSwapSlot] = useState<number | null>(null)
  const [editSlot, setEditSlot] = useState<number | null>(null)
  const [panelSlot, setPanelSlot] = useState<number | null>(null)
  const [upgradeSlot, setUpgradeSlot] = useState<number | null>(null)

  const panels = usePanels(client, state, () => setPanelSlot(null))
  const simulation = useSimulation({
    client,
    state,
    baseline,
    membersOf,
    buildId: wasm ? runtime.wasm.buildId : runtime.buildId,
    startLabel: wasm ? t('app.prepWasm') : t('app.prepSim'),
    onLoad: wasm ? 'wait' : state.deep && !videoTeam ? 'outdated' : 'run',
    onSearched() {
      if (baseline) setReportTab('compare')
    },
  })
  const curtain = useCurtain(simulation)
  const { result, isStale } = simulation
  const freshResult = isStale ? null : result

  /** Every change of team goes through here, so all of them are stored. */
  function show(
    next: typeof teams,
    andRun: boolean,
    message: string,
    action: 'undo' | 'redo',
    baselineOverride?: typeof baseline,
  ) {
    setTeams(next)
    if (library.persist('current', next.present)) forgetSharedExample()
    let cancelled = false
    if (andRun) simulation.run(next.present, baselineOverride)
    else cancelled = simulation.invalidate(next.present)
    const text = [message, cancelled && t('app.cancelled')].filter(Boolean).join(' · ')
    if (text) toast.show(text, action)
  }
  function change(next: TeamState, andRun = false, message = '') {
    // Archives, baselines and stored builds can come from another version or an edited file.
    if (!isTeamState(next, db)) {
      toast.show(t('toast.unreadableTeam'))
      return
    }
    // Nothing to undo, and the result on screen still holds.
    if (JSON.stringify(next) === JSON.stringify(state)) {
      if (andRun) simulation.run(state)
      else if (message) toast.show(message)
      return
    }
    show(commit(teams, next), andRun, message, 'undo')
  }
  function handleUndo() {
    if (!teams.past.length) return
    show(undo(teams), false, t('app.undone'), 'redo')
  }
  function handleRedo() {
    if (!teams.future.length) return
    show(redo(teams), false, t('app.redone'), 'undo')
  }

  // Global Ctrl/Cmd+Z & Ctrl/Cmd+Shift+Z keyboard shortcuts
  const onKey = (e: KeyboardEvent) => {
    const step = historyShortcut(e, document)
    if (!step) return
    e.preventDefault()
    if (step === 'redo') handleRedo()
    else handleUndo()
  }
  const latestOnKey = useRef(onKey)
  latestOnKey.current = onKey
  useEffect(() => {
    const listener = (e: KeyboardEvent) => latestOnKey.current(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  function loadPreset(name: string) {
    const label = localizePreset(name, locale)
    if (name === recordingName) {
      change(structuredClone(recording), true, t('toast.loadedRecording', { name: label }))
    } else {
      const { team } = initial(db, name)
      change({ ...state, team, emptyById: {}, driver: '' }, true, t('toast.switchedPreset', { name: label }))
    }
  }

  function applyTier(id: string) {
    const label = localizeTier(id, teamTierPresets.find((tier) => tier.id === id)?.label ?? id, locale)
    change({ ...state, team: applyTeamTier(state.team, id, db) }, false, t('toast.appliedTier', { label }))
  }

  /** The result on screen. Its builds are only known while the team is still the one simulated. */
  const currentSnapshot = useMemo(() => {
    if (!result) return null
    const party = simulation.members.map((c) => c.name).join(' / ')
    return makeBaselineSnapshot(result, simulation.members, party, conditionsKey, findChar, {
      ...(isStale ? {} : { team: state.team, state }),
      db,
      verified: Boolean(result.verified || result.optimization?.retested),
      fixedScript: Boolean(result.fixedScript),
    })
  }, [result, simulation.members, conditionsKey, findChar, isStale, state, db])

  /** Same-rotation snapshot paired against the active baseline when `result.fixed` matches it. */
  const fixedSnapshot = useMemo(() => {
    if (!result?.fixed || !baseline?.script) return null
    if (result.fixed.baselineScript !== baseline.script.trim()) return null
    const party = simulation.members.map((c) => c.name).join(' / ')
    return makeBaselineSnapshot(result, simulation.members, party, conditionsKey, findChar, {
      ...(isStale ? {} : { team: state.team, state }),
      db,
      source: 'fixed',
      verified: true,
      fixedScript: true,
    })
  }, [result, baseline, simulation.members, conditionsKey, findChar, isStale, state, db])

  const dualDiff = useMemo(() => {
    if (!baseline || !freshResult || !currentSnapshot || !fixedSnapshot || !(baseline.dps > 0)) return null
    return {
      fixedPct: fixedSnapshot.dps / baseline.dps - 1,
      bestPct: currentSnapshot.dps / baseline.dps - 1,
      sameAsFixed: Boolean(freshResult.fixed?.sameAsBest),
    }
  }, [baseline, freshResult, currentSnapshot, fixedSnapshot])

  const changesSinceBaseline = useMemo(() => {
    const builds = baseline?.builds && buildSummariesFromState(state.team, members, db)
    return builds ? diffBuilds(baseline.builds, builds) : []
  }, [baseline, state.team, members, db])
  const sameCharacters =
    baseline?.characters?.length === 4 && state.team.every((c) => baseline.characters.some(({ id }) => id === c.id))

  function pinBaseline(message = t('compare.toastPinnedA')) {
    updateBaseline(currentSnapshot)
    toast.show(message)
  }
  function unpinBaseline() {
    updateBaseline(null)
    toast.show(t('toast.unpinnedBaseline'))
  }
  function loadBaseline() {
    change(structuredClone(baseline.state), false, t('compare.toastLoadedA'))
  }
  function swapWithBaseline() {
    const nextBase = currentSnapshot
    updateBaseline(nextBase)
    show(commit(teams, structuredClone(baseline.state)), true, t('compare.toastSwapped'), 'undo', nextBase)
  }
  async function compareWithSameScript() {
    if (!(await simulation.runScriptOf(baseline, state, t('compare.fixedCompare')))) return
    setReportTab('compare')
    if (wasm) panels.request()
  }
  async function retestBoth() {
    const before = await simulation.retest(baseline)
    if (!before) return
    const pinned = membersOf(baseline.state)
    updateBaseline(
      makeBaselineSnapshot(before, pinned, pinned.map((c) => c.name).join(' / '), baseline.conditions, findChar, {
        team: baseline.state.team,
        db,
        state: baseline.state,
        label: baseline.names,
        verified: true,
        fixedScript: baseline.fixedScript,
      }),
    )
    toast.show(t('compare.toastReverified'))
  }

  function saveTeam(name: string, mode: string) {
    const summary = freshResult ? currentSnapshot : null
    const entry = { name, state, dps: summary?.dps, summary, names: partyLabel, savedAt: Date.now() }
    const { saved } = library
    const next = mode === 'overwrite' ? saved.map((x) => (x.name === name ? entry : x)) : [entry, ...saved]
    if (!library.updateSaved(next)) return
    setSaveOpen(false)
    toast.show(t('toast.savedArchive', { name }))
  }

  return (
    <TooltipProvider>
      <div className="lab-page">
        <CalculatorHeader
          presetName={presetName}
          element={members[0].element}
          runtime={runtime}
          wasm={wasm}
          canUndo={teams.past.length > 0}
          onPreset={loadPreset}
          onImport={(tab) => {
            setImportTab(tab)
            setImportOpen(true)
          }}
          onArchive={() => setArchiveOpen(true)}
          onSave={() => setSaveOpen(true)}
          onUndo={handleUndo}
          onHelp={() => setHelpOpen(true)}
        />
        <main>
          <div className={cn('lab-stage', curtain.shown && 'is-covered')}>
            <CommandBar
              state={state}
              simulation={simulation}
              leadElement={members[0].element}
              hasBaseline={!!baseline}
              baselineDps={baseline?.dps}
              findChar={findChar}
              onSettings={() => setSettingsOpen(true)}
              onReport={() => setReportTab('compare')}
              onRun={() => simulation.run(state)}
              onCancel={() => {
                if (simulation.cancel()) toast.show(t('app.cancelled'))
              }}
            />
            <TeamCards
              db={db}
              state={state}
              members={members}
              starts={starts}
              panelsState={panels}
              panelsExpanded={panelsExpanded}
              running={simulation.status === 'running'}
              result={simulation.result}
              onEdit={setEditSlot}
              onSwap={setSwapSlot}
              onMove={(from, to) => {
                if (from === to || to < 0 || to >= state.team.length) return
                change(moveMember(state, from, to), false, t('app.reordered'))
              }}
              onPanel={(slot) => {
                panels.request()
                setPanelSlot(slot)
              }}
              onRetry={panels.retry}
              onUpgrade={(slot) => {
                panels.request()
                setUpgradeSlot(slot)
              }}
            />
            <SearchTheatre members={members} {...curtain} />
          </div>
          <section className="lab-details" aria-labelledby="party-title">
            <TeamToolbar
              engineLabel={wasm ? (runtime.wasm.split ? t('party.wasmSplit') : t('party.wasm')) : ''}
              starts={starts}
              panelsExpanded={panelsExpanded}
              canUndo={teams.past.length > 0}
              onTier={applyTier}
              onEmpty={(empty) => change({ ...state, empty, emptyById: {} }, true)}
              onTogglePanels={() => {
                setPanelsExpanded(!panelsExpanded)
                if (!panelsExpanded) panels.request()
              }}
              onUndo={handleUndo}
              onSave={() => setSaveOpen(true)}
            />
            <TeamMechanics
              team={state.team}
              members={members}
              enemyCount={state.enemy.count}
              best={simulation.status === 'idle' ? freshResult?.best : null}
            />
            <TechniquePicker
              team={state.team}
              driver={state.driver}
              findChar={findChar}
              onChange={(id, technique) => {
                const team = state.team.map((c) => (c.id === id ? { ...c, technique } : c))
                change({ ...state, team, driver: technique !== 'standard' ? id : state.driver }, true)
              }}
            />
          </section>
          <CompareBar
            baseline={baseline}
            changes={changesSinceBaseline}
            dualDiff={dualDiff}
            running={simulation.status === 'running'}
            retesting={simulation.retesting}
            isStale={isStale}
            onUnpin={() => updateBaseline(null)}
            onLoad={baseline?.state && loadBaseline}
            onFixedCompare={baseline?.script && sameCharacters ? compareWithSameScript : null}
            onUpgrade={() => setUpgradeSlot(0)}
          />
          {presetName === recordingName && (
            <p className="lab-recording-note text-xs text-muted-foreground">
              {t('cmd.recordingNote')}
              <a href="/recording.html" className="ml-1 text-primary underline underline-offset-2">
                {t('cmd.recordingLink')}
              </a>
            </p>
          )}
          <SimulationStatus
            simulation={simulation}
            storageNotice={
              library.notice ||
              (opened.unreadable && teams.present === opened.team ? t('notice.unreadableCurrent') : '')
            }
            baseline={baseline}
            conditionsKey={conditionsKey}
            findChar={findChar}
          />

          {/* Simulation Report (preserved while dirty/running so user keeps context) */}
          {result && (
            <div className={cn(isStale && 'opacity-70 transition-opacity')}>
              <ReportView
                tab={reportTab}
                setTab={setReportTab}
                data={result}
                chars={simulation.members}
                baseline={baseline}
                currentSnapshot={currentSnapshot}
                fixedSnapshot={fixedSnapshot}
                onToggleBaseline={() => {
                  if (baseline) unpinBaseline()
                  else pinBaseline(t('toast.pinnedBaseline', { name: currentSnapshot.names }))
                }}
                onPinBaseline={() => pinBaseline()}
                onClearBaseline={unpinBaseline}
                onLoadBaseline={baseline?.state ? loadBaseline : null}
                onSwapAB={baseline?.state && currentSnapshot.state ? swapWithBaseline : null}
                onReverify={baseline?.script && baseline.state && result.best.script && !isStale ? retestBoth : null}
                reverifying={simulation.retesting}
                onOpenUpgrade={() => setUpgradeSlot(0)}
              />
            </div>
          )}
        </main>
        <footer className="py-5 text-center text-xs text-muted-foreground">
          {t('footer.prefix')}
          <a
            href="https://github.com/genshinsim/gcsim/releases/tag/v2.52.1"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:text-foreground"
          >
            gcsim v2.52.1
          </a>{' '}
          ·{' '}
          <a
            href="https://github.com/KQM-git/kqmsim/tree/9ce7ab83049dbabffbb456e9a29ada595f8e96c2"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:text-foreground"
          >
            KQMSim
          </a>
          {t('footer.suffix')}
        </footer>

        <SaveTeamDialog
          open={saveOpen}
          onOpenChange={setSaveOpen}
          defaultName={presetName || partyLabel}
          result={freshResult}
          existingNames={library.saved.map((x) => x.name)}
          onSave={saveTeam}
        />

        <ArchiveDialog
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          list={library.saved}
          onSaveCurrent={() => {
            setArchiveOpen(false)
            setSaveOpen(true)
          }}
          onLoad={(saved) => change(saved, true, t('toast.loadedArchive'))}
          onDelete={(idx) => {
            const name = library.saved[idx]?.name
            const ok = library.updateSaved(library.saved.filter((_, i) => i !== idx))
            if (ok && name) toast.show(t('toast.deletedArchive', { name }))
          }}
          onRename={(idx, name) => {
            const ok = library.updateSaved(library.saved.map((item, i) => (i === idx ? { ...item, name } : item)))
            if (ok) toast.show(t('toast.renamedArchive', { name }))
          }}
          onPinBaseline={(item) => {
            updateBaseline(item.summary ?? { names: item.name, dps: item.dps })
            setReportTab('compare')
            toast.show(t('toast.pinnedBaseline', { name: item.name }))
          }}
          onImportArchives={(entries) => library.updateSaved([...entries, ...library.saved])}
        />

        <ImportDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          initialTab={importTab}
          db={db}
          team={state.team}
          roster={library.roster}
          onSaveRoster={(entries) => {
            library.saveBuilds(entries)
            toast.show(t('toast.savedRoster', { count: entries.length }))
          }}
          onDeleteRosterChar={library.deleteBuild}
          onClearRoster={library.clearRoster}
          onApplyToTeam={(team, opts) => {
            const next = { ...state, team, driver: '' }
            if (opts?.duration) next.duration = opts.duration
            if (opts?.empty != null) Object.assign(next, { empty: opts.empty, emptyById: {} })
            if (opts?.enemyLevel) next.enemy = { ...state.enemy, level: opts.enemyLevel }
            change(next, true, t('toast.importedTeam'))
          }}
          onAssignSlot={(slot, build) => {
            const name = findChar(build.id)?.name ?? build.id
            change(replaceMember(state, slot, build), false, t('toast.assignedSlot', { name, slot: slot + 1 }))
          }}
        />

        <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} db={db} />

        <BattleSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          state={state}
          db={db}
          onApply={(patch, andRun) => change({ ...state, ...patch }, andRun, t('toast.updatedSettings'))}
        />

        <CharacterPickerDialog
          open={swapSlot !== null}
          onOpenChange={(isOpen) => !isOpen && setSwapSlot(null)}
          team={state.team}
          slotIndex={swapSlot ?? 0}
          db={db}
          roster={library.roster}
          onPick={(build) => {
            const swapped = build.id !== state.team[swapSlot].id
            const label = { slot: swapSlot + 1, name: findChar(build.id)?.name ?? '' }
            change(replaceMember(state, swapSlot, build), false, swapped ? t('app.replacedSlot', label) : '')
          }}
        />

        <CharacterEditDialog
          open={editSlot !== null}
          onOpenChange={(isOpen) => !isOpen && setEditSlot(null)}
          initialSlot={editSlot ?? 0}
          loadPanel={client.panel}
          state={state}
          db={db}
          onApplyTeam={(team, andRun) => {
            // Auto-save edited characters to local roster for future swaps
            const edited = team
              .filter((b, i) => JSON.stringify(b) !== JSON.stringify(state.team[i]))
              .map((build) => ({ id: build.id, build, source: t('app.customBuildSource') }))
            if (edited.length) library.saveBuilds(edited)
            change({ ...state, team }, andRun, t('toast.updatedBuild'))
          }}
        />

        <PanelDetailDialog
          open={panelSlot !== null}
          onOpenChange={(isOpen) => !isOpen && setPanelSlot(null)}
          initialIndex={panelSlot}
          team={state.team}
          panels={panels.panels}
          db={db}
          onEditMember={setEditSlot}
        />

        <ActionToast
          toast={toast.toast}
          canUndo={teams.past.length > 0}
          canRedo={teams.future.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onDismiss={toast.dismiss}
          onPauseChange={toast.setPaused}
        />

        <UpgradeCompareDialog
          open={upgradeSlot !== null}
          onOpenChange={(isOpen) => !isOpen && setUpgradeSlot(null)}
          initialSlot={upgradeSlot ?? 0}
          state={state}
          db={db}
          currentResult={freshResult}
          conditionsKey={conditionsKey}
          runEvaluate={client.evaluate}
          runSimulate={client.simulate}
          onApplyVariant={(team, label) => change({ ...state, team }, true, t('upgrade.toastApplied', { label }))}
          onInspectDiff={(before, variantResult, variant) => {
            updateBaseline(before)
            change(variant)
            simulation.show(variantResult, variant)
            setReportTab('compare')
          }}
        />
      </div>
    </TooltipProvider>
  )
}
