import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Clock,
  Cpu,
  Layers,
  UserRound,
  Moon,
  Sun,
  Settings,
  BookOpen,
  Film,
  HelpCircle,
  Loader2,
  Pin,
  PinOff,
  Play,
  Repeat,
  RotateCcw,
  Save,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Square,
  Target,
  Upload,
  Wand2,
  Zap,
} from 'lucide-react'
import { createWasmClient } from '@/engine/wasm-client'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Alert } from '@/components/ui/alert'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { TeamCards } from '@/components/calculator/TeamCards'
import { ElementIcon } from '@/components/calculator/PartyArt'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { ReportView, DpsAreaChart, dominantDamageElement } from '@/components/calculator/ReportView'
import {
  ArchiveDialog,
  BattleSettingsDialog,
  CharacterPickerDialog,
  HelpDialog,
  SaveTeamDialog,
} from '@/components/calculator/TeamDialogs'
import { CharacterEditDialog } from '@/components/calculator/CharacterEditDialog'
import { PanelDetailDialog } from '@/components/calculator/PanelDetailDialog'
import { ImportDialog } from '@/components/calculator/ImportDialog'
import { ActionToast, type ToastMessage } from '@/components/common/ActionToast'
import { UpgradeCompareDialog } from '@/components/calculator/UpgradeCompareDialog'
import { formatConfigChange } from '@/components/calculator/CompareView'
import { useTheme } from '@/lib/theme'
import {
  LanguageSwitcher,
  getLocale,
  localizePreset,
  localizeReaction,
  localizeTechnique,
  localizeTier,
  translate,
  useDocumentTitle,
  useLocale,
  useT,
} from '@/lib/i18n'
import '@/lib/locales/dialogs'
import '@/lib/locales/compare'
import {
  buildCompareSnapshot,
  buildSummariesFromState,
  diffBuilds,
  type CompareSnapshot,
} from '../../../lib/compare.ts'
import { coverage, enablesStellarConduct } from '@public/mechanics.ts'
import { initial, presets, startFlags, techniques } from '@public/settings.ts'
import { dec, elementNames, fmt } from '@public/ui.ts'
import { parseImport } from '@public/importer.ts'
import { applyTeamTier, teamTierPresets } from '@public/quick-build.ts'
import '@/styles/shadcn.css'
import '@/styles/lab.css'
import '@/styles/rotation.css'

const store = 'teyvat.v1.'
// Planner changes can invalidate a cached winner even with the same Axis build.
export const simulationVersion = 4
const recordingName = '原片 · 六命冰神打桩'

function readStore(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(store + key)) ?? fallback
  } catch {
    return fallback
  }
}

function readSession(key, fallback) {
  try {
    return JSON.parse(sessionStorage.getItem(store + key)) ?? fallback
  } catch {
    return fallback
  }
}

export function makeBaselineSnapshot(
  result,
  members,
  partyLabel,
  conditionsKey,
  findChar,
  extra: { team?: any[]; db?: any; state?: any; label?: string; verified?: boolean; fixedScript?: boolean } = {},
) {
  const b = result.best
  const label =
    extra.label ??
    translate(getLocale(), 'baseline.name', {
      driver: findChar(b.driver)?.name ?? b.driver,
      party: partyLabel,
    })
  return buildCompareSnapshot(result, members, partyLabel, conditionsKey, findChar, {
    ...extra,
    label,
  })
}

export function isLastSimCompatible(cached: any, expectedStateKey: string, expectedBuildId = '') {
  if (!cached || cached.version !== simulationVersion || cached.stateKey !== expectedStateKey || !cached.result) {
    return false
  }
  return (
    !!expectedBuildId &&
    cached.result.buildId === expectedBuildId &&
    (cached.buildId ?? expectedBuildId) === expectedBuildId &&
    (cached.engineId ?? 'axis') === 'axis' &&
    cached.result.engineId === 'axis'
  )
}

export function hasBaselineEngineMismatch(baseline: any, result: any): boolean {
  if (!baseline || !result) return false
  if (baseline.engineId && result.engineId) {
    if (baseline.engineId !== result.engineId) return true
    if (baseline.buildId && result.buildId && baseline.buildId !== result.buildId) return true
    return false
  }
  return Boolean(baseline.engine && baseline.engine !== result.engine)
}

async function fetchPanel(input, signal) {
  const response = await fetch('/panel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error)
  return data
}

async function fetchEvaluate(payload, signal) {
  const response = await fetch('/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error)
  return data
}

async function fetchSimulationStream(targetState, signal, onProgress) {
  const response = await fetch('/simulate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
    },
    body: JSON.stringify(targetState),
    signal,
  })
  const ct = response.headers.get('content-type') || ''
  if (!response.ok) {
    const err = await response.json().catch(() => ({}))
    throw Error(err.error || translate(getLocale(), 'app.reqFailed', { status: response.status }))
  }
  if (!ct.includes('text/event-stream') || !response.body) {
    return response.json()
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finalResult = null
  let streamError = null

  const processChunk = (rawEvent) => {
    const lines = rawEvent.split('\n')
    let eventName = 'message'
    const dataLines = []
    for (const line of lines) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
    }
    if (!dataLines.length) return
    const payload = JSON.parse(dataLines.join('\n'))
    if (eventName === 'progress') onProgress?.(payload)
    else if (eventName === 'done') finalResult = payload
    else if (eventName === 'error') streamError = payload.error || translate(getLocale(), 'app.simFailed')
  }

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let sep
    while ((sep = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, sep)
      buffer = buffer.slice(sep + 2)
      if (chunk.trim()) processChunk(chunk)
    }
  }
  if (buffer.trim()) processChunk(buffer)
  if (streamError) throw Error(streamError)
  if (!finalResult) throw Error(translate(getLocale(), 'app.streamEnded'))
  return finalResult
}

