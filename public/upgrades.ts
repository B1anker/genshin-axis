import { aggregate } from './builds.ts'
import { maxLevel, maxRefine } from './gear.ts'
import { extractSubstatRolls, packSubstatRolls, rollValues } from './quick-build.ts'

// Canonical 5-star signature (or primary 5-star benchmark) weapon per character.
export const signatureWeapons: Record<string, string> = {
  alhaitham: 'lightoffoliarincision',
  anastasya: 'silverdawn',
  aratakiitto: 'redhornstonethresher',
  arlecchino: 'crimsonmoonssemblance',
  baizhu: 'jadefallssplendor',
  chasca: 'astralvulturescrimsonplumage',
  chiori: 'urakumisugiri',
  citlali: 'starcallerswatch',
  clorinde: 'absolution',
  columbina: 'nocturnescurtaincall',
  cyno: 'staffofthescarletsands',
  danica: 'torrentsofspring',
  dehya: 'beaconofthereedsea',
  diluc: 'wolfsgravestone',
  durin: 'athameartis',
  emilie: 'lumidouceelegy',
  escoffier: 'symphonistofscents',
  eula: 'songofbrokenpines',
  flins: 'bloodsoakedruins',
  furina: 'splendoroftranquilwaters',
  ganyu: 'amosbow',
  hutao: 'staffofhoma',
  ineffa: 'fracturedhalo',
  kaedeharakazuha: 'freedomsworn',
  kamisatoayaka: 'mistsplitterreforged',
  kamisatoayato: 'harangeppakufutsu',
  kinich: 'fangofthemountainking',
  klee: 'lostprayertothesacredwinds',
  lauma: 'nightweaverslookingglass',
  linnea: 'goldenfrostboundoath',
  lohen: 'disasterandremorse',
  lyney: 'thefirstgreatmagic',
  mavuika: 'athousandblazingsuns',
  mitya: 'starsealededict',
  mualani: 'surfsup',
  nahida: 'athousandfloatingdreams',
  navia: 'verdict',
  neuvillette: 'tomeoftheeternalflow',
  nicole: 'angelosheptades',
  nilou: 'keyofkhajnisut',
  odette: 'whitelakefrostfeather',
  raidenshogun: 'engulfinglightning',
  sandrone: 'ateaspoonoftranscendence',
  sangonomiyakokomi: 'everlastingmoonglow',
  shenhe: 'calamityqueller',
  sigewinne: 'silvershowerheartstrings',
  skirk: 'azurelight',
  tartaglia: 'polarstar',
  tighnari: 'hunterspath',
  traveler: 'exaiphanesblade',
  varesa: 'vividnotions',
  varka: 'gestofthemightywolf',
  venti: 'elegyfortheend',
  vesna: 'beyondthechrysalis',
  vodyanitsa: 'hymnofthemaelstrom',
  wanderer: 'tulaytullahsremembrance',
  wriothesley: 'cashflowsupervision',
  xianyun: 'cranesechoingcall',
  xiao: 'primordialjadewingedspear',
  xilonen: 'peakpatrolsong',
  yaemiko: 'kagurasverity',
  yelan: 'aquasimulacra',
  yoimiya: 'thunderingpulse',
  yumemizukimizuki: 'sunnymorningsleepin',
  zhongli: 'vortexvanquisher',
  zibai: 'lightbearingmoonshard',
}

// Accessible 4-star R5 benchmark weapons by weapon type for downgrading / F2P baseline checks.
export const fourStarBenchmarks: Record<string, string> = {
  sword: 'finaleofthedeep',
  claymore: 'earthshaker',
  polearm: 'thecatch',
  bow: 'songofstillness',
  catalyst: 'thewidsith',
}

export function getSignatureWeapon(charId: string, db: any) {
  const key = /^(aether|lumine)/.test(charId) ? 'traveler' : charId
  const wid = signatureWeapons[key]
  if (!wid) return null
  return db?.weapons?.find((w: any) => w.id === wid) ?? null
}

