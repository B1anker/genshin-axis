import { isValidCharacterLevel } from '@lib/config.ts'
import { getLocale, translate } from '@/lib/i18n'
import { attr } from '@shared/labels.ts'
import { mainOptions } from '@shared/team/builds.ts'
import { maxLevel, maxRefine } from '@shared/team/gear.ts'
import { allowedSwitches } from '@shared/team/mechanics.ts'
import { subCap } from '@shared/team/quick-build.ts'
import { parseSets, readSets, selectedSets } from '@shared/team/set-selection.ts'

export const slotLabel = (i: number, locale = getLocale()) => translate(locale, `slot.${i}`)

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
    setState: parseSets(memberBuild.sets),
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

/** Compare normalized builds, but preserve untouched members exactly as they were imported or saved. */
export function resolveTeamDraft(
  team: any[],
  slots: ReturnType<typeof makeSlotDraft>[],
  db,
  approvedIds: string[] = [],
) {
  const next = team.map((member, i) => {
    const edited = toMemberBuild(slots[i], member, db)
    const original = toMemberBuild(makeSlotDraft(member, member.id), member, db)
    return JSON.stringify(edited) === JSON.stringify(original) ? member : edited
  })
  const dirtySlots = next.map((member, i) => member !== team[i])
  const edited = next.filter((_, i) => dirtySlots[i])
  const approved = edited.length === approvedIds.length && edited.every((member, i) => member.id === approvedIds[i])
  return {
    team: edited.length ? next : team,
    dirtySlots,
    rosterBuilds: approved ? edited : [],
  }
}

/** Never attribute a modified build to an import just because the character is still in the roster. */
export function matchingBuildSource(member, roster: Record<string, any>) {
  const entry = roster[member.id]
  return typeof entry?.source === 'string' && JSON.stringify(entry.build) === JSON.stringify(member)
    ? entry.source.trim()
    : ''
}

