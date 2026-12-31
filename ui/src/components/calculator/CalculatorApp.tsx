import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildSummariesFromState, canReuseBaselineRotation, diffBuilds } from '@lib/compare.ts'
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
import { assembleParty, withParty } from '@/lib/party-picker'
import { gameText, localizeCatalog, localizePreset, localizeTier, useDocumentTitle, useLocale, useT } from '@/lib/i18n'
import '@/lib/locales/compare'
import '@/lib/locales/dialogs'
import {
  canComparePrevious,
  comparisonPhase,
  emptyArtifactSlots,
  makeBaselineSnapshot,
  staleReason,
} from '@/lib/results'
import { historyShortcut } from '@/lib/shortcuts'
import { readLocal } from '@/lib/storage'
import { cn } from '@/lib/utils'
import { applyTeamTier, teamTierPresets } from '@shared/team/quick-build.ts'
import { isTeamState, restoreTeam } from '@shared/team/schema.ts'
import { initial, presets, startFlags, type TeamState } from '@shared/team/settings.ts'
import { conditionsOf, moveMember, presetNameOf, recordingName, replaceMember } from '@shared/team/state.ts'
import { CalculatorHeader } from './CalculatorHeader'
import { CharacterEditDialog } from './CharacterEditDialog'
import { CommandBar, MobileRun } from './CommandBar'
import { CompareBar } from './CompareBar'
import { ImportDialog } from './ImportDialog'
import { PanelDetailDialog } from './PanelDetailDialog'
import { ReportView } from './ReportView'
import { SearchTheatre, useCurtain } from './SearchTheatre'
import { SimulationStatus } from './SimulationStatus'
import { TeamCards } from './TeamCards'
import { ArchiveDialog, BattleSettingsDialog, CharacterPickerDialog, HelpDialog, SaveTeamDialog } from './TeamDialogs'
import { glideTo, topOf } from './ReportBar'
import { TeamMechanics } from './TeamMechanics'
import { TeamToolbar } from './TeamToolbar'
import { TechniquePicker } from './TechniquePicker'
import { UpgradeComparePanel } from './UpgradeComparePanel'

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
  // The pages show the translated catalog. Saved teams, imports and the engine keep the original.
  const shownDb = useMemo(() => localizeCatalog(db, locale), [db, locale])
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
  const members = useMemo(() => membersOf(state), [state, membersOf])
  const partyLabel = members.map((c) => c.name).join(' / ')
  const presetName = useMemo(() => presetNameOf(state, recording), [state, recording])
  const example = useMemo(
    () =>
      presetName === recordingName ||
      (!!presetName && JSON.stringify(state.team) === JSON.stringify(initial(db, presetName).team)),
    [state.team, presetName, db],
  )
  const conditionsKey = useMemo(() => conditionsOf(state), [state])
  const starts = startFlags(state)

  const [teamOptionsOpen, setTeamOptionsOpen] = useState(false)
  const [panelsExpanded, setPanelsExpanded] = useState(false)
  const [reportTab, setReportTab] = useState('overview')
  const reportRef = useRef<HTMLDivElement>(null)
  const runRef = useRef<HTMLButtonElement>(null)
  const [saveOpen, setSaveOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importTab, setImportTab] = useState('import')
  const [swapSlot, setSwapSlot] = useState<number | 'team' | null>(null)
  const [editSlot, setEditSlot] = useState<number | null>(null)
  const [panelSlot, setPanelSlot] = useState<number | null>(null)
  const [upgradeSlot, setUpgradeSlot] = useState<number | null>(null)

  const panels = usePanels(client, state, () => setPanelSlot(null))
  const buildId = wasm ? runtime.wasm.buildId : runtime.buildId
  const simulation = useSimulation({
    client,
    state,
    baseline,
    membersOf,
    buildId,
    startLabel: wasm ? t('app.prepWasm') : t('app.prepSim'),
    onLoad: wasm ? 'wait' : state.deep && !videoTeam ? 'outdated' : 'run',
  })
  const curtain = useCurtain(simulation)
  const { result, resultState, isStale, previous } = simulation
  const freshResult = isStale ? null : result
  const staleLabel = isStale ? staleReason(resultState, state, (id) => findChar(id).name, t) : ''
  const missingSlots = emptyArtifactSlots(state.team)

  /** Every change of team goes through here, so all of them are stored. */
  function show(
    next: typeof teams,
    andRun: boolean,
    message: string,
    action: 'undo' | 'redo',
    original = retainReference(),
  ) {
    setTeams(next)
    if (library.persist('current', next.present)) forgetSharedExample()
    let cancelled = false
    if (andRun) runTeam(next.present, original)
    else cancelled = simulation.invalidate(next.present, !original)
    const text = [message, cancelled && t('app.cancelled')].filter(Boolean).join(' · ')
    if (text) toast.show(text, action)
  }
  function change(next: TeamState, andRun = false, message = '') {
    // Archives, baselines and stored builds can come from another version or an edited file.
    if (!isTeamState(next, db)) {
      toast.show(t('toast.unreadableTeam'))
      return false
    }
    // Nothing to undo, and the result on screen still holds.
    if (JSON.stringify(next) === JSON.stringify(state)) {
      if (andRun) runTeam(state)
      else if (message) toast.show(message)
      return true
    }
    show(commit(teams, next), andRun, message, 'undo')
    return true
  }
  function handleUndo() {
    if (!teams.past.length) return
    // Navigating history is not an edit to B. Keep a preview unpinned and allow a matching run to return.
    show(undo(teams), false, t('app.undone'), 'redo', baseline)
  }
  function handleRedo() {
    if (!teams.future.length) return
    show(redo(teams), false, t('app.redone'), 'undo', baseline)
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

  /** Each run keeps its own party, builds and settings even after further edits. */
  const snapshotOf = useCallback(
    (result, members, state: TeamState) => {
      if (!result) return null
      const party = members.map((c) => c.name).join(' / ')
      return makeBaselineSnapshot(result, members, party, conditionsOf(state), findChar, {
        state,
        db,
        verified: Boolean(result.verified || result.optimization?.retested),
        fixedScript: Boolean(result.fixedScript),
      })
    },
    [findChar, db],
  )
  const currentSnapshot = useMemo(
    () => snapshotOf(result, simulation.members, resultState),
    [result, simulation.members, resultState, snapshotOf],
  )

  // A preview lasts only while viewing the comparison. A deliberate pin always wins.
  const suggestion = useMemo(() => {
    if (!canComparePrevious(previous?.state, state, !!baseline, !!freshResult)) return null
    return snapshotOf(previous.result, previous.members, previous.state)
  }, [previous, state, baseline, freshResult, snapshotOf])
  const activeBaseline = baseline ?? (reportTab === 'compare' ? suggestion : null)

  /** Same-rotation snapshot paired against the active baseline when `result.fixed` matches it. */
  const fixedSnapshot = useMemo(() => {
    if (!freshResult?.fixed || !activeBaseline?.script) return null
    if (result.fixed.baselineScript !== activeBaseline.script.trim()) return null
    const party = simulation.members.map((c) => c.name).join(' / ')
    return makeBaselineSnapshot(result, simulation.members, party, conditionsOf(resultState), findChar, {
      state: resultState,
      db,
      source: 'fixed',
      verified: true,
      fixedScript: true,
    })
  }, [result, activeBaseline, simulation.members, resultState, findChar, freshResult, db])

  const reference = activeBaseline ?? (reportTab === 'compare' ? currentSnapshot : null)
  const phase = isStale && reference ? 'pending' : comparisonPhase(reference, state, !!freshResult)
  const busy = simulation.status === 'running' || simulation.retesting
  const builds = useMemo(() => buildSummariesFromState(state.team, members, db), [state.team, members, db])
  const changes = useMemo(() => (reference?.builds ? diffBuilds(reference.builds, builds) : []), [reference, builds])

  // The editor can be taller than a phone screen. Show the change and verdict together
  // after running B, without interrupting a retest or someone reading another tab.
  const showReport = () => reportRef.current && glideTo(topOf(reportRef.current))
  const runningComparison = useRef(false)
  useEffect(() => {
    const comparing = reportTab === 'compare'
    if (runningComparison.current && comparing && simulation.status === 'idle' && phase === 'ready') {
      showReport()
    }
    runningComparison.current = comparing && simulation.status === 'running'
  }, [reportTab, simulation.status, phase])

  function selectTab(tab: string) {
    if (tab === 'upgrades') setUpgradeSlot((slot) => slot ?? 0)
    setReportTab(tab)
  }

  /** For links from elsewhere on the page: opens the tab and brings the results into view. */
  function openReport(tab: string) {
    selectTab(tab)
    requestAnimationFrame(showReport)
  }

  // Visiting the tab is just a preview. Keep the original before committing an edit or running B.
  function retainReference() {
    if (reference && !baseline) updateBaseline(reference)
    return reference
  }

  function runTeam(target: TeamState, original = retainReference()) {
    if (original) setReportTab('compare')
    else if (reportTab === 'upgrades') setReportTab('overview')
    simulation.run(target, original)
  }

  function unpinBaseline() {
    simulation.dismissComparison()
    if (baseline) {
      updateBaseline(null)
      toast.show(t('toast.unpinnedBaseline'))
    }
    setReportTab('overview')
  }
  function loadBaseline() {
    const needsResult = JSON.stringify(reference.state) !== JSON.stringify(resultState)
    change(structuredClone(reference.state), needsResult, t('compare.toastLoadedA'))
  }
  function swapWithBaseline() {
    const nextBase = currentSnapshot
    updateBaseline(nextBase)
    show(commit(teams, structuredClone(activeBaseline.state)), true, t('compare.toastSwapped'), 'undo', nextBase)
  }
  async function compareWithSameScript() {
    if (!(await simulation.runScriptOf(retainReference(), state, t('compare.fixedCompare')))) return
    if (wasm) panels.request()
  }
  async function retestBoth() {
    const before = await simulation.retest(activeBaseline)
    if (!before) return
    const pinned = membersOf(activeBaseline.state)
    updateBaseline(
      makeBaselineSnapshot(before, pinned, pinned.map((c) => c.name).join(' / '), activeBaseline.conditions, findChar, {
        team: activeBaseline.state.team,
        db,
        state: activeBaseline.state,
        label: activeBaseline.names,
        verified: true,
        fixedScript: activeBaseline.fixedScript,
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

  function openImport(tab: 'import' | 'roster') {
    setImportTab(tab)
    setImportOpen(true)
  }

  function runFromBelow() {
    runTeam(state)
    glideTo(0)
  }

  return (
    <TooltipProvider>
      <div className="lab-page">
        <CalculatorHeader
          presetName={example ? presetName : ''}
          element={members[0].element}
          runtime={runtime}
          wasm={wasm}
          onPreset={loadPreset}
          onCompose={() => setSwapSlot('team')}
          onImport={openImport}
          onArchive={() => setArchiveOpen(true)}
          onHelp={() => setHelpOpen(true)}
        />
        <main>
          <div className={cn('lab-stage', curtain.shown && 'is-covered')}>
            <TeamCards
              db={shownDb}
              state={state}
              members={members}
              starts={starts}
              panelsState={panels}
              panelsExpanded={panelsExpanded}
              running={simulation.status === 'running'}
              covered={Boolean(curtain.shown)}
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
                setUpgradeSlot(slot)
                openReport('upgrades')
              }}
            />
            <CommandBar
              state={state}
              simulation={simulation}
              leadElement={members[0].element}
              phase={phase}
              runRef={runRef}
              example={example}
              staleLabel={staleLabel}
              previousDps={suggestion?.dps}
              onCompare={() => openReport('compare')}
              onSwap={setSwapSlot}
              missingSlots={missingSlots}
              onImport={() => openImport('import')}
              baselineDps={phase === 'ready' && reportTab !== 'compare' ? reference.dps : undefined}
              onEndComparison={unpinBaseline}
              findChar={findChar}
              onSettings={() => setSettingsOpen(true)}
              onReport={() => openReport('overview')}
              onRun={() => runTeam(state)}
              onCancel={() => {
                if (simulation.cancel()) toast.show(t('app.cancelled'))
              }}
              covered={Boolean(curtain.shown)}
              onShowProgress={curtain.dismissed ? curtain.restore : undefined}
            />
            <SearchTheatre
              members={members}
              shown={curtain.shown}
              finished={curtain.finished}
              onDismiss={curtain.dismiss}
            />
          </div>
          {!busy && (!result || isStale) && phase !== 'unchanged' && (
            <MobileRun
              runRef={runRef}
              label={t(phase ? 'compare.reoptCompare' : isStale ? 'cmd.rerunSim' : 'cmd.startSim')}
              onRun={runFromBelow}
              onUndo={teams.past.length ? handleUndo : undefined}
            />
          )}
          <section className="lab-details" aria-labelledby="party-title">
            <TeamToolbar
              hasAloy={state.team.some((m) => m.id === 'aloy')}
              expanded={teamOptionsOpen}
              onToggle={() => setTeamOptionsOpen(!teamOptionsOpen)}
              engineLabel={wasm ? (runtime.wasm.split ? t('party.wasmSplit') : t('party.wasm')) : ''}
              starts={starts}
              panelsExpanded={panelsExpanded}
              canUndo={teams.past.length > 0}
              onTier={applyTier}
              onEmpty={(empty) =>
                change(
                  { ...state, empty, emptyById: {} },
                  false,
                  t(empty ? 'toast.zeroEnergyOn' : 'toast.zeroEnergyOff'),
                )
              }
              onTogglePanels={() => {
                setPanelsExpanded(!panelsExpanded)
                if (!panelsExpanded) panels.request()
              }}
              onUndo={handleUndo}
              onSave={() => setSaveOpen(true)}
            />
            <TeamMechanics
              expanded={teamOptionsOpen}
              team={state.team}
              members={members}
              enemyCount={state.enemy.count}
              best={simulation.status === 'idle' ? freshResult?.best : null}
            />
            {teamOptionsOpen && (
              <TechniquePicker
                team={state.team}
                driver={state.driver}
                findChar={findChar}
                onChange={(id, technique) => {
                  const team = state.team.map((c) => (c.id === id ? { ...c, technique } : c))
                  change(
                    { ...state, team, driver: technique !== 'standard' ? id : state.driver },
                    false,
                    t('toast.updatedTechnique', { name: findChar(id).name }),
                  )
                }}
              />
            )}
          </section>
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

          <div ref={reportRef}>
            {(result || reportTab === 'upgrades' || (reference && reportTab === 'compare')) && (
              <ReportView
                tab={reportTab}
                setTab={selectTab}
                openTab={openReport}
                data={result}
                chars={simulation.members}
                catalog={db.characters}
                stale={isStale}
                staleLabel={staleLabel}
                onRefresh={busy ? undefined : runFromBelow}
                refreshLabel={t(phase ? 'compare.reoptCompare' : 'cmd.rerunSim')}
                baseline={phase === 'ready' ? activeBaseline : null}
                comparingPrevious={!!suggestion}
                currentSnapshot={currentSnapshot}
                fixedSnapshot={fixedSnapshot}
                onReverify={
                  activeBaseline?.script &&
                  activeBaseline.state &&
                  freshResult?.best.script &&
                  simulation.status !== 'running'
                    ? retestBoth
                    : null
                }
                reverifying={simulation.retesting}
                editor={
                  reference && (
                    <CompareBar
                      baseline={reference}
                      phase={phase}
                      builds={builds}
                      findChar={findChar}
                      changes={changes}
                      busy={busy}
                      onEdit={setEditSlot}
                      onSwap={setSwapSlot}
                      onSwapAB={activeBaseline?.state && freshResult ? swapWithBaseline : null}
                      onRun={() => runTeam(state)}
                      onUnpin={unpinBaseline}
                      onLoad={reference.state ? loadBaseline : null}
                      onFixedCompare={
                        canReuseBaselineRotation(reference, state, buildId, conditionsKey)
                          ? compareWithSameScript
                          : null
                      }
                    />
                  )
                }
                upgrades={
                  upgradeSlot !== null && (
                    <UpgradeComparePanel
                      key={state.team[upgradeSlot].id}
                      slot={upgradeSlot}
                      onSlotChange={setUpgradeSlot}
                      state={state}
                      db={shownDb}
                      busy={busy}
                      currentResult={freshResult}
                      conditionsKey={conditionsKey}
                      runEvaluate={client.evaluate}
                      runSimulate={client.simulate}
                      onApplyVariant={(team, label) =>
                        change({ ...state, team }, true, t('upgrade.toastApplied', { label }))
                      }
                    />
                  )
                }
              />
            )}
          </div>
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
          team={state.team}
          db={shownDb}
          defaultName={presetName ? localizePreset(presetName, locale) : gameText(partyLabel, locale)}
          result={freshResult}
          existingNames={library.saved.map((x) => x.name)}
          onSave={saveTeam}
        />

        <ArchiveDialog
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          list={library.saved}
          db={shownDb}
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
            openReport('compare')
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
            const saved = library.saveBuilds(entries)
            toast.show(saved ? t('toast.savedRoster', { count: entries.length }) : t('app.storageUnavailable'))
            return saved
          }}
          onDeleteRosterChar={library.deleteBuild}
          onClearRoster={library.clearRoster}
          onApplyToTeam={(team, opts, rosterSaved) => {
            const next = withParty(state, team, opts)
            change(next, true, t(rosterSaved ? 'toast.importedTeam' : 'toast.rosterFailed'))
          }}
          onAssignSlot={(slot, build) => {
            const name = findChar(build.id)?.name ?? build.id
            change(replaceMember(state, slot, build), false, t('toast.assignedSlot', { name, slot: slot + 1 }))
          }}
        />

        <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} db={shownDb} />

        <BattleSettingsDialog
          comparing={!!reference}
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          state={state}
          db={shownDb}
          onApply={(patch, andRun) => change({ ...state, ...patch }, andRun, t('toast.updatedSettings'))}
        />

        <CharacterPickerDialog
          comparing={!!reference}
          open={swapSlot !== null}
          onOpenChange={(isOpen) => !isOpen && setSwapSlot(null)}
          team={state.team}
          slotIndex={typeof swapSlot === 'number' ? swapSlot : 0}
          composing={swapSlot === 'team'}
          onCompose={() => setSwapSlot('team')}
          onPickTeam={(ids, preferRoster, andRun) => {
            const next = assembleParty(state, ids, db, preferRoster ? library.roster : {})
            if (!next || !change(next, andRun, t('compose.applied'))) return
            setSwapSlot(null)
            if (andRun) glideTo(0)
          }}
          db={shownDb}
          roster={library.roster}
          onPick={(build) => {
            if (typeof swapSlot !== 'number') return
            const swapped = build.id !== state.team[swapSlot].id
            const label = { slot: swapSlot + 1, name: findChar(build.id)?.name ?? '' }
            change(replaceMember(state, swapSlot, build), false, swapped ? t('app.replacedSlot', label) : '')
          }}
        />

        <CharacterEditDialog
          comparing={!!reference}
          open={editSlot !== null}
          onOpenChange={(isOpen) => !isOpen && setEditSlot(null)}
          initialSlot={editSlot ?? 0}
          roster={library.roster}
          example={example}
          loadPanel={client.panel}
          state={state}
          db={shownDb}
          onApplyTeam={(team, andRun, rosterBuilds) => {
            if (!change({ ...state, team }, andRun, t('toast.updatedBuild')) || !rosterBuilds.length) return
            const saved = library.saveBuilds(
              rosterBuilds.map((build) => ({
                id: build.id,
                build,
                source: t('app.customBuildSource'),
              })),
            )
            toast.show(
              saved ? t('toast.rosterUpdated', { count: rosterBuilds.length }) : t('toast.rosterFailed'),
              'undo',
            )
          }}
        />

        <PanelDetailDialog
          open={panelSlot !== null}
          onOpenChange={(isOpen) => !isOpen && setPanelSlot(null)}
          initialIndex={panelSlot}
          team={state.team}
          panels={panels.panels}
          db={shownDb}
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
      </div>
    </TooltipProvider>
  )
}
