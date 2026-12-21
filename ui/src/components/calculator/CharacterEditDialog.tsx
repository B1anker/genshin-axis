import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, Minus, Play, Plus, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { InputNumber } from '@/components/ui/input-number'
import { ConstellationSlider } from '@/components/ui/constellation-slider'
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
  compactName,
} from '@/components/common/GenshinMedia'
import { GearPickerDialog } from './GearPickerDialog'
import { aggregate, build, mainOptions, recommendedSets, subOptions } from '@public/builds.ts'
import { allowedSwitches, switches } from '@public/mechanics.ts'
import { maxLevel, maxRefine, weaponInfo } from '@public/gear.ts'
import { isValidCharacterLevel } from '../../../../lib/config.ts'
import { useCatalogPart } from '@/lib/catalog'
import { effectStage } from '@public/sets.ts'
import { bonusText, combatSkills, effectiveInput } from '@public/talent-editor.ts'
import { talentBonuses } from '@public/talents.ts'
import { attr, dec } from '@public/ui.ts'
import {
  artifactRollTiers,
  buildMetrics,
  extractSubstatRolls,
  packSubstatRolls,
  pieceMetrics,
  quickSubKeys,
  rollValues,
  subCap,
  suggestedRollsForChar,
} from '@public/quick-build.ts'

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

function readSets(setState) {
  const [a = '', b = ''] = setState.drafts[setState.mode] ?? []
  return setState.mode === 'four' ? [a, a] : [a, b]
}

export function makeSlotDraft(memberBuild, charId) {
  const legal = Object.keys(allowedSwitches(charId))
  return {
    draft: {
      level: String(memberBuild.level),
      hp: String(memberBuild.hp ?? 100),
      cons: String(memberBuild.cons),
      talents: memberBuild.talents.map(String),
      unlocks: Object.fromEntries(legal.map(k => [k, memberBuild.unlocks?.[k] !== false])),
      weapon: memberBuild.weapon,
      weaponLevel: String(memberBuild.weaponLevel),
      refine: String(memberBuild.refine),
      pieces: structuredClone(memberBuild.pieces),
    },
    setState: setsToState(memberBuild.sets),
  }
}

export function toMemberBuild(slotEntry, baseMember, db) {
  const { draft, setState } = slotEntry
  const char = db.characters.find(c => c.id === baseMember.id)
  const charWeapons = db.weapons.filter(w => w.weaponType === char.weaponType)
  const equipped = charWeapons.find(w => w.id === draft.weapon) ?? charWeapons[0]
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
    sets: readSets(setState),
    pieces: draft.pieces.map(p => ({
      main: p.main,
      value: Number(p.value) || 0,
      subs: p.subs.map(([k, v]) => [k, Number(v) || 0]),
    })),
    ...(baseMember.technique ? { technique: baseMember.technique } : {}),
  }
}

