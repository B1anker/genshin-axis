import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Avatar,
  GearImage,
  RarityStars,
  SlotIcon,
  StatGrid,
} from '@/components/common/GenshinMedia'
import { GearPickerDialog } from './GearPickerDialog'
import { aggregate, build, mainOptions, subOptions } from '@public/builds.ts'
import { switches } from '@public/mechanics.ts'
import { maxRefine, weaponInfo } from '@public/gear.ts'
import { effectStage } from '@public/sets.ts'
import { bonusText, combatSkills, effectiveInput } from '@public/talent-editor.ts'
import { talentBonuses } from '@public/talents.ts'
import { attr, dec } from '@public/ui.ts'

const slotNames = ['生之花', '死之羽', '时之沙', '空之杯', '理之冠']
const setModes = [
  ['four', '四件套'],
  ['mixed', '2 + 2'],
  ['two', '两件套'],
  ['none', '无套装'],
]

function setsToState(sets: string[]): { mode: string; drafts: Record<string, string[]> } {
  const [first, second] = (sets ?? []).filter(Boolean)
  const mode = !first ? 'none' : !second ? 'two' : first === second ? 'four' : 'mixed'
  return {
    mode,
    drafts: { [mode]: [...new Set((sets ?? []).filter(Boolean))] },
  }
}