export function getFourStarBenchmarkWeapon(charMeta: any, member: any, db: any) {
  if (!charMeta || !db?.weapons) return null
  const sands = member?.pieces?.[2]?.main
  const goblet = member?.pieces?.[3]?.main
  const scaleHp = sands === 'hp%' || goblet === 'hp%'
  const scaleDef = sands === 'def%' || goblet === 'def%'
  const scaleEm = sands === 'em' && goblet === 'em'
  const scaleEr = sands === 'er'

  let preferred = fourStarBenchmarks[charMeta.weaponType]
  if (charMeta.weaponType === 'sword') {
    if (scaleDef) preferred = 'fluteofezpitzal'
    else if (scaleEm) preferred = 'ironsting'
    else if (scaleEr || scaleHp) preferred = 'favoniussword'
  } else if (charMeta.weaponType === 'claymore') {
    if (scaleDef) preferred = 'whiteblind'
    else if (scaleEr || scaleHp) preferred = 'favoniusgreatsword'
  } else if (charMeta.weaponType === 'polearm') {
    if (scaleHp && !scaleEr) preferred = 'deathmatch'
    else if (scaleEr && charMeta.id !== 'raidenshogun' && charMeta.id !== 'xiangling') preferred = 'favoniuslance'
  } else if (charMeta.weaponType === 'bow') {
    if (scaleEr || scaleHp) preferred = 'favoniuswarbow'
    else if (scaleEm) preferred = 'thestringless'
  } else if (charMeta.weaponType === 'catalyst') {
    if (scaleHp) preferred = 'prototypeamber'
    else if (scaleEm) preferred = 'sacrificialfragments'
  }

  return (
    db.weapons.find((w: any) => w.id === preferred && w.weaponType === charMeta.weaponType) ??
    db.weapons.find(
      (w: any) => w.id === fourStarBenchmarks[charMeta.weaponType] && w.weaponType === charMeta.weaponType,
    ) ??
    null
  )
}

function weaponCritSubstat(weapon: any, level: number): { cr: number; cd: number } {
  const entry = weapon?.statsByLevel?.[level] ?? weapon?.statsByLevel?.[maxLevel(weapon)]
  const sub = entry?.substat
  if (!sub || !Number.isFinite(sub.displayValue)) return { cr: 0, cd: 0 }
  if (sub.name === '暴击率') return { cr: sub.displayValue, cd: 0 }
  if (sub.name === '暴击伤害') return { cr: 0, cd: sub.displayValue }
  return { cr: 0, cd: 0 }
}

// Known unconditional/high-uptime 4pc CRIT Rate bonuses so rebalancing avoids >100% CR overcap.
function setCritRateBonus(sets: string[] | undefined): number {
  if (!Array.isArray(sets) || sets[0] !== sets[1]) return 0
  switch (sets[0]) {
    case 'marechausseehunter':
      return 36
    case 'obsidiancodex':
      return 40
    case 'blizzardstrayer':
      return 20
    default:
      return 0
  }
}