function CalculatorApp({ db, recording, videoTeam, runtime, wasm }) {
  const [locale] = useLocale()
  const t = useT()
  useDocumentTitle('page.title.app')
  const [client] = useState(() =>
    wasm
      ? createWasmClient(runtime.wasm)
      : { panel: fetchPanel, simulate: fetchSimulationStream, evaluate: fetchEvaluate },
  )
  const switchUrl = new URL(location.href)
  if (wasm) switchUrl.searchParams.delete('engine')
  else switchUrl.searchParams.set('engine', 'wasm')
  const [state, setState] = useState(() => {
    if (videoTeam) return videoTeam
    const preset = new URLSearchParams(location.search).get('preset')
    if (preset === 'recording') return structuredClone(recording)
    if (preset && Object.hasOwn(presets, preset)) return initial(db, preset)
    return readStore('current', initial(db, '冰神双冰双雷'))
  })
  const [savedList, setSavedList] = useState(() => readStore('saved', []))
  const [roster, setRoster] = useState(() => readStore('roster', {}))
  const [baseline, setBaseline] = useState(() => readStore('baseline', null))

  // Preserve previous simulation result & its matching members so stale reports stay readable
  const [simPack, setSimPack] = useState(null) // { result, members, stateKey }
  const [simStatus, setSimStatus] = useState('idle') // 'idle' | 'running' | 'dirty' | 'error'
  const [simError, setSimError] = useState('')
  const [simProgress, setSimProgress] = useState(null)
  const [storageNotice, setStorageNotice] = useState('')

  // Undo / Redo & Toast
  const [undoStack, setUndoStack] = useState([])
  const [redoStack, setRedoStack] = useState([])
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [toastPaused, setToastPaused] = useState(false)
  const toastSeqRef = useRef(0)

  // Panels state: keep cards compact by default so simulation results stay above the fold
  const [panelsExpanded, setPanelsExpanded] = useState(false)
  const [panelsRequested, setPanelsRequested] = useState(false)
  const [panelsState, setPanelsState] = useState({ status: 'idle', panels: null, error: '' })
  const [panelRefreshNonce, setPanelRefreshNonce] = useState(0)

  // Dialogs state
  const [dark, toggleTheme] = useTheme()
  const [reportTab, setReportTab] = useState('compare')
  const [saveOpen, setSaveOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importTab, setImportTab] = useState('import')
  const [swapSlot, setSwapSlot] = useState(null)
  const [editSlot, setEditSlot] = useState(null)
  const [panelSlot, setPanelSlot] = useState(null)
  const [upgradeSlot, setUpgradeSlot] = useState<number | null>(null)
  const [reverifying, setReverifying] = useState(false)

  const simCtrlRef = useRef(null)
  const findChar = useCallback((id) => db.characters.find((c) => c.id === id), [db.characters])
  const members = useMemo(() => state.team.map((c) => findChar(c.id)), [state.team, findChar])
  const partyLabel = useMemo(() => members.map((c) => c.name).join(' / '), [members])
  const stateKey = useMemo(() => JSON.stringify(state), [state])
  const panelKey = useMemo(() => JSON.stringify(state.team), [state.team])
  const stateRef = useRef(state)
  stateRef.current = state

  const activeEngineId = 'axis'
  const activeBuildId = wasm ? runtime.wasm.buildId : runtime.buildId

  const recordingTeamKey = useMemo(() => JSON.stringify(recording.team), [recording.team])
  const isRecording = panelKey === recordingTeamKey

  const presetName = useMemo(() => {
    if (isRecording) return recordingName
    const names = Object.keys(presets).filter((k) => presets[k].join() === state.team.map((c) => c.id).join())
    if (names.length < 2) return names[0] ?? ''
    return names[+state.team[0].pieces.slice(2).every((p) => p.main === 'em')]
  }, [state.team, isRecording])

  const conditionsKey = useMemo(() => {
    const { level, count, particles, immune, res } = state.enemy
    return JSON.stringify([
      level,
      count,
      count > 1 ? (state.enemy.spacing ?? 1.5) : null,
      particles,
      immune,
      Object.keys(elementNames).map((k) => res[k]),
      state.duration,
      startFlags(state),
      state.delay,
      state.particleDelay ?? 100,
      state.polestarMs ?? 4000,
      !!state.deep,
      state.driver,
    ])
  }, [state])

  const showToast = useCallback((text: string, action?: 'undo' | 'redo') => {
    toastSeqRef.current += 1
    setToastPaused(false)
    setToast({ id: toastSeqRef.current, text, action })
  }, [])

  useEffect(() => {
    if (!toast || toastPaused) return
    const ms = toast.action ? 6000 : 4000
    const timer = setTimeout(() => setToast(null), ms)
    return () => clearTimeout(timer)
  }, [toast, toastPaused])

  function persistBaseline(next: CompareSnapshot | null) {
    if (!next) return persist('baseline', null)
    if (persist('baseline', next)) return true
    // Fallback without full state snapshot if browser storage is tight
    const { state: _state, ...lean } = next
    return persist('baseline', lean)
  }

  function persist(key, data) {
    try {
      if (data == null) localStorage.removeItem(store + key)
      else localStorage.setItem(store + key, JSON.stringify(data))
      setStorageNotice('')
      return true
    } catch {
      setStorageNotice(t('app.storageUnavailable'))
      return false
    }
  }

  function saveRosterEntries(entries) {
    setRoster((prev) => {
      const next = { ...prev }
      const now = Date.now()
      for (const { id, build: b, source } of entries) {
        if (!id || !b) continue
        next[id] = { build: structuredClone(b), source: source || t('app.customSource'), updatedAt: now }
      }
      persist('roster', next)
      return next
    })
  }

  // WASM remains cold until a preview or simulation is requested.
  useEffect(() => {
    if (!panelsRequested) return
    const ctrl = new AbortController()
    setPanelsState((prev) => ({ ...prev, status: 'loading', error: '' }))
    client
      .panel(stateRef.current, ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) {
          setPanelsState({ status: 'ready', panels: data.characters, error: '' })
        }
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) {
          setPanelSlot(null)
          setPanelsState((prev) => ({ ...prev, status: 'error', error: e.message }))
        }
      })
    return () => ctrl.abort()
  }, [client, panelsRequested, panelKey, panelRefreshNonce])

  const runSimulation = useCallback(
    async (targetState) => {
      simCtrlRef.current?.abort()
      const ctrl = (simCtrlRef.current = new AbortController())
      setSimStatus('running')
      setSimError('')
      setSimProgress({
        stage: 'start',
        label: wasm ? t('app.prepWasm') : t('app.prepSim'),
        done: 0,
        total: 1,
        bestDps: null,
        elapsedMs: 0,
      })
      const targetMembers = targetState.team.map((c) => findChar(c.id))
      const key = JSON.stringify(targetState)
      try {
        const data = await client.simulate(targetState, ctrl.signal, (ev) => {
          if (ctrl.signal.aborted) return
          setSimProgress(ev)
        })
        if (ctrl.signal.aborted) return
        setSimPack({ result: data, members: targetMembers, stateKey: key })
        setSimStatus('idle')
        setSimProgress(null)
        if (baseline) setReportTab('compare')
        try {
          sessionStorage.setItem(
            store + 'lastSim',
            JSON.stringify({
              version: simulationVersion,
              buildId: data.buildId ?? activeBuildId,
              engineId: data.engineId ?? activeEngineId,
              stateKey: key,
              result: data,
            }),
          )
        } catch {
          /* sessionStorage quota is non-critical */
        }
      } catch (e) {
        if (!ctrl.signal.aborted) {
          setSimStatus('error')
          setSimError(e.message)
          setSimProgress(null)
        }
      } finally {
        if (simCtrlRef.current === ctrl) simCtrlRef.current = null
      }
    },
    [client, wasm, findChar, activeBuildId, activeEngineId, baseline],
  )

  const runFixedCompare = useCallback(
    async (targetState, baseSnap: CompareSnapshot) => {
      if (!baseSnap?.script) return runSimulation(targetState)
      simCtrlRef.current?.abort()
      const ctrl = (simCtrlRef.current = new AbortController())
      setSimStatus('running')
      setSimError('')
      setSimProgress({
        stage: 'evaluate',
        label: t('compare.fixedCompare'),
        done: 0,
        total: 1,
        bestDps: null,
        elapsedMs: 0,
      })
      const targetMembers = targetState.team.map((c) => findChar(c.id))
      const key = JSON.stringify(targetState)
      const evalIterations = Math.min(160, Math.max(targetState.iterations ?? 48, baseSnap.iterations ?? 0))
      const evalInput = {
        ...targetState,
        iterations: evalIterations,
        ...(baseSnap.firstSeed != null ? { firstSeed: baseSnap.firstSeed } : {}),
      }
      try {
        const data = await client.evaluate(
          {
            input: evalInput,
            script: baseSnap.script,
            driver: baseSnap.driver,
            title: baseSnap.rotationTitle,
            verified: true,
          },
          ctrl.signal,
        )
        if (ctrl.signal.aborted) return
        setSimPack({ result: data, members: targetMembers, stateKey: key })
        setSimStatus('idle')
        setSimProgress(null)
        setReportTab('compare')
        if (wasm) setPanelsRequested(true)
      } catch (e) {
        if (!ctrl.signal.aborted) {
          setSimStatus('error')
          setSimError(e.message)
          setSimProgress(null)
        }
      } finally {
        if (simCtrlRef.current === ctrl) simCtrlRef.current = null
      }
    },
    [client, wasm, findChar, runSimulation, t],
  )

  const handleReverifyComparison = useCallback(async () => {
    if (!baseline?.script || !baseline?.state || !simPack?.result?.best?.script) return
    simCtrlRef.current?.abort()
    const ctrl = (simCtrlRef.current = new AbortController())
    setReverifying(true)
    setSimError('')
    try {
      const stateA = { ...baseline.state, iterations: 160 }
      delete stateA.firstSeed
      const stateB = { ...stateRef.current, iterations: 160 }
      delete stateB.firstSeed

      const [resA, resB] = await Promise.all([
        client.evaluate(
          {
            input: stateA,
            script: baseline.script,
            driver: baseline.driver,
            title: baseline.rotationTitle,
            verified: true,
          },
          ctrl.signal,
        ),
        client.evaluate(
          {
            input: stateB,
            script: simPack.result.best.script,
            driver: simPack.result.best.driver,
            title: simPack.result.best.title,
            order: simPack.result.best.order,
            verified: true,
          },
          ctrl.signal,
        ),
      ])
      if (ctrl.signal.aborted) return
      const membersA = stateA.team.map((c: any) => findChar(c.id))
      const partyA = membersA.map((m: any) => m?.name ?? '').join(' / ')
      const nextBaseline = makeBaselineSnapshot(resA, membersA, partyA, baseline.conditions, findChar, {
        team: stateA.team,
        db,
        state: baseline.state,
        label: baseline.names,
        verified: true,
        fixedScript: baseline.fixedScript,
      })
      setBaseline(nextBaseline)
      persistBaseline(nextBaseline)
      setSimPack({
        result: { ...resB, verified: true, fixedScript: simPack.result.fixedScript },
        members: stateB.team.map((c: any) => findChar(c.id)),
        stateKey: JSON.stringify(stateRef.current),
      })
      setSimStatus('idle')
      showToast(t('compare.toastReverified'))
    } catch (e: any) {
      if (!ctrl.signal.aborted) {
        setSimError(e.message || t('app.simFailed'))
      }
    } finally {
      if (simCtrlRef.current === ctrl) simCtrlRef.current = null
      setReverifying(false)
    }
  }, [baseline, simPack, client, findChar, db, t])

  function cancelSimulation() {
    if (!simCtrlRef.current) return
    simCtrlRef.current.abort()
    simCtrlRef.current = null
    setSimProgress(null)
    setSimStatus(simPack && simPack.stateKey === stateKey ? 'idle' : simPack ? 'dirty' : 'idle')
    showToast(t('app.cancelled'))
  }

  // Initial mount: restore cached result if matching, avoid auto-locking UI on heavy deep search
  useEffect(() => {
    const cached = readSession('lastSim', null)
    if (isLastSimCompatible(cached, stateKey, activeBuildId)) {
      setSimPack({ result: cached.result, members, stateKey })
      setSimStatus('idle')
    } else if (wasm) {
      setSimStatus('idle')
    } else if (state.deep && !videoTeam) {
      setSimStatus('dirty')
    } else {
      runSimulation(state)
    }
    return () => simCtrlRef.current?.abort()
  }, [])

  function commitChange(
    nextState,
    andRun = false,
    toastLabel = '',
    recordHistory = true,
    toastAction?: 'undo' | 'redo',
  ) {
    simCtrlRef.current?.abort()
    simCtrlRef.current = null
    setSimProgress(null)
    if (recordHistory) {
      setUndoStack((prev) => [...prev.slice(-19), state])
      setRedoStack([])
    }
    setState(nextState)
    if (persist('current', nextState)) {
      // Once edited, a shared example should reload the user's changes.
      const url = new URL(location.href)
      const preset = url.searchParams.get('preset')
      if (videoTeam || preset === 'recording' || Object.hasOwn(presets, preset)) {
        url.searchParams.delete('video')
        url.searchParams.delete('preset')
        history.replaceState(history.state, '', url)
      }
    }
    if (toastLabel) showToast(toastLabel, toastAction ?? (recordHistory ? 'undo' : undefined))
    if (andRun) {
      runSimulation(nextState)
    } else {
      setSimStatus('dirty')
      setSimError('')
    }
  }

  const handleUndo = useCallback(() => {
    if (!undoStack.length) return
    const prevState = undoStack[undoStack.length - 1]
    setUndoStack((s) => s.slice(0, -1))
    setRedoStack((s) => [...s.slice(-19), state])
    commitChange(prevState, false, t('app.undone'), false, 'redo')
  }, [undoStack, state])

  const handleRedo = useCallback(() => {
    if (!redoStack.length) return
    const nextState = redoStack[redoStack.length - 1]
    setRedoStack((s) => s.slice(0, -1))
    setUndoStack((s) => [...s.slice(-19), state])
    commitChange(nextState, false, t('app.redone'), false, 'undo')
  }, [redoStack, state])

  // Global Ctrl/Cmd+Z & Ctrl/Cmd+Shift+Z keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement as HTMLElement | null)?.isContentEditable)
        return
      if (editSlot !== null || settingsOpen || importOpen || saveOpen || archiveOpen) return
      e.preventDefault()
      if (e.shiftKey) handleRedo()
      else handleUndo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [handleUndo, handleRedo, editSlot, settingsOpen, importOpen, saveOpen, archiveOpen])

  function replaceMember(slotIndex, nextBuild, andRun = false, label = '') {
    const prev = state.team[slotIndex]
    const buildCopy = { ...nextBuild }
    if (prev.id === buildCopy.id && prev.technique) buildCopy.technique = prev.technique
    let nextDriver = state.driver
    if (prev.id === state.driver && buildCopy.id !== prev.id) nextDriver = ''
    let nextEmptyById = state.emptyById ? { ...state.emptyById } : undefined
    if (prev.id !== buildCopy.id && nextEmptyById) delete nextEmptyById[prev.id]
    const nextTeam = state.team.map((item, j) => (j === slotIndex ? buildCopy : item))
    commitChange(
      { ...state, team: nextTeam, driver: nextDriver, ...(nextEmptyById ? { emptyById: nextEmptyById } : {}) },
      andRun,
      label ||
        (prev.id !== buildCopy.id
          ? t('app.replacedSlot', { slot: slotIndex + 1, name: findChar(buildCopy.id)?.name ?? '' })
          : ''),
    )
  }

  function moveSlot(fromIdx, toIdx) {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= 4) return
    const nextTeam = [...state.team]
    const [moved] = nextTeam.splice(fromIdx, 1)
    nextTeam.splice(toIdx, 0, moved)
    commitChange({ ...state, team: nextTeam }, false, t('app.reordered'))
  }

  const result = simPack?.result ?? null
  const resultMembers = simPack?.members ?? members
  const resultElement = useMemo(
    () => (result ? dominantDamageElement(result.best, resultMembers) : ''),
    [result, resultMembers],
  )
  const isStale = Boolean(result) && (simStatus === 'dirty' || simPack?.stateKey !== stateKey)

  const currentSnapshot = useMemo(() => {
    if (!result) return null
    const labelParty = resultMembers.map((c) => c.name).join(' / ')
    return makeBaselineSnapshot(result, resultMembers, labelParty, conditionsKey, findChar, {
      team: !isStale ? state.team : undefined,
      db,
      state: !isStale ? state : undefined,
      verified: Boolean(result.verified),
      fixedScript: Boolean(result.fixedScript),
    })
  }, [result, resultMembers, conditionsKey, findChar, isStale, state, db])

  const canFixedCompare = useMemo(() => {
    if (!baseline?.script || !Array.isArray(baseline.characters) || baseline.characters.length !== 4) return false
    const aIds = new Set(baseline.characters.map((c: any) => c.id))
    return state.team.every((m: any) => aIds.has(m.id))
  }, [baseline, state.team])

  const pendingChangesSummary = useMemo(() => {
    if (!baseline?.builds) return []
    const curBuilds = buildSummariesFromState(state.team, members, db)
    if (!curBuilds) return []
    return diffBuilds(baseline.builds, curBuilds)
  }, [baseline, state.team, members, db])

  // Team mechanics tags
  const mechanicsInfo = useMemo(() => {
    const team = state.team.map((c) => ({
      ...findChar(c.id),
      unlocks: c.unlocks,
      cons: c.cons,
    }))
    const best = simStatus === 'idle' && !isStale ? result?.best : null
    const info = coverage(team, best)
    info.labels.push('Genshin Axis')
    if (state.enemy.count > 1 && info.reactions.some((r) => r.key === 'stellar-swirl')) {
      info.warnings.push(t('app.limit.swirl') + (locale === 'en' ? '.' : '。'))
    }
    return { info, best }
  }, [state, db, findChar, result, simStatus, isStale, locale])

  const starts = startFlags(state)
  const zerosCount = starts.filter(Boolean).length
  const zeroChecked = zerosCount === 4
  const zeroIndeterminate = zerosCount > 0 && zerosCount < 4
  const techSupports = state.team.filter((c) => techniques[c.id])

  const postSimNotices = useMemo(() => {
    if (simStatus !== 'idle' || !result || isStale) return []
    const msgs = []
    if (result.failed.length) {
      msgs.push(
        t('notice.failedCandidates', {
          count: result.failed.length,
          details: result.failed
            .map((x) => `${findChar(x.driver)?.name ?? x.driver} · ${x.title} ${x.error}`)
            .join(' / '),
        }),
      )
    }
    if (result.best.incomplete.length) {
      msgs.push(
        t('notice.incompleteChars', {
          names: result.best.incomplete.map((id) => findChar(id)?.name || id).join(locale === 'en' ? ', ' : '、'),
        }),
      )
    }
    if (baseline && baseline.conditions && baseline.conditions !== conditionsKey) {
      msgs.push(t('notice.diffConditions'))
    }
    if (hasBaselineEngineMismatch(baseline, result)) {
      const baseLabel = baseline.engine || baseline.engineId || t('notice.legacyEngine')
      msgs.push(t('notice.engineMismatch', { base: baseLabel, current: result.engine }))
    }
    return msgs
  }, [simStatus, result, isStale, baseline, conditionsKey, findChar, locale])

  const progressPct = simProgress?.total ? Math.min(100, Math.round((100 * simProgress.done) / simProgress.total)) : 0

  return (
    <TooltipProvider>
      <div className="lab-page">
        <div className="lab-mast">
          <header className="lab-header">
            <h1>
              <img src="/yuanzhou-dark.svg" alt={t('brand.name')} width="1178" height="632" />
            </h1>
            <Select
              value={presetName || '__custom__'}
              onValueChange={(val) => {
                if (val === '__custom__') return
                if (val === recordingName) {
                  commitChange(
                    structuredClone(recording),
                    true,
                    t('toast.loadedRecording', { name: localizePreset(recordingName, locale) }),
                  )
                  return
                }
                const next = initial(db, val)
                commitChange(
                  { ...state, team: next.team, emptyById: {}, driver: '' },
                  true,
                  t('toast.switchedPreset', { name: localizePreset(val, locale) }),
                )
              }}
            >
              <SelectTrigger size="sm" aria-label={t('nav.presetAria')} className="lab-preset">
                <ElementIcon element={members[0].element} />
                <SelectValue data-slot="select-value" placeholder={t('nav.customTeam')} />
              </SelectTrigger>
              <SelectContent>
                {!presetName && (
                  <SelectItem value="__custom__" disabled>
                    {t('nav.customTeam')}
                  </SelectItem>
                )}
                <SelectItem value={recordingName}>{localizePreset(recordingName, locale)}</SelectItem>
                {Object.keys(presets).map((k) => (
                  <SelectItem key={k} value={k}>
                    {localizePreset(k, locale)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <nav aria-label={t('nav.toolsAria')}>
              <button
                type="button"
                aria-label={t('nav.roster')}
                title={t('nav.rosterTitle')}
                onClick={() => {
                  setImportTab('roster')
                  setImportOpen(true)
                }}
              >
                <UserRound />
                <span>{t('nav.roster')}</span>
              </button>
              <button
                type="button"
                aria-label={t('nav.myTeams')}
                title={t('nav.myTeams')}
                onClick={() => setArchiveOpen(true)}
              >
                <Layers />
                <span>{t('nav.myTeams')}</span>
              </button>
              <LanguageSwitcher variant="nav" />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label={t('nav.settings')} title={t('nav.settings')}>
                    <Settings />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onSelect={() => setSaveOpen(true)}>
                    <Save />
                    {t('nav.saveTeam')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      setImportTab('import')
                      setImportOpen(true)
                    }}
                  >
                    <Upload />
                    {t('nav.importBuild')}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={!undoStack.length} onSelect={handleUndo}>
                    <RotateCcw />
                    {t('common.undo')}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {runtime.wasm && runtime.mode === 'native' && (
                    <DropdownMenuItem asChild>
                      <a href={switchUrl.href}>
                        <Cpu />
                        {wasm ? t('nav.switchToNative') : t('nav.switchToWasm')}
                      </a>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem asChild>
                    <a href="/video.html">
                      <BookOpen />
                      {t('nav.videoAudit')}
                    </a>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <a href="/recording.html">
                      <Film />
                      {t('nav.recordingAudit')}
                    </a>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setHelpOpen(true)}>
                    <HelpCircle />
                    {t('nav.help')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={toggleTheme}>
                    {dark ? <Sun /> : <Moon />}
                    {dark ? t('theme.toLight') : t('theme.toDark')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </nav>
          </header>
        </div>
        <main>
          <section className="lab-details" aria-labelledby="party-title">
            <div className="lab-team-tools flex flex-wrap items-center gap-3 mb-3">
              <h2 id="party-title">{t('party.title')}</h2>
              {wasm && (
                <Badge variant="muted">
                  <Cpu />
                  {runtime.wasm.split ? t('party.wasmSplit') : t('party.wasm')}
                </Badge>
              )}
              {/* Team-wide standard tier preset */}
              <div className="w-[9.6875rem] sm:w-[10.9375rem]">
                <Select
                  value=""
                  onValueChange={(tierId) => {
                    if (!tierId) return
                    const tier = teamTierPresets.find((tItem) => tItem.id === tierId)
                    const nextTeam = applyTeamTier(state.team, tierId, db)
                    commitChange(
                      { ...state, team: nextTeam },
                      false,
                      t('toast.appliedTier', { label: localizeTier(tierId, tier?.label ?? tierId, locale) }),
                    )
                  }}
                >
                  <SelectTrigger size="sm" aria-label={t('party.tierAria')} className="text-xs">
                    <Sparkles className="size-3.5 text-primary shrink-0" />
                    <SelectValue>{t('party.tierPlaceholder')}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {teamTierPresets.map((tier) => (
                      <SelectItem key={tier.id} value={tier.id}>
                        {localizeTier(tier.id, tier.label, locale)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <label
                title={t('party.zeroTitle')}
                className="flex cursor-pointer items-center gap-2 text-[0.8125rem] text-foreground/85 whitespace-nowrap select-none"
              >
                <Switch
                  aria-label={t('party.zeroAria')}
                  checked={zeroChecked}
                  indeterminate={zeroIndeterminate}
                  onCheckedChange={(checked) => {
                    commitChange({ ...state, empty: checked, emptyById: {} }, true)
                  }}
                />
                <span>{zeroIndeterminate ? t('party.zeroPartial', { count: zerosCount }) : t('party.zeroLabel')}</span>
              </label>
              <div className="ml-auto flex items-center gap-1.5">
                <Button
                  variant={panelsExpanded ? 'secondary' : 'outline'}
                  size="sm"
                  aria-pressed={panelsExpanded}
                  title={t('party.togglePanelsTitle')}
                  aria-label={panelsExpanded ? t('party.collapsePanels') : t('party.expandPanels')}
                  onClick={() => {
                    const next = !panelsExpanded
                    setPanelsExpanded(next)
                    if (next) setPanelsRequested(true)
                  }}
                >
                  <SlidersHorizontal className="size-3.5" />
                  <span className="hidden sm:inline">
                    {panelsExpanded ? t('party.collapsePanels') : t('party.expandPanels')}
                  </span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!undoStack.length}
                  title={t('party.undoTitle')}
                  aria-label={t('common.undo')}
                  onClick={handleUndo}
                >
                  <RotateCcw className="size-3.5" />
                  <span className="hidden sm:inline">{t('common.undo')}</span>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setSaveOpen(true)}>
                  <Save className="size-4" />
                  {t('nav.saveTeam')}
                </Button>
              </div>
            </div>

            <TeamCards
              db={db}
              state={state}
              members={members}
              starts={starts}
              panelsState={panelsState}
              panelsExpanded={panelsExpanded}
              onEdit={(slot) => setEditSlot(slot)}
              onSwap={setSwapSlot}
              onMove={moveSlot}
              onPanel={(slot) => {
                setPanelsRequested(true)
                setPanelSlot(slot)
              }}
              onRetry={() => {
                setPanelsRequested(true)
                setPanelRefreshNonce((n) => n + 1)
              }}
              onUpgrade={(slot) => {
                setPanelsRequested(true)
                setUpgradeSlot(slot)
              }}
            />

            {/* Team Mechanics */}
            <section aria-label={t('party.mechanicsAria')} className="mt-3 space-y-2">
              {(mechanicsInfo.info.labels.length > 0 || mechanicsInfo.info.reactions.length > 0) && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs">
                  <b className="font-semibold text-foreground">{t('party.mechanics')}</b>
                  {mechanicsInfo.info.labels.map((label, idx) => {
                    const inactive = label.includes('未') || label.includes('缺少')
                    return (
                      <Badge key={idx} variant={inactive ? 'muted' : 'default'}>
                        {label}
                      </Badge>
                    )
                  })}
                  {mechanicsInfo.info.reactions.map(({ key, mean }) => {
                    const countText = !mechanicsInfo.best
                      ? t('party.reactionCanTrigger')
                      : mean > 0
                        ? t('party.reactionAvg', { val: mean < 0.05 ? t('party.reactionLt01') : dec(mean) })
                        : t('party.reactionNone')
                    return (
                      <Badge key={key} variant={mean === 0 ? 'muted' : 'default'}>
                        {localizeReaction(key, locale)} · {countText}
                      </Badge>
                    )
                  })}
                </div>
              )}
              {mechanicsInfo.info.warnings.map((w, i) => (
                <Alert key={i} variant="warning" className="py-2 text-xs">
                  {w}
                </Alert>
              ))}
            </section>

            {/* Techniques */}
            {techSupports.length > 0 && (
              <Card className="mt-3 px-4 py-3 space-y-2.5">
                {techSupports.map((c) => {
                  const name = findChar(c.id).name
                  const other = state.driver && state.driver !== c.id
                  const description =
                    c.id === 'mavuika'
                      ? t('tech.desc.mavuika')
                      : c.technique === 'fiveThree'
                        ? t('tech.desc.skirkFiveThree')
                        : t('tech.desc.skirkChargeCancel')
                  return (
                    <div key={c.id} className="flex flex-wrap items-center gap-3">
                      <span className="text-[0.8125rem] font-semibold whitespace-nowrap">
                        {t('tech.title', { name })}
                      </span>
                      <div className="w-56">
                        <Select
                          value={c.technique ?? 'standard'}
                          onValueChange={(val) => {
                            const nextTeam = state.team.map((item) =>
                              item.id === c.id ? { ...item, technique: val } : item,
                            )
                            const nextDriver = val !== 'standard' ? c.id : state.driver
                            commitChange({ ...state, team: nextTeam, driver: nextDriver }, true)
                          }}
                        >
                          <SelectTrigger
                            size="sm"
                            aria-label={t('tech.title', { name })}
                            className="text-primary font-medium"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.entries<string>(techniques[c.id]).map(([k, label]) => (
                              <SelectItem key={k} value={k}>
                                {localizeTechnique(c.id, k, label, locale)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {other ? t('tech.currentDriver', { name: findChar(state.driver).name }) : ''}
                        {description}
                        {t('tech.autoDriver', { name })}
                      </span>
                    </div>
                  )
                })}
              </Card>
            )}
          </section>
          <div className="lab-command-bar">
            <div className="lab-command">
              <button
                type="button"
                className="lab-conditions"
                onClick={() => setSettingsOpen(true)}
                title={t('cmd.battleSettingsTitle', { level: state.enemy.level, count: state.enemy.count })}
              >
                <span>
                  <Settings />
                  {t('cmd.battleSettings')}
                </span>
                <span>
                  <Target />
                  {['', t('cmd.target1'), t('cmd.target2'), t('cmd.target3')][state.enemy.count]}
                  {state.enemy.count > 1 && t('cmd.spacing', { spacing: state.enemy.spacing ?? 1.5 })}
                </span>
                <span>
                  <Clock />
                  {t('cmd.seconds', { duration: state.duration })}
                  {state.polestarMs && state.polestarMs !== 4000 && enablesStellarConduct(state.team)
                    ? t('cmd.polestar', { ms: state.polestarMs })
                    : ''}
                </span>
                <span>
                  <Repeat />
                  {t('cmd.iterations', { count: state.iterations })}
                </span>
                <span>
                  <Wand2 />
                  {state.driver
                    ? t('cmd.driverMode', { name: findChar(state.driver).name })
                    : state.deep
                      ? t('cmd.deepMode')
                      : t('cmd.autoMode')}
                </span>
              </button>
              <button
                type="button"
                className="lab-dps"
                disabled={!result}
                title={t('cmd.viewContrib')}
                onClick={() => setReportTab('compare')}
              >
                <span>{isStale ? t('cmd.lastDps') : t('cmd.avgDps')}</span>
                <strong>{result ? fmt(result.best.dps) : '—'}</strong>
                {result &&
                  baseline?.dps > 0 &&
                  (() => {
                    const diff = result.best.dps / baseline.dps - 1
                    return (
                      <em
                        className={cn(
                          'lab-dps-diff',
                          Math.abs(diff) < 0.0005
                            ? 'text-muted-foreground'
                            : diff < 0
                              ? 'text-[var(--danger)]'
                              : 'text-[var(--positive)]',
                        )}
                      >
                        {diff > 0.0005 ? '+' : ''}
                        {(diff * 100).toFixed(1)}%
                      </em>
                    )
                  })()}
                {result && <DpsAreaChart best={result.best} element={resultElement} compact />}
              </button>
              {simStatus === 'running' ? (
                <button type="button" className="lab-start" onClick={cancelSimulation}>
                  <Square />
                  {t('cmd.cancelSim')}
                </button>
              ) : (
                <button type="button" className="lab-start" onClick={() => runSimulation(state)}>
                  <Play />
                  {baseline ? t('compare.reoptCompare') : isStale ? t('cmd.rerunSim') : t('cmd.startSim')}
                </button>
              )}
            </div>
          </div>

          {/* Compare-first A / B Strip */}
          <div className="lab-compare-wrap">
            <div className="lab-compare-bar">
              {baseline ? (
                <>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                    <Badge variant="secondary" className="shrink-0 gap-1 font-semibold text-primary">
                      <Scale className="size-3" />
                      {t('compare.baselineLabel')}
                    </Badge>
                    <strong className="tabular-nums text-sm text-foreground">{fmt(baseline.dps)} DPS</strong>
                    <span className="truncate text-muted-foreground max-w-[20rem]" title={baseline.names}>
                      {baseline.names}
                    </span>
                    {pendingChangesSummary.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1">
                        {pendingChangesSummary.slice(0, 3).map((item) =>
                          item.changes.slice(0, 2).map((chg, idx) => (
                            <span
                              key={`${item.charId}-${idx}`}
                              className="inline-flex items-center gap-1 rounded border border-[var(--info-border)] bg-[var(--info-soft)] px-1.5 py-0.5 text-[0.6875rem] text-primary"
                            >
                              <b>{item.charName}</b>
                              <span>{formatConfigChange(chg, t)}</span>
                            </span>
                          )),
                        )}
                      </div>
                    ) : (
                      isStale && (
                        <span className="text-[0.6875rem] text-muted-foreground">{t('compare.pendingDiff')}</span>
                      )
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {canFixedCompare && (
                      <Button
                        size="xs"
                        variant={isStale ? 'default' : 'outline'}
                        disabled={simStatus === 'running' || reverifying}
                        title={t('compare.fixedCompareTitle')}
                        onClick={() => runFixedCompare(state, baseline)}
                      >
                        <Zap className="size-3" />
                        {t('compare.fixedCompare')}
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={simStatus === 'running' || reverifying}
                      onClick={() => setUpgradeSlot(0)}
                    >
                      <Sparkles className="size-3" />
                      {t('compare.upgradeBtn')}
                    </Button>
                    {baseline.state && (
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={simStatus === 'running' || reverifying}
                        onClick={() => {
                          commitChange(structuredClone(baseline.state), false, t('compare.toastLoadedA'))
                        }}
                      >
                        <RotateCcw className="size-3" />
                        {t('compare.loadA')}
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="ghost"
                      disabled={reverifying}
                      onClick={() => {
                        setBaseline(null)
                        persistBaseline(null)
                      }}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <PinOff className="size-3" />
                      {t('compare.unpinA')}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
                    <Scale className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate">{t('compare.emptyTitle')}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {result && !isStale && currentSnapshot && (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={simStatus === 'running'}
                        onClick={() => {
                          setBaseline(currentSnapshot)
                          persistBaseline(currentSnapshot)
                          setReportTab('compare')
                          showToast(t('compare.toastPinnedA'))
                        }}
                      >
                        <Pin className="size-3" />
                        {t('compare.pinAsA')}
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={simStatus === 'running'}
                      onClick={() => setUpgradeSlot(0)}
                    >
                      <Sparkles className="size-3" />
                      {t('compare.upgradeBtn')}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
          {isRecording && (
            <p className="lab-recording-note text-xs text-muted-foreground">
              {t('cmd.recordingNote')}
              <a href="/recording.html" className="ml-1 text-primary underline underline-offset-2">
                {t('cmd.recordingLink')}
              </a>
            </p>
          )}

          {/* Status Notices & Live Progress */}
          <div role="status" aria-live="polite" className="lab-notices space-y-3">
            {storageNotice && <Alert variant="destructive">{storageNotice}</Alert>}

            {simStatus === 'running' && (
              <Card className="mb-4 px-5 py-4 space-y-2.5 border-primary/35">
                <div className="flex flex-wrap items-center gap-2.5 text-sm font-medium text-primary">
                  <Loader2 className="size-4 animate-spin shrink-0" />
                  <span>{simProgress?.label || t('cmd.computing')}</span>
                  {simProgress?.total > 0 && (
                    <span className="text-xs text-muted-foreground">
                      ({simProgress.done} / {simProgress.total})
                    </span>
                  )}
                  {simProgress?.bestDps != null && (
                    <Badge className="ml-auto">{t('cmd.bestSoFar', { dps: fmt(simProgress.bestDps) })}</Badge>
                  )}
                  {simProgress?.elapsedMs != null && (
                    <span className="text-xs text-muted-foreground">{(simProgress.elapsedMs / 1000).toFixed(1)}s</span>
                  )}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-200"
                    style={{ width: `${Math.max(5, progressPct)}%` }}
                  />
                </div>
                <div className="text-xs text-muted-foreground">
                  {t('cmd.progressHint', { iterations: state.iterations, duration: state.duration })}
                </div>
              </Card>
            )}

            {simStatus === 'error' && (
              <Alert variant="destructive" className="mb-4">
                {t('cmd.simError', { error: simError })}
              </Alert>
            )}

            {postSimNotices.length > 0 && (
              <Alert variant="warning" className="mb-4">
                {postSimNotices.join(' ')}
              </Alert>
            )}
          </div>

          {/* Simulation Report (preserved while dirty/running so user keeps context) */}
          {result && (
            <div className={cn(isStale && 'opacity-70 transition-opacity')}>
              <ReportView
                tab={reportTab}
                setTab={setReportTab}
                data={result}
                chars={resultMembers}
                baseline={baseline}
                currentSnapshot={currentSnapshot}
                onToggleBaseline={() => {
                  if (baseline) {
                    setBaseline(null)
                    persistBaseline(null)
                    showToast(t('toast.unpinnedBaseline'))
                  } else if (currentSnapshot) {
                    setBaseline(currentSnapshot)
                    persistBaseline(currentSnapshot)
                    showToast(t('toast.pinnedBaseline', { name: currentSnapshot.names }))
                  }
                }}
                onPinBaseline={() => {
                  if (!currentSnapshot) return
                  setBaseline(currentSnapshot)
                  persistBaseline(currentSnapshot)
                  showToast(t('compare.toastPinnedA'))
                }}
                onClearBaseline={() => {
                  setBaseline(null)
                  persistBaseline(null)
                  showToast(t('toast.unpinnedBaseline'))
                }}
                onLoadBaseline={
                  baseline?.state
                    ? () => commitChange(structuredClone(baseline.state), false, t('compare.toastLoadedA'))
                    : null
                }
                onSwapAB={
                  baseline?.state && currentSnapshot?.state
                    ? () => {
                        const prevA = baseline
                        const nextA = currentSnapshot
                        setBaseline(nextA)
                        persistBaseline(nextA)
                        commitChange(structuredClone(prevA.state), true, t('compare.toastSwapped'))
                      }
                    : null
                }
                onReverify={
                  baseline?.script && baseline?.state && result?.best?.script && !isStale
                    ? handleReverifyComparison
                    : null
                }
                reverifying={reverifying}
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

        {/* Dialogs */}
        <SaveTeamDialog
          open={saveOpen}
          onOpenChange={setSaveOpen}
          defaultName={presetName || partyLabel}
          result={!isStale ? result : null}
          existingNames={savedList.map((x) => x.name)}
          onSave={(name, mode) => {
            const snap =
              !isStale && result
                ? makeBaselineSnapshot(result, resultMembers, partyLabel, conditionsKey, findChar, {
                    team: state.team,
                    db,
                    state,
                    verified: Boolean(result.verified),
                    fixedScript: Boolean(result.fixedScript),
                  })
                : null
            const entry = {
              name,
              state,
              dps: snap?.dps,
              summary: snap,
              names: partyLabel,
              savedAt: Date.now(),
            }
            const next =
              mode === 'overwrite' ? savedList.map((x) => (x.name === name ? entry : x)) : [entry, ...savedList]
            if (persist('saved', next)) {
              setSavedList(next)
              setSaveOpen(false)
              showToast(t('toast.savedArchive', { name }))
            }
          }}
        />

        <ArchiveDialog
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          list={savedList}
          onSaveCurrent={() => {
            setArchiveOpen(false)
            setSaveOpen(true)
          }}
          onLoad={(loadedState) => commitChange(loadedState, true, t('toast.loadedArchive'))}
          onDelete={(idx) => {
            const removed = savedList[idx]
            const next = savedList.filter((_, i) => i !== idx)
            if (persist('saved', next)) {
              setSavedList(next)
              if (removed?.name) showToast(t('toast.deletedArchive', { name: removed.name }))
            }
          }}
          onRename={(idx, nextName) => {
            const next = savedList.map((item, i) => (i === idx ? { ...item, name: nextName } : item))
            if (persist('saved', next)) {
              setSavedList(next)
              showToast(t('toast.renamedArchive', { name: nextName }))
            }
          }}
          onPinBaseline={(item) => {
            const next = item.summary ?? { names: item.name, dps: item.dps }
            setBaseline(next)
            persistBaseline(next)
            setReportTab('compare')
            showToast(t('toast.pinnedBaseline', { name: item.name }))
          }}
          onImportArchives={(entries) => {
            const next = [...entries, ...savedList]
            if (persist('saved', next)) setSavedList(next)
          }}
        />

        <ImportDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          initialTab={importTab}
          db={db}
          team={state.team}
          roster={roster}
          onSaveRoster={(entries) => {
            saveRosterEntries(entries)
            showToast(t('toast.savedRoster', { count: entries.length }))
          }}
          onDeleteRosterChar={(id) => {
            setRoster((prev) => {
              const next = { ...prev }
              delete next[id]
              persist('roster', next)
              return next
            })
          }}
          onClearRoster={() => {
            setRoster({})
            persist('roster', {})
          }}
          onApplyToTeam={(nextTeam, opts) => {
            const patch: Record<string, any> = { team: nextTeam, driver: '' }
            if (opts?.duration) patch.duration = opts.duration
            if (opts?.empty != null) {
              patch.empty = opts.empty
              patch.emptyById = {}
            }
            if (opts?.enemyLevel) {
              patch.enemy = { ...state.enemy, level: opts.enemyLevel }
            }
            commitChange({ ...state, ...patch }, true, t('toast.importedTeam'))
          }}
          onAssignSlot={(slotIdx, buildObj) => {
            replaceMember(
              slotIdx,
              buildObj,
              false,
              t('toast.assignedSlot', { name: findChar(buildObj.id)?.name ?? buildObj.id, slot: slotIdx + 1 }),
            )
          }}
        />

        <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} db={db} />

        <BattleSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          state={state}
          db={db}
          onApply={(patch, andRun) => commitChange({ ...state, ...patch }, andRun, t('toast.updatedSettings'))}
        />

        <CharacterPickerDialog
          open={swapSlot !== null}
          onOpenChange={(isOpen) => !isOpen && setSwapSlot(null)}
          team={state.team}
          slotIndex={swapSlot ?? 0}
          db={db}
          roster={roster}
          onPick={(nextBuild) => replaceMember(swapSlot, nextBuild, false)}
        />

        <CharacterEditDialog
          open={editSlot !== null}
          onOpenChange={(isOpen) => !isOpen && setEditSlot(null)}
          initialSlot={editSlot ?? 0}
          loadPanel={client.panel}
          state={state}
          db={db}
          onApplyTeam={(nextTeam, andRun) => {
            // Auto-save edited characters to local roster for future swaps
            const changedEntries = nextTeam
              .filter((b, idx) => JSON.stringify(b) !== JSON.stringify(state.team[idx]))
              .map((b) => ({ id: b.id, build: b, source: t('app.customBuildSource') }))
            if (changedEntries.length) saveRosterEntries(changedEntries)
            commitChange({ ...state, team: nextTeam }, andRun, t('toast.updatedBuild'))
          }}
        />

        <PanelDetailDialog
          open={panelSlot !== null}
          onOpenChange={(isOpen) => !isOpen && setPanelSlot(null)}
          initialIndex={panelSlot}
          team={state.team}
          panels={panelsState.panels}
          db={db}
          onEditMember={(idx) => setEditSlot(idx)}
        />

        <ActionToast
          toast={toast}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onDismiss={() => setToast(null)}
          onPauseChange={setToastPaused}
        />

        <UpgradeCompareDialog
          open={upgradeSlot !== null}
          onOpenChange={(isOpen) => !isOpen && setUpgradeSlot(null)}
          initialSlot={upgradeSlot ?? 0}
          state={state}
          db={db}
          currentResult={!isStale ? result : null}
          conditionsKey={conditionsKey}
          runEvaluate={client.evaluate}
          runSimulate={client.simulate}
          onApplyVariant={(nextTeam, label) => {
            commitChange({ ...state, team: nextTeam }, true, t('upgrade.toastApplied', { label }))
          }}
          onInspectDiff={(baseSnap, variantResult, variantState, variantMembers) => {
            setBaseline(baseSnap)
            persistBaseline(baseSnap)
            const key = JSON.stringify(variantState)
            setUndoStack((prev) => [...prev.slice(-19), state])
            setRedoStack([])
            setState(variantState)
            persist('current', variantState)
            setSimPack({ result: variantResult, members: variantMembers, stateKey: key })
            setSimStatus('idle')
            setSimError('')
            setReportTab('compare')
          }}
        />
      </div>
    </TooltipProvider>
  )
}

async function boot() {
  const [db, recording, runtime] = await Promise.all([
    fetch('/catalog.json?calculator').then((r) => r.json()),
    fetch('/recording-team.json').then((r) => r.json()),
    fetch('/runtime.json')
      .then((r) => r.json())
      .catch(() => null),
  ])
  const wasm = runtime?.mode === 'wasm' || new URLSearchParams(location.search).get('engine') === 'wasm'
  if (!runtime || runtime.error || (wasm && !runtime.wasm)) {
    document.getElementById('root').textContent =
      runtime?.error ||
      (wasm ? translate(getLocale(), 'boot.wasmUnavailable') : translate(getLocale(), 'boot.runtimeError'))
    return
  }
  let videoTeam = null
  const videoId = new URLSearchParams(location.search).get('video')
  if (videoId && /^(ice|danica|swirl)$/.test(videoId)) {
    try {
      const txt = await fetch(`/video-${videoId}.txt`).then((r) => (r.ok ? r.text() : ''))
      if (txt) {
        const parsed = parseImport(txt, db)
        if (parsed.characters.length === 4) {
          const base = initial(db)
          videoTeam = {
            ...base,
            team: parsed.characters.map((c) => c.build),
            duration: parsed.options?.duration ?? base.duration,
            empty: parsed.options?.empty ?? base.empty,
            enemy: { ...base.enemy, level: parsed.options?.enemyLevel ?? base.enemy.level },
          }
        }
      }
    } catch {
      /* fallback to default */
    }
  }
  createRoot(document.getElementById('root')).render(
    <CalculatorApp db={db} recording={recording} videoTeam={videoTeam} runtime={runtime} wasm={wasm} />,
  )
}

if (typeof document !== 'undefined') {
  boot()
}