function parseStrictInt(raw: string | number): number | null {
  const s = String(raw ?? '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isInteger(n) ? n : null
}

function parseStrictFinite(raw: string | number): number | null {
  const s = String(raw ?? '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function validatePieces(pieces) {
  const mainErrors = new Map<number, string>()
  const errors = new Map<string, string>() // key: `${pieceIdx}-${subIdx}` -> msg
  const pieceErrors: string[] = []
  for (const [i, p] of pieces.entries()) {
    const mainMax = mainOptions[i][p.main]
    const mainVal = parseStrictFinite(p.value)
    if (mainVal === null || mainVal < 0 || mainVal > mainMax) {
      const msg = `${slotNames[i]}主词条应在 0 至 ${mainMax} 之间`
      mainErrors.set(i, msg)
      pieceErrors.push(msg)
    }
    const used = new Set([p.main])
    for (const [j, [k, raw]] of p.subs.entries()) {
      const v = parseStrictFinite(raw)
      if (v === null) {
        const msg = `${slotNames[i]}副词条「${attr[k]}」请填写有效数值`
        errors.set(`${i}-${j}`, msg)
        pieceErrors.push(msg)
        continue
      }
      if (v < 0) {
        const msg = `${slotNames[i]}的「${attr[k]}」不能为负数`
        errors.set(`${i}-${j}`, msg)
        pieceErrors.push(msg)
        continue
      }
      if (!v) continue
      const cap = subCap(k)
      if (k === p.main) {
        const msg = `${slotNames[i]}副词条「${attr[k]}」与主词条冲突`
        errors.set(`${i}-${j}`, msg)
        pieceErrors.push(msg)
      } else if (used.has(k)) {
        const msg = `${slotNames[i]}存在重复副词条「${attr[k]}」`
        errors.set(`${i}-${j}`, msg)
        pieceErrors.push(msg)
      } else if (v > cap) {
        const msg = `${slotNames[i]}的「${attr[k]}」超出上限（最大 ${cap}）`
        errors.set(`${i}-${j}`, msg)
        pieceErrors.push(msg)
      } else {
        used.add(k)
      }
    }
  }
  return { mainErrors, errors, firstError: pieceErrors[0] ?? '' }
}

export function validateSlotDraft(slotEntry, char, equipped) {
  const { draft, setState } = slotEntry
  const fields: {
    level?: string
    hp?: string
    cons?: string
    talents: (string | undefined)[]
    weaponLevel?: string
    refine?: string
    setIdx: number
  } = {
    talents: [undefined, undefined, undefined],
    setIdx: -1,
  }
  const allErrors: string[] = []

  const lvl = parseStrictInt(draft.level)
  if (lvl === null || !isValidCharacterLevel(lvl)) {
    fields.level = '可填 1–90、95 或 100'
    allErrors.push(`角色等级${fields.level}`)
  }

  const hp = parseStrictInt(draft.hp)
  if (hp === null || hp < 1 || hp > 100) {
    fields.hp = '应为 1 至 100 的整数'
    allErrors.push(`初始生命 % ${fields.hp}`)
  }

  const consLimit = char.id === 'aloy' ? 0 : 6
  const cons = parseStrictInt(draft.cons)
  if (cons === null || cons < 0 || cons > consLimit) {
    fields.cons = consLimit === 0 ? '该角色暂无命座' : '应为 0 至 6 的整数'
    allErrors.push(`命座${fields.cons}`)
  }

  const skillLabels = ['普通攻击', '元素战技', '元素爆发']
  for (let i = 0; i < 3; i++) {
    const t = parseStrictInt(draft.talents[i])
    if (t === null || t < 1 || t > 10) {
      fields.talents[i] = '基础等级应为 1 至 10 的整数'
      allErrors.push(`${skillLabels[i]}${fields.talents[i]}`)
    }
  }

  const wMax = maxLevel(equipped)
  const wl = parseStrictInt(draft.weaponLevel)
  if (wl === null || wl < 1 || wl > wMax) {
    fields.weaponLevel = `应为 1 至 ${wMax} 的整数`
    allErrors.push(`武器等级${fields.weaponLevel}`)
  }

  const hasRefineMeta = equipped?.maxRefine != null || (equipped?.effects?.length ?? 0) > 0
  const rLimit = hasRefineMeta ? maxRefine(equipped) : ((equipped?.rarity ?? 5) >= 3 ? 5 : 1)
  if (rLimit > 1) {
    const ref = parseStrictInt(draft.refine)
    if (ref === null || ref < 1 || ref > rLimit) {
      fields.refine = `应为 1 至 ${rLimit} 的整数`
      allErrors.push(`精炼${fields.refine}`)
    }
  }

  const selSets = setState.drafts[setState.mode] ?? []
  const missingSet = selSets.indexOf('')
  if (missingSet >= 0) {
    fields.setIdx = missingSet
    allErrors.push('请选择完整的圣遗物套装')
  }

  const piecesCheck = validatePieces(draft.pieces)
  if (piecesCheck.firstError) allErrors.push(piecesCheck.firstError)

  return {
    fields,
    pieceMainErrors: piecesCheck.mainErrors,
    pieceSubErrors: piecesCheck.errors,
    firstError: allErrors[0] ?? '',
  }
}

export function CharacterEditDialog({
  open,
  onOpenChange,
  initialSlot = 0,
  loadPanel,
  state,
  db,
  onApplyTeam,
}) {
  const [slotIndex, setSlotIndex] = useState(initialSlot ?? 0)
  const [slots, setSlots] = useState([])
  const [artifactMode, setArtifactMode] = useState('pieces') // 'pieces' | 'quick'
  const [gearPicker, setGearPicker] = useState(null)
  const [passiveOpen, setPassiveOpen] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [setInvalidIdx, setSetInvalidIdx] = useState(-1)
  const [discardConfirm, setDiscardConfirm] = useState(false)
  const [previewState, setPreviewState] = useState({ status: 'loading', panel: null, error: '' })
  const formRef = useRef(null)

  useEffect(() => {
    if (open && state?.team?.length === 4) {
      setSlotIndex(initialSlot ?? 0)
      setSlots(state.team.map(m => makeSlotDraft(m, m.id)))
      setErrorMsg('')
      setSetInvalidIdx(-1)
      setPassiveOpen(false)
      setDiscardConfirm(false)
      setPreviewState({ status: 'loading', panel: null, error: '' })
    } else setSlots([])
  }, [open, initialSlot, state?.team])

  const teamMembers = useMemo(
    () => (state?.team ?? []).map(b => db.characters.find(c => c.id === b.id)),
    [state?.team, db.characters]
  )

  const activeSlot = slots[slotIndex]
  const memberBuild = state?.team?.[slotIndex]
  const char = teamMembers[slotIndex]

  const charWeapons = useMemo(
    () => (char ? db.weapons.filter(w => w.weaponType === char.weaponType) : []),
    [db.weapons, char]
  )
  const unlocks = useMemo(() => (char ? Object.entries(switches(char.id)) : []), [char])

  const weapon = useMemo(
    () => charWeapons.find(w => w.id === activeSlot?.draft?.weapon) ?? charWeapons[0],
    [charWeapons, activeSlot?.draft?.weapon]
  )
  const active = open && activeSlot
  const currentSelectedSets = activeSlot ? activeSlot.setState.drafts[activeSlot.setState.mode] ?? [] : []
  const charDetail = useCatalogPart(db.partsPath, active && char ? 'char-' + char.id : '')
  const weaponDetail = useCatalogPart(db.partsPath, active && weapon ? 'weapon-' + weapon.id : '')
  const setDetails = [
    useCatalogPart(db.partsPath, active && currentSelectedSets[0] ? 'set-' + currentSelectedSets[0] : ''),
    useCatalogPart(db.partsPath, active && currentSelectedSets[1] ? 'set-' + currentSelectedSets[1] : ''),
  ]
  const equipped = weaponDetail.data ? { ...weapon, ...weaponDetail.data } : weapon

  const parsedTeam = useMemo(() => {
    if (!slots.length || !state?.team?.length) return null
    return state.team.map((m, i) => toMemberBuild(slots[i], m, db))
  }, [slots, state?.team, db])

  const dirtySlots = useMemo(() => {
    if (!parsedTeam || !state?.team) return [false, false, false, false]
    return parsedTeam.map((b, i) => {
      const orig = state.team[i]
      const cleanOrig = toMemberBuild(makeSlotDraft(orig, orig.id), orig, db)
      return JSON.stringify(b) !== JSON.stringify(cleanOrig)
    })
  }, [parsedTeam, state?.team, db])

  const hasUnsaved = dirtySlots.some(Boolean)

  const slotValidations = useMemo(() => {
    if (!slots.length || !teamMembers.length) return []
    return slots.map((s, i) => {
      const m = teamMembers[i]
      if (!m) return { fields: { talents: [undefined, undefined, undefined], setIdx: -1 }, pieceMainErrors: new Map<number, string>(), pieceSubErrors: new Map<string, string>(), firstError: '' }
      const mWeapons = db.weapons.filter(w => w.weaponType === m.weaponType)
      const mWeapon = mWeapons.find(w => w.id === s.draft.weapon) ?? mWeapons[0]
      const resolvedWeapon = i === slotIndex && weaponDetail.data && mWeapon?.id === weapon?.id
        ? { ...mWeapon, ...weaponDetail.data }
        : mWeapon
      return validateSlotDraft(s, m, resolvedWeapon)
    })
  }, [slots, teamMembers, db.weapons, slotIndex, weaponDetail.data, weapon?.id])

  const activeValidation = slotValidations[slotIndex]

  // Debounced live panel preview (retains previous panel while updating to prevent layout flash)
  const previewPayloadKey = useMemo(() => (parsedTeam ? JSON.stringify(parsedTeam) : ''), [parsedTeam])

  useEffect(() => {
    if (!open || !parsedTeam || !activeSlot || !char || !state || !activeValidation) return
    if (activeValidation.firstError) {
      setPreviewState(prev => ({ ...prev, status: 'invalid', error: activeValidation.firstError }))
      return
    }
    setPreviewState(prev => ({ ...prev, status: 'loading', error: '' }))
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const data = await loadPanel({ ...state, team: parsedTeam }, ctrl.signal)
        if (!ctrl.signal.aborted) {
          setPreviewState({ status: 'ready', panel: data.characters[slotIndex], error: '' })
        }
      } catch (e) {
        if (!ctrl.signal.aborted) {
          setPreviewState(prev => ({ ...prev, status: 'error', error: e.message }))
        }
      }
    }, 280)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [open, previewPayloadKey, slotIndex, loadPanel, activeValidation?.firstError])

  if (!char || !activeSlot || !equipped || !memberBuild) return null

  const { draft, setState } = activeSlot

  function updateDraft(updater) {
    setErrorMsg('')
    setDiscardConfirm(false)
    setSlots(prev =>
      prev.map((s, idx) => (idx === slotIndex ? { ...s, draft: updater(s.draft) } : s))
    )
  }

  function updateSetState(updater) {
    setSetInvalidIdx(-1)
    setErrorMsg('')
    setDiscardConfirm(false)
    setSlots(prev =>
      prev.map((s, idx) => (idx === slotIndex ? { ...s, setState: updater(s.setState) } : s))
    )
  }

  function requestClose() {
    if (hasUnsaved && !discardConfirm) {
      setDiscardConfirm(true)
      return
    }
    setDiscardConfirm(false)
    onOpenChange(false)
  }

  const consList = char.id === 'aloy' ? [] : (charDetail.data ?? char).constellations
  const consLimit = consList?.length ?? 6
  const consNum = Number(draft.cons)
  const validCons = Number.isInteger(consNum) && consNum >= 0 && consNum <= consLimit ? consNum : 0
  const teamForTalents = state.team.map((m, idx) => {
    const meta = teamMembers[idx]
    const cNum = idx === slotIndex ? validCons : Number(slots[idx]?.draft?.cons ?? m.cons)
    return { ...meta, ...m, cons: Number.isInteger(cNum) ? cNum : m.cons }
  })
  const talentBonusesList = talentBonuses(teamForTalents, slotIndex)
  const skills = combatSkills(charDetail.data ?? char)
  const skillLabels = ['普通攻击', '元素战技', '元素爆发']

  const wInfo = equipped.statsByLevel ? weaponInfo(equipped) : { level: maxLevel(equipped), stat: equipped.summary }
  const rLimit = maxRefine(equipped)
  const wRank = Math.min(Number(draft.refine) || 1, rLimit)
  const subOptionEntries = subOptions.map(k => [k, attr[k]])

  const numericPieces = draft.pieces.map(p => ({
    main: p.main,
    value: Number(p.value) || 0,
    subs: p.subs.map(([k, v]) => [k, Number(v) || 0]),
  }))
  const totals = aggregate(numericPieces)
  const metrics = buildMetrics(numericPieces)
  const liveValidation = activeValidation ?? {
    fields: { talents: [undefined, undefined, undefined], setIdx: -1 },
    pieceMainErrors: new Map<number, string>(),
    pieceSubErrors: new Map<string, string>(),
    firstError: '',
  }
  const activeConsInfo = validCons > 0 ? consList?.find(r => r.level === validCons) : null
  const quickRolls = extractSubstatRolls(numericPieces)

  function switchSetMode(next) {
    updateSetState(prev => {
      const { mode, drafts } = prev
      const primary =
        drafts[mode]?.[0] || drafts.four?.[0] || drafts.mixed?.[0] || drafts.two?.[0] || ''
      const nextDrafts = { ...drafts }
      nextDrafts[next] ??= next === 'none' ? [] : next === 'mixed' ? [primary, ''] : [primary]
      return { mode: next, drafts: nextDrafts }
    })
  }

  function handleChooseWeapon(item, rank) {
    const nextLimit = maxRefine(item)
    updateDraft(d => ({
      ...d,
      weapon: item.id,
      weaponLevel: String(Math.min(Number(d.weaponLevel) || 90, maxLevel(item))),
      refine: String(nextLimit === 1 ? 1 : Math.min(rank, nextLimit)),
    }))
  }

  function handleChooseSet(sIdx, item) {
    updateSetState(prev => {
      const arr = [...(prev.drafts[prev.mode] ?? [])]
      if (item.id && arr[1 - sIdx] === item.id) return prev
      arr[sIdx] = item.id
      return { ...prev, drafts: { ...prev.drafts, [prev.mode]: arr } }
    })
  }

  function handleMainChange(pieceIdx, key) {
    updateDraft(d => ({
      ...d,
      pieces: d.pieces.map((p, i) =>
        i !== pieceIdx
          ? p
          : {
              main: key,
              value: mainOptions[pieceIdx][key],
              subs: p.subs.map(([sk, sv]) => (sk === key ? [sk, 0] : [sk, sv])),
            }
      ),
    }))
  }

  function handleSubKeyChange(pieceIdx, subIdx, key) {
    updateDraft(d => ({
      ...d,
      pieces: d.pieces.map((p, i) =>
        i !== pieceIdx
          ? p
          : { ...p, subs: p.subs.map((pair, j) => (j === subIdx ? [key, pair[1]] : pair)) }
      ),
    }))
  }

  function handleSubValChange(pieceIdx, subIdx, valStr) {
    updateDraft(d => ({
      ...d,
      pieces: d.pieces.map((p, i) =>
        i !== pieceIdx
          ? p
          : { ...p, subs: p.subs.map((pair, j) => (j === subIdx ? [pair[0], valStr] : pair)) }
      ),
    }))
  }

  function applyQuickRolls(nextMains, nextRollCounts) {
    const { pieces } = packSubstatRolls(nextMains, nextRollCounts)
    updateDraft(d => ({ ...d, pieces }))
  }

  function handleQuickRollChange(statKey, deltaOrVal, absolute = false) {
    const mains = draft.pieces.map(p => p.main)
    const eligibleCount = mains.filter(m => m !== statKey).length
    const maxRolls = Math.floor((eligibleCount * subCap(statKey)) / rollValues[statKey])
    const cur = quickRolls[statKey] ?? 0
    const nextVal = Math.max(0, Math.min(maxRolls, absolute ? Number(deltaOrVal) || 0 : cur + deltaOrVal))
    applyQuickRolls(mains, { ...quickRolls, [statKey]: nextVal })
  }

  function commitAll(andRun) {
    // Validate every edited slot (including 1–90, 95, 100 level rule and bounds)
    for (let i = 0; i < slots.length; i++) {
      const v = slotValidations[i]
      if (!v?.firstError) continue
      setSlotIndex(i)
      if (v.fields.setIdx >= 0) setSetInvalidIdx(v.fields.setIdx)
      setErrorMsg(`${teamMembers[i].name}：${v.firstError}`)
      return
    }
    onApplyTeam(parsedTeam, andRun)
    setDiscardConfirm(false)
    onOpenChange(false)
  }

  function handleSubmit(e) {
    e.preventDefault()
    commitAll(true)
  }

  const totalEffectiveRolls = quickSubKeys.reduce((sum, k) => sum + (quickRolls[k] ?? 0), 0)

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={nextOpen => {
          if (!nextOpen) requestClose()
          else onOpenChange(true)
        }}
      >
        <DialogContent
          onEscapeKeyDown={e => {
            if (hasUnsaved && !discardConfirm) {
              e.preventDefault()
              setDiscardConfirm(true)
            }
          }}
          onPointerDownOutside={e => {
            if (hasUnsaved) {
              e.preventDefault()
              setDiscardConfirm(true)
            }
          }}
          className={cn(char.element, 'w-[min(96vw,960px)]')}
        >
          <DialogHeader className="py-2.5 flex-wrap gap-2">
            <Avatar char={char} className="size-8" />
            <DialogTitle>{char.name} · 角色配装</DialogTitle>

            {/* 4-character switcher */}
            <div className="ml-auto mr-7 flex items-center gap-1 rounded-xl bg-muted/70 p-1">
              {teamMembers.map((m, idx) => {
                const active = idx === slotIndex
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSlotIndex(idx)
                      setErrorMsg('')
                      setSetInvalidIdx(-1)
                      setPassiveOpen(false)
                    }}
                    className={cn(
                      m.element,
                      'relative flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition-all',
                      active
                        ? 'bg-card font-semibold text-[var(--tone)] shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    <Avatar char={m} className="!size-5 text-[10px]" />
                    <span className="hidden sm:inline max-w-16 truncate">{compactName(m.name)}</span>
                    {slotValidations[idx]?.firstError ? (
                      <span
                        title={slotValidations[idx].firstError}
                        className="size-1.5 rounded-full bg-destructive"
                      />
                    ) : dirtySlots[idx] ? (
                      <span
                        title="有未保存修改"
                        className="size-1.5 rounded-full bg-primary"
                      />
                    ) : null}
                  </button>
                )
              })}
            </div>
          </DialogHeader>

          <div
            aria-label="配装后的初始面板"
            className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-border bg-[#f2f8f7] px-6 py-2.5"
          >
            {previewState.status === 'invalid' ? (
              <span className="text-xs text-[#a65618]">{previewState.error}</span>
            ) : previewState.status === 'error' && !previewState.panel ? (
              <span className="text-xs text-destructive">初始面板 · {previewState.error}</span>
            ) : previewState.panel ? (
              <>
                <strong className="flex items-center gap-1.5 text-[13px] font-semibold text-primary">
                  初始面板
                  {previewState.status === 'loading' && (
                    <Loader2 className="size-3.5 animate-spin opacity-70" />
                  )}
                </strong>
                <StatGrid char={char} panel={previewState.panel} columns={4} className="flex-1" />
              </>
            ) : (
              <span className="text-xs text-muted-foreground">正在更新初始面板…</span>
            )}
          </div>

          <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="space-y-3.5 pt-3.5">
              {/* Character level, HP, Constellation Slider */}
              <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-[248px_1fr]">
                <div className="grid grid-cols-2 items-center gap-3 rounded-xl border border-border/80 bg-card/85 px-3.5 py-3 shadow-2xs">
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-1">
                      <Label htmlFor="ed-level" className="text-xs font-medium text-muted-foreground">
                        角色等级
                      </Label>
                      <span className="text-[10px] text-muted-foreground/80">1–90/95/100</span>
                    </div>
                    <Input
                      id="ed-level"
                      type="number"
                      min={1}
                      max={100}
                      className="h-9 tabular-nums"
                      aria-invalid={Boolean(liveValidation.fields.level) || undefined}
                      value={draft.level}
                      onChange={e => updateDraft(d => ({ ...d, level: e.target.value }))}
                    />
                    {liveValidation.fields.level && (
                      <p className="text-[11px] leading-tight text-destructive">
                        {liveValidation.fields.level}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-1">
                      <Label htmlFor="ed-hp" className="text-xs font-medium text-muted-foreground">
                        初始生命 %
                      </Label>
                      <span className="text-[10px] text-muted-foreground/80">1–100%</span>
                    </div>
                    <Input
                      id="ed-hp"
                      type="number"
                      min={1}
                      max={100}
                      className="h-9 tabular-nums"
                      aria-invalid={Boolean(liveValidation.fields.hp) || undefined}
                      value={draft.hp}
                      onChange={e => updateDraft(d => ({ ...d, hp: e.target.value }))}
                    />
                    {liveValidation.fields.hp && (
                      <p className="text-[11px] leading-tight text-destructive">
                        {liveValidation.fields.hp}
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  {charDetail.status}
                  <ConstellationSlider
                    key={char.id}
                    aria-label="命座等级"
                    value={validCons}
                    max={consLimit}
                    activeLabel={
                      consLimit === 0
                        ? '暂无命座'
                        : validCons === 0
                          ? '0 命'
                          : activeConsInfo
                            ? `${validCons} 命 · ${activeConsInfo.name}`
                            : `${validCons} 命`
                    }
                    headerExtra={
                      consList?.length > 0 ? (
                        <div
                          role="group"
                          aria-label="选择命座"
                          className="flex items-center gap-1"
                        >
                          {consList.map(r => {
                            const active = r.level <= validCons
                            const pressed = r.level === validCons
                            return (
                              <Tooltip key={r.level}>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    aria-label={`${r.level} 命 ${r.name}`}
                                    aria-pressed={pressed}
                                    onClick={() =>
                                      updateDraft(d => ({
                                        ...d,
                                        cons: String(
                                          Number(d.cons) === r.level ? r.level - 1 : r.level
                                        ),
                                      }))
                                    }
                                    className="group relative flex cursor-pointer justify-center rounded-full p-0.5 transition-transform active:scale-95"
                                  >
                                    <img
                                      src={r.image}
                                      alt=""
                                      className={cn(
                                        'size-6.5 rounded-full object-contain p-0.5 transition-all',
                                        active || 'bg-[#a0adb9] opacity-60 group-hover:opacity-100',
                                        active && 'bg-[var(--tone)] opacity-100',
                                        pressed && 'ring-2 ring-[#6b5cf6] ring-offset-1'
                                      )}
                                    />
                                    <span
                                      className={cn(
                                        'absolute -bottom-0.5 -right-0.5 inline-flex size-3.5 items-center justify-center rounded-full text-[9px] font-semibold shadow-2xs ring-1 ring-border',
                                        pressed
                                          ? 'bg-[#584cf2] text-white'
                                          : 'bg-card text-muted-foreground'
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
                      ) : null
                    }
                    onValueChange={v => updateDraft(d => ({ ...d, cons: String(v) }))}
                  />
                  {liveValidation.fields.cons && (
                    <p className="mt-1 text-[11px] leading-tight text-destructive">
                      {liveValidation.fields.cons}
                    </p>
                  )}
                </div>
              </div>

              {/* Talents */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <strong className="text-[13px] font-semibold text-foreground">天赋等级</strong>
                  <span className="text-[11px] text-muted-foreground">
                    基础 1–10，命座与队友加成自动计入；突破按已突破处理
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                  {skills.map((s, i) => {
                    const bonuses = talentBonusesList[i]
                    const { extra, level, corrected } = effectiveInput(
                      Number(draft.talents[i]),
                      bonuses
                    )
                    return (
                      <div
                        key={s.kind}
                        className="rounded-xl border border-border/60 bg-muted/55 px-3 py-2.5 text-[13px]"
                      >
                        <label
                          htmlFor={`ed-talent-${i}`}
                          className="flex items-center gap-2 font-semibold whitespace-nowrap"
                        >
                          <img
                            src={s.image}
                            alt=""
                            className="size-6 rounded-full bg-[var(--tone)] p-0.5 object-contain shrink-0"
                          />
                          <span>{skillLabels[i]}</span>
                          <span className="truncate text-xs font-normal text-muted-foreground">
                            {s.name}
                          </span>
                        </label>
                        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                          <InputNumber
                            id={`ed-talent-${i}`}
                            aria-label={skillLabels[i]}
                            aria-invalid={Boolean(liveValidation.fields.talents[i]) || undefined}
                            min={1}
                            max={10}
                            value={draft.talents[i]}
                            onValueChange={nextVal =>
                              updateDraft(d => {
                                const next = [...d.talents]
                                next[i] = nextVal
                                return { ...d, talents: next }
                              })
                            }
                            className="h-8 w-[96px]"
                          />
                          <div
                            className={cn(
                              'flex min-w-0 flex-wrap items-center justify-end gap-1.5',
                              extra > 0 && 'text-primary'
                            )}
                          >
                            {extra > 0 && (
                              <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-medium">
                                {bonusText(bonuses, teamForTalents)}
                              </span>
                            )}
                            <b className="text-xs font-semibold tabular-nums text-foreground whitespace-nowrap">
                              生效 Lv.{level ?? '—'}
                            </b>
                          </div>
                        </div>
                        {liveValidation.fields.talents[i] && (
                          <div className="mt-1.5 text-xs text-[#96461a]">
                            {corrected !== null ? (
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraft(d => {
                                    const next = [...d.talents]
                                    next[i] = String(corrected)
                                    return { ...d, talents: next }
                                  })
                                }
                                className="cursor-pointer rounded bg-[#ffebd6] px-2 py-0.5 text-left text-xs underline underline-offset-2"
                              >
                                生效 {draft.talents[i]} 级？改填基础 {corrected} 级
                              </button>
                            ) : (
                              <span className="text-destructive">{liveValidation.fields.talents[i]}</span>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Character-specific unlocks */}
              {unlocks.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-xl border border-border/60 bg-muted/55 px-3.5 py-2.5">
                  {unlocks.map(([k, label]) => (
                    <label
                      key={k}
                      className="flex cursor-pointer items-center gap-2 text-[13px] select-none"
                    >
                      <Checkbox
                        aria-label={label}
                        checked={draft.unlocks[k] !== false}
                        onCheckedChange={v =>
                          updateDraft(d => ({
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
              <div className="space-y-2 border-t border-border/70 pt-3.5">
                <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-[minmax(0,1fr)_104px_116px]">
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
                    className="col-span-2 flex w-full cursor-pointer items-center gap-3 rounded-xl border border-input bg-card p-2 pr-3 text-left transition-all duration-150 hover:border-primary/60 hover:bg-accent/30 active:scale-[0.99] md:col-span-1"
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
                    <ChevronRight className="ml-auto size-4 text-muted-foreground" />
                  </button>

                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between gap-1">
                      <Label htmlFor="ed-wl" className="text-xs font-medium text-muted-foreground">
                        武器等级
                      </Label>
                      <span className="text-[10px] text-muted-foreground/80">1–{wInfo.level}</span>
                    </div>
                    <Input
                      id="ed-wl"
                      type="number"
                      min={1}
                      max={wInfo.level}
                      className="h-9 tabular-nums"
                      aria-invalid={Boolean(liveValidation.fields.weaponLevel) || undefined}
                      value={draft.weaponLevel}
                      onChange={e => updateDraft(d => ({ ...d, weaponLevel: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ed-refine" className="text-xs font-medium text-muted-foreground">
                      精炼
                    </Label>
                    <InputNumber
                      id="ed-refine"
                      aria-label="精炼"
                      aria-invalid={Boolean(liveValidation.fields.refine) || undefined}
                      min={1}
                      max={rLimit}
                      disabled={rLimit === 1}
                      value={rLimit === 1 ? '1' : draft.refine}
                      onValueChange={nextVal => updateDraft(d => ({ ...d, refine: nextVal }))}
                      className="h-9"
                    />
                  </div>
                </div>

                {(liveValidation.fields.weaponLevel || liveValidation.fields.refine) && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-destructive">
                    {liveValidation.fields.weaponLevel && <span>武器等级：{liveValidation.fields.weaponLevel}</span>}
                    {liveValidation.fields.refine && <span>精炼：{liveValidation.fields.refine}</span>}
                  </div>
                )}

                {weaponDetail.status}
                {equipped.passive && (
                  <Collapsible open={passiveOpen} onOpenChange={setPassiveOpen}>
                    <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 pl-1 text-xs font-medium text-primary hover:underline">
                      <ChevronDown
                        className={cn('size-3.5 transition-transform', passiveOpen && 'rotate-180')}
                      />
                      {equipped.passive} · 精炼 {wRank} 阶
                    </CollapsibleTrigger>
                    <CollapsibleContent className="pl-1 pt-1.5 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                      {equipped.effects[wRank - 1] ?? ''}
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </div>

              {/* Artifact Set Mode & Chooser */}
              <section
                aria-label="圣遗物套装"
                className="space-y-3 rounded-xl border border-border/60 bg-muted/50 p-3.5"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <strong className="text-sm font-semibold">圣遗物套装</strong>
                  <Tabs value={setState.mode} onValueChange={switchSetMode}>
                    <TabsList aria-label="套装组合">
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
                      const item = db.sets.find(s => s.id === id)
                      const info = setDetails[i].data ? { ...item, ...setDetails[i].data } : item
                      const count = setState.mode === 'four' ? 4 : 2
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
                                count,
                                recommended: recommendedSets(char, count, parsedTeam),
                              })
                            }
                            className={cn(
                              'flex w-full cursor-pointer items-center gap-3 rounded-xl border bg-card p-2 pr-3 text-left transition-all duration-150 hover:border-primary/60 hover:bg-accent/30 active:scale-[0.99]',
                              invalid ? 'border-destructive' : 'border-input'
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
                            <ChevronRight className="ml-auto size-4 text-muted-foreground" />
                          </button>

                          <div
                            className={cn(
                              'space-y-1.5 self-center text-xs leading-relaxed',
                              invalid ? 'text-destructive' : 'text-muted-foreground'
                            )}
                          >
                            {!id ? (
                              <span>
                                {setState.mode === 'mixed'
                                  ? '请选两个不同的套装，分别激活两件套效果。'
                                  : '请选择一个套装。'}
                              </span>
                            ) : setDetails[i].status ? (
                              setDetails[i].status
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
                                      <div key={count} className="flex items-start gap-2.5">
                                        <Badge variant={variant} className="mt-0.5 min-w-[92px] shrink-0 justify-center">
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

              {/* Artifact Mode Switcher + Summary Badges */}
              <div className="flex flex-wrap items-center gap-3">
                <Tabs value={artifactMode} onValueChange={setArtifactMode}>
                  <TabsList aria-label="圣遗物编辑模式">
                    <TabsTrigger value="pieces" className="px-3 text-xs">
                      逐件精细编辑
                    </TabsTrigger>
                    <TabsTrigger value="quick" className="px-3 text-xs">
                      <Sparkles className="size-3.5" />
                      标准词条快配
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="secondary">副词条双暴 {metrics.subCv} 分</Badge>
                  <Badge variant="muted">约 {metrics.totalRolls} 词条</Badge>
                </div>
                <span className="text-xs text-muted-foreground ml-auto">
                  引擎按五件合计词条结算，两种模式实时互通。
                </span>
              </div>

              {artifactMode === 'quick' ? (
                /* Quick Standard Roll Mode */
                <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-3.5">
                  {/* Main stats selector for Sands / Goblet / Circlet */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {[2, 3, 4].map(slotIdx => {
                      const p = draft.pieces[slotIdx]
                      const mains = Object.entries(mainOptions[slotIdx]).map(([k]) => [k, attr[k]])
                      return (
                        <div key={slotIdx} className="space-y-1">
                          <Label className="flex items-center gap-1.5 text-xs">
                            <SlotIcon index={slotIdx} className="size-3.5" />
                            {slotNames[slotIdx]}主词条
                          </Label>
                          <Select
                            value={p.main}
                            onValueChange={v => {
                              const nextMains = draft.pieces.map((pc, idx) =>
                                idx === slotIdx ? v : pc.main
                              )
                              applyQuickRolls(nextMains, quickRolls)
                            }}
                          >
                            <SelectTrigger size="sm" className="h-8 text-xs font-medium">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {mains.map(([k, label]) => (
                                <SelectItem key={k} value={k}>
                                  {label} ({mainOptions[slotIdx][k]})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )
                    })}
                  </div>

                  {/* Quick Tier Presets */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                    <span className="text-xs font-medium text-foreground">一键档位：</span>
                    {artifactRollTiers.map(tier => (
                      <Button
                        key={tier.id}
                        size="xs"
                        variant="outline"
                        title={tier.desc}
                        onClick={() => {
                          const mains = draft.pieces.map(p => p.main)
                          const rolls = suggestedRollsForChar(char, mains, tier.rolls, db)
                          applyQuickRolls(mains, rolls)
                        }}
                      >
                        {tier.label}
                      </Button>
                    ))}
                    <span className="ml-auto text-xs text-primary font-semibold">
                      当前主要词条合计：{totalEffectiveRolls} 条
                    </span>
                  </div>

                  {/* Per-stat Roll Steppers */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {quickSubKeys.map(statKey => {
                      const count = quickRolls[statKey] ?? 0
                      const totalVal = count * rollValues[statKey]
                      const isPct = attr[statKey].endsWith('%')
                      return (
                        <div
                          key={statKey}
                          className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                        >
                          <span className="w-24 font-medium text-foreground">
                            {attr[statKey].replace(' %', '')}
                          </span>
                          <div className="flex items-center gap-1">
                            <Button
                              variant="outline"
                              size="icon-xs"
                              aria-label={`减少${attr[statKey]}词条`}
                              disabled={count <= 0}
                              onClick={() => handleQuickRollChange(statKey, -1)}
                            >
                              <Minus className="size-3" />
                            </Button>
                            <Input
                              type="number"
                              min={0}
                              max={40}
                              aria-label={`${attr[statKey]}词条数`}
                              value={count}
                              onChange={e => handleQuickRollChange(statKey, e.target.value, true)}
                              className="h-7 w-12 px-1 text-center text-xs font-semibold"
                            />
                            <Button
                              variant="outline"
                              size="icon-xs"
                              aria-label={`增加${attr[statKey]}词条`}
                              onClick={() => handleQuickRollChange(statKey, 1)}
                            >
                              <Plus className="size-3" />
                            </Button>
                          </div>
                          <span className="ml-auto text-right font-medium text-primary">
                            +{dec(totalVal)}
                            {isPct ? '%' : ''}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : (
                /* 5 Artifact Pieces Exact Editor */
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  {draft.pieces.map((p, i) => {
                    const mains = Object.entries(mainOptions[i]).map(([k]) => [k, attr[k]])
                    const pm = pieceMetrics(p)
                    const usedNonzero = new Set(
                      p.subs.filter(([, sv]) => Number(sv) > 0).map(([sk]) => sk)
                    )
                    return (
                      <div key={i} className="space-y-1.5 rounded-xl bg-muted/80 p-2.5">
                        <div className="flex items-center justify-between px-0.5">
                          <strong className="flex items-center gap-1.5 text-[13px] font-semibold">
                            <SlotIcon index={i} />
                            {slotNames[i]}
                          </strong>
                          {pm.cv > 0 && (
                            <span className="text-[10px] font-medium text-primary">
                              {pm.cv}分
                            </span>
                          )}
                        </div>

                        <div className="space-y-0.5 pb-1">
                          <div className="grid grid-cols-[minmax(0,1fr)_48px] gap-1">
                            <Select
                              value={p.main}
                              disabled={mains.length <= 1}
                              onValueChange={v => handleMainChange(i, v)}
                            >
                              <SelectTrigger
                                size="sm"
                                aria-label={`${slotNames[i]}主词条类型`}
                                className="h-8 gap-0.5 border-primary/30 bg-accent/60 px-1.5 text-[11.5px] font-semibold text-primary [&_svg]:size-3.5"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {mains.map(([k, label]) => (
                                  <SelectItem key={k} value={k}>
                                    {label.replace(' %', '%')}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Input
                              type="number"
                              aria-label={`${slotNames[i]}主词条数值`}
                              aria-invalid={Boolean(liveValidation.pieceMainErrors.get(i)) || undefined}
                              min={0}
                              max={mainOptions[i][p.main]}
                              step="any"
                              value={p.value}
                              onChange={e =>
                                updateDraft(d => ({
                                  ...d,
                                  pieces: d.pieces.map((pc, idx) =>
                                    idx === i ? { ...pc, value: e.target.value } : pc
                                  ),
                                }))
                              }
                              className={cn(
                                'h-8 border-primary/30 bg-accent/60 px-1 text-center text-xs font-semibold text-primary',
                                liveValidation.pieceMainErrors.get(i) && 'border-destructive text-destructive'
                              )}
                            />
                          </div>
                          {liveValidation.pieceMainErrors.get(i) && (
                            <div className="px-0.5 text-[10px] leading-tight text-destructive">
                              {liveValidation.pieceMainErrors.get(i)}
                            </div>
                          )}
                        </div>

                        {p.subs.map(([sk, sv], j) => {
                          const rowErr = liveValidation.pieceSubErrors.get(`${i}-${j}`)
                          return (
                            <div key={j} className="space-y-0.5">
                              <div className="grid grid-cols-[minmax(0,1fr)_48px] gap-1">
                                <Select
                                  value={sk}
                                  onValueChange={v => handleSubKeyChange(i, j, v)}
                                >
                                  <SelectTrigger
                                    size="sm"
                                    aria-label={`${slotNames[i]}副词条${j + 1}类型`}
                                    aria-invalid={Boolean(rowErr) || undefined}
                                    className={cn(
                                      'h-8 gap-0.5 px-1.5 text-[11.5px] [&_svg]:size-3.5',
                                      rowErr && 'border-destructive'
                                    )}
                                  >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {subOptionEntries.map(([k, label]) => {
                                      const conflict =
                                        k !== sk && (k === p.main || usedNonzero.has(k))
                                      return (
                                        <SelectItem key={k} value={k} disabled={conflict}>
                                          {label.replace(' %', '%')}
                                          {k === p.main ? '（主）' : ''}
                                        </SelectItem>
                                      )
                                    })}
                                  </SelectContent>
                                </Select>
                                <Input
                                  type="number"
                                  aria-label={`${slotNames[i]}副词条${j + 1}数值`}
                                  aria-invalid={Boolean(rowErr) || undefined}
                                  min={0}
                                  max={subCap(sk)}
                                  step="any"
                                  required
                                  value={sv}
                                  onChange={e => handleSubValChange(i, j, e.target.value)}
                                  className={cn(
                                    'h-8 px-1 text-center text-xs',
                                    rowErr && 'border-destructive text-destructive'
                                  )}
                                />
                              </div>
                              {rowErr && (
                                <div className="px-0.5 text-[10px] leading-tight text-destructive">
                                  {rowErr}
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )
                  })}
                </div>
              )}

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

              {(errorMsg || liveValidation.firstError) && (
                <div className="flex items-center gap-1.5 text-xs font-medium text-destructive" role="alert">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  <span>{errorMsg || liveValidation.firstError}</span>
                </div>
              )}
            </DialogBody>

            {discardConfirm && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-[#fff6e9] px-5 py-2.5 text-xs text-[#96461a]">
                <span>当前有未保存的配装修改，确定放弃并关闭吗？</span>
                <div className="flex items-center gap-2">
                  <Button size="xs" variant="outline" onClick={() => setDiscardConfirm(false)}>
                    继续编辑
                  </Button>
                  <Button
                    size="xs"
                    variant="destructive"
                    onClick={() => {
                      setDiscardConfirm(false)
                      onOpenChange(false)
                    }}
                  >
                    放弃修改
                  </Button>
                </div>
              </div>
            )}

            <DialogFooter className="justify-between">
              <Button
                variant="ghost"
                onClick={() => {
                  const def = build(char, db)
                  setSlots(prev =>
                    prev.map((s, idx) => (idx === slotIndex ? makeSlotDraft(def, char.id) : s))
                  )
                }}
              >
                恢复示例
              </Button>
              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={requestClose}>
                  取消
                </Button>
                <Button variant="secondary" onClick={() => commitAll(false)}>
                  仅应用
                </Button>
                <Button type="submit">
                  <Play className="size-3.5 fill-current" />
                  应用并模拟
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <GearPickerDialog
        partsPath={db.partsPath}
        open={Boolean(gearPicker)}
        onOpenChange={isOpen => !isOpen && setGearPicker(null)}
        items={gearPicker?.items ?? charWeapons}
        selected={gearPicker?.selected ?? ''}
        excluded={gearPicker?.excluded ?? ''}
        initialRefine={gearPicker?.refine ?? 1}
        count={gearPicker?.count ?? 4}
        recommended={gearPicker?.recommended}
        characterName={compactName(char.name)}
        onChoose={(item, rank) => {
          if (gearPicker?.kind === 'weapon') handleChooseWeapon(item, rank)
          else if (gearPicker?.kind === 'set') handleChooseSet(gearPicker.slotIdx, item)
        }}
      />
    </>
  )
}