// Rebalance CR/CD circlet & substat rolls within the exact same total roll budget when swapping weapons.
export function rebalanceArtifactsForWeapon(member: any, oldWeapon: any, nextWeapon: any, extraBaseCr = 0) {
  if (!Array.isArray(member?.pieces) || member.pieces.length !== 5) {
    return { pieces: member?.pieces, changed: false }
  }
  const circlet = member.pieces[4]?.main
  if (circlet !== 'cr' && circlet !== 'cd') {
    // Non-crit builds (full EM / triple HP / triple DEF / healing) shouldn't be forced into crit.
    return { pieces: structuredClone(member.pieces), changed: false }
  }

  const oldLv = member.weaponLevel ?? maxLevel(oldWeapon)
  const newLv = Math.min(maxLevel(nextWeapon), oldLv)
  const oldCrit = weaponCritSubstat(oldWeapon, oldLv)
  const nextCrit = weaponCritSubstat(nextWeapon, newLv)

  // Only rebalance when weapon CR/CD stats actually change.
  if (Math.abs(oldCrit.cr - nextCrit.cr) < 0.1 && Math.abs(oldCrit.cd - nextCrit.cd) < 0.1) {
    return { pieces: structuredClone(member.pieces), changed: false }
  }

  const baseRolls = extractSubstatRolls(member.pieces)
  const critRollBudget = (baseRolls.cr ?? 0) + (baseRolls.cd ?? 0)
  const nonCritMains = member.pieces.slice(0, 4).map((p: any) => p.main)
  const mainValues = member.pieces.map((p: any) => p.value)
  const setCr = setCritRateBonus(member.sets)

  // Estimate non-artifact base CR/CD (base 5/50 + extra ascension CR + new weapon + set CR)
  const baseCr = 5 + extraBaseCr + nextCrit.cr + setCr
  const baseCd = 50 + nextCrit.cd

  const maxRollsFor = (mains: string[], key: 'cr' | 'cd') => {
    const eligible = mains.filter((m) => m !== key).length
    return Math.floor((eligible * 50) / rollValues[key])
  }

  let bestScore = -1
  let bestCandidate: { circlet: 'cr' | 'cd'; crRolls: number; cdRolls: number } | null = null

  for (const candCirclet of ['cr', 'cd'] as const) {
    const mains = [...nonCritMains, candCirclet]
    const maxCr = maxRollsFor(mains, 'cr')
    const maxCd = maxRollsFor(mains, 'cd')
    const minCr = Math.max(0, critRollBudget - maxCd)
    const hiCr = Math.min(critRollBudget, maxCr)

    for (let crRolls = minCr; crRolls <= hiCr; crRolls++) {
      const cdRolls = critRollBudget - crRolls
      const totalCr = baseCr + (candCirclet === 'cr' ? 31.1 : 0) + crRolls * rollValues.cr
      const totalCd = baseCd + (candCirclet === 'cd' ? 62.2 : 0) + cdRolls * rollValues.cd
      const effCr = Math.min(100, Math.max(0, totalCr)) / 100
      const effCd = Math.max(0, totalCd) / 100
      const score = 1 + effCr * effCd
      if (score > bestScore + 1e-9) {
        bestScore = score
        bestCandidate = { circlet: candCirclet, crRolls, cdRolls }
      }
    }
  }

  if (!bestCandidate) return { pieces: structuredClone(member.pieces), changed: false }

  const nextMains = [...nonCritMains, bestCandidate.circlet]
  const nextMainValues = [...mainValues.slice(0, 4), bestCandidate.circlet === 'cr' ? 31.1 : 62.2]
  const nextRolls = { ...baseRolls, cr: bestCandidate.crRolls, cd: bestCandidate.cdRolls }
  const { pieces } = packSubstatRolls(nextMains, nextRolls, nextMainValues)

  // Verify total stat change happened
  const beforeAgg = aggregate(member.pieces)
  const afterAgg = aggregate(pieces)
  const changed =
    bestCandidate.circlet !== circlet ||
    Math.abs((beforeAgg.cr ?? 0) - (afterAgg.cr ?? 0)) > 0.5 ||
    Math.abs((beforeAgg.cd ?? 0) - (afterAgg.cd ?? 0)) > 0.5
  return { pieces, changed }
}

export type UpgradeVariantKind =
  'baseline' | 'cons' | 'sig_r1' | 'sig_r5' | 'cons_and_sig' | 'refine' | 'four_star_ref' | 'custom_weapon'

export interface UpgradeVariant {
  id: string
  kind: UpgradeVariantKind
  labelKey: string
  labelVars?: Record<string, string | number>
  extraGolds: number
  cons: number
  weapon: string
  weaponName: string
  refine: number
  rebalanced: boolean
  mayAffectRotation: boolean
  team: any[]
}

export interface UpgradeMatrixOptions {
  includeC1?: boolean
  includeC2?: boolean
  includeC6?: boolean
  includeSigR1?: boolean
  includeSigR5?: boolean
  includeCombo?: boolean
  includeFourStar?: boolean
  customWeaponId?: string
  customWeaponRefine?: number
  rebalanceCrit?: boolean
}