/** Only report real edits, not defaults added by opening an older saved build. */
export function describeDraftChanges(member, edited, db, locale = getLocale()) {
  if (member === edited) return []
  const original = toMemberBuild(makeSlotDraft(member, member.id), member, db)
  const changes: string[] = []
  const label = (key: string) => translate(locale, key)
  const change = (field: string, before, after) => {
    if (before !== after) changes.push(`${label(field)} ${before} → ${after}`)
  }
  change('edit.cons', original.cons, edited.cons)
  change('edit.level', original.level, edited.level)
  change('edit.talents', original.talents.join('/'), edited.talents.join('/'))
  if (original.weapon !== edited.weapon) {
    const name = (id) => db.weapons.find((weapon) => weapon.id === id)?.name ?? id
    change('edit.weapon', name(original.weapon), name(edited.weapon))
  }
  change('edit.weaponLevel', original.weaponLevel, edited.weaponLevel)
  change('edit.refine', original.refine, edited.refine)
  if (JSON.stringify(original.sets) !== JSON.stringify(edited.sets)) changes.push(label('edit.setBonus'))
  const count = original.pieces.filter((piece, i) => JSON.stringify(piece) !== JSON.stringify(edited.pieces[i])).length
  if (count) changes.push(translate(locale, 'edit.changedPieces', { count }))
  change('edit.hpLabel', `${original.hp}%`, `${edited.hp}%`)
  if (JSON.stringify(original.unlocks) !== JSON.stringify(edited.unlocks)) changes.push(label('edit.changedUnlocks'))
  return changes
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
  const locale = getLocale()
  const mainErrors = new Map<number, string>()
  const errors = new Map<string, string>() // key: `${pieceIdx}-${subIdx}` -> msg
  const pieceErrors: string[] = []
  for (const [i, p] of pieces.entries()) {
    const slot = slotLabel(i, locale)
    const mainMax = mainOptions[i][p.main]
    const mainVal = parseStrictFinite(p.value)
    if (mainVal === null || mainVal < 0 || mainVal > mainMax) {
      const msg = translate(locale, 'edit.err.mainRange', { slot, max: mainMax })
      mainErrors.set(i, msg)
      pieceErrors.push(msg)
    }
    const used = new Set([p.main])
    for (const [j, [k, raw]] of p.subs.entries()) {
      const v = parseStrictFinite(raw)
      if (v === null) {
        const msg = translate(locale, 'edit.err.subInvalid', { slot, attr: attr[k] })
        errors.set(`${i}-${j}`, msg)
        pieceErrors.push(msg)
        continue
      }
      if (v < 0) {
        const msg = translate(locale, 'edit.err.subNeg', { slot, attr: attr[k] })
        errors.set(`${i}-${j}`, msg)
        pieceErrors.push(msg)
        continue
      }
      if (!v) continue
      const cap = subCap(k)
      if (k === p.main) {
        const msg = translate(locale, 'edit.err.subConflict', { slot, attr: attr[k] })
        errors.set(`${i}-${j}`, msg)
        pieceErrors.push(msg)
      } else if (used.has(k)) {
        const msg = translate(locale, 'edit.err.subDup', { slot, attr: attr[k] })
        errors.set(`${i}-${j}`, msg)
        pieceErrors.push(msg)
      } else if (v > cap) {
        const msg = translate(locale, 'edit.err.subCap', { slot, attr: attr[k], cap })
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
  const locale = getLocale()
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
    fields.level = translate(locale, 'edit.err.levelRange')
    allErrors.push(translate(locale, 'edit.err.levelFull', { msg: fields.level }))
  }

  const hp = parseStrictInt(draft.hp)
  if (hp === null || hp < 1 || hp > 100) {
    fields.hp = translate(locale, 'edit.err.int1to100')
    allErrors.push(translate(locale, 'edit.err.hpFull', { msg: fields.hp }))
  }

  const consLimit = char.id === 'aloy' ? 0 : 6
  const cons = parseStrictInt(draft.cons)
  if (cons === null || cons < 0 || cons > consLimit) {
    fields.cons = consLimit === 0 ? translate(locale, 'edit.err.noCons') : translate(locale, 'edit.err.int0to6')
    allErrors.push(translate(locale, 'edit.err.consFull', { msg: fields.cons }))
  }

  const skillLabels = [
    translate(locale, 'panel.talentNormal'),
    translate(locale, 'panel.talentSkill'),
    translate(locale, 'panel.talentBurst'),
  ]
  for (let i = 0; i < 3; i++) {
    const t = parseStrictInt(draft.talents[i])
    if (t === null || t < 1 || t > 10) {
      fields.talents[i] = translate(locale, 'edit.err.talentRange')
      allErrors.push(translate(locale, 'edit.err.talentFull', { skill: skillLabels[i], msg: fields.talents[i] }))
    }
  }

  const wMax = maxLevel(equipped)
  const wl = parseStrictInt(draft.weaponLevel)
  if (wl === null || wl < 1 || wl > wMax) {
    fields.weaponLevel = translate(locale, 'edit.err.int1toMax', { max: wMax })
    allErrors.push(translate(locale, 'edit.err.weaponLevelFull', { msg: fields.weaponLevel }))
  }

  const hasRefineMeta = equipped?.maxRefine != null || (equipped?.effects?.length ?? 0) > 0
  const rLimit = hasRefineMeta ? maxRefine(equipped) : (equipped?.rarity ?? 5) >= 3 ? 5 : 1
  if (rLimit > 1) {
    const ref = parseStrictInt(draft.refine)
    if (ref === null || ref < 1 || ref > rLimit) {
      fields.refine = translate(locale, 'edit.err.int1toMax', { max: rLimit })
      allErrors.push(translate(locale, 'edit.err.refineFull', { msg: fields.refine }))
    }
  }

  const hasCharacterError = allErrors.length > 0
  const selSets = selectedSets(setState)
  const missingSet = selSets.indexOf('')
  if (missingSet >= 0) {
    fields.setIdx = missingSet
    allErrors.push(translate(locale, 'edit.err.missingSet'))
  }

  const piecesCheck = validatePieces(draft.pieces)
  if (piecesCheck.firstError) allErrors.push(piecesCheck.firstError)

  return {
    fields,
    hasCharacterError,
    pieceMainErrors: piecesCheck.mainErrors,
    pieceSubErrors: piecesCheck.errors,
    firstError: allErrors[0] ?? '',
  }
}
