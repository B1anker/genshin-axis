import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeftRight,
  ChevronRight,
  Clock,
  FolderOpen,
  HelpCircle,
  Loader2,
  Pencil,
  Play,
  Repeat,
  Save,
  SlidersHorizontal,
  Target,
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
import { coverage, enablesStellarConduct } from '@public/mechanics.ts'
import { usesExtension } from '@public/roster.ts'
import { initial, presets, startFlags, techniques } from '@public/settings.ts'
import { dec, elementNames, fmt, reactions } from '@public/ui.ts'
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

const abbreviated = name => name.replace('元素)', '）').replace(' (', '（')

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

function CalculatorApp({ db, recording }) {
  const [state, setState] = useState(() => {
    const fromRecording = new URLSearchParams(location.search).get('preset') === 'recording'
    return fromRecording ? structuredClone(recording) : readStore('current', initial(db))
  })
  const [savedList, setSavedList] = useState(() => readStore('saved', []))
  const [result, setResult] = useState(null)
  const [baseline, setBaseline] = useState(null)
  const [simStatus, setSimStatus] = useState('idle') // 'idle' | 'running' | 'dirty' | 'error'
  const [simError, setSimError] = useState('')
  const [storageNotice, setStorageNotice] = useState('')

  // Panels state
  const [panelsState, setPanelsState] = useState({ status: 'loading', panels: null, error: '' })
  const [panelRefreshNonce, setPanelRefreshNonce] = useState(0)

  // Dialogs state
  const [saveOpen, setSaveOpen] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [swapSlot, setSwapSlot] = useState(null)
  const [editSlot, setEditSlot] = useState(null)
  const [panelSlot, setPanelSlot] = useState(null)

  const simCtrlRef = useRef(null)
  const findChar = useCallback(id => db.characters.find(c => c.id === id), [db.characters])
  const members = useMemo(() => state.team.map(c => findChar(c.id)), [state.team, findChar])
  const partyLabel = useMemo(() => members.map(c => c.name).join(' / '), [members])

  const isRecording = useMemo(
    () => JSON.stringify(state.team) === JSON.stringify(recording.team),
    [state.team, recording.team]
  )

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

  function persist(key, data) {
    try {
      localStorage.setItem(store + key, JSON.stringify(data))
      setStorageNotice('')
      return true
    } catch {
      setStorageNotice('浏览器存储不可用，请检查存储空间。')
      return false
    }
  }

  // Fetch initial panels whenever state changes
  useEffect(() => {
    const ctrl = new AbortController()
    setPanelsState(prev => ({ ...prev, status: 'loading', error: '' }))
    fetch('/panel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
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
          setPanelsState({ status: 'error', panels: null, error: e.message })
        }
      })
    return () => ctrl.abort()
  }, [state, panelRefreshNonce])

  const runSimulation = useCallback(async targetState => {
    simCtrlRef.current?.abort()
    const ctrl = (simCtrlRef.current = new AbortController())
    setSimStatus('running')
    setSimError('')
    try {
      const response = await fetch('/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(targetState),
        signal: ctrl.signal,
      })
      const data = await response.json()
      if (ctrl.signal.aborted) return
      if (!response.ok) throw Error(data.error)
      setResult(data)
      setSimStatus('idle')
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setResult(null)
        setSimStatus('error')
        setSimError(e.message)
      }
    } finally {
      if (simCtrlRef.current === ctrl) simCtrlRef.current = null
    }
  }, [])

  // Initial simulation on mount
  useEffect(() => {
    runSimulation(state)
    return () => simCtrlRef.current?.abort()
  }, [])

  function commitChange(nextState, andRun = false) {
    simCtrlRef.current?.abort()
    simCtrlRef.current = null
    setResult(null)
    setState(nextState)
    persist('current', nextState)
    if (andRun) {
      runSimulation(nextState)
    } else {
      setSimStatus('dirty')
      setSimError('')
    }
  }

  function replaceMember(slotIndex, nextBuild, andRun = false) {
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
      andRun
    )
  }

  // Team mechanics tags
  const mechanicsInfo = useMemo(() => {
    const team = state.team.map(c => ({
      ...findChar(c.id),
      unlocks: c.unlocks,
      cons: c.cons,
    }))
    const best = simStatus === 'idle' ? result?.best : null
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
  }, [state, db, findChar, result, simStatus])

  const zerosCount = startFlags(state).filter(Boolean).length
  const zeroChecked = zerosCount === 4
  const zeroIndeterminate = zerosCount > 0 && zerosCount < 4

  const techSupports = state.team.filter(c => techniques[c.id])

  // Notice messages after simulation
  const postSimNotices = useMemo(() => {
    if (simStatus !== 'idle' || !result) return []
    const msgs = []
    if (result.failed.length) {
      msgs.push(
        `${result.failed.length} 个候选执行失败，未计入排名。${result.failed
          .map(x => `${findChar(x.driver).name} · ${x.title} ${x.error}`)
          .join(' / ')}`
      )
    }
    if (result.best.incomplete.length) {
      msgs.push(
        `${result.best.incomplete.map(id => findChar(id)?.name || id).join('、')}的部分机制尚未实现。`
      )
    }
    if (baseline && baseline.conditions !== conditionsKey) {
      msgs.push('两组的战斗条件或排轴设置不同，也会影响 DPS 差异。')
    }
    if (baseline && baseline.engine !== result.engine) {
      msgs.push(`对照组使用 ${baseline.engine}，当前使用 ${result.engine}，引擎差异也可能影响结果。`)
    }
    return msgs
  }, [simStatus, result, baseline, conditionsKey, findChar])

  return (
    <TooltipProvider>
      <div className="min-h-screen flex flex-col">
        {/* Header */}
        <header className="border-b border-border bg-white">
          <div className="mx-auto flex h-16 w-[min(1152px,93%)] items-center gap-2.5">
            <div className="flex items-center gap-2.5 text-lg sm:text-[19px] font-bold tracking-wide text-foreground">
              <img src="/star.svg" width="32" height="32" alt="" className="hidden min-[391px]:block" />
              提瓦特演算室
            </div>
            <span className="hidden md:inline border-l border-border ml-2 pl-4 text-[13px] text-muted-foreground">
              原神配队 DPS 计算器
            </span>
            <nav className="ml-auto flex items-center gap-1.5 sm:gap-2">
              <Button variant="ghost" size="sm" asChild className="text-[#425465]">
                <a href="/video.html" target="_blank" rel="noopener">
                  实机核验
                </a>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setArchiveOpen(true)}
                className="text-[#425465]"
              >
                <FolderOpen className="size-4" />
                <span className="hidden sm:inline">我的队伍</span>
                <span className="sm:hidden">存档</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setHelpOpen(true)}
                className="text-[#425465]"
              >
                <HelpCircle className="size-4" />
                <span className="hidden sm:inline">计算说明</span>
                <span className="sm:hidden">说明</span>
              </Button>
            </nav>
          </div>
        </header>

        <main className="mx-auto w-[min(1152px,93%)] flex-1 pb-6">
          {/* Title & Preset Selector */}
          <div className="mt-6 mb-4 flex flex-wrap items-center gap-3">
            <h1 className="text-[22px] font-semibold tracking-tight">队伍配置</h1>
            <div className="w-[190px] sm:w-[220px]">
              <Select
                value={presetName || '__custom__'}
                onValueChange={val => {
                  if (val === '__custom__') return
                  if (val === recordingName) {
                    commitChange(structuredClone(recording), true)
                    return
                  }
                  const next = initial(db, val)
                  commitChange({ ...state, team: next.team, emptyById: {}, driver: '' }, true)
                }}
              >
                <SelectTrigger
                  size="sm"
                  aria-label="切换示例队伍"
                  className="border-primary/25 bg-white font-medium text-primary hover:bg-accent/50"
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
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSaveOpen(true)}
              className="ml-auto text-[#425465]"
            >
              <Save className="size-4" />
              保存队伍
            </Button>
          </div>

          {isRecording && (
            <p className="mb-3 text-xs text-muted-foreground">
              本页按整秒自动排轴。
              <a href="/recording.html" className="ml-1 text-primary underline underline-offset-2">
                查看原片 73.29 秒固定手法与逐击误差
              </a>
            </p>
          )}

          {/* 4 Character Cards */}
          <section
            aria-label="四名角色"
            className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4"
          >
            {state.team.map((b, i) => {
              const c = findChar(b.id)
              const w = db.weapons.find(x => x.id === b.weapon)
              const panel = panelsState.panels?.[i]
              return (
                <Card key={`${b.id}-${i}`} className={cn(c.element, 'overflow-hidden')}>
                  <button
                    type="button"
                    aria-label={`配置${c.name}`}
                    onClick={() => setEditSlot(i)}
                    className="portrait-banner group relative block h-[96px] sm:h-[116px] w-full cursor-pointer overflow-hidden text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="portrait-marks" aria-hidden="true">
                      ✦
                    </span>
                    <MemberPortraitImg char={c} />
                    <span className="relative z-10 flex h-full w-[62%] flex-col items-start justify-center gap-1 pl-3 sm:pl-4">
                      <span className="text-[11px] sm:text-xs font-semibold text-[var(--tone)]">
                        {elementNames[c.element]}　Lv.{b.level} · {b.cons}命
                      </span>
                      <strong className="text-[16px] sm:text-[19px] font-bold leading-snug tracking-wide text-foreground">
                        {abbreviated(c.name)}
                      </strong>
                      <span
                        title={w?.name}
                        className="flex max-w-full items-center gap-1.5 text-[11px] sm:text-xs text-[#536070]"
                      >
                        <GearImage item={w} className="!w-[22px] rounded-md" />
                        <span className="truncate">{w?.name}</span>
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={panelsState.status === 'loading'}
                    aria-label={`查看${c.name}初始面板`}
                    onClick={() => {
                      if (panelsState.status === 'error') {
                        setPanelRefreshNonce(n => n + 1)
                      } else if (panel) {
                        setPanelSlot(i)
                      }
                    }}
                    className={cn(
                      'block w-full min-h-[126px] px-3 sm:px-3.5 py-2.5 text-left text-xs transition-colors',
                      panelsState.status === 'loading'
                        ? 'cursor-wait'
                        : 'cursor-pointer hover:bg-[color-mix(in_srgb,var(--pastel),white_77%)]'
                    )}
                  >
                    {panelsState.status === 'loading' ? (
                      <span className="text-muted-foreground">正在读取初始面板…</span>
                    ) : panelsState.status === 'error' ? (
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
                          <span className="ml-auto flex items-center gap-0.5 text-[11px] font-medium text-[var(--tone)]">
                            详情 <ChevronRight className="size-3.5" />
                          </span>
                        </span>
                        <StatGrid char={c} panel={panel} />
                      </>
                    ) : null}
                  </button>

                  <div className="flex items-center gap-1.5 border-t border-[#edf1f3] px-2 py-1.5">
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={`编辑${c.name}配装`}
                      onClick={() => setEditSlot(i)}
                      className="flex-1 text-xs text-[#47596a] hover:bg-[color-mix(in_srgb,var(--pastel),white_62%)] hover:text-[var(--tone)]"
                    >
                      <Pencil className="size-3.5" />
                      配装
                    </Button>
                    <span className="h-3.5 w-px bg-border" aria-hidden="true" />
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={`替换${c.name}`}
                      onClick={() => setSwapSlot(i)}
                      className="flex-1 text-xs text-[#47596a] hover:bg-[color-mix(in_srgb,var(--pastel),white_62%)] hover:text-[var(--tone)]"
                    >
                      <ArrowLeftRight className="size-3.5" />
                      换人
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
              className="order-3 flex w-full cursor-pointer flex-wrap items-center justify-between gap-x-5 gap-y-1.5 rounded-lg px-2 py-1 text-[13px] text-[#506476] transition-colors hover:bg-muted/70 lg:order-none lg:w-auto lg:justify-start lg:border-l lg:border-border lg:pl-5"
            >
              <span className="flex items-center gap-1.5">
                <Target className="size-4 text-[#78909c]" />
                Lv.{state.enemy.level} · {['', '单体', '双目标', '三目标'][state.enemy.count]}
                {state.enemy.count > 1 ? ` · ${state.enemy.spacing ?? 1.5} 米` : ''}
              </span>
              <span className="flex items-center gap-1.5">
                <Clock className="size-4 text-[#78909c]" />
                {state.duration} 秒
                {state.polestarMs &&
                state.polestarMs !== 4000 &&
                enablesStellarConduct(state.team)
                  ? ` · 辉域 ${state.polestarMs} 毫秒`
                  : ''}
              </span>
              <span className="flex items-center gap-1.5">
                <Repeat className="size-4 text-[#78909c]" />
                {state.iterations} 次
              </span>
              <span className="flex items-center gap-1.5">
                <Wand2 className="size-4 text-[#78909c]" />
                {state.driver
                  ? `${findChar(state.driver).name}站场`
                  : state.deep
                    ? '深度排轴'
                    : '自动排轴'}
              </span>
            </button>

            <label
              title="全队切换，逐人设置请打开战斗设置"
              className="ml-auto flex cursor-pointer items-center gap-2 text-[13px] text-[#41586a] whitespace-nowrap select-none"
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

            <Button
              size="lg"
              disabled={simStatus === 'running'}
              onClick={() => runSimulation(state)}
              className="min-w-[132px] sm:min-w-[152px]"
            >
              {simStatus === 'running' ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  模拟中
                </>
              ) : (
                <>
                  <Play className="size-4 fill-current" />
                  开始模拟
                </>
              )}
            </Button>
          </Card>

          {/* Status Notices */}
          <div role="status" aria-live="polite" className="space-y-3">
            {storageNotice && <Alert variant="destructive">{storageNotice}</Alert>}
            {simStatus === 'running' && (
              <Card className="mb-4 flex min-h-[220px] items-center justify-center gap-3 px-6 text-sm text-primary">
                <Loader2 className="size-5 animate-spin" />
                <span>
                  保持当前配装，正在{state.deep ? '遍历队友顺序，' : ''}
                  比较挂元素、接球和出招时机。每套模拟 {state.iterations} 次…
                </span>
              </Card>
            )}
            {simStatus === 'dirty' && (
              <Alert variant="warning" className="mb-4">
                配置已更改，点击「开始模拟」重新比较手法。
                {baseline ? ` 对照组为 ${fmt(baseline.dps)} DPS。` : ''}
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

          {/* Simulation Report */}
          {simStatus === 'idle' && result && (
            <ReportView
              data={result}
              chars={members}
              baseline={baseline}
              onToggleBaseline={() =>
                setBaseline(prev =>
                  prev
                    ? null
                    : {
                        names: `${findChar(result.best.driver).name}站场 · ${partyLabel}`,
                        dps: result.best.dps,
                        conditions: conditionsKey,
                        engine: result.engine,
                      }
                )
              }
            />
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
          result={result}
          onSave={name => {
            const entry = { name, state, dps: result?.best.dps, names: partyLabel }
            const next = [entry, ...savedList]
            if (persist('saved', next)) {
              setSavedList(next)
              setSaveOpen(false)
            }
          }}
        />

        <ArchiveDialog
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          list={savedList}
          onLoad={loadedState => commitChange(loadedState, true)}
          onDelete={idx => {
            const next = savedList.filter((_, i) => i !== idx)
            if (persist('saved', next)) setSavedList(next)
          }}
        />

        <HelpDialog open={helpOpen} onOpenChange={setHelpOpen} db={db} />

        <BattleSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          state={state}
          db={db}
          onApply={patch => commitChange({ ...state, ...patch }, false)}
        />

        <CharacterPickerDialog
          open={swapSlot !== null}
          onOpenChange={isOpen => !isOpen && setSwapSlot(null)}
          team={state.team}
          slotIndex={swapSlot ?? 0}
          db={db}
          onPick={nextBuild => replaceMember(swapSlot, nextBuild, false)}
        />

        <CharacterEditDialog
          open={editSlot !== null}
          onOpenChange={isOpen => !isOpen && setEditSlot(null)}
          memberBuild={editSlot !== null ? state.team[editSlot] : null}
          state={state}
          db={db}
          onApply={nextBuild => replaceMember(editSlot, nextBuild, false)}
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

Promise.all(['/catalog.json', '/recording-team.json'].map(url => fetch(url).then(r => r.json())))
  .then(([db, recording]) => {
    createRoot(document.getElementById('root')).render(<CalculatorApp db={db} recording={recording} />)
  })