export function CharacterEditDialog({ open, onOpenChange, memberBuild, state, db, onApply }) {
  const char = useMemo(
    () => db.characters.find(c => c.id === memberBuild?.id),
    [db.characters, memberBuild?.id]
  )
  const charWeapons = useMemo(
    () => (char ? db.weapons.filter(w => w.weaponType === char.weaponType) : []),
    [db.weapons, char]
  )
  const unlocks = useMemo(() => (char ? Object.entries(switches(char.id)) : []), [char])

  const [draft, setDraft] = useState(null)
  const [setState, setSetState] = useState<{ mode: string; drafts: Record<string, string[]> }>({
    mode: 'four',
    drafts: { four: [''] },
  })
  const [gearPicker, setGearPicker] = useState(null)
  const [passiveOpen, setPassiveOpen] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [setInvalidIdx, setSetInvalidIdx] = useState(-1)
  const [previewState, setPreviewState] = useState({ status: 'loading', panel: null, error: '' })
  const formRef = useRef(null)

  function initFromBuild(b) {
    setDraft({
      level: String(b.level),
      hp: String(b.hp ?? 100),
      cons: String(b.cons),
      talents: b.talents.map(String),
      unlocks: Object.fromEntries(unlocks.map(([k]) => [k, b.unlocks?.[k] !== false])),
      weapon: b.weapon,
      weaponLevel: String(b.weaponLevel),
      refine: String(b.refine),
      pieces: structuredClone(b.pieces),
    })
    setSetState(setsToState(b.sets))
    setErrorMsg('')
    setSetInvalidIdx(-1)
    setPassiveOpen(false)
  }

  useEffect(() => {
    if (open && memberBuild && char) {
      initFromBuild(memberBuild)
    }
  }, [open, memberBuild, char])

  const equipped = useMemo(
    () => charWeapons.find(w => w.id === draft?.weapon) ?? charWeapons[0],
    [charWeapons, draft?.weapon]
  )

  const currentSelectedSets = setState.drafts[setState.mode] ?? []

  function currentReadSets() {
    const [a = '', b = ''] = setState.drafts[setState.mode] ?? []
    return setState.mode === 'four' ? [a, a] : [a, b]
  }

  const parsedBuild = useMemo(() => {
    if (!draft || !char) return null
    return {
      id: char.id,
      level: Number(draft.level),
      cons: Number(draft.cons),
      talents: draft.talents.map(Number),
      hp: Number(draft.hp),
      unlocks: draft.unlocks,
      weapon: equipped.id,
      weaponLevel: Number(draft.weaponLevel),
      refine: Number(draft.refine),
      sets: currentReadSets(),
      pieces: draft.pieces.map(p => ({
        main: p.main,
        value: Number(p.value) || 0,
        subs: p.subs.map(([k, v]) => [k, Number(v) || 0]),
      })),
    }
  }, [draft, char, equipped, setState])

  // Debounced live panel preview
  useEffect(() => {
    if (!open || !parsedBuild || !char || !state) return
    const invalidTalent = draft.talents.some(v => {
      const n = Number(v)
      return !Number.isInteger(n) || n < 1 || n > 10
    })
    if (invalidTalent) {
      setPreviewState({
        status: 'invalid',
        panel: null,
        error: '基础天赋等级可填 1 至 10。请在天赋栏核对加成后的等级。',
      })
      return
    }
    setPreviewState(prev => ({ ...prev, status: 'loading' }))
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const idx = state.team.findIndex(b => b.id === char.id)
        const team = state.team.map((b, j) => (j === idx ? parsedBuild : b))
        const res = await fetch('/panel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...state, team }),
          signal: ctrl.signal,
        })
        const data = await res.json()
        if (!res.ok) throw Error(data.error)
        if (!ctrl.signal.aborted) {
          setPreviewState({ status: 'ready', panel: data.characters[idx], error: '' })
        }
      } catch (e) {
        if (!ctrl.signal.aborted) {
          setPreviewState({ status: 'error', panel: null, error: e.message })
        }
      }
    }, 180)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [open, parsedBuild, char, state])

  if (!char || !draft || !equipped) return null

  const consList = char.id === 'aloy' ? [] : char.constellations
  const consNum = Number(draft.cons)
  const validCons = Number.isInteger(consNum) && consNum >= 0 && consNum <= consList.length ? consNum : 0
  const teamForTalents = state.team.map(m => {
    const meta = db.characters.find(x => x.id === m.id)
    return m.id === char.id ? { ...meta, ...m, cons: validCons } : { ...meta, ...m }
  })
  const memberIndex = teamForTalents.findIndex(m => m.id === char.id)
  const talentBonusesList = talentBonuses(teamForTalents, memberIndex)
  const skills = combatSkills(char)
  const skillLabels = ['普通攻击', '元素战技', '元素爆发']

  const wInfo = weaponInfo(equipped)
  const rLimit = maxRefine(equipped)
  const wRank = Math.min(Number(draft.refine) || 1, rLimit)
  const subOptionEntries = subOptions.map(k => [k, attr[k]])
  const totals = aggregate(
    draft.pieces.map(p => ({
      main: p.main,
      value: Number(p.value) || 0,
      subs: p.subs.map(([k, v]) => [k, Number(v) || 0]),
    }))
  )

  function switchSetMode(next) {
    setSetInvalidIdx(-1)
    setSetState(prev => {
      const { mode, drafts } = prev
      const primary =
        drafts[mode]?.[0] || drafts.four?.[0] || drafts.mixed?.[0] || drafts.two?.[0] || ''
      const nextDrafts = { ...drafts }
      nextDrafts[next] ??= next === 'none' ? [] : next === 'mixed' ? [primary, ''] : [primary]
      return { mode: next, drafts: nextDrafts }
    })
  }

  function handleChooseWeapon(item, rank) {
    const nextInfo = weaponInfo(item)
    const nextLimit = maxRefine(item)
    setDraft(d => ({
      ...d,
      weapon: item.id,
      weaponLevel: String(Math.min(Number(d.weaponLevel) || 90, nextInfo.level)),
      refine: String(nextLimit === 1 ? 1 : Math.min(rank, nextLimit)),
    }))
  }

  function handleChooseSet(slotIdx, item) {
    setSetInvalidIdx(-1)
    setSetState(prev => {
      const arr = [...(prev.drafts[prev.mode] ?? [])]
      if (item.id && arr[1 - slotIdx] === item.id) return prev
      arr[slotIdx] = item.id
      return {
        ...prev,
        drafts: { ...prev.drafts, [prev.mode]: arr },
      }
    })
  }

  function handleMainChange(pieceIdx, key) {
    setErrorMsg('')
    setDraft(d => {
      const pieces = d.pieces.map((p, i) => {
        if (i !== pieceIdx) return p
        return {
          main: key,
          value: mainOptions[pieceIdx][key],
          // Never silently transfer a crit or flat roll to a different stat
          subs: p.subs.map(([sk, sv]) => (sk === key ? [sk, 0] : [sk, sv])),
        }
      })
      return { ...d, pieces }
    })
  }

  function handleSubKeyChange(pieceIdx, subIdx, key) {
    setErrorMsg('')
    setDraft(d => {
      const pieces = d.pieces.map((p, i) => {
        if (i !== pieceIdx) return p
        const subs = p.subs.map((pair, j) => (j === subIdx ? [key, pair[1]] : pair))
        return { ...p, subs }
      })
      return { ...d, pieces }
    })
  }

  function handleSubValChange(pieceIdx, subIdx, valStr) {
    setErrorMsg('')
    setDraft(d => {
      const pieces = d.pieces.map((p, i) => {
        if (i !== pieceIdx) return p
        const subs = p.subs.map((pair, j) => (j === subIdx ? [pair[0], valStr] : pair))
        return { ...p, subs }
      })
      return { ...d, pieces }
    })
  }

  function handleSubmit(e) {
    e.preventDefault()
    if (!formRef.current?.reportValidity()) return
    const missingSet = currentSelectedSets.indexOf('')
    if (missingSet >= 0) {
      setSetInvalidIdx(missingSet)
      return
    }
    for (const [i, p] of parsedBuild.pieces.entries()) {
      const used = new Set([p.main])
      for (const [k, v] of p.subs) {
        if (!v) continue
        if (used.has(k) || v > (k === 'hp' ? 2000 : ['em', 'def', 'atk'].includes(k) ? 150 : 50)) {
          setErrorMsg(`${slotNames[i]}的「${attr[k]}」重复或数值超出范围，请调整。`)
          return
        }
        used.add(k)
      }
    }
    const finalBuild = memberBuild.technique
      ? { ...parsedBuild, technique: memberBuild.technique }
      : parsedBuild
    onApply(finalBuild)
    onOpenChange(false)
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className={cn(char.element, 'w-[min(96vw,940px)]')}>
          <DialogHeader className="py-2.5">
            <Avatar char={char} className="size-9" />
            <DialogTitle>{char.name} · 角色配置</DialogTitle>
          </DialogHeader>

          <div
            aria-label="配装后的初始面板"
            className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-border bg-[#f2f8f7] px-6 py-2.5"
          >
            {previewState.status === 'invalid' ? (
              <span className="text-xs text-muted-foreground">{previewState.error}</span>
            ) : previewState.status === 'error' ? (
              <span className="text-xs text-destructive">初始面板 · {previewState.error}</span>
            ) : previewState.panel ? (
              <>
                <strong className="text-[13px] font-semibold text-primary">初始面板</strong>
                <StatGrid char={char} panel={previewState.panel} columns={4} className="flex-1" />
              </>
            ) : (
              <span className="text-xs text-muted-foreground">正在更新初始面板…</span>
            )}
          </div>

          <form ref={formRef} onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="space-y-4 pt-4">
              {/* Character level, HP, Constellation */}
              <div className="grid grid-cols-3 items-end gap-3 lg:grid-cols-[1fr_1fr_0.75fr_2.2fr]">
                <div className="space-y-1">
                  <Label htmlFor="ed-level">角色等级</Label>
                  <Input
                    id="ed-level"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={draft.level}
                    onChange={e => setDraft(d => ({ ...d, level: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ed-hp">初始生命 %</Label>
                  <Input
                    id="ed-hp"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={draft.hp}
                    onChange={e => setDraft(d => ({ ...d, hp: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ed-cons">命座</Label>
                  <Input
                    id="ed-cons"
                    type="number"
                    min={0}
                    max={consList.length}
                    required
                    value={draft.cons}
                    onChange={e => setDraft(d => ({ ...d, cons: e.target.value }))}
                  />
                </div>

                {consList.length > 0 && (
                  <div
                    role="group"
                    aria-label="选择命座"
                    className="col-span-3 flex items-center justify-between gap-1.5 lg:col-span-1"
                  >
                    {consList.map(r => {
                      const active = r.level <= consNum
                      const pressed = r.level === consNum
                      return (
                        <Tooltip key={r.level}>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              aria-label={`${r.level} 命 ${r.name}`}
                              aria-pressed={pressed}
                              onClick={() =>
                                setDraft(d => ({
                                  ...d,
                                  cons: String(Number(d.cons) === r.level ? r.level - 1 : r.level),
                                }))
                              }
                              className="group relative flex flex-1 cursor-pointer justify-center rounded-full p-0.5 transition-transform active:scale-95"
                            >
                              <img
                                src={r.image}
                                alt=""
                                className={cn(
                                  'size-8.5 rounded-full object-contain p-0.5 transition-all',
                                  active || 'bg-[#a0adb9] opacity-65 group-hover:opacity-100',
                                  active && 'bg-[var(--tone)] opacity-100',
                                  pressed && 'ring-2 ring-[var(--bar)] ring-offset-2'
                                )}
                              />
                              <span
                                className={cn(
                                  'absolute -bottom-1 right-[calc(50%-18px)] inline-flex size-4 items-center justify-center rounded-full text-[10px] font-semibold shadow-2xs ring-1 ring-[#dee6e7]',
                                  pressed
                                    ? 'bg-[var(--tone)] text-white'
                                    : 'bg-white text-[#586d7b]'
                                )}
                              >
                                {r.level}
                              </span>
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-xs space-y-1">
                            <div className="font-semibold">
                              {r.level} 命 · {r.name}
                            </div>
                            <p className="text-[11px] opacity-90 whitespace-pre-line">
                              {r.description}
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Talents */}
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                {skills.map((s, i) => {
                  const bonuses = talentBonusesList[i]
                  const { extra, level, corrected } = effectiveInput(
                    Number(draft.talents[i]),
                    bonuses
                  )
                  return (
                    <div key={s.kind} className="rounded-xl bg-[#f5f7f8] p-3 text-[13px]">
                      <label
                        htmlFor={`ed-talent-${i}`}
                        className="flex items-center gap-2 font-semibold whitespace-nowrap"
                      >
                        <img
                          src={s.image}
                          alt=""
                          className="size-7 rounded-full bg-[var(--tone)] p-0.5 object-contain"
                        />
                        {skillLabels[i]}
                        <span className="truncate text-xs font-normal text-muted-foreground">
                          {s.name}
                        </span>
                      </label>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-[#526774]">
                        <span>基础</span>
                        <Input
                          id={`ed-talent-${i}`}
                          aria-label={skillLabels[i]}
                          type="number"
                          min={1}
                          max={10}
                          required
                          value={draft.talents[i]}
                          onChange={e =>
                            setDraft(d => {
                              const next = [...d.talents]
                              next[i] = e.target.value
                              return { ...d, talents: next }
                            })
                          }
                          className="h-8 w-14 text-center font-semibold"
                        />
                        <div
                          className={cn(
                            'ml-auto flex flex-wrap items-center justify-end gap-1.5',
                            extra > 0 && 'text-[#096e65]'
                          )}
                        >
                          {extra > 0 && (
                            <span className="rounded bg-[#d9f0eb] px-1.5 py-0.5 text-[11px] font-medium">
                              {bonusText(bonuses, teamForTalents)}
                            </span>
                          )}
                          <b className="text-[13px]">生效 Lv.{level ?? '—'}</b>
                        </div>
                      </div>
                      {level === null && (
                        <div className="mt-2 text-xs text-[#96461a]">
                          {corrected !== null ? (
                            <button
                              type="button"
                              onClick={() =>
                                setDraft(d => {
                                  const next = [...d.talents]
                                  next[i] = String(corrected)
                                  return { ...d, talents: next }
                                })
                              }
                              className="cursor-pointer rounded bg-[#ffebd6] px-2 py-0.5 text-left text-xs underline underline-offset-2 hover:bg-[#ffe0bf]"
                            >
                              生效 {draft.talents[i]} 级？改填基础 {corrected} 级
                            </button>
                          ) : (
                            '基础等级可填 1 至 10'
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              <p className="text-xs text-muted-foreground">
                天赋填基础等级（1–10），命座和队友加成自动计入。突破节点按已突破处理。
              </p>

              {/* Character-specific unlocks */}
              {unlocks.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-xl bg-muted px-3.5 py-2.5">
                  {unlocks.map(([k, label]) => (
                    <label
                      key={k}
                      className="flex cursor-pointer items-center gap-2 text-[13px] select-none"
                    >
                      <Checkbox
                        aria-label={label}
                        checked={draft.unlocks[k] !== false}
                        onCheckedChange={v =>
                          setDraft(d => ({
                            ...d,
                            unlocks: { ...d.unlocks, [k]: Boolean(v) },
                          }))
                        }
                      />
                      {label}
                    </label>
                  ))}
                </div>
              )}

              {/* Weapon selector + level + refinement */}
              <div className="grid grid-cols-2 items-end gap-3 border-t border-border pt-4 md:grid-cols-[2fr_1fr_0.75fr]">
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={`选择武器 ${equipped.name}`}
                  onClick={() =>
                    setGearPicker({
                      kind: 'weapon',
                      items: charWeapons,
                      selected: equipped.id,
                      refine: Number(draft.refine) || 1,
                    })
                  }
                  className="col-span-2 flex w-full cursor-pointer items-center gap-3 rounded-xl border border-[#cddcdf] bg-white p-2 pr-3 text-left transition-all duration-150 hover:border-[#48a59e] hover:bg-[#f6fbfa] active:scale-[0.99] md:col-span-1"
                >
                  <GearImage item={equipped} />
                  <span className="grid min-w-0 gap-0.5">
                    <strong className="truncate text-sm font-semibold text-foreground">
                      {equipped.name}
                    </strong>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <RarityStars item={equipped} />
                      <span>
                        {[equipped.weaponTypeName, wInfo.stat].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="ml-auto size-4 text-[#657b8d]" />
                </button>

                <div className="space-y-1">
                  <Label htmlFor="ed-wl">武器等级</Label>
                  <Input
                    id="ed-wl"
                    type="number"
                    min={1}
                    max={wInfo.level}
                    required
                    value={draft.weaponLevel}
                    onChange={e => setDraft(d => ({ ...d, weaponLevel: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ed-refine">精炼</Label>
                  <Input
                    id="ed-refine"
                    type="number"
                    min={1}
                    max={rLimit}
                    disabled={rLimit === 1}
                    required
                    value={rLimit === 1 ? '1' : draft.refine}
                    onChange={e => setDraft(d => ({ ...d, refine: e.target.value }))}
                  />
                </div>
              </div>

              {equipped.passive && (
                <Collapsible open={passiveOpen} onOpenChange={setPassiveOpen}>
                  <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline">
                    <ChevronDown
                      className={cn('size-3.5 transition-transform', passiveOpen && 'rotate-180')}
                    />
                    {equipped.passive} · 精炼 {wRank} 阶
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pt-1.5 whitespace-pre-line text-xs leading-7 text-muted-foreground">
                    {equipped.effects[wRank - 1] ?? ''}
                  </CollapsibleContent>
                </Collapsible>
              )}

              {/* Artifact Set Mode & Chooser */}
              <section
                aria-label="圣遗物套装"
                className="space-y-3 rounded-xl bg-muted/75 p-3.5"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <strong className="text-sm font-semibold">圣遗物套装</strong>
                  <Tabs value={setState.mode} onValueChange={switchSetMode}>
                    <TabsList aria-label="套装组合" className="bg-[#e3eaec]">
                      {setModes.map(([id, label]) => (
                        <TabsTrigger key={id} value={id} className="px-3.5 py-1 text-xs">
                          {label}
                        </TabsTrigger>
                      ))}
                    </TabsList>
                  </Tabs>
                </div>

                {currentSelectedSets.length ? (
                  <div className="space-y-2.5">
                    {currentSelectedSets.map((id, i) => {
                      const label =
                        setState.mode === 'mixed'
                          ? `两件套 ${i + 1}`
                          : setModes.find(([k]) => k === setState.mode)?.[1]
                      const info = db.sets.find(s => s.id === id)
                      const invalid = setInvalidIdx === i
                      const bonuses = info?.bonuses?.filter(
                        b => b.count === 2 || (b.count === 4 && setState.mode === 'four')
                      )
                      const maxRarity = info ? Math.max(...(info.rarities ?? [5])) : 5

                      return (
                        <div
                          key={i}
                          className="grid grid-cols-1 items-start gap-3 md:grid-cols-[minmax(220px,30%)_minmax(0,1fr)]"
                        >
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            aria-invalid={invalid || undefined}
                            aria-label={`选择${label} ${info?.name ?? ''}`}
                            onClick={() =>
                              setGearPicker({
                                kind: 'set',
                                slotIdx: i,
                                items: db.sets,
                                selected: id,
                                excluded: currentSelectedSets[1 - i] ?? '',
                                count: setState.mode === 'four' ? 4 : 2,
                              })
                            }
                            className={cn(
                              'flex w-full cursor-pointer items-center gap-3 rounded-xl border bg-white p-2 pr-3 text-left transition-all duration-150 hover:border-[#48a59e] hover:bg-[#f6fbfa] active:scale-[0.99]',
                              invalid ? 'border-destructive' : 'border-[#cddcdf]'
                            )}
                          >
                            <GearImage item={info} />
                            <span className="grid min-w-0 gap-0.5">
                              <strong className="truncate text-sm font-semibold text-foreground">
                                {info ? info.name : '选择圣遗物'}
                              </strong>
                              <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                {info && <RarityStars item={info} />}
                                <span>{label}</span>
                              </span>
                            </span>
                            <ChevronRight className="ml-auto size-4 text-[#657b8d]" />
                          </button>

                          <div
                            className={cn(
                              'space-y-1.5 self-center text-xs leading-relaxed',
                              invalid ? 'text-destructive' : 'text-[#425a6a]'
                            )}
                          >
                            {!id ? (
                              <span>
                                {setState.mode === 'mixed'
                                  ? '请选两个不同的套装，分别激活两件套效果。'
                                  : '请选择一个套装。'}
                              </span>
                            ) : !bonuses?.length ? (
                              <span>套装说明暂不可用，仍可模拟。</span>
                            ) : (
                              <>
                                {bonuses.map(({ count, description }) => {
                                  const stage = effectStage(
                                    info,
                                    count,
                                    previewState.panel?.sources
                                  )
                                  const variant =
                                    stage === '暂未模拟'
                                      ? 'warning'
                                      : stage === '战斗结算'
                                        ? 'secondary'
                                        : 'default'
                                  return (
                                    <div key={count} className="flex items-start gap-2">
                                      <Badge variant={variant} className="mt-0.5 shrink-0">
                                        {count}件{stage ? ` · ${stage}` : ''}
                                      </Badge>
                                      <span>{description}</span>
                                    </div>
                                  )
                                })}
                                {maxRarity < 5 && (
                                  <p className="text-xs text-[#895322]">
                                    这套圣遗物最高为 {maxRarity} 星，请按实际词条填写数值。
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">只计算五件圣遗物的主副词条。</p>
                )}
              </section>

              <p className="text-xs text-muted-foreground">
                套装加成由引擎计算，无需填入词条。百分比按面板显示值填写，例如 46.6。未使用的副词条填
                0。切换主词条后，相同的副词条会清零。
              </p>

              {/* 5 Artifact Pieces */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                {draft.pieces.map((p, i) => {
                  const mains = Object.entries(mainOptions[i]).map(([k]) => [k, attr[k]])
                  return (
                    <div key={i} className="space-y-1.5 rounded-xl bg-muted/80 p-2.5">
                      <strong className="flex items-center gap-1.5 px-0.5 text-[13px] font-semibold">
                        <SlotIcon index={i} />
                        {slotNames[i]}
                      </strong>

                      <div className="grid grid-cols-[1fr_54px] gap-1 pb-1">
                        <Select
                          value={p.main}
                          disabled={mains.length <= 1}
                          onValueChange={v => handleMainChange(i, v)}
                        >
                          <SelectTrigger
                            size="sm"
                            aria-label={`${slotNames[i]}主词条类型`}
                            className="h-8 border-[#cae8e2] bg-[#ebfaf6] px-2 text-xs font-semibold text-[#06766a]"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {mains.map(([k, label]) => (
                              <SelectItem key={k} value={k}>
                                {label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Input
                          type="number"
                          aria-label={`${slotNames[i]}主词条数值`}
                          min={0}
                          max={mainOptions[i][p.main]}
                          step="any"
                          required
                          value={p.value}
                          onChange={e =>
                            setDraft(d => ({
                              ...d,
                              pieces: d.pieces.map((pc, idx) =>
                                idx === i ? { ...pc, value: e.target.value } : pc
                              ),
                            }))
                          }
                          className="h-8 border-[#cae8e2] bg-[#ebfaf6] px-1 text-center text-xs font-semibold text-[#06766a]"
                        />
                      </div>

                      {p.subs.map(([sk, sv], j) => (
                        <div key={j} className="grid grid-cols-[1fr_54px] gap-1">
                          <Select
                            value={sk}
                            onValueChange={v => handleSubKeyChange(i, j, v)}
                          >
                            <SelectTrigger
                              size="sm"
                              aria-label={`${slotNames[i]}副词条${j + 1}类型`}
                              className="h-8 px-1.5 text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {subOptionEntries.map(([k, label]) => (
                                <SelectItem key={k} value={k}>
                                  {label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Input
                            type="number"
                            aria-label={`${slotNames[i]}副词条${j + 1}数值`}
                            min={0}
                            max={2000}
                            step="any"
                            required
                            value={sv}
                            onChange={e => handleSubValChange(i, j, e.target.value)}
                            className="h-8 px-1 text-center text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  )
                })}
              </div>

              {/* Totals */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                <strong className="font-semibold text-foreground">词条合计</strong>
                {Object.entries<number>(totals)
                  .filter(([, v]) => v > 0)
                  .map(([k, v]) => (
                    <span key={k}>
                      {attr[k].replace(' %', '')}{' '}
                      <b className="font-semibold text-foreground">
                        +{dec(v)}
                        {attr[k].endsWith('%') ? '%' : ''}
                      </b>
                    </span>
                  ))}
              </div>

              {errorMsg && (
                <div className="text-xs font-medium text-destructive" role="alert">
                  {errorMsg}
                </div>
              )}
            </DialogBody>

            <DialogFooter className="justify-between">
              <Button variant="ghost" onClick={() => initFromBuild(build(char, db))}>
                恢复示例
              </Button>
              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  取消
                </Button>
                <Button type="submit">应用设置</Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <GearPickerDialog
        open={Boolean(gearPicker)}
        onOpenChange={isOpen => !isOpen && setGearPicker(null)}
        items={gearPicker?.items ?? charWeapons}
        selected={gearPicker?.selected ?? ''}
        excluded={gearPicker?.excluded ?? ''}
        initialRefine={gearPicker?.refine ?? 1}
        count={gearPicker?.count ?? 4}
        onChoose={(item, rank) => {
          if (gearPicker?.kind === 'weapon') handleChooseWeapon(item, rank)
          else if (gearPicker?.kind === 'set') handleChooseSet(gearPicker.slotIdx, item)
        }}
      />
    </>
  )
}
