import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Flower2,
  Loader2,
  Minus,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Swords,
  UserRound,
  X,
} from 'lucide-react'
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
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar, GearImage, RarityStars, SlotIcon, StatGrid, compactName } from '@/components/common/GenshinMedia'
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

const gearRow = 'grid items-start gap-3 sm:grid-cols-[minmax(255px,32%)_minmax(0,1fr)] sm:gap-5'
const talentRow =
  'grid grid-cols-[minmax(0,1fr)_100px_68px] items-center gap-2 max-[350px]:grid-cols-[minmax(0,1fr)_96px_56px] sm:grid-cols-[minmax(0,1fr)_112px_90px]'
const modeTab = 'px-3 py-1 text-xs hover:bg-card data-[state=active]:bg-card max-[360px]:px-2'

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
      unlocks: Object.fromEntries(legal.map((k) => [k, memberBuild.unlocks?.[k] !== false])),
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
  const char = db.characters.find((c) => c.id === baseMember.id)
  const charWeapons = db.weapons.filter((w) => w.weaponType === char.weaponType)
  const equipped = charWeapons.find((w) => w.id === draft.weapon) ?? charWeapons[0]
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
    pieces: draft.pieces.map((p) => ({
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
  const rLimit = hasRefineMeta ? maxRefine(equipped) : (equipped?.rarity ?? 5) >= 3 ? 5 : 1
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

function GearButton({ item, caption, label, invalid = false, onClick }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={label}
      aria-invalid={invalid || undefined}
      onClick={onClick}
      className={cn(
        'flex w-full min-w-0 items-center gap-3 rounded-xl border bg-card p-2 pr-3 text-left transition-colors hover:border-primary/60 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring',
        invalid ? 'border-destructive' : 'border-input',
      )}
    >
      <GearImage key={item?.id} item={item} />
      <span className="grid min-w-0 gap-0.5">
        <strong className="truncate text-sm font-semibold">{item?.name ?? '选择圣遗物'}</strong>
        <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {item && <RarityStars item={item} className="dark:!text-[var(--edge)]" />}
          {caption}
        </span>
      </span>
      <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

function SectionTitle({ icon: Icon, children }) {
  return (
    <h3 className="flex items-center gap-2 text-[15px] font-semibold whitespace-nowrap">
      <Icon className="size-4.5 text-primary" />
      {children}
    </h3>
  )
}

export function CharacterEditDialog({ open, onOpenChange, initialSlot = 0, loadPanel, state, db, onApplyTeam }) {
  const [slotIndex, setSlotIndex] = useState(initialSlot ?? 0)
  const [slots, setSlots] = useState([])
  const [artifactMode, setArtifactMode] = useState('pieces') // 'pieces' | 'quick'
  const [gearPicker, setGearPicker] = useState(null)
  const [passiveOpen, setPassiveOpen] = useState(false)
  const [discardConfirm, setDiscardConfirm] = useState(false)
  const [previewState, setPreviewState] = useState({ status: 'loading', panels: null, error: '' })
  const [previewAttempt, setPreviewAttempt] = useState(0)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (open && state?.team?.length === 4) {
      setSlotIndex(initialSlot ?? 0)
      setSlots(state.team.map((m) => makeSlotDraft(m, m.id)))
      setPassiveOpen(false)
      setDiscardConfirm(false)
      setPreviewState({ status: 'loading', panels: null, error: '' })
    } else setSlots([])
  }, [open, initialSlot, state?.team])

  const teamMembers = useMemo(
    () => (state?.team ?? []).map((b) => db.characters.find((c) => c.id === b.id)),
    [state?.team, db.characters],
  )

  const activeSlot = slots[slotIndex]
  const memberBuild = state?.team?.[slotIndex]
  const char = teamMembers[slotIndex]

  const charWeapons = useMemo(
    () => (char ? db.weapons.filter((w) => w.weaponType === char.weaponType) : []),
    [db.weapons, char],
  )
  const unlocks = useMemo(() => (char ? Object.entries(switches(char.id)) : []), [char])

  const weapon = useMemo(
    () => charWeapons.find((w) => w.id === activeSlot?.draft?.weapon) ?? charWeapons[0],
    [charWeapons, activeSlot?.draft?.weapon],
  )
  const active = open && activeSlot
  const currentSelectedSets = activeSlot ? (activeSlot.setState.drafts[activeSlot.setState.mode] ?? []) : []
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
      if (!m)
        return {
          fields: { talents: [undefined, undefined, undefined], setIdx: -1 },
          pieceMainErrors: new Map<number, string>(),
          pieceSubErrors: new Map<string, string>(),
          firstError: '',
        }
      const mWeapons = db.weapons.filter((w) => w.weaponType === m.weaponType)
      const mWeapon = mWeapons.find((w) => w.id === s.draft.weapon) ?? mWeapons[0]
      const resolvedWeapon =
        i === slotIndex && weaponDetail.data && mWeapon?.id === weapon?.id
          ? { ...mWeapon, ...weaponDetail.data }
          : mWeapon
      return validateSlotDraft(s, m, resolvedWeapon)
    })
  }, [slots, teamMembers, db.weapons, slotIndex, weaponDetail.data, weapon?.id])

  const activeValidation = slotValidations[slotIndex]

  // A preview contains the entire team. Switching members should never show
  // the previous member's stats or start another calculation for the same draft.
  const previewPanel = previewState.panels?.[slotIndex]
  const invalidIndex = slotValidations.findIndex((v) => v.firstError)
  const previewPayloadKey = useMemo(() => (parsedTeam ? JSON.stringify(parsedTeam) : ''), [parsedTeam])

  useEffect(() => {
    if (!open || !parsedTeam || invalidIndex !== -1) return
    setPreviewState((prev) => ({ ...prev, status: 'loading', error: '' }))
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const data = await loadPanel({ ...state, team: parsedTeam }, ctrl.signal)
        if (!ctrl.signal.aborted) {
          setPreviewState({ status: 'ready', panels: data.characters, error: '' })
        }
      } catch (e) {
        if (!ctrl.signal.aborted) {
          setPreviewState((prev) => ({ ...prev, status: 'error', error: e.message }))
        }
      }
    }, 280)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [open, previewPayloadKey, loadPanel, invalidIndex, previewAttempt])

  if (!char || !activeSlot || !equipped || !memberBuild) return null

  const { draft, setState } = activeSlot

  function updateDraft(updater) {
    setDiscardConfirm(false)
    setSlots((prev) => prev.map((s, idx) => (idx === slotIndex ? { ...s, draft: updater(s.draft) } : s)))
  }

  function updateSetState(updater) {
    setDiscardConfirm(false)
    setSlots((prev) => prev.map((s, idx) => (idx === slotIndex ? { ...s, setState: updater(s.setState) } : s)))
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
  const subOptionEntries = subOptions.map((k) => [k, attr[k]])

  const numericPieces = draft.pieces.map((p) => ({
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
  const activeConsInfo = validCons > 0 ? consList?.find((r) => r.level === validCons) : null
  const quickRolls = extractSubstatRolls(numericPieces)

  function switchSetMode(next) {
    updateSetState((prev) => {
      const { mode, drafts } = prev
      const primary = drafts[mode]?.[0] || drafts.four?.[0] || drafts.mixed?.[0] || drafts.two?.[0] || ''
      const nextDrafts = { ...drafts }
      nextDrafts[next] ??= next === 'none' ? [] : next === 'mixed' ? [primary, ''] : [primary]
      return { mode: next, drafts: nextDrafts }
    })
  }

  function handleChooseWeapon(item, rank) {
    const nextLimit = maxRefine(item)
    updateDraft((d) => ({
      ...d,
      weapon: item.id,
      weaponLevel: String(Math.min(Number(d.weaponLevel) || 90, maxLevel(item))),
      refine: String(nextLimit === 1 ? 1 : Math.min(rank, nextLimit)),
    }))
  }

  function handleChooseSet(sIdx, item) {
    updateSetState((prev) => {
      const arr = [...(prev.drafts[prev.mode] ?? [])]
      if (item.id && arr[1 - sIdx] === item.id) return prev
      arr[sIdx] = item.id
      return { ...prev, drafts: { ...prev.drafts, [prev.mode]: arr } }
    })
  }

  function handleMainChange(pieceIdx, key) {
    updateDraft((d) => ({
      ...d,
      pieces: d.pieces.map((p, i) =>
        i !== pieceIdx
          ? p
          : {
              main: key,
              value: mainOptions[pieceIdx][key],
              subs: p.subs.map(([sk, sv]) => (sk === key ? [sk, 0] : [sk, sv])),
            },
      ),
    }))
  }

  function handleSubKeyChange(pieceIdx, subIdx, key) {
    updateDraft((d) => ({
      ...d,
      pieces: d.pieces.map((p, i) =>
        i !== pieceIdx ? p : { ...p, subs: p.subs.map((pair, j) => (j === subIdx ? [key, pair[1]] : pair)) },
      ),
    }))
  }

  function handleSubValChange(pieceIdx, subIdx, valStr) {
    updateDraft((d) => ({
      ...d,
      pieces: d.pieces.map((p, i) =>
        i !== pieceIdx ? p : { ...p, subs: p.subs.map((pair, j) => (j === subIdx ? [pair[0], valStr] : pair)) },
      ),
    }))
  }

  function applyQuickRolls(nextMains, nextRollCounts) {
    const { pieces } = packSubstatRolls(nextMains, nextRollCounts)
    updateDraft((d) => ({ ...d, pieces }))
  }

  function handleQuickRollChange(statKey, deltaOrVal, absolute = false) {
    const mains = draft.pieces.map((p) => p.main)
    const eligibleCount = mains.filter((m) => m !== statKey).length
    const maxRolls = Math.floor((eligibleCount * subCap(statKey)) / rollValues[statKey])
    const cur = quickRolls[statKey] ?? 0
    const nextVal = Math.max(0, Math.min(maxRolls, absolute ? Number(deltaOrVal) || 0 : cur + deltaOrVal))
    applyQuickRolls(mains, { ...quickRolls, [statKey]: nextVal })
  }

  function selectMember(index: number) {
    setSlotIndex(index)
    setPassiveOpen(false)
    setDiscardConfirm(false)
  }

  function commitAll(andRun) {
    if (invalidIndex !== -1) {
      selectMember(invalidIndex)
      const invalid = slotValidations[invalidIndex]
      if (invalid.pieceMainErrors.size || invalid.pieceSubErrors.size) setArtifactMode('pieces')
      // Wait for the relevant member's fields to be rendered before focusing.
      requestAnimationFrame(() => {
        formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not([role="combobox"])')?.focus()
      })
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

  const previewError =
    invalidIndex === -1
      ? previewState.error
      : liveValidation.firstError || `${teamMembers[invalidIndex].name}：${slotValidations[invalidIndex].firstError}`
  const previewSources = !previewError && previewState.status === 'ready' ? previewPanel?.sources : undefined
  const totalEffectiveRolls = quickSubKeys.reduce((sum, k) => sum + (quickRolls[k] ?? 0), 0)

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) requestClose()
          else onOpenChange(true)
        }}
      >
        <DialogContent
          onEscapeKeyDown={(e) => {
            if (hasUnsaved && !discardConfirm) {
              e.preventDefault()
              setDiscardConfirm(true)
            }
          }}
          onPointerDownOutside={(e) => {
            if (hasUnsaved) {
              e.preventDefault()
              setDiscardConfirm(true)
            }
          }}
          showCloseButton={false}
          className={cn(
            char.element,
            'w-full max-sm:h-dvh max-sm:max-h-dvh max-sm:rounded-none max-sm:border-0 sm:w-[min(96vw,1000px)]',
          )}
        >
          <DialogHeader className="h-16 gap-2 overflow-hidden bg-linear-to-r from-[var(--pastel)] via-card to-card p-0 pr-2 sm:h-19 sm:gap-4 sm:pr-4">
            <Avatar
              key={char.id}
              char={char}
              className="!size-18 self-start !rounded-none !bg-transparent max-[370px]:hidden! sm:ml-3 sm:!size-22 [&_.face]:!bg-transparent"
            />
            <DialogTitle className="min-w-0 max-[370px]:pl-3">
              <span className="block font-sans text-[11px] font-medium tracking-widest text-muted-foreground sm:text-xs">
                角色配装
              </span>
              <span className="mt-0.5 flex items-center gap-1.5">
                <span className="truncate text-base sm:text-2xl" title={char.name}>
                  {compactName(char.name)}
                </span>
                <img
                  alt=""
                  className="hidden size-6 drop-shadow-[0_1px_1px_var(--tone)] sm:block"
                  src={`/lab-${char.element}.png`}
                />
              </span>
            </DialogTitle>
            <div
              role="group"
              aria-label="切换配装角色"
              className="ml-auto flex h-full shrink-0 items-center gap-0.5 sm:gap-1"
            >
              {teamMembers.map((m, idx) => {
                const active = idx === slotIndex
                const error = slotValidations[idx]?.firstError
                const status = error || (dirtySlots[idx] ? '有未保存修改' : '')
                return (
                  <button
                    key={m.id}
                    type="button"
                    title={m.name}
                    aria-label={m.name}
                    aria-description={status || undefined}
                    aria-pressed={active}
                    onClick={() => selectMember(idx)}
                    className={cn(
                      m.element,
                      'relative flex h-full items-center gap-2 px-1 text-[13px] transition-colors hover:bg-muted/60 focus-visible:outline-offset-[-3px] sm:px-2 lg:px-3',
                      active
                        ? 'font-semibold text-[var(--tone)] shadow-[inset_0_-3px_var(--tone)]'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Avatar
                      char={m}
                      className={cn(
                        '!size-7 max-[370px]:!size-6 sm:!size-8',
                        active && 'ring-1 ring-[var(--tone)] ring-offset-2 ring-offset-card',
                      )}
                    />
                    <span className="hidden max-w-15 truncate md:inline lg:max-w-20">{compactName(m.name)}</span>
                    {status && (
                      <span
                        title={status}
                        className={cn(
                          'absolute top-2.5 right-0 size-2 rounded-full ring-2 ring-card sm:right-1',
                          error ? 'bg-destructive' : 'bg-primary',
                        )}
                      />
                    )}
                  </button>
                )
              })}
            </div>
            <DialogClose asChild>
              <Button variant="ghost" size="icon-sm" aria-label="关闭" className="shrink-0 text-muted-foreground">
                <X className="size-4.5" />
              </Button>
            </DialogClose>
          </DialogHeader>

          <div
            aria-label="配装后的初始面板"
            aria-busy={!previewError && previewState.status === 'loading'}
            className="relative flex min-h-24 shrink-0 items-center gap-3 border-b border-border bg-muted/50 px-2 py-1.5 sm:min-h-16 sm:px-6"
          >
            <strong className="border-r border-border pr-5 text-[13px] font-semibold text-muted-foreground max-md:sr-only">
              初始面板
            </strong>
            {previewError ? (
              <div role="alert" className="flex flex-1 items-center justify-center gap-2 text-xs text-destructive">
                <AlertTriangle className="size-4 shrink-0" />
                <span className="wrap-anywhere">{previewError}</span>
                {invalidIndex === -1 && (
                  <Button variant="outline" size="xs" onClick={() => setPreviewAttempt((n) => n + 1)}>
                    重试
                  </Button>
                )}
              </div>
            ) : previewPanel ? (
              <StatGrid
                char={char}
                panel={previewPanel}
                className="flex-1 grid-cols-4 gap-x-0 gap-y-2 sm:grid-cols-8 [&>span]:flex-col [&>span]:gap-0 [&>span]:leading-4 [&_b]:text-sm sm:[&_b]:text-base"
              />
            ) : (
              <span className="flex-1 text-center text-xs text-muted-foreground">正在更新初始面板…</span>
            )}
            {!previewError && previewState.status === 'loading' && (
              <Loader2 className="absolute right-1 size-3.5 animate-spin text-primary" />
            )}
          </div>

          <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="divide-y divide-border px-4 py-0 sm:px-6">
              <div className="grid divide-y divide-border min-[840px]:grid-cols-2 min-[840px]:divide-x min-[840px]:divide-y-0 min-[840px]:py-5">
                <section aria-label="角色培养" className="min-w-0 space-y-3 py-4 min-[840px]:py-0 min-[840px]:pr-6">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <SectionTitle icon={UserRound}>角色培养</SectionTitle>
                    {unlocks.length > 0 && (
                      <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                        {unlocks.map(([k, label]) => (
                          <label
                            key={k}
                            className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground select-none"
                          >
                            <Checkbox
                              className="bg-card"
                              aria-label={label}
                              checked={draft.unlocks[k] !== false}
                              onCheckedChange={(v) =>
                                updateDraft((d) => ({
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
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <div className="flex items-baseline gap-2">
                        <Label htmlFor="ed-level" className="whitespace-nowrap">
                          角色等级
                        </Label>
                        <span
                          id="ed-level-range"
                          className="text-[11px] whitespace-nowrap text-muted-foreground max-[360px]:sr-only"
                        >
                          1–90、95、100
                        </span>
                      </div>
                      <Input
                        id="ed-level"
                        type="number"
                        min={1}
                        max={100}
                        aria-describedby="ed-level-range"
                        aria-invalid={Boolean(liveValidation.fields.level) || undefined}
                        value={draft.level}
                        onChange={(e) => updateDraft((d) => ({ ...d, level: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-baseline gap-2">
                        <Label htmlFor="ed-hp">
                          初始生命<span className="sr-only"> %</span>
                        </Label>
                        <span id="ed-hp-range" className="text-[11px] text-muted-foreground max-[360px]:sr-only">
                          1–100%
                        </span>
                      </div>
                      <div className="relative">
                        <Input
                          id="ed-hp"
                          type="number"
                          min={1}
                          max={100}
                          className="pr-8"
                          aria-describedby="ed-hp-range"
                          aria-invalid={Boolean(liveValidation.fields.hp) || undefined}
                          value={draft.hp}
                          onChange={(e) => updateDraft((d) => ({ ...d, hp: e.target.value }))}
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground"
                        >
                          %
                        </span>
                      </div>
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
                          <div role="group" aria-label="选择命座" className="flex items-center gap-0.5">
                            {consList.map((r) => {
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
                                        updateDraft((d) => ({
                                          ...d,
                                          cons: String(Number(d.cons) === r.level ? r.level - 1 : r.level),
                                        }))
                                      }
                                      className="group relative flex cursor-pointer justify-center rounded-full p-0.5 transition-transform active:scale-95"
                                    >
                                      <img
                                        src={r.image}
                                        alt=""
                                        className={cn(
                                          'size-6 rounded-full object-contain p-0.5 transition-colors',
                                          active
                                            ? 'bg-[var(--tone)]'
                                            : 'bg-muted-foreground/40 group-hover:bg-muted-foreground',
                                          pressed && 'ring-1 ring-[var(--tone)] ring-offset-1 ring-offset-card',
                                        )}
                                      />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="max-w-xs space-y-1">
                                    <div className="font-semibold">
                                      {r.level} 命 · {r.name}
                                    </div>
                                    <p className="text-[11px] opacity-90 whitespace-pre-line">{r.description}</p>
                                  </TooltipContent>
                                </Tooltip>
                              )
                            })}
                          </div>
                        ) : null
                      }
                      onValueChange={(v) => updateDraft((d) => ({ ...d, cons: String(v) }))}
                    />
                    {liveValidation.fields.cons && (
                      <p className="mt-1 text-[11px] leading-tight text-destructive">{liveValidation.fields.cons}</p>
                    )}
                  </div>
                </section>

                <section aria-label="天赋等级" className="min-w-0 py-4 min-[840px]:py-0 min-[840px]:pl-6">
                  <div className={cn(talentRow, 'mb-1 text-center text-xs text-muted-foreground')}>
                    <div className="flex items-center gap-1 max-[350px]:gap-0">
                      <SectionTitle icon={BookOpen}>天赋等级</SectionTitle>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            aria-label="天赋等级说明"
                            className="rounded-full p-1 hover:text-primary max-[350px]:p-0.5"
                          >
                            <CircleHelp className="size-3.5" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-60">
                          基础等级可填 1–10 级。生效等级已计入命座和队友加成，角色按已突破处理。
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <span>基础等级</span>
                    <span>生效等级</span>
                  </div>
                  {skills.map((s, i) => {
                    const bonuses = talentBonusesList[i]
                    const { extra, level, corrected } = effectiveInput(Number(draft.talents[i]), bonuses)
                    return (
                      <div key={s.kind} className="border-b border-border/60 py-2 last:border-0 last:pb-0">
                        <div className={talentRow}>
                          <label htmlFor={`ed-talent-${i}`} className="flex min-w-0 items-center gap-2.5">
                            <img
                              src={s.image}
                              alt=""
                              className="size-8 shrink-0 rounded-full bg-[var(--tone)] object-contain p-1 dark:bg-[color-mix(in_srgb,var(--tone)_55%,var(--card))]"
                            />
                            <span className="grid min-w-0">
                              <span className="text-[13px] font-medium">{skillLabels[i]}</span>
                              <span className="truncate text-xs text-muted-foreground" title={s.name}>
                                {s.name}
                              </span>
                            </span>
                          </label>
                          <InputNumber
                            id={`ed-talent-${i}`}
                            aria-label={skillLabels[i]}
                            aria-invalid={Boolean(liveValidation.fields.talents[i]) || undefined}
                            min={1}
                            max={10}
                            value={draft.talents[i]}
                            onValueChange={(nextVal) =>
                              updateDraft((d) => {
                                const next = [...d.talents]
                                next[i] = nextVal
                                return { ...d, talents: next }
                              })
                            }
                            className="h-8"
                          />
                          <div className={cn('text-center', extra > 0 && 'text-[var(--tone)]')}>
                            <b className="block text-sm font-semibold">Lv.{level ?? '—'}</b>
                            {extra > 0 && (
                              <span className="block text-[11px] leading-tight">
                                {bonusText(bonuses, teamForTalents)}
                              </span>
                            )}
                          </div>
                        </div>
                        {liveValidation.fields.talents[i] && (
                          <div className="mt-1.5 text-xs text-[#96461a]">
                            {corrected !== null ? (
                              <button
                                type="button"
                                onClick={() =>
                                  updateDraft((d) => {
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
                </section>
              </div>

              <section aria-label="武器" className="space-y-3 py-4">
                <SectionTitle icon={Swords}>武器</SectionTitle>
                <div className={gearRow}>
                  <GearButton
                    item={equipped}
                    label={`选择武器 ${equipped.name}`}
                    caption={[equipped.weaponTypeName, wInfo.stat].filter(Boolean).join(' · ')}
                    onClick={() =>
                      setGearPicker({
                        kind: 'weapon',
                        items: charWeapons,
                        selected: equipped.id,
                        refine: Number(draft.refine) || 1,
                      })
                    }
                  />
                  <div className="grid grid-cols-2 items-start gap-3 min-[840px]:grid-cols-[108px_112px_minmax(0,1fr)] min-[840px]:gap-4">
                    <div className="space-y-1">
                      <div className="flex items-baseline gap-2">
                        <Label htmlFor="ed-wl" className="text-xs font-medium text-muted-foreground">
                          武器等级
                        </Label>
                        <span className="text-[11px] text-muted-foreground">1–{wInfo.level}</span>
                      </div>
                      <Input
                        id="ed-wl"
                        type="number"
                        min={1}
                        max={wInfo.level}
                        className="h-9 tabular-nums"
                        aria-invalid={Boolean(liveValidation.fields.weaponLevel) || undefined}
                        value={draft.weaponLevel}
                        onChange={(e) => updateDraft((d) => ({ ...d, weaponLevel: e.target.value }))}
                      />
                    </div>
                    <div className="grid gap-1">
                      <Label htmlFor="ed-refine" className="text-xs leading-4 text-muted-foreground">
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
                        onValueChange={(nextVal) => updateDraft((d) => ({ ...d, refine: nextVal }))}
                        className="h-9"
                      />
                    </div>
                    <div className="col-span-2 min-w-0 self-center min-[840px]:col-span-1 min-[840px]:border-l min-[840px]:border-border min-[840px]:pl-4">
                      {weaponDetail.status}
                      {equipped.passive && (
                        <Collapsible open={passiveOpen} onOpenChange={setPassiveOpen}>
                          <CollapsibleTrigger
                            aria-label={`${equipped.passive} · 精炼 ${wRank} 阶`}
                            className="group block w-full rounded text-left text-xs text-muted-foreground"
                          >
                            <span className="flex items-center gap-1 text-[13px] font-medium text-primary group-hover:underline">
                              {equipped.passive} · 精炼 {wRank} 阶
                              <ChevronDown
                                className={cn('size-3.5 shrink-0 transition-transform', passiveOpen && 'rotate-180')}
                              />
                            </span>
                            {!passiveOpen && <span className="mt-1 block truncate">{equipped.effects[wRank - 1]}</span>}
                          </CollapsibleTrigger>
                          <CollapsibleContent className="pt-1 text-xs leading-relaxed whitespace-pre-line text-muted-foreground">
                            {equipped.effects[wRank - 1]}
                          </CollapsibleContent>
                        </Collapsible>
                      )}
                    </div>
                  </div>
                </div>
              </section>

              <section aria-label="圣遗物套装" className="space-y-3 py-4">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <SectionTitle icon={Flower2}>圣遗物套装</SectionTitle>
                  <Tabs value={setState.mode} onValueChange={switchSetMode}>
                    <TabsList aria-label="套装组合">
                      {setModes.map(([id, label]) => (
                        <TabsTrigger key={id} value={id} className={modeTab}>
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
                        setState.mode === 'mixed' ? `两件套 ${i + 1}` : setModes.find(([k]) => k === setState.mode)?.[1]
                      const item = db.sets.find((s) => s.id === id)
                      const info = setDetails[i].data ? { ...item, ...setDetails[i].data } : item
                      const count = setState.mode === 'four' ? 4 : 2
                      const invalid = liveValidation.fields.setIdx === i
                      const bonuses = info?.bonuses?.filter(
                        (b) => b.count === 2 || (b.count === 4 && setState.mode === 'four'),
                      )
                      const maxRarity = info ? Math.max(...(info.rarities ?? [5])) : 5

                      return (
                        <div key={i} className={gearRow}>
                          <GearButton
                            item={info}
                            label={`选择${label} ${info?.name ?? ''}`}
                            caption={label}
                            invalid={invalid}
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
                          />

                          <div
                            className={cn(
                              'space-y-1.5 self-center text-xs leading-relaxed',
                              invalid ? 'text-destructive' : 'text-muted-foreground',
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
                                  const stage = effectStage(info, count, previewSources)
                                  const variant =
                                    stage === '暂未模拟' ? 'warning' : stage === '战斗结算' ? 'secondary' : 'default'
                                  return (
                                    <div key={count} className="flex items-start gap-2.5">
                                      <Badge
                                        variant={variant}
                                        className="mt-0.5 min-w-[108px] shrink-0 justify-center dark:bg-secondary dark:text-secondary-foreground"
                                      >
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

              <section aria-label="圣遗物词条" className="space-y-3 py-4">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <SectionTitle icon={SlidersHorizontal}>圣遗物词条</SectionTitle>
                  <Tabs value={artifactMode} onValueChange={setArtifactMode}>
                    <TabsList aria-label="圣遗物编辑模式">
                      <TabsTrigger value="pieces" className={modeTab}>
                        逐件精细编辑
                      </TabsTrigger>
                      <TabsTrigger value="quick" className={modeTab}>
                        <Sparkles className="size-3.5" />
                        标准词条快配
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                  <span className="text-xs text-muted-foreground sm:ml-auto">
                    副词条双暴 <b className="text-primary">{metrics.subCv} 分</b> · 约 {metrics.totalRolls} 词条
                  </span>
                </div>

                {artifactMode === 'quick' ? (
                  /* Quick Standard Roll Mode */
                  <div className="space-y-3 rounded-xl bg-muted/50 p-3">
                    {/* Main stats selector for Sands / Goblet / Circlet */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {[2, 3, 4].map((slotIdx) => {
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
                              onValueChange={(v) => {
                                const nextMains = draft.pieces.map((pc, idx) => (idx === slotIdx ? v : pc.main))
                                applyQuickRolls(nextMains, quickRolls)
                              }}
                            >
                              <SelectTrigger
                                size="sm"
                                aria-label={`${slotNames[slotIdx]}主词条`}
                                className="h-8 text-xs font-medium"
                              >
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
                      {artifactRollTiers.map((tier) => (
                        <Button
                          key={tier.id}
                          size="xs"
                          variant="outline"
                          title={tier.desc}
                          onClick={() => {
                            const mains = draft.pieces.map((p) => p.main)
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
                      {quickSubKeys.map((statKey) => {
                        const count = quickRolls[statKey] ?? 0
                        const totalVal = count * rollValues[statKey]
                        const isPct = attr[statKey].endsWith('%')
                        return (
                          <div
                            key={statKey}
                            className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                          >
                            <span className="w-24 min-w-12 font-medium text-foreground">
                              {attr[statKey].replace(' %', '')}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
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
                                onChange={(e) => handleQuickRollChange(statKey, e.target.value, true)}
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
                            <span className="ml-auto text-right font-medium whitespace-nowrap text-primary">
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
                  <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 min-[700px]:grid-cols-3 min-[980px]:grid-cols-5">
                    {draft.pieces.map((p, i) => {
                      const mains = Object.entries(mainOptions[i]).map(([k]) => [k, attr[k]])
                      const pm = pieceMetrics(p)
                      const usedNonzero = new Set(p.subs.filter(([, sv]) => Number(sv) > 0).map(([sk]) => sk))
                      return (
                        <div key={i} className="min-w-0 space-y-1.5 rounded-xl bg-muted/70 p-2.5">
                          <div className="flex items-center justify-between px-0.5">
                            <strong className="flex items-center gap-1.5 text-[13px] font-semibold">
                              <SlotIcon index={i} />
                              {slotNames[i]}
                            </strong>
                            {pm.cv > 0 && <span className="text-[11px] font-medium text-primary">{pm.cv}分</span>}
                          </div>

                          <div className="space-y-0.5 pb-1">
                            <div className="grid grid-cols-[minmax(0,1fr)_48px] gap-1">
                              <Select
                                value={p.main}
                                disabled={mains.length <= 1}
                                onValueChange={(v) => handleMainChange(i, v)}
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
                                onChange={(e) =>
                                  updateDraft((d) => ({
                                    ...d,
                                    pieces: d.pieces.map((pc, idx) =>
                                      idx === i ? { ...pc, value: e.target.value } : pc,
                                    ),
                                  }))
                                }
                                className={cn(
                                  'h-8 border-primary/30 bg-accent/60 px-1 text-center text-xs font-semibold text-primary',
                                  liveValidation.pieceMainErrors.get(i) && 'border-destructive text-destructive',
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
                                  <Select value={sk} onValueChange={(v) => handleSubKeyChange(i, j, v)}>
                                    <SelectTrigger
                                      size="sm"
                                      aria-label={`${slotNames[i]}副词条${j + 1}类型`}
                                      aria-invalid={Boolean(rowErr) || undefined}
                                      className={cn(
                                        'h-8 gap-0.5 px-1.5 text-[11.5px] [&_svg]:size-3.5',
                                        rowErr && 'border-destructive',
                                      )}
                                    >
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {subOptionEntries.map(([k, label]) => {
                                        const conflict = k !== sk && (k === p.main || usedNonzero.has(k))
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
                                    onChange={(e) => handleSubValChange(i, j, e.target.value)}
                                    className={cn(
                                      'h-8 px-1 text-center text-xs',
                                      rowErr && 'border-destructive text-destructive',
                                    )}
                                  />
                                </div>
                                {rowErr && (
                                  <div className="px-0.5 text-[10px] leading-tight text-destructive">{rowErr}</div>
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
                <p className="text-xs text-muted-foreground">引擎按五件合计词条结算，两种模式实时互通。</p>
              </section>
            </DialogBody>

            {discardConfirm && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-[#fff6e9] px-5 py-2.5 text-xs text-[#96461a]"
              >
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

            <DialogFooter className="justify-between gap-1 px-3 py-3 max-sm:[&_button]:px-2 max-sm:[&_button]:text-xs sm:px-6">
              <Button
                variant="ghost"
                className="text-muted-foreground"
                onClick={() => {
                  setDiscardConfirm(false)
                  const def = build(char, db)
                  setSlots((prev) => prev.map((s, idx) => (idx === slotIndex ? makeSlotDraft(def, char.id) : s)))
                }}
              >
                <RotateCcw className="hidden size-3.5 sm:block" />
                恢复示例
              </Button>
              <div className="flex items-center gap-1 sm:gap-2">
                <Button variant="outline" onClick={requestClose}>
                  取消
                </Button>
                <Button variant="secondary" className="hover:bg-secondary/75" onClick={() => commitAll(false)}>
                  仅应用
                </Button>
                <Button type="submit" className="hover:bg-primary/90">
                  <Play className="size-3.5 fill-current max-[360px]:hidden" />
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
        onOpenChange={(isOpen) => !isOpen && setGearPicker(null)}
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