export function buildUpgradeVariants(
  state: any,
  slotIndex: number,
  db: any,
  options: UpgradeMatrixOptions = {},
): UpgradeVariant[] {
  const member = state?.team?.[slotIndex]
  if (!member) return []
  const charMeta = db.characters.find((c: any) => c.id === member.id)
  if (!charMeta) return []
  const curWeapon = db.weapons.find((w: any) => w.id === member.weapon)
  if (!curWeapon) return []

  const {
    includeC1 = true,
    includeC2 = true,
    includeC6 = false,
    includeSigR1 = true,
    includeSigR5 = false,
    includeCombo = true,
    includeFourStar = true,
    customWeaponId = '',
    customWeaponRefine = 1,
    rebalanceCrit = false,
  } = options

  const isAloy = member.id === 'aloy'
  const isFiveStarChar = charMeta.rarity === 5
  const sigWeapon = getSignatureWeapon(member.id, db)
  const alreadyHoldingSig = Boolean(sigWeapon && curWeapon.id === sigWeapon.id)
  const fourStarRef = curWeapon.rarity === 5 ? getFourStarBenchmarkWeapon(charMeta, member, db) : null

  const variants: UpgradeVariant[] = []
  const seen = new Set<string>()

  function addVariant(
    id: string,
    kind: UpgradeVariantKind,
    labelKey: string,
    labelVars: Record<string, string | number>,
    extraGolds: number,
    nextCons: number,
    nextWeapon: any,
    nextRefine: number,
    mayAffectRotation: boolean,
  ) {
    const dedupeKey = `${nextCons}|${nextWeapon.id}|${nextRefine}`
    if (seen.has(dedupeKey)) return
    seen.add(dedupeKey)

    const nextMember = structuredClone(member)
    nextMember.cons = nextCons
    nextMember.weapon = nextWeapon.id
    nextMember.weaponLevel = Math.min(maxLevel(nextWeapon), nextMember.weaponLevel ?? maxLevel(nextWeapon))
    nextMember.refine = Math.max(1, Math.min(maxRefine(nextWeapon), nextRefine))

    let rebalanced = false
    if (rebalanceCrit && nextWeapon.id !== curWeapon.id) {
      const reb = rebalanceArtifactsForWeapon(member, curWeapon, nextWeapon)
      if (reb.changed) {
        nextMember.pieces = reb.pieces
        rebalanced = true
      }
    }

    const nextTeam = state.team.map((m: any, idx: number) => (idx === slotIndex ? nextMember : structuredClone(m)))
    variants.push({
      id,
      kind,
      labelKey,
      labelVars,
      extraGolds,
      cons: nextCons,
      weapon: nextWeapon.id,
      weaponName: nextWeapon.name,
      refine: nextMember.refine,
      rebalanced,
      mayAffectRotation,
      team: nextTeam,
    })
  }

  // Baseline (current build)
  addVariant(
    'baseline',
    'baseline',
    'upgrade.var.baseline',
    { cons: member.cons, weapon: curWeapon.name, refine: member.refine },
    0,
    member.cons,
    curWeapon,
    member.refine,
    false,
  )

  const goldPerCons = isFiveStarChar ? 1 : 0

  // Constellation steps
  if (!isAloy && member.cons < 6) {
    if (includeC1 && member.cons + 1 <= 6) {
      const c = member.cons + 1
      addVariant(
        `c${c}`,
        'cons',
        'upgrade.var.cons',
        { cons: c, delta: 1 },
        goldPerCons,
        c,
        curWeapon,
        member.refine,
        true,
      )
    }
    if (includeC2 && member.cons + 2 <= 6) {
      const c = member.cons + 2
      addVariant(
        `c${c}`,
        'cons',
        'upgrade.var.cons',
        { cons: c, delta: 2 },
        goldPerCons * 2,
        c,
        curWeapon,
        member.refine,
        true,
      )
    }
    if (includeC6 && member.cons < 6) {
      const delta = 6 - member.cons
      addVariant(
        'c6',
        'cons',
        'upgrade.var.consMax',
        { cons: 6, delta },
        goldPerCons * delta,
        6,
        curWeapon,
        member.refine,
        true,
      )
    }
  }

  // Signature weapon R1 / R5 (or refine current 5-star weapon)
  if (sigWeapon) {
    const sigDiffersEnergy =
      curWeapon.id !== sigWeapon.id && (curWeapon.id.includes('favonius') || curWeapon.id.includes('sacrificial'))
    if (includeSigR1 && !alreadyHoldingSig) {
      addVariant(
        'sig-r1',
        'sig_r1',
        'upgrade.var.sigR1',
        { weapon: sigWeapon.name },
        1,
        member.cons,
        sigWeapon,
        1,
        sigDiffersEnergy,
      )
    }
    if (includeCombo && !isAloy && member.cons < 6 && !alreadyHoldingSig) {
      const c = member.cons + 1
      addVariant(
        `c${c}-sig-r1`,
        'cons_and_sig',
        'upgrade.var.consAndSig',
        { cons: c, weapon: sigWeapon.name },
        goldPerCons + 1,
        c,
        sigWeapon,
        1,
        true,
      )
    }
    if (includeSigR5) {
      const maxR = maxRefine(sigWeapon)
      if (!alreadyHoldingSig || member.refine < maxR) {
        const extra = alreadyHoldingSig ? maxR - member.refine : maxR
        addVariant(
          'sig-r5',
          alreadyHoldingSig ? 'refine' : 'sig_r5',
          alreadyHoldingSig ? 'upgrade.var.refineMax' : 'upgrade.var.sigR5',
          { weapon: sigWeapon.name, refine: maxR },
          sigWeapon.rarity === 5 ? extra : 0,
          member.cons,
          sigWeapon,
          maxR,
          sigDiffersEnergy,
        )
      }
    }
  } else if (includeSigR5 && curWeapon.rarity === 5 && member.refine < maxRefine(curWeapon)) {
    const maxR = maxRefine(curWeapon)
    addVariant(
      'cur-r5',
      'refine',
      'upgrade.var.refineMax',
      { weapon: curWeapon.name, refine: maxR },
      maxR - member.refine,
      member.cons,
      curWeapon,
      maxR,
      false,
    )
  }

  // When currently holding a 5-star weapon, include a 4-star R5 benchmark so players can see how much the 5-star is worth.
  if (includeFourStar && fourStarRef && curWeapon.rarity === 5) {
    const ref = maxRefine(fourStarRef)
    addVariant(
      'four-star-ref',
      'four_star_ref',
      'upgrade.var.fourStarRef',
      { weapon: fourStarRef.name, refine: ref },
      -Math.max(1, member.refine),
      member.cons,
      fourStarRef,
      ref,
      fourStarRef.id.includes('favonius') || fourStarRef.id.includes('sacrificial'),
    )
  }

  // Optional user-selected comparison weapon
  if (customWeaponId) {
    const customWeapon = db.weapons.find((w: any) => w.id === customWeaponId && w.weaponType === charMeta.weaponType)
    if (customWeapon) {
      const ref = Math.max(1, Math.min(maxRefine(customWeapon), Number(customWeaponRefine) || 1))
      const extra =
        customWeapon.id === curWeapon.id
          ? customWeapon.rarity === 5
            ? Math.max(0, ref - member.refine)
            : 0
          : customWeapon.rarity === 5
            ? ref
            : 0
      const energyShift =
        curWeapon.id !== customWeapon.id &&
        (curWeapon.id.includes('favonius') ||
          curWeapon.id.includes('sacrificial') ||
          customWeapon.id.includes('favonius') ||
          customWeapon.id.includes('sacrificial'))
      addVariant(
        `custom-${customWeapon.id}-r${ref}`,
        'custom_weapon',
        'upgrade.var.customWeapon',
        { weapon: customWeapon.name, refine: ref },
        extra,
        member.cons,
        customWeapon,
        ref,
        energyShift,
      )
    }
  }

  return variants
}
