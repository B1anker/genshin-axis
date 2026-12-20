import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ChevronRight,
  Clock,
  FolderOpen,
  HelpCircle,
  Loader2,
  Pencil,
  Play,
  Repeat,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Square,
  Target,
  Upload,
  Wand2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Alert } from '@/components/ui/alert'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { GearImage, StatGrid } from '@/components/common/GenshinMedia'
import { ReportView } from '@/components/calculator/ReportView'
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
import { ThemeToggleButton } from '@/lib/theme'
import { coverage, enablesStellarConduct } from '@public/mechanics.ts'
import { usesExtension } from '@public/roster.ts'
import { initial, presets, startFlags, techniques } from '@public/settings.ts'
import { dec, elementNames, fmt, reactions } from '@public/ui.ts'
import { parseImport } from '@public/importer.ts'
import { applyTeamTier, teamTierPresets } from '@public/quick-build.ts'
import '@/styles/shadcn.css'

const store = 'teyvat.v1.'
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

const abbreviated = name => name.replace('元素)', '）').replace(' (', '（')

function makeBaselineSnapshot(result, members, partyLabel, conditionsKey, findChar) {
  const b = result.best
  return {
    names: `${findChar(b.driver)?.name ?? b.driver}站场 · ${partyLabel}`,
    dps: b.dps,
    total: b.total,
    q1: b.q1,
    q3: b.q3,
    duration: b.duration,
    bucketFrames: b.bucketFrames,
    damage: b.damage,
    characters: b.characters.map((c, idx) => ({
      id: c.id,
      name: members[idx]?.name ?? c.id,
      dps: c.dps,
      field: c.field,
      burst: c.actions?.burst ?? 0,
      reactions: c.reactions,
    })),
    conditions: conditionsKey,
    engine: result.engine,
  }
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
    throw Error(err.error || `请求失败 (${response.status})`)
  }
  if (!ct.includes('text/event-stream') || !response.body) {
    return response.json()
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finalResult = null
  let streamError = null

  const processChunk = rawEvent => {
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
    else if (eventName === 'error') streamError = payload.error || '模拟失败'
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
  if (!finalResult) throw Error('模拟流提前结束，未收到完整结果')
  return finalResult
}

function MemberPortraitImg({ char }) {
  const [hidden, setHidden] = useState(false)
  if (hidden) return null
  const src = char.image || `/icons/characters/${char.icon}.png`
  return (
    <img
      className="face pointer-events-none absolute -right-2 -bottom-2.5 w-[54%] max-w-[151px] transition-transform duration-200 group-hover:scale-105 drop-shadow-[0_4px_5px_rgba(43,51,65,0.12)]"
      alt=""
      src={src}
      onError={() => setHidden(true)}
    />
  )
}

function CalculatorApp({ db, recording, videoTeam }) {
  const [state, setState] = useState(() => {
    if (videoTeam) return videoTeam
    const fromRecording = new URLSearchParams(location.search).get('preset') === 'recording'
    return fromRecording ? structuredClone(recording) : readStore('current', initial(db))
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
  const [toast, setToast] = useState(null) // { text, canUndo }
  const toastTimerRef = useRef(null)

  // Panels state
  const [panelsState, setPanelsState] = useState({ status: 'loading', panels: null, error: '' })
  const [panelRefreshNonce, setPanelRefreshNonce] = useState(0)

  // Drag reorder state
  const [dragIdx, setDragIdx] = useState(null)

  // Dialogs state
  const [saveOpen, setSaveOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importTab, setImportTab] = useState('import')
  const [swapSlot, setSwapSlot] = useState(null)
  const [editSlot, setEditSlot] = useState(null)
  const [panelSlot, setPanelSlot] = useState(null)

  const simCtrlRef = useRef(null)
  const findChar = useCallback(id => db.characters.find(c => c.id === id), [db.characters])
  const findSet = useCallback(id => db.sets.find(s => s.id === id), [db.sets])
  const members = useMemo(() => state.team.map(c => findChar(c.id)), [state.team, findChar])
  const partyLabel = useMemo(() => members.map(c => c.name).join(' / '), [members])
  const stateKey = useMemo(() => JSON.stringify(state), [state])
  const panelKey = useMemo(() => JSON.stringify(state.team), [state.team])
  const stateRef = useRef(state)
  stateRef.current = state

  const recordingTeamKey = useMemo(() => JSON.stringify(recording.team), [recording.team])
  const isRecording = panelKey === recordingTeamKey

  const presetName = useMemo(() => {
    if (isRecording) return recordingName
    const names = Object.keys(presets).filter(
      k => presets[k].join() === state.team.map(c => c.id).join()
    )
    if (names.length < 2) return names[0] ?? ''
    return names[+state.team[0].pieces.slice(2).every(p => p.main === 'em')]
  }, [state.team, isRecording])

  const conditionsKey = useMemo(() => {
    const { level, count, particles, immune, res } = state.enemy
    return JSON.stringify([
      level,
      count,
      count > 1 ? state.enemy.spacing ?? 1.5 : null,
      particles,
      immune,
      Object.keys(elementNames).map(k => res[k]),
      state.duration,
      startFlags(state),
      state.delay,
      state.particleDelay ?? 100,
      state.polestarMs ?? 4000,
      !!state.deep,
      state.driver,
    ])
  }, [state])

  function showToast(text, canUndo = false) {
    clearTimeout(toastTimerRef.current)
    setToast({ text, canUndo })
    toastTimerRef.current = setTimeout(() => setToast(null), 6000)
  }

  function persist(key, data) {
    try {
      if (data == null) localStorage.removeItem(store + key)
      else localStorage.setItem(store + key, JSON.stringify(data))
      setStorageNotice('')
      return true
    } catch {
      setStorageNotice('浏览器存储不可用，请检查存储空间。')
      return false
    }
  }

  function saveRosterEntries(entries) {
    setRoster(prev => {
      const next = { ...prev }
      const now = Date.now()
      for (const { id, build: b, source } of entries) {
        if (!id || !b) continue
        next[id] = { build: structuredClone(b), source: source || '自定义', updatedAt: now }
      }
      persist('roster', next)
      return next
    })
  }

  // Fetch initial panels ONLY when state.team changes (never when enemy/duration/iterations change)
  useEffect(() => {
    const ctrl = new AbortController()
    setPanelsState(prev => ({ ...prev, status: 'loading', error: '' }))
    fetch('/panel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stateRef.current),
      signal: ctrl.signal,
    })
      .then(async res => {
        const data = await res.json()
        if (!res.ok) throw Error(data.error)
        return data
      })
      .then(data => {
        if (!ctrl.signal.aborted) {
          setPanelsState({ status: 'ready', panels: data.characters, error: '' })
        }
      })
      .catch(e => {
        if (!ctrl.signal.aborted) {
          setPanelsState(prev => ({ ...prev, status: 'error', error: e.message }))
        }
      })
    return () => ctrl.abort()
  }, [panelKey, panelRefreshNonce])

  const runSimulation = useCallback(
    async targetState => {
      simCtrlRef.current?.abort()
      const ctrl = (simCtrlRef.current = new AbortController())
      setSimStatus('running')
      setSimError('')
      setSimProgress({ stage: 'start', label: '准备模拟环境…', done: 0, total: 1, bestDps: null, elapsedMs: 0 })
      const targetMembers = targetState.team.map(c => findChar(c.id))
      const key = JSON.stringify(targetState)
      try {
        const data = await fetchSimulationStream(targetState, ctrl.signal, ev => {
          if (!ctrl.signal.aborted) setSimProgress(ev)
        })
        if (ctrl.signal.aborted) return
        setSimPack({ result: data, members: targetMembers, stateKey: key })
        setSimStatus('idle')
        setSimProgress(null)
        try {
          sessionStorage.setItem(store + 'lastSim', JSON.stringify({ stateKey: key, result: data }))
        } catch { /* sessionStorage quota is non-critical */ }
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
    [findChar]
  )

  function cancelSimulation() {
    if (!simCtrlRef.current) return
    simCtrlRef.current.abort()
    simCtrlRef.current = null
    setSimProgress(null)
    setSimStatus(simPack && simPack.stateKey === stateKey ? 'idle' : simPack ? 'dirty' : 'idle')
    showToast('已取消当前模拟', false)
  }

  // Initial mount: restore cached result if matching, avoid auto-locking UI on heavy deep search
  useEffect(() => {
    const cached = readSession('lastSim', null)
    if (cached && cached.stateKey === stateKey && cached.result) {
      setSimPack({ result: cached.result, members, stateKey })
      setSimStatus('idle')
    } else if (state.deep && !videoTeam) {
      setSimStatus('dirty')
    } else {
      runSimulation(state)
    }
    return () => simCtrlRef.current?.abort()
  }, [])

  function commitChange(nextState, andRun = false, toastLabel = '', recordHistory = true) {
    simCtrlRef.current?.abort()
    simCtrlRef.current = null
    setSimProgress(null)
    if (recordHistory) {
      setUndoStack(prev => [...prev.slice(-19), state])
      setRedoStack([])
    }
    setState(nextState)
    persist('current', nextState)
    if (toastLabel) showToast(toastLabel, recordHistory)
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
    setUndoStack(s => s.slice(0, -1))
    setRedoStack(s => [...s.slice(-19), state])
    commitChange(prevState, false, '已撤销上一步修改', false)
  }, [undoStack, state])

  const handleRedo = useCallback(() => {
    if (!redoStack.length) return
    const nextState = redoStack[redoStack.length - 1]
    setRedoStack(s => s.slice(0, -1))
    setUndoStack(s => [...s.slice(-19), state])
    commitChange(nextState, false, '已重做修改', false)
  }, [redoStack, state])

  // Global Ctrl/Cmd+Z & Ctrl/Cmd+Shift+Z keyboard shortcuts
  useEffect(() => {
    const onKey = e => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement as HTMLElement | null)?.isContentEditable) return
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
      label || (prev.id !== buildCopy.id ? `已将第 ${slotIndex + 1} 位更换为 ${findChar(buildCopy.id)?.name}` : '')
    )
  }

  function moveSlot(fromIdx, toIdx) {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= 4) return
    const nextTeam = [...state.team]
    const [moved] = nextTeam.splice(fromIdx, 1)
    nextTeam.splice(toIdx, 0, moved)
    commitChange({ ...state, team: nextTeam }, false, `已调整站位顺序`)
  }

  const result = simPack?.result ?? null
  const resultMembers = simPack?.members ?? members
  const isStale = Boolean(result) && (simStatus === 'dirty' || simPack?.stateKey !== stateKey)

  // Team mechanics tags
  const mechanicsInfo = useMemo(() => {
    const team = state.team.map(c => ({
      ...findChar(c.id),
      unlocks: c.unlocks,
      cons: c.cons,
    }))
    const best = simStatus === 'idle' && !isStale ? result?.best : null
    const info = coverage(team, best)
    if (usesExtension(state.team, db)) {
      info.labels.push('KQMSim · 本地扩展')
      const limits = []
      const has = id => team.some(c => c.id === id)
      if (has('anastasya')) limits.push('冰神封存、裁灭可用期和荣勋转移可在时间轴查看')
      if (has('danica')) limits.push('达妮卡强化普攻已对照实机打桩，命中停顿和特殊战技帧数仍为估算值')
      if (state.enemy.count > 1 && info.reactions.some(r => r.key === 'stellar-swirl')) {
        limits.push('按约 6 米的合并半径模拟风旋。可在战斗设置调整目标间距')
      }
      if (limits.length) info.warnings.push(limits.join('。') + '。')
    }
    return { info, best }
  }, [state, db, findChar, result, simStatus, isStale])

  const starts = startFlags(state)
  const zerosCount = starts.filter(Boolean).length
  const zeroChecked = zerosCount === 4
  const zeroIndeterminate = zerosCount > 0 && zerosCount < 4
  const techSupports = state.team.filter(c => techniques[c.id])

  const postSimNotices = useMemo(() => {
    if (simStatus !== 'idle' || !result || isStale) return []
    const msgs = []
    if (result.failed.length) {
      msgs.push(
        `${result.failed.length} 个候选执行失败，未计入排名。${result.failed
          .map(x => `${findChar(x.driver)?.name ?? x.driver} · ${x.title} ${x.error}`)
          .join(' / ')}`
      )
    }
    if (result.best.incomplete.length) {
      msgs.push(
        `${result.best.incomplete.map(id => findChar(id)?.name || id).join('、')}的部分机制尚未实现。`
      )
    }
    if (baseline && baseline.conditions && baseline.conditions !== conditionsKey) {
      msgs.push('两组的战斗条件或排轴设置不同，也会影响 DPS 差异。')
    }
    if (baseline && baseline.engine && baseline.engine !== result.engine) {
      msgs.push(`对照组使用 ${baseline.engine}，当前使用 ${result.engine}，引擎差异也可能影响结果。`)
    }
    return msgs
  }, [simStatus, result, isStale, baseline, conditionsKey, findChar])

  function setSummaryText(sets) {
    const [a, b] = (sets ?? []).filter(Boolean)
    if (!a) return { text: '无套装', icons: [] }
    const sA = findSet(a)
    if (a === b) return { text: `${sA?.name ?? a} ×4`, icons: sA ? [sA] : [] }
    if (b) {
      const sB = findSet(b)
      return { text: `${sA?.name ?? a} + ${sB?.name ?? b}`, icons: [sA, sB].filter(Boolean) }
    }
    return { text: `${sA?.name ?? a} ×2`, icons: sA ? [sA] : [] }
  }

  const progressPct = simProgress?.total
    ? Math.min(100, Math.round((100 * simProgress.done) / simProgress.total))
    : 0

  return (
    <TooltipProvider>
      <div className="min-h-screen flex flex-col">
        {/* Header */}
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex h-16 w-[min(1152px,93%)] items-center gap-2">
            <div className="flex items-center gap-2.5 text-lg sm:text-[19px] font-bold tracking-wide text-foreground">
              <img src="/star.svg" width="32" height="32" alt="" className="hidden min-[391px]:block" />
              提瓦特演算室
            </div>
            <span className="hidden lg:inline border-l border-border ml-2 pl-4 text-[13px] text-muted-foreground">
              原神配队 DPS 计算器
            </span>
            <nav className="ml-auto flex items-center gap-1 sm:gap-1.5">
              <Button variant="ghost" size="sm" asChild className="text-muted-foreground hover:text-foreground">
                <a href="/video.html">实机核验</a>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                asChild
                className="hidden md:inline-flex text-muted-foreground hover:text-foreground"
              >
                <a href="/recording.html">木桩原片</a>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setImportTab('import')
                  setImportOpen(true)
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                <Upload className="size-4" />
                <span className="hidden sm:inline">导入/角色库</span>
                <span className="sm:hidden">导入</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setArchiveOpen(true)}
                className="text-muted-foreground hover:text-foreground"
              >
                <FolderOpen className="size-4" />
                <span className="hidden sm:inline">我的队伍</span>
                <span className="sm:hidden">存档</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setHelpOpen(true)}
                className="text-muted-foreground hover:text-foreground"
              >
                <HelpCircle className="size-4" />
                <span className="hidden sm:inline">说明</span>
              </Button>
              <ThemeToggleButton className="text-muted-foreground hover:text-foreground" />
            </nav>
          </div>
        </header>

        <main className="mx-auto w-[min(1152px,93%)] flex-1 pb-6">
          {/* Title & Preset / Tier / Save Toolbar */}
          <div className="mt-6 mb-4 flex flex-wrap items-center gap-2.5">
            <h1 className="text-[22px] font-semibold tracking-tight">队伍配置</h1>
            <div className="w-[185px] sm:w-[215px]">
              <Select
                value={presetName || '__custom__'}
                onValueChange={val => {
                  if (val === '__custom__') return
                  if (val === recordingName) {
                    commitChange(structuredClone(recording), true, `已载入「${recordingName}」`)
                    return
                  }
                  const next = initial(db, val)
                  commitChange(
                    { ...state, team: next.team, emptyById: {}, driver: '' },
                    true,
                    `已切换示例「${val}」`
                  )
                }}
              >
                <SelectTrigger
                  size="sm"
                  aria-label="切换示例队伍"
                  className="border-primary/25 font-medium text-primary hover:bg-accent/50"
                >
                  <SelectValue placeholder="自定义队伍" />
                </SelectTrigger>
                <SelectContent>
                  {!presetName && (
                    <SelectItem value="__custom__" disabled>
                      自定义队伍
                    </SelectItem>
                  )}
                  <SelectItem value={recordingName}>{recordingName}</SelectItem>
                  {Object.keys(presets).map(k => (
                    <SelectItem key={k} value={k}>
                      {k}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Team-wide standard tier preset */}
            <div className="w-[155px] sm:w-[175px]">
              <Select
                value=""
                onValueChange={tierId => {
                  if (!tierId) return
                  const tier = teamTierPresets.find(t => t.id === tierId)
                  const nextTeam = applyTeamTier(state.team, tierId, db)
                  commitChange({ ...state, team: nextTeam }, false, `已应用「${tier?.label}」`)
                }}
              >
                <SelectTrigger size="sm" aria-label="一键统一全队练度" className="text-xs">
                  <Sparkles className="size-3.5 text-primary shrink-0" />
                  <SelectValue placeholder="统一练度档位" />
                </SelectTrigger>
                <SelectContent>
                  {teamTierPresets.map(t => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={!undoStack.length}
                title="撤销上一步修改 (Ctrl/Cmd+Z)"
                aria-label="撤销"
                onClick={handleUndo}
              >
                <RotateCcw className="size-3.5" />
                <span className="hidden sm:inline">撤销</span>
              </Button>
              <Button variant="outline" size="sm" onClick={() => setSaveOpen(true)}>
                <Save className="size-4" />
                保存队伍
              </Button>
            </div>
          </div>

          {toast && (
            <div
              role="status"
              className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-accent/60 px-3.5 py-2 text-xs text-foreground"
            >
              <span>{toast.text}</span>
              <div className="flex items-center gap-2">
                {toast.canUndo && undoStack.length > 0 && (
                  <Button size="xs" variant="outline" onClick={handleUndo}>
                    <RotateCcw className="size-3" />
                    撤销
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  关闭
                </button>
              </div>
            </div>
          )}

          {isRecording && (
            <p className="mb-3 text-xs text-muted-foreground">
              本页按整秒自动排轴。
              <a href="/recording.html" className="ml-1 text-primary underline underline-offset-2">
                查看原片 73.29 秒固定手法与逐击误差
              </a>
            </p>
          )}

          {/* 4 Character Cards (with set/refine/talent badges & drag/button reorder) */}
          <section
            aria-label="四名角色"
            className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4"
          >
            {state.team.map((b, i) => {
              const c = findChar(b.id)
              const w = db.weapons.find(x => x.id === b.weapon)
              const panel = panelsState.panels?.[i]
              const setInfo = setSummaryText(b.sets)
              const isDriver = state.driver === b.id
              const isZero = starts[i]
              return (
                <Card
                  key={`${b.id}-${i}`}
                  draggable
                  onDragStart={() => setDragIdx(i)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={() => {
                    if (dragIdx != null && dragIdx !== i) moveSlot(dragIdx, i)
                    setDragIdx(null)
                  }}
                  onDragEnd={() => setDragIdx(null)}
                  className={cn(
                    c.element,
                    'overflow-hidden transition-opacity',
                    dragIdx === i && 'opacity-60 ring-2 ring-primary/40'
                  )}
                >
                  <button
                    type="button"
                    aria-label={`配置${c.name}`}
                    onClick={() => setEditSlot(i)}
                    className="portrait-banner group relative block h-[106px] sm:h-[122px] w-full cursor-pointer overflow-hidden text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="portrait-marks" aria-hidden="true">
                      ✦
                    </span>
                    <MemberPortraitImg char={c} />
                    <span className="relative z-10 flex h-full w-[66%] flex-col items-start justify-center gap-0.5 pl-3 sm:pl-3.5">
                      <span className="flex flex-wrap items-center gap-1 text-[11px] font-semibold text-[var(--tone)]">
                        <span>
                          {elementNames[c.element]} Lv.{b.level} · {b.cons}命
                        </span>
                        {isDriver && (
                          <span className="rounded bg-[var(--tone)] px-1 text-[9px] text-white">
                            站场
                          </span>
                        )}
                        {isZero && (
                          <span className="rounded bg-[#b64429] px-1 text-[9px] text-white">
                            零能
                          </span>
                        )}
                      </span>
                      <strong className="text-[16px] sm:text-[18px] font-bold leading-snug tracking-wide text-foreground">
                        {abbreviated(c.name)}
                      </strong>
                      <span
                        title={`${w?.name ?? ''} 精炼 ${b.refine} 阶`}
                        className="flex max-w-full items-center gap-1 text-[11px] text-muted-foreground"
                      >
                        <GearImage item={w} className="!w-[20px] rounded-md" />
                        <span className="truncate">{w?.name}</span>
                        <span className="shrink-0 font-semibold text-foreground/80">精{b.refine}</span>
                      </span>
                      <span
                        title={`${setInfo.text} · 天赋 ${b.talents.join('/')}`}
                        className="flex max-w-full items-center gap-1 text-[10.5px] text-muted-foreground"
                      >
                        {setInfo.icons[0] && (
                          <GearImage item={setInfo.icons[0]} className="!w-[16px] rounded-sm" />
                        )}
                        <span className="truncate">{setInfo.text}</span>
                        <span className="shrink-0 opacity-80">· {b.talents.join('/')}</span>
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={panelsState.status === 'loading' && !panel}
                    aria-label={`查看${c.name}初始面板`}
                    onClick={() => {
                      if (panelsState.status === 'error') {
                        setPanelRefreshNonce(n => n + 1)
                      } else if (panel) {
                        setPanelSlot(i)
                      }
                    }}
                    className={cn(
                      'block w-full min-h-[124px] px-3 sm:px-3.5 py-2.5 text-left text-xs transition-colors',
                      panelsState.status === 'loading' && !panel
                        ? 'cursor-wait'
                        : 'cursor-pointer hover:bg-[color-mix(in_srgb,var(--pastel),transparent_78%)]'
                    )}
                  >
                    {panelsState.status === 'loading' && !panel ? (
                      <span className="text-muted-foreground">正在读取初始面板…</span>
                    ) : panelsState.status === 'error' && !panel ? (
                      <>
                        <span className="block font-medium text-destructive">
                          初始面板读取失败 · 重试
                        </span>
                        <span className="mt-1 block text-muted-foreground">
                          {panelsState.error}
                        </span>
                      </>
                    ) : panel ? (
                      <>
                        <span className="mb-1.5 flex items-center text-xs font-semibold text-foreground">
                          初始面板
                          {panelsState.status === 'loading' && (
                            <Loader2 className="ml-1.5 size-3 animate-spin text-muted-foreground" />
                          )}
                          <span className="ml-auto flex items-center gap-0.5 text-[11px] font-medium text-[var(--tone)]">
                            详情 <ChevronRight className="size-3.5" />
                          </span>
                        </span>
                        <StatGrid char={c} panel={panel} />
                      </>
                    ) : null}
                  </button>

                  <div className="flex items-center gap-1 border-t border-border px-1.5 py-1.5">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      disabled={i === 0}
                      title="向左移动站位"
                      aria-label={`将${c.name}左移`}
                      onClick={() => moveSlot(i, i - 1)}
                      className="size-6 text-muted-foreground"
                    >
                      <ArrowLeft className="size-3" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={`编辑${c.name}配装`}
                      onClick={() => setEditSlot(i)}
                      className="flex-1 px-1.5 text-xs text-muted-foreground hover:text-[var(--tone)]"
                    >
                      <Pencil className="size-3" />
                      配装
                    </Button>
                    <span className="h-3.5 w-px bg-border" aria-hidden="true" />
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={`替换${c.name}`}
                      onClick={() => setSwapSlot(i)}
                      className="flex-1 px-1.5 text-xs text-muted-foreground hover:text-[var(--tone)]"
                    >
                      <ArrowLeftRight className="size-3" />
                      换人
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      disabled={i === 3}
                      title="向右移动站位"
                      aria-label={`将${c.name}右移`}
                      onClick={() => moveSlot(i, i + 1)}
                      className="size-6 text-muted-foreground"
                    >
                      <ArrowRight className="size-3" />
                    </Button>
                  </div>
                </Card>
              )
            })}
          </section>

          {/* Team Mechanics */}
          <section aria-label="配队加成与机制" className="mt-3 space-y-2">
            {(mechanicsInfo.info.labels.length > 0 || mechanicsInfo.info.reactions.length > 0) && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs">
                <b className="font-semibold text-foreground">配队机制</b>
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
                    ? '可触发'
                    : mean > 0
                      ? `平均 ${mean < 0.05 ? '不足 0.1' : dec(mean)} 次`
                      : '本轮未触发'
                  return (
                    <Badge key={key} variant={mean === 0 ? 'muted' : 'default'}>
                      {reactions[key]} · {countText}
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
              {techSupports.map(c => {
                const name = findChar(c.id).name
                const other = state.driver && state.driver !== c.id
                const description =
                  c.id === 'mavuika'
                    ? '进阶手法用两次闪避衔接转圈和终结劈。目标在前方 1.5 米。'
                    : c.technique === 'fiveThree'
                      ? '五次普攻后闪避，接三次普攻、重击和闪避。'
                      : '进阶手法用闪避取消普攻后摇，重击吸收虚境裂隙。'
                return (
                  <div key={c.id} className="flex flex-wrap items-center gap-3">
                    <span className="text-[13px] font-semibold whitespace-nowrap">{name}手法</span>
                    <div className="w-56">
                      <Select
                        value={c.technique ?? 'standard'}
                        onValueChange={val => {
                          const nextTeam = state.team.map(item =>
                            item.id === c.id ? { ...item, technique: val } : item
                          )
                          const nextDriver = val !== 'standard' ? c.id : state.driver
                          commitChange({ ...state, team: nextTeam, driver: nextDriver }, true)
                        }}
                      >
                        <SelectTrigger size="sm" aria-label={`${name}手法`} className="text-primary font-medium">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries<string>(techniques[c.id]).map(([k, label]) => (
                            <SelectItem key={k} value={k}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {other ? `当前由${findChar(state.driver).name}站场。` : ''}
                      {description} 选择进阶时自动指定{name}站场。
                    </span>
                  </div>
                )
              })}
            </Card>
          )}

          {/* Control Bar */}
          <Card className="mt-3.5 mb-5 flex flex-wrap items-center gap-3 px-4 py-3 lg:flex-nowrap lg:gap-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSettingsOpen(true)}
              className="font-semibold text-foreground"
            >
              <SlidersHorizontal className="size-4 text-primary" />
              战斗设置
            </Button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="order-3 flex w-full cursor-pointer flex-wrap items-center justify-between gap-x-5 gap-y-1.5 rounded-lg px-2 py-1 text-[13px] text-muted-foreground transition-colors hover:bg-muted/70 lg:order-none lg:w-auto lg:justify-start lg:border-l lg:border-border lg:pl-5"
            >
              <span className="flex items-center gap-1.5">
                <Target className="size-4 opacity-70" />
                Lv.{state.enemy.level} · {['', '单体', '双目标', '三目标'][state.enemy.count]}
                {state.enemy.count > 1 ? ` · ${state.enemy.spacing ?? 1.5} 米` : ''}
              </span>
              <span className="flex items-center gap-1.5">
                <Clock className="size-4 opacity-70" />
                {state.duration} 秒
                {state.polestarMs &&
                state.polestarMs !== 4000 &&
                enablesStellarConduct(state.team)
                  ? ` · 辉域 ${state.polestarMs} 毫秒`
                  : ''}
              </span>
              <span className="flex items-center gap-1.5">
                <Repeat className="size-4 opacity-70" />
                {state.iterations} 次
              </span>
              <span className="flex items-center gap-1.5">
                <Wand2 className="size-4 opacity-70" />
                {state.driver
                  ? `${findChar(state.driver).name}站场`
                  : state.deep
                    ? '深度排轴'
                    : '自动排轴'}
              </span>
            </button>

            <label
              title="全队切换，逐人设置请打开战斗设置"
              className="ml-auto flex cursor-pointer items-center gap-2 text-[13px] text-foreground/85 whitespace-nowrap select-none"
            >
              <Switch
                aria-label="全队零能量开局"
                checked={zeroChecked}
                indeterminate={zeroIndeterminate}
                onCheckedChange={checked => {
                  commitChange({ ...state, empty: checked, emptyById: {} }, true)
                }}
              />
              <span>{zeroIndeterminate ? `零能量 ${zerosCount}/4` : '零能量开局'}</span>
            </label>

            {simStatus === 'running' ? (
              <Button
                size="lg"
                variant="destructive"
                onClick={cancelSimulation}
                className="min-w-[132px] sm:min-w-[152px]"
              >
                <Square className="size-3.5 fill-current" />
                取消模拟
              </Button>
            ) : (
              <Button
                size="lg"
                onClick={() => runSimulation(state)}
                className="min-w-[132px] sm:min-w-[152px]"
              >
                <Play className="size-4 fill-current" />
                {isStale ? '重新模拟' : '开始模拟'}
              </Button>
            )}
          </Card>

          {/* Status Notices & Live Progress */}
          <div role="status" aria-live="polite" className="space-y-3">
            {storageNotice && <Alert variant="destructive">{storageNotice}</Alert>}

            {simStatus === 'running' && (
              <Card className="mb-4 px-5 py-4 space-y-2.5 border-primary/35">
                <div className="flex flex-wrap items-center gap-2.5 text-sm font-medium text-primary">
                  <Loader2 className="size-4 animate-spin shrink-0" />
                  <span>{simProgress?.label || '正在计算手法…'}</span>
                  {simProgress?.total > 0 && (
                    <span className="text-xs text-muted-foreground">
                      ({simProgress.done} / {simProgress.total})
                    </span>
                  )}
                  {simProgress?.bestDps != null && (
                    <Badge className="ml-auto">当前最高 {fmt(simProgress.bestDps)} DPS</Badge>
                  )}
                  {simProgress?.elapsedMs != null && (
                    <span className="text-xs text-muted-foreground">
                      {(simProgress.elapsedMs / 1000).toFixed(1)}s
                    </span>
                  )}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-200"
                    style={{ width: `${Math.max(5, progressPct)}%` }}
                  />
                </div>
                <div className="text-xs text-muted-foreground">
                  每套模拟 {state.iterations} 次 · 时长 {state.duration} 秒 · 随时可点「取消模拟」中断。
                </div>
              </Card>
            )}

            {simStatus === 'dirty' && (
              <Alert variant="warning" className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <span>
                  配置已更改{result ? '，下方仍保留上次模拟结果供参考' : ''}。
                  {baseline ? ` 对照组为 ${fmt(baseline.dps)} DPS。` : ''}
                </span>
                <Button size="xs" onClick={() => runSimulation(state)}>
                  <Play className="size-3 fill-current" />
                  立即重新模拟
                </Button>
              </Alert>
            )}

            {simStatus === 'error' && (
              <Alert variant="destructive" className="mb-4">
                模拟未完成。{simError}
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
                data={result}
                chars={resultMembers}
                baseline={baseline}
                onToggleBaseline={() => {
                  setBaseline(prev => {
                    const next = prev
                      ? null
                      : makeBaselineSnapshot(result, resultMembers, partyLabel, conditionsKey, findChar)
                    persist('baseline', next)
                    return next
                  })
                }}
              />
            </div>
          )}
        </main>

        <footer className="py-5 text-center text-xs text-muted-foreground">
          非官方模拟工具 ·{' '}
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
          </a>{' '}
          本地扩展 · 模拟结果受手法与目标设置影响
        </footer>

        {/* Dialogs */}
        <SaveTeamDialog
          open={saveOpen}
          onOpenChange={setSaveOpen}
          defaultName={presetName || partyLabel}
          result={!isStale ? result : null}
          existingNames={savedList.map(x => x.name)}
          onSave={(name, mode) => {
            const snap = !isStale && result
              ? makeBaselineSnapshot(result, resultMembers, partyLabel, conditionsKey, findChar)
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
              mode === 'overwrite'
                ? savedList.map(x => (x.name === name ? entry : x))
                : [entry, ...savedList]
            if (persist('saved', next)) {
              setSavedList(next)
              setSaveOpen(false)
              showToast(`已保存存档「${name}」`, false)
            }
          }}
        />

        <ArchiveDialog
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          list={savedList}
          onLoad={loadedState => commitChange(loadedState, true, '已载入存档队伍')}
          onDelete={idx => {
            const next = savedList.filter((_, i) => i !== idx)
            if (persist('saved', next)) setSavedList(next)
          }}
          onRename={(idx, nextName) => {
            const next = savedList.map((item, i) => (i === idx ? { ...item, name: nextName } : item))
            if (persist('saved', next)) setSavedList(next)
          }}
          onPinBaseline={item => {
            const next = item.summary ?? { names: item.name, dps: item.dps }
            setBaseline(next)
            persist('baseline', next)
            showToast(`已将「${item.name}」设为对照组`, false)
          }}
          onImportArchives={entries => {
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
          onSaveRoster={entries => {
            saveRosterEntries(entries)
            showToast(`已保存 ${entries.length} 名角色至我的角色库`, false)
          }}
          onDeleteRosterChar={id => {
            setRoster(prev => {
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
            commitChange({ ...state, ...patch }, true, '已导入配装并应用到当前队伍')
          }}
          onAssignSlot={(slotIdx, buildObj) => {
            replaceMember(slotIdx, buildObj, false, `已将 ${findChar(buildObj.id)?.name} 放入第 ${slotIdx + 1} 位`)
          }}
        />

        <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} db={db} />

        <BattleSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          state={state}
          db={db}
          onApply={(patch, andRun) => commitChange({ ...state, ...patch }, andRun)}
        />

        <CharacterPickerDialog
          open={swapSlot !== null}
          onOpenChange={isOpen => !isOpen && setSwapSlot(null)}
          team={state.team}
          slotIndex={swapSlot ?? 0}
          db={db}
          roster={roster}
          onPick={nextBuild => replaceMember(swapSlot, nextBuild, false)}
        />

        <CharacterEditDialog
          open={editSlot !== null}
          onOpenChange={isOpen => !isOpen && setEditSlot(null)}
          initialSlot={editSlot ?? 0}
          state={state}
          db={db}
          onApplyTeam={(nextTeam, andRun) => {
            // Auto-save edited characters to local roster for future swaps
            const changedEntries = nextTeam
              .filter((b, idx) => JSON.stringify(b) !== JSON.stringify(state.team[idx]))
              .map(b => ({ id: b.id, build: b, source: '自定义配装' }))
            if (changedEntries.length) saveRosterEntries(changedEntries)
            commitChange({ ...state, team: nextTeam }, andRun, '已更新角色配装')
          }}
        />

        <PanelDetailDialog
          open={panelSlot !== null}
          onOpenChange={isOpen => !isOpen && setPanelSlot(null)}
          initialIndex={panelSlot}
          team={state.team}
          panels={panelsState.panels}
          db={db}
          onEditMember={idx => setEditSlot(idx)}
        />
      </div>
    </TooltipProvider>
  )
}

async function boot() {
  const [db, recording] = await Promise.all(
    ['/catalog.json', '/recording-team.json'].map(url => fetch(url).then(r => r.json()))
  )
  let videoTeam = null
  const videoId = new URLSearchParams(location.search).get('video')
  if (videoId && /^(ice|danica|swirl)$/.test(videoId)) {
    try {
      const txt = await fetch(`/video-${videoId}.txt`).then(r => (r.ok ? r.text() : ''))
      if (txt) {
        const parsed = parseImport(txt, db)
        if (parsed.characters.length === 4) {
          const base = initial(db)
          videoTeam = {
            ...base,
            team: parsed.characters.map(c => c.build),
            duration: parsed.options?.duration ?? base.duration,
            empty: parsed.options?.empty ?? base.empty,
            enemy: { ...base.enemy, level: parsed.options?.enemyLevel ?? base.enemy.level },
          }
        }
      }
    } catch { /* fallback to default */ }
  }
  createRoot(document.getElementById('root')).render(
    <CalculatorApp db={db} recording={recording} videoTeam={videoTeam} />
  )
}

boot()
