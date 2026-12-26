import { hitKind } from '../shared/combat/hit-labels.ts'
import { aggregate } from '../shared/team/builds.ts'

export type SourceZone = 'dmg' | 'cr' | 'cd' | 'res' | 'def' | 'flat' | 'elevation'
export type AttributionKey =
  'frequency' | 'reaction' | 'crit' | 'dmg' | 'base' | 'res_def' | 'elevation' | 'roster' | 'variance'

export type SignificanceStatus =
  'significant_up' | 'significant_down' | 'marginal_up' | 'marginal_down' | 'tie' | 'insufficient'

export interface CompareBuildSummary {
  id: string
  name: string
  level: number
  cons: number
  talents: number[]
  weapon: string
  weaponName: string
  refine: number
  sets: string[]
  setNames: string[]
  statTotals?: Record<string, number>
}

export interface CompareSourceEntry {
  key: string
  label: string
  ownerId: string | null
  ownerName: string
  avgValue: number
  coveragePct: number
}

export interface CompareAbilityProfile {
  key: string
  ability: string
  reaction: string
  kind: 'ordinary' | 'direct-special' | 'transform' | 'shared'
  hits: number
  expectedDamage: number
  base: number
  dmg: number
  crit: number
  reactionMult: number
  res: number
  def: number
  elevation: number
}

export interface CompareEnergySummary {
  casts: number
  skips: number
  energyShortSkips: number
  cdSkips: number
  avgDeficit: number
  particlesProduced: number
  overflow: number
}

export interface CompareCharProfile {
  id: string
  name: string
  expectedTotal: number
  directExpected: number
  transformExpected: number
  abilities: Record<string, CompareAbilityProfile>
  energy?: CompareEnergySummary
}

export interface CompareProfile {
  seed?: string
  durationSec: number
  sampleTotalDamage: number
  sampleExpectedTotal: number
  characters: CompareCharProfile[]
  zones: Record<SourceZone, { totalWeight: number; sources: Record<string, CompareSourceEntry> }>
}

export interface CompareCharSnapshot {
  id: string
  name: string
  dps: number
  field: number
  skill: number
  burst: number
  actions?: Record<string, number>
  reactions: Record<string, number>
  sources?: Record<string, number>
}

export interface CompareSnapshot {
  names: string
  partyLabel?: string
  driver?: string
  driverName?: string
  order?: string[]
  rotationTitle?: string
  script?: string
  dps: number
  sd?: number
  iterations?: number
  total: number
  q1: number
  q3: number
  duration: number
  bucketFrames: number
  damage: number[]
  characters: CompareCharSnapshot[]
  conditions: string
  engine?: string
  engineId?: string
  buildId?: string
  firstSeed?: string | number
  evalSeed?: string | number
  retestIterations?: number
  retested?: boolean
  sampleSeed?: string
  verified?: boolean
  fixedScript?: boolean
  sanitized?: { removedFavonius: string[] }
  builds?: CompareBuildSummary[]
  profile?: CompareProfile | null
  state?: any
}

export interface SignificanceResult {
  diffDps: number
  diffPct: number
  se: number
  marginDps: number
  marginPct: number
  ciLowDps: number
  ciHighDps: number
  ciLowPct: number
  ciHighPct: number
  zScore: number
  df: number
  status: SignificanceStatus
  canTighten: boolean
  suggestedIterations: number
  hasSelectionBiasRisk: boolean
}

export interface AttributionDetail {
  kind?: 'burst' | 'skill' | 'reaction' | 'source' | 'roster'
  label: string
  detail: string
  deltaDps?: number
  charId?: string
  charName?: string
  reactionKey?: string
  beforeNum?: number
  afterNum?: number
  energyShortBefore?: number
  energyShortAfter?: number
  avgDeficit?: number
  zone?: SourceZone
  deltaValue?: number
  beforeValue?: number
  afterValue?: number
  beforeCoverage?: number
  afterCoverage?: number
}

export interface AttributionFactor {
  key: AttributionKey
  deltaDps: number
  deltaPct: number
  details: AttributionDetail[]
}

export interface CharacterDiffRow {
  id: string
  name: string
  status: 'shared' | 'added' | 'removed'
  dpsA: number
  dpsB: number
  deltaDps: number
  deltaPct: number | null
  fieldA: number
  fieldB: number
  skillA: number
  skillB: number
  burstA: number
  burstB: number
  energyA?: CompareEnergySummary
  energyB?: CompareEnergySummary
}

export interface ReactionDiffRow {
  key: string
  countA: number
  countB: number
  deltaCount: number
}

export interface ConfigDiffItem {
  charId: string
  charName: string
  changes: {
    kind: 'cons' | 'weapon' | 'refine' | 'sets' | 'talents' | 'level' | 'artifacts' | 'added' | 'removed'
    before?: string
    after?: string
    beforeNum?: number
    afterNum?: number
    beforeRefine?: number
    afterRefine?: number
    beforeSets?: string[]
    afterSets?: string[]
    beforeSetNames?: string[]
    afterSetNames?: string[]
  }[]
}

export interface ComparisonReport {
  a: CompareSnapshot
  b: CompareSnapshot
  significance: SignificanceResult
  sameConditions: boolean
  sameEngine: boolean
  sameRoster: boolean
  sameScript: boolean
  driverChanged: boolean
  rotationChanged: boolean
  configDiffs: ConfigDiffItem[]
  characters: CharacterDiffRow[]
  reactions: ReactionDiffRow[]
  factors: AttributionFactor[]
  sampleConsistency: {
    hasProfiles: boolean
    batchDeltaDps: number
    sampleExpectedDeltaDps: number
    unexplainedDps: number
    divergent: boolean
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const finitePos = (v: unknown, fallback = 1) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback)
const EPS = 1e-9

function logMean(a: number, b: number) {
  if (a <= 0 || b <= 0) return 0
  if (Math.abs(a - b) <= 1e-9 * Math.max(a, b)) return (a + b) / 2
  return (a - b) / Math.log(a / b)
}

// Two-sided 95% t critical value (exact for small df, Cornish-Fisher accurate for df >= 10).
function tCritical95(df: number) {
  const table: [number, number][] = [
    [1, 12.706],
    [2, 4.303],
    [3, 3.182],
    [4, 2.776],
    [5, 2.571],
    [6, 2.447],
    [7, 2.365],
    [8, 2.306],
    [9, 2.262],
    [10, 2.228],
    [12, 2.179],
    [15, 2.131],
    [20, 2.086],
    [25, 2.06],
    [30, 2.042],
    [40, 2.021],
    [60, 2.0],
    [120, 1.98],
  ]
  if (!Number.isFinite(df) || df <= 0) return 1.96
  if (df >= 120) return 1.96 + 2.37 / df
  for (let i = 0; i < table.length; i++) {
    const [d, t] = table[i]
    if (df <= d) {
      if (i === 0) return t
      const [d0, t0] = table[i - 1]
      return t0 + ((t - t0) * (df - d0)) / (d - d0)
    }
  }
  return 1.96
}

export function evaluateSignificance(
  a: Pick<CompareSnapshot, 'dps' | 'sd' | 'iterations' | 'verified' | 'fixedScript'>,
  b: Pick<CompareSnapshot, 'dps' | 'sd' | 'iterations' | 'verified' | 'fixedScript'>,
): SignificanceResult {
  const diffDps = b.dps - a.dps
  const diffPct = a.dps > 0 ? diffDps / a.dps : 0
  const nA = Number(a.iterations)
  const nB = Number(b.iterations)
  const sdA = Number(a.sd)
  const sdB = Number(b.sd)
  const hasStats =
    Number.isFinite(nA) && nA >= 2 && Number.isFinite(nB) && nB >= 2 && Number.isFinite(sdA) && Number.isFinite(sdB)

  const hasSelectionBiasRisk = !(a.verified || a.fixedScript) || !(b.verified || b.fixedScript)

  if (!hasStats) {
    return {
      diffDps,
      diffPct,
      se: 0,
      marginDps: 0,
      marginPct: 0,
      ciLowDps: diffDps,
      ciHighDps: diffDps,
      ciLowPct: diffPct,
      ciHighPct: diffPct,
      zScore: 0,
      df: 0,
      status: 'insufficient',
      canTighten: true,
      suggestedIterations: 160,
      hasSelectionBiasRisk,
    }
  }

  const varA = (sdA * sdA) / nA
  const varB = (sdB * sdB) / nB
  const se = Math.sqrt(varA + varB)

  let df = nA + nB - 2
  if (varA > 0 && varB > 0) {
    const num = (varA + varB) ** 2
    const den = (varA * varA) / (nA - 1) + (varB * varB) / (nB - 1)
    if (den > 0) df = num / den
  } else if (varA > 0) {
    df = nA - 1
  } else if (varB > 0) {
    df = nB - 1
  }

  const tCrit = se > 0 ? tCritical95(df) : 1.96
  const marginDps = tCrit * se
  const marginPct = a.dps > 0 ? marginDps / a.dps : 0
  const ciLowDps = diffDps - marginDps
  const ciHighDps = diffDps + marginDps
  const ciLowPct = a.dps > 0 ? ciLowDps / a.dps : 0
  const ciHighPct = a.dps > 0 ? ciHighDps / a.dps : 0
  const zScore = se > 0 ? Math.abs(diffDps) / se : Math.abs(diffDps) > 1e-6 ? Infinity : 0

  let status: SignificanceStatus
  if (se === 0) {
    status = Math.abs(diffDps) <= 1e-6 ? 'tie' : diffDps > 0 ? 'significant_up' : 'significant_down'
  } else if (Math.abs(diffDps) < marginDps) {
    status = 'tie'
  } else if (Math.abs(diffDps) < marginDps * 1.35) {
    status = diffDps > 0 ? 'marginal_up' : 'marginal_down'
  } else {
    status = diffDps > 0 ? 'significant_up' : 'significant_down'
  }

  const minIters = Math.min(nA, nB)
  const canTighten =
    minIters < 160 || hasSelectionBiasRisk || status === 'tie' || status === 'marginal_up' || status === 'marginal_down'

  return {
    diffDps,
    diffPct,
    se,
    marginDps,
    marginPct,
    ciLowDps,
    ciHighDps,
    ciLowPct,
    ciHighPct,
    zScore,
    df,
    status,
    canTighten,
    suggestedIterations: 160,
    hasSelectionBiasRisk,
  }
}

interface HitDecomposition {
  kind: CompareAbilityProfile['kind']
  expected: number
  base: number
  dmg: number
  crit: number
  reactionMult: number
  res: number
  def: number
  elevation: number
}

function decomposeHit(hit: any): HitDecomposition | null {
  const c = hit?.calc
  if (!c || !(hit.damage > 0)) return null
  const kind = hitKind(hit)

  // Shared multi-contributor reaction hits (Lunar-Charged, Lunar-Crystallize, Stellar-Swirl)
  if (hit.shared) {
    const def = finitePos(c.def_mod, 1)
    const res = finitePos(c.res_mod, 1)
    const amp = finitePos(c.amp_mult_total, 1)
    const elev = finitePos(1 + (Number(c.elevation_bonus) || 0), 1) * finitePos(c.damage_grp_mult, 1)

    let weightedExp = 0
    let weightedCrit = 0
    let weightedReact = 0
    let weightSum = 0

    if (Array.isArray(hit.contributors) && hit.contributors.length) {
      for (const p of hit.contributors) {
        const cr = clamp(Number(p.cr) || 0, 0, 1)
        const cd = Math.max(0, Number(p.cd) || 0)
        const critExp = 1 + cr * cd
        const actualCrit = p.crit ? 1 + cd : 1
        const preCrit = actualCrit > 0 ? (Number(p.damage) || 0) / actualCrit : 0
        const expContrib = preCrit * critExp * (Number(p.mult) || 0)
        if (expContrib > 0) {
          weightedExp += expContrib
          weightedCrit += expContrib * Math.log(critExp)
          const rMult = finitePos(1 + (Number(p.em_bonus) || 0) + (Number(p.react_bonus) || 0), 1)
          weightedReact += expContrib * Math.log(rMult)
          weightSum += expContrib
        }
      }
    }

    const expected = weightedExp > 0 ? weightedExp * def * res * amp * elev : Number(hit.damage) || 0
    if (!(expected > 0)) return null
    const crit = weightSum > 0 ? Math.exp(weightedCrit / weightSum) : 1
    const reactPart = weightSum > 0 ? Math.exp(weightedReact / weightSum) : 1
    const reactionMult = Math.max(EPS, reactPart * amp)
    const base = Math.max(EPS, expected / (crit * reactionMult * res * def * elev))
    return { kind: 'shared', expected, base, dmg: 1, crit, reactionMult, res, def, elevation: elev }
  }

  // Transformative reactions (Hyperbloom, Swirl, Overload, Electro-Charged, Bloom, Burgeon, etc.)
  if (kind === 'transform') {
    const cr = clamp(Number(c.cr) || 0, 0, 1)
    const cd = Math.max(0, Number(c.cd) || 0)
    const crit = cr > 0 && cd > 0 ? 1 + cr * cd : 1
    const res = finitePos(c.res_mod, 1)
    const def = finitePos(c.def_mod, 1)
    const elev = finitePos(1 + (Number(c.elevation_bonus) || 0), 1) * finitePos(c.damage_grp_mult, 1)
    const expected =
      cr > 0 && cd > 0 && Number.isFinite(c.pre_crit_dmg) && c.pre_crit_dmg > 0
        ? c.pre_crit_dmg * crit * finitePos(c.amp_mult_total, 1) * elev
        : Number(hit.damage) || 0
    if (!(expected > 0)) return null
    const emBonus = Number(c.reaction_em_bonus) || 0
    const reactBonus = Number(c.reaction_bonus) || 0
    const reactionMult = Math.max(EPS, (1 + emBonus + reactBonus) * finitePos(c.amp_mult_total, 1))
    const base = Math.max(EPS, expected / (crit * reactionMult * res * def * elev))
    return { kind: 'transform', expected, base, dmg: 1, crit, reactionMult, res, def, elevation: elev }
  }

  // Direct Stellar / Lunar damage (uses reaction bonus + EM instead of ordinary dmg%)
  if (kind === 'stellar' || kind === 'lunar') {
    const cr = clamp(Number(c.cr) || 0, 0, 1)
    const cd = Math.max(0, Number(c.cd) || 0)
    const crit = 1 + cr * cd
    const def = finitePos(c.def_mod, 1)
    const res = finitePos(c.res_mod, 1)
    const elev = finitePos(1 + (Number(c.elevation_bonus) || 0), 1) * finitePos(c.damage_grp_mult, 1)
    const preCrit = finitePos(c.pre_crit_dmg, hit.crit ? hit.damage / (1 + cd) : hit.damage)
    const expected = preCrit * crit
    if (!(expected > 0)) return null
    const emBonus = Number(c.em_bonus) || 0
    const reactBonus = Number(c.react_bonus) || 0
    const reactionMult = Math.max(EPS, 1 + emBonus + reactBonus)
    const base = Math.max(EPS, expected / (crit * reactionMult * res * def * elev))
    return { kind: 'direct-special', expected, base, dmg: 1, crit, reactionMult, res, def, elevation: elev }
  }

  // Ordinary direct hits (including Vaporize/Melt and Aggravate/Spread)
  const cr = clamp(Number(c.cr) || 0, 0, 1)
  const cd = Math.max(0, Number(c.cd) || 0)
  const crit = 1 + cr * cd
  const dmg = Math.max(EPS, 1 + (Number(c.bonus_dmg) || 0))
  const def = finitePos(c.def_mod, 1)
  const res = finitePos(c.res_mod, 1)
  const amp = finitePos(c.amp_mult_total, 1)
  const elev = finitePos(1 + (Number(c.elevation_bonus) || 0), 1) * finitePos(c.damage_grp_mult, 1)

  const preCrit = finitePos(c.pre_crit_dmg, 0)
  const expected =
    preCrit > 0 ? preCrit * crit * amp * elev : (hit.crit ? hit.damage / Math.max(EPS, 1 + cd) : hit.damage) * crit
  if (!(expected > 0)) return null

  // Separate Aggravate/Spread additive bonus into reactionMult so reaction attribution captures Catalyze.
  let cataMult = 1
  if (
    c.reaction_kind === 'catalyze' &&
    Number(c.reaction_flat) > 0 &&
    Number(c.base_dmg) > Number(c.reaction_flat) + 1e-6
  ) {
    cataMult = Number(c.base_dmg) / (Number(c.base_dmg) - Number(c.reaction_flat))
  }
  const reactionMult = Math.max(EPS, amp * cataMult)
  const base = Math.max(EPS, expected / (dmg * crit * reactionMult * res * def * elev))
  return { kind: 'ordinary', expected, base, dmg, crit, reactionMult, res, def, elevation: elev }
}

const sourceZones: SourceZone[] = ['dmg', 'cr', 'cd', 'res', 'def', 'flat', 'elevation']

export function extractCompareProfile(sample: any, members: { id: string; name: string }[]): CompareProfile | null {
  if (!sample || !Array.isArray(sample.hits) || !members?.length) return null
  const frames = Number(sample.trace?.frames)
  const durationSec =
    frames > 0 ? frames / 60 : sample.dps > 0 && sample.totalDamage > 0 ? sample.totalDamage / sample.dps : 60

  interface BucketAcc {
    key: string
    ability: string
    reaction: string
    kind: CompareAbilityProfile['kind']
    hits: number
    expected: number
    logBase: number
    logDmg: number
    logCrit: number
    logReact: number
    logRes: number
    logDef: number
    logElev: number
  }

  const charAccs = members.map((m) => ({
    id: m.id,
    name: m.name,
    expectedTotal: 0,
    directExpected: 0,
    transformExpected: 0,
    abilities: new Map<string, BucketAcc>(),
  }))

  const zoneWeights: Record<SourceZone, number> = {
    dmg: 0,
    cr: 0,
    cd: 0,
    res: 0,
    def: 0,
    flat: 0,
    elevation: 0,
  }
  const zoneSources: Record<
    SourceZone,
    Map<
      string,
      { key: string; label: string; ownerId: string | null; ownerName: string; weightedVal: number; coverageW: number }
    >
  > = {
    dmg: new Map(),
    cr: new Map(),
    cd: new Map(),
    res: new Map(),
    def: new Map(),
    flat: new Map(),
    elevation: new Map(),
  }

  const recordSourceRows = (zone: SourceZone, rows: any[] | undefined, weight: number) => {
    if (!Array.isArray(rows) || !rows.length || !(weight > 0)) return
    const map = zoneSources[zone]
    // Aggregate duplicate keys within the same hit so coverage doesn't exceed 100%.
    const perHit = new Map<
      string,
      { key: string; label: string; ownerId: string | null; ownerName: string; val: number }
    >()
    for (const row of rows) {
      if (!row || !Number.isFinite(row.value) || Math.abs(row.value) < 1e-9) continue
      const ownerIdx = Number.isInteger(row.source) ? row.source : null
      const ownerId = ownerIdx != null && members[ownerIdx] ? members[ownerIdx].id : null
      const ownerName = ownerIdx != null && members[ownerIdx] ? members[ownerIdx].name : ''
      const key = `${ownerId ?? 'global'}::${row.key ?? row.label}`
      const prev = perHit.get(key)
      if (prev) prev.val += row.value
      else perHit.set(key, { key, label: String(row.label ?? row.key ?? ''), ownerId, ownerName, val: row.value })
    }
    for (const item of perHit.values()) {
      const acc = map.get(item.key)
      if (acc) {
        acc.weightedVal += item.val * weight
        acc.coverageW += weight
      } else {
        map.set(item.key, {
          key: item.key,
          label: item.label,
          ownerId: item.ownerId,
          ownerName: item.ownerName,
          weightedVal: item.val * weight,
          coverageW: weight,
        })
      }
    }
  }

  let sampleExpectedTotal = 0

  for (const hit of sample.hits) {
    const cAcc = charAccs[hit.index]
    if (!cAcc) continue
    const dec = decomposeHit(hit)
    if (!dec) continue

    sampleExpectedTotal += dec.expected
    cAcc.expectedTotal += dec.expected
    if (dec.kind === 'transform' || dec.kind === 'shared') cAcc.transformExpected += dec.expected
    else cAcc.directExpected += dec.expected

    const isReactionBucket = dec.kind === 'transform' || dec.kind === 'shared'
    const abilityKey = isReactionBucket
      ? `reaction:${hit.reaction || hit.transformReaction || hit.ability || 'unknown'}`
      : `direct:${hit.ability || 'attack'}`

    let bucket = cAcc.abilities.get(abilityKey)
    if (!bucket) {
      bucket = {
        key: abilityKey,
        ability: String(hit.ability ?? ''),
        reaction: String(hit.reaction || hit.transformReaction || ''),
        kind: dec.kind,
        hits: 0,
        expected: 0,
        logBase: 0,
        logDmg: 0,
        logCrit: 0,
        logReact: 0,
        logRes: 0,
        logDef: 0,
        logElev: 0,
      }
      cAcc.abilities.set(abilityKey, bucket)
    }
    bucket.hits += 1
    bucket.expected += dec.expected
    bucket.logBase += dec.expected * Math.log(dec.base)
    bucket.logDmg += dec.expected * Math.log(dec.dmg)
    bucket.logCrit += dec.expected * Math.log(dec.crit)
    bucket.logReact += dec.expected * Math.log(dec.reactionMult)
    bucket.logRes += dec.expected * Math.log(dec.res)
    bucket.logDef += dec.expected * Math.log(dec.def)
    bucket.logElev += dec.expected * Math.log(dec.elevation)

    // Accumulate weighted source contributions per zone.
    const src = hit.sources
    if (src) {
      if (dec.kind === 'ordinary') {
        zoneWeights.dmg += dec.expected
        recordSourceRows('dmg', [...(src.element ?? []), ...(src.dmg ?? [])], dec.expected)
      }
      if (dec.kind === 'ordinary' || dec.kind === 'direct-special') {
        zoneWeights.cr += dec.expected
        zoneWeights.cd += dec.expected
        recordSourceRows('cr', src.cr, dec.expected)
        recordSourceRows('cd', src.cd, dec.expected)
      }
      zoneWeights.res += dec.expected
      recordSourceRows('res', src.res, dec.expected)
      if (dec.kind === 'ordinary' || dec.kind === 'direct-special') {
        zoneWeights.def += dec.expected
        recordSourceRows('def', src.def, dec.expected)
      }
      if (src.flat?.length) {
        zoneWeights.flat += dec.expected
        recordSourceRows('flat', src.flat, dec.expected)
      }
      if (src.elevation?.length) {
        zoneWeights.elevation += dec.expected
        recordSourceRows('elevation', src.elevation, dec.expected)
      }
    }
  }

  const energyPlayers = sample.energy?.players ?? []
  const characters: CompareCharProfile[] = charAccs.map((c, idx) => {
    const abilities: Record<string, CompareAbilityProfile> = {}
    for (const [k, b] of c.abilities.entries()) {
      if (!(b.expected > 0) || !(b.hits > 0)) continue
      const dmg = Math.exp(b.logDmg / b.expected)
      const crit = Math.exp(b.logCrit / b.expected)
      const reactionMult = Math.exp(b.logReact / b.expected)
      const res = Math.exp(b.logRes / b.expected)
      const def = Math.exp(b.logDef / b.expected)
      const elevation = Math.exp(b.logElev / b.expected)
      // Absorb Jensen gap between arithmetic & geometric hit means into `base` so
      // `hits * base * dmg * crit * reactionMult * res * def * elevation === expectedDamage` identically.
      const meanPerHit = b.expected / b.hits
      const base = Math.max(EPS, meanPerHit / (dmg * crit * reactionMult * res * def * elevation))
      abilities[k] = {
        key: k,
        ability: b.ability,
        reaction: b.reaction,
        kind: b.kind,
        hits: b.hits,
        expectedDamage: b.expected,
        base,
        dmg,
        crit,
        reactionMult,
        res,
        def,
        elevation,
      }
    }

    const ep = energyPlayers[idx]
    let energy: CompareEnergySummary | undefined
    if (ep) {
      const skips = Array.isArray(ep.skips) ? ep.skips : []
      const energyShort = skips.filter(
        (s: any) => Number.isFinite(s.value) && Number.isFinite(s.need) && s.value < s.need,
      )
      const cdSkips = skips.filter(
        (s: any) => !(Number.isFinite(s.value) && Number.isFinite(s.need) && s.value < s.need),
      )
      const avgDeficit = energyShort.length
        ? energyShort.reduce((sum: number, s: any) => sum + Math.max(0, s.need - s.value), 0) / energyShort.length
        : 0
      const overflow = Array.isArray(sample.energy?.events)
        ? sample.energy.events.reduce((sum: number, ev: any) => {
            const rec = ev.recipients?.find((r: any) => r.index === idx)
            return sum + (rec?.overflow ?? 0)
          }, 0)
        : 0
      const particlesProduced = Array.isArray(ep.generated)
        ? ep.generated.reduce((sum: number, g: any) => sum + (Number(g.count) || 0), 0)
        : 0
      energy = {
        casts: Array.isArray(ep.casts) ? ep.casts.length : 0,
        skips: skips.length,
        energyShortSkips: energyShort.length,
        cdSkips: cdSkips.length,
        avgDeficit: +avgDeficit.toFixed(1),
        particlesProduced: +particlesProduced.toFixed(1),
        overflow: +overflow.toFixed(1),
      }
    }

    return {
      id: c.id,
      name: c.name,
      expectedTotal: c.expectedTotal,
      directExpected: c.directExpected,
      transformExpected: c.transformExpected,
      abilities,
      ...(energy ? { energy } : {}),
    }
  })

  const zones = {} as CompareProfile['zones']
  for (const z of sourceZones) {
    const totalWeight = zoneWeights[z]
    const entries: Record<string, CompareSourceEntry> = {}
    if (totalWeight > 0) {
      for (const [k, item] of zoneSources[z].entries()) {
        entries[k] = {
          key: item.key,
          label: item.label,
          ownerId: item.ownerId,
          ownerName: item.ownerName,
          avgValue: item.weightedVal / totalWeight,
          coveragePct: (100 * item.coverageW) / totalWeight,
        }
      }
    }
    zones[z] = { totalWeight, sources: entries }
  }

  return {
    seed: sample.seed != null ? String(sample.seed) : undefined,
    durationSec,
    sampleTotalDamage: Number(sample.totalDamage) || 0,
    sampleExpectedTotal,
    characters,
    zones,
  }
}

export function buildSummariesFromState(
  team: any[] | undefined,
  members: any[],
  db?: any,
): CompareBuildSummary[] | undefined {
  if (!Array.isArray(team) || team.length !== members.length) return undefined
  const findWeapon = (id: string) => db?.weapons?.find((w: any) => w.id === id)
  const findSet = (id: string) => db?.sets?.find((s: any) => s.id === id)
  return team.map((b, i) => {
    const sets = Array.isArray(b.sets) ? [...b.sets] : ['', '']
    const setNames = sets.filter(Boolean).map((id: string) => findSet(id)?.name ?? id)
    return {
      id: b.id,
      name: members[i]?.name ?? b.id,
      level: b.level,
      cons: b.cons,
      talents: Array.isArray(b.talents) ? [...b.talents] : [9, 9, 9],
      weapon: b.weapon,
      weaponName: findWeapon(b.weapon)?.name ?? b.weapon,
      refine: b.refine,
      sets,
      setNames,
      statTotals: Array.isArray(b.pieces) ? aggregate(b.pieces) : undefined,
    }
  })
}

function formatSetsLabel(sets: string[], setNames: string[]) {
  const [a, b] = sets.filter(Boolean)
  if (!a) return '无套装'
  const nameA = setNames[0] || a
  if (a === b) return `${nameA} ×4`
  if (b) return `${nameA} + ${setNames[1] || b}`
  return `${nameA} ×2`
}

export function diffBuilds(a?: CompareBuildSummary[], b?: CompareBuildSummary[]): ConfigDiffItem[] {
  if (!a?.length || !b?.length) return []
  const mapA = new Map(a.map((x) => [x.id, x]))
  const mapB = new Map(b.map((x) => [x.id, x]))
  const diffs: ConfigDiffItem[] = []

  for (const cb of b) {
    const ca = mapA.get(cb.id)
    if (!ca) {
      diffs.push({ charId: cb.id, charName: cb.name, changes: [{ kind: 'added', after: cb.name }] })
      continue
    }
    const changes: ConfigDiffItem['changes'] = []
    if (ca.cons !== cb.cons) {
      changes.push({ kind: 'cons', before: `C${ca.cons}`, after: `C${cb.cons}`, beforeNum: ca.cons, afterNum: cb.cons })
    }
    if (ca.weapon !== cb.weapon) {
      changes.push({
        kind: 'weapon',
        before: ca.weaponName,
        after: cb.weaponName,
        beforeRefine: ca.refine,
        afterRefine: cb.refine,
      })
    } else if (ca.refine !== cb.refine) {
      changes.push({
        kind: 'refine',
        before: ca.weaponName,
        after: cb.weaponName,
        beforeNum: ca.refine,
        afterNum: cb.refine,
      })
    }
    const setKeyA = ca.sets.filter(Boolean).sort().join('|')
    const setKeyB = cb.sets.filter(Boolean).sort().join('|')
    if (setKeyA !== setKeyB) {
      changes.push({
        kind: 'sets',
        before: formatSetsLabel(ca.sets, ca.setNames),
        after: formatSetsLabel(cb.sets, cb.setNames),
        beforeSets: ca.sets,
        afterSets: cb.sets,
        beforeSetNames: ca.setNames,
        afterSetNames: cb.setNames,
      })
    }
    if (ca.level !== cb.level) {
      changes.push({
        kind: 'level',
        before: `Lv.${ca.level}`,
        after: `Lv.${cb.level}`,
        beforeNum: ca.level,
        afterNum: cb.level,
      })
    }
    if (ca.talents.join('/') !== cb.talents.join('/')) {
      changes.push({ kind: 'talents', before: ca.talents.join('/'), after: cb.talents.join('/') })
    }
    if (ca.statTotals && cb.statTotals) {
      const keys = new Set([...Object.keys(ca.statTotals), ...Object.keys(cb.statTotals)])
      let changedStats = false
      for (const k of keys) {
        if (Math.abs((ca.statTotals[k] ?? 0) - (cb.statTotals[k] ?? 0)) > 0.05) {
          changedStats = true
          break
        }
      }
      if (changedStats) changes.push({ kind: 'artifacts' })
    }
    if (changes.length) diffs.push({ charId: cb.id, charName: cb.name, changes })
  }

  for (const ca of a) {
    if (!mapB.has(ca.id)) {
      diffs.push({ charId: ca.id, charName: ca.name, changes: [{ kind: 'removed', before: ca.name }] })
    }
  }
  return diffs
}

function formatSourceDelta(zone: SourceZone, before: number, after: number) {
  const delta = after - before
  const sign = delta > 0 ? '+' : ''
  if (zone === 'flat') {
    return `${Math.round(before)} → ${Math.round(after)} (${sign}${Math.round(delta)})`
  }
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`
  return `${pct(before)} → ${pct(after)} (${sign}${(delta * 100).toFixed(1)}%)`
}

function topZoneSourceChanges(
  profA: CompareProfile,
  profB: CompareProfile,
  zone: SourceZone,
  limit = 4,
): AttributionDetail[] {
  const srcA = profA.zones?.[zone]?.sources ?? {}
  const srcB = profB.zones?.[zone]?.sources ?? {}
  const keys = new Set([...Object.keys(srcA), ...Object.keys(srcB)])
  const rows: AttributionDetail[] = []
  const minThreshold = zone === 'flat' ? 25 : 0.005

  for (const k of keys) {
    const a = srcA[k]
    const b = srcB[k]
    const valA = a?.avgValue ?? 0
    const valB = b?.avgValue ?? 0
    const delta = valB - valA
    if (Math.abs(delta) < minThreshold) continue
    const meta = b ?? a
    const label = [meta.ownerName, meta.label].filter(Boolean).join(' · ')
    rows.push({
      kind: 'source',
      label,
      detail: formatSourceDelta(zone, valA, valB),
      zone,
      deltaValue: delta,
      beforeValue: valA,
      afterValue: valB,
      beforeCoverage: a?.coveragePct ?? 0,
      afterCoverage: b?.coveragePct ?? 0,
      charId: meta.ownerId ?? undefined,
      charName: meta.ownerName || undefined,
    })
  }
  rows.sort((x, y) => Math.abs(y.deltaValue ?? 0) - Math.abs(x.deltaValue ?? 0))
  return rows.slice(0, limit)
}

export function compareSnapshots(a: CompareSnapshot, b: CompareSnapshot): ComparisonReport {
  const significance = evaluateSignificance(a, b)
  const sameConditions = !a.conditions || !b.conditions || a.conditions === b.conditions
  const sameEngine =
    a.engineId && b.engineId
      ? a.engineId === b.engineId && (!a.buildId || !b.buildId || a.buildId === b.buildId)
      : !a.engine || !b.engine || a.engine === b.engine

  const idsA = new Set(a.characters.map((c) => c.id))
  const idsB = new Set(b.characters.map((c) => c.id))
  const sameRoster = idsA.size === idsB.size && [...idsA].every((id) => idsB.has(id))
  const sameScript = Boolean(a.script && b.script && a.script.trim() === b.script.trim())
  const driverChanged = Boolean(a.driver && b.driver && a.driver !== b.driver)
  const rotationChanged =
    !sameScript && Boolean(a.rotationTitle && b.rotationTitle && a.rotationTitle !== b.rotationTitle)

  // Character-level batch comparison
  const charMapA = new Map(a.characters.map((c) => [c.id, c]))
  const charMapB = new Map(b.characters.map((c) => [c.id, c]))
  const profCharA = new Map((a.profile?.characters ?? []).map((c) => [c.id, c]))
  const profCharB = new Map((b.profile?.characters ?? []).map((c) => [c.id, c]))

  const orderedIds = [...new Set([...b.characters.map((c) => c.id), ...a.characters.map((c) => c.id)])]
  const characters: CharacterDiffRow[] = orderedIds
    .map((id) => {
      const ca = charMapA.get(id)
      const cb = charMapB.get(id)
      const dpsA = ca?.dps ?? 0
      const dpsB = cb?.dps ?? 0
      const deltaDps = dpsB - dpsA
      return {
        id,
        name: cb?.name ?? ca?.name ?? id,
        status: (ca && cb ? 'shared' : cb ? 'added' : 'removed') as CharacterDiffRow['status'],
        dpsA,
        dpsB,
        deltaDps,
        deltaPct: dpsA > 0 ? deltaDps / dpsA : null,
        fieldA: ca?.field ?? 0,
        fieldB: cb?.field ?? 0,
        skillA: ca?.skill ?? ca?.actions?.skill ?? 0,
        skillB: cb?.skill ?? cb?.actions?.skill ?? 0,
        burstA: ca?.burst ?? ca?.actions?.burst ?? 0,
        burstB: cb?.burst ?? cb?.actions?.burst ?? 0,
        energyA: profCharA.get(id)?.energy,
        energyB: profCharB.get(id)?.energy,
      }
    })
    .sort((x, y) => Math.abs(y.deltaDps) - Math.abs(x.deltaDps))

  // Reaction count comparison (multi-iteration batch averages)
  const reactA: Record<string, number> = {}
  const reactB: Record<string, number> = {}
  for (const c of a.characters) {
    for (const [k, v] of Object.entries(c.reactions ?? {})) reactA[k] = (reactA[k] ?? 0) + (Number(v) || 0)
  }
  for (const c of b.characters) {
    for (const [k, v] of Object.entries(c.reactions ?? {})) reactB[k] = (reactB[k] ?? 0) + (Number(v) || 0)
  }
  const reactions: ReactionDiffRow[] = [...new Set([...Object.keys(reactA), ...Object.keys(reactB)])]
    .map((key) => ({
      key,
      countA: reactA[key] ?? 0,
      countB: reactB[key] ?? 0,
      deltaCount: (reactB[key] ?? 0) - (reactA[key] ?? 0),
    }))
    .filter((r) => Math.abs(r.deltaCount) >= 0.1 || r.countA >= 0.5 || r.countB >= 0.5)
    .sort((x, y) => Math.abs(y.deltaCount) - Math.abs(x.deltaCount))

  // Two-layer attribution: LMDI expected-damage decomposition across shared characters
  const profA = a.profile ?? null
  const profB = b.profile ?? null
  const hasProfiles = Boolean(profA && profB && profA.durationSec > 0 && profB.durationSec > 0)

  const buckets: Record<AttributionKey, { deltaDps: number; details: AttributionDetail[] }> = {
    frequency: { deltaDps: 0, details: [] },
    reaction: { deltaDps: 0, details: [] },
    crit: { deltaDps: 0, details: [] },
    dmg: { deltaDps: 0, details: [] },
    base: { deltaDps: 0, details: [] },
    res_def: { deltaDps: 0, details: [] },
    elevation: { deltaDps: 0, details: [] },
    roster: { deltaDps: 0, details: [] },
    variance: { deltaDps: 0, details: [] },
  }

  // Always populate batch-grounded burst/skill frequency & reaction details
  for (const row of characters) {
    if (row.status !== 'shared') {
      buckets.roster.details.push({
        kind: 'roster',
        label: row.name,
        charName: row.name,
        detail: row.status === 'added' ? `+${Math.round(row.dpsB)} DPS` : `-${Math.round(row.dpsA)} DPS`,
        deltaDps: row.deltaDps,
        charId: row.id,
      })
      continue
    }
    const qDelta = row.burstB - row.burstA
    const eDelta = row.skillB - row.skillA
    if (Math.abs(qDelta) >= 0.15) {
      const sign = qDelta > 0 ? '+' : ''
      buckets.frequency.details.push({
        kind: 'burst',
        label: `${row.name} · Q`,
        charName: row.name,
        detail: `${row.burstA.toFixed(1)} → ${row.burstB.toFixed(1)} (${sign}${qDelta.toFixed(1)})`,
        beforeNum: row.burstA,
        afterNum: row.burstB,
        energyShortBefore: row.energyA?.energyShortSkips ?? 0,
        energyShortAfter: row.energyB?.energyShortSkips ?? 0,
        avgDeficit: qDelta < 0 ? (row.energyB?.avgDeficit ?? 0) : (row.energyA?.avgDeficit ?? 0),
        charId: row.id,
      })
    }
    if (Math.abs(eDelta) >= 0.25) {
      const sign = eDelta > 0 ? '+' : ''
      buckets.frequency.details.push({
        kind: 'skill',
        label: `${row.name} · E`,
        charName: row.name,
        detail: `${row.skillA.toFixed(1)} → ${row.skillB.toFixed(1)} (${sign}${eDelta.toFixed(1)})`,
        beforeNum: row.skillA,
        afterNum: row.skillB,
        charId: row.id,
      })
    }
  }

  for (const r of reactions) {
    if (Math.abs(r.deltaCount) >= 0.25) {
      const sign = r.deltaCount > 0 ? '+' : ''
      buckets.reaction.details.push({
        kind: 'reaction',
        reactionKey: r.key,
        label: r.key,
        detail: `${r.countA.toFixed(1)} → ${r.countB.toFixed(1)} (${sign}${r.deltaCount.toFixed(1)})`,
        beforeNum: r.countA,
        afterNum: r.countB,
      })
    }
  }

  let sampleExpectedDeltaDps = 0

  if (hasProfiles && profA && profB) {
    const durA = profA.durationSec
    const durB = profB.durationSec
    sampleExpectedDeltaDps = profB.sampleExpectedTotal / durB - profA.sampleExpectedTotal / durA

    for (const row of characters) {
      const pcA = profCharA.get(row.id)
      const pcB = profCharB.get(row.id)
      if (row.status !== 'shared') {
        const expDelta = (pcB?.expectedTotal ?? 0) / durB - (pcA?.expectedTotal ?? 0) / durA
        buckets.roster.deltaDps += expDelta
        continue
      }
      if (!pcA || !pcB) continue

      const abilityKeys = new Set([...Object.keys(pcA.abilities), ...Object.keys(pcB.abilities)])
      for (const key of abilityKeys) {
        const abA = pcA.abilities[key]
        const abB = pcB.abilities[key]
        const dpsA = abA ? abA.expectedDamage / durA : 0
        const dpsB = abB ? abB.expectedDamage / durB : 0
        if (dpsA <= 0 && dpsB <= 0) continue

        if (dpsA <= 0 || dpsB <= 0) {
          const kind = (abB ?? abA).kind
          const delta = dpsB - dpsA
          if (kind === 'transform' || kind === 'shared') {
            buckets.reaction.deltaDps += delta
          } else {
            buckets.frequency.deltaDps += delta
          }
          continue
        }

        const w = logMean(dpsB, dpsA)
        const rateA = abA.hits / durA
        const rateB = abB.hits / durB
        const freqTerm = w * Math.log(rateB / rateA)
        const baseTerm = w * Math.log(abB.base / abA.base)
        const dmgTerm = w * Math.log(abB.dmg / abA.dmg)
        const critTerm = w * Math.log(abB.crit / abA.crit)
        const reactTerm = w * Math.log(abB.reactionMult / abA.reactionMult)
        const resDefTerm = w * (Math.log(abB.res / abA.res) + Math.log(abB.def / abA.def))
        const elevTerm = w * Math.log(abB.elevation / abA.elevation)

        // Transformative/shared hit-rate shifts reflect reaction trigger counts, not skill/Q casts.
        if (abB.kind === 'transform' || abB.kind === 'shared') {
          buckets.reaction.deltaDps += freqTerm + reactTerm
        } else {
          buckets.frequency.deltaDps += freqTerm
          buckets.reaction.deltaDps += reactTerm
        }
        buckets.base.deltaDps += baseTerm
        buckets.dmg.deltaDps += dmgTerm
        buckets.crit.deltaDps += critTerm
        buckets.res_def.deltaDps += resDefTerm
        buckets.elevation.deltaDps += elevTerm
      }
    }

    // Attach concrete buff/stat source changes to multiplier zones
    buckets.dmg.details.push(...topZoneSourceChanges(profA, profB, 'dmg', 4))
    buckets.crit.details.push(
      ...topZoneSourceChanges(profA, profB, 'cr', 2),
      ...topZoneSourceChanges(profA, profB, 'cd', 2),
    )
    buckets.res_def.details.push(
      ...topZoneSourceChanges(profA, profB, 'res', 3),
      ...topZoneSourceChanges(profA, profB, 'def', 2),
    )
    buckets.base.details.push(...topZoneSourceChanges(profA, profB, 'flat', 3))
    buckets.elevation.details.push(...topZoneSourceChanges(profA, profB, 'elevation', 3))
  } else {
    // Fallback for legacy baselines without replay profiles: attribute by roster vs shared chars
    for (const row of characters) {
      if (row.status !== 'shared') buckets.roster.deltaDps += row.deltaDps
    }
  }

  const batchDeltaDps = b.dps - a.dps
  const explainedSum = (Object.keys(buckets) as AttributionKey[])
    .filter((k) => k !== 'variance')
    .reduce((sum, k) => sum + buckets[k].deltaDps, 0)
  const unexplainedDps = hasProfiles ? batchDeltaDps - explainedSum : 0
  const divergent =
    hasProfiles && Math.abs(unexplainedDps) > Math.max(250, Math.abs(batchDeltaDps) * 0.25, a.dps * 0.015)

  if (hasProfiles && Math.abs(unexplainedDps) >= Math.max(80, a.dps * 0.003)) {
    buckets.variance.deltaDps = unexplainedDps
  }

  const baseDps = Math.max(1, a.dps)
  const minDpsThreshold = Math.max(20, a.dps * 0.001)
  const factors: AttributionFactor[] = (Object.keys(buckets) as AttributionKey[])
    .map((key) => ({
      key,
      deltaDps: buckets[key].deltaDps,
      deltaPct: buckets[key].deltaDps / baseDps,
      details: buckets[key].details,
    }))
    .filter(
      (f) =>
        Math.abs(f.deltaDps) >= minDpsThreshold ||
        ((f.key === 'frequency' || f.key === 'reaction' || f.key === 'roster') && f.details.length > 0),
    )
    .sort((x, y) => {
      if (x.key === 'variance') return 1
      if (y.key === 'variance') return -1
      return Math.abs(y.deltaDps) - Math.abs(x.deltaDps)
    })

  return {
    a,
    b,
    significance,
    sameConditions,
    sameEngine,
    sameRoster,
    sameScript,
    driverChanged,
    rotationChanged,
    configDiffs: diffBuilds(a.builds, b.builds),
    characters,
    reactions,
    factors,
    sampleConsistency: {
      hasProfiles,
      batchDeltaDps,
      sampleExpectedDeltaDps,
      unexplainedDps,
      divergent,
    },
  }
}

export interface DualComparisonReport {
  bestReport: ComparisonReport
  fixedReport: ComparisonReport | null
  sameAsFixed: boolean
  rotationDeltaDps: number
  rotationDeltaPct: number
  rotationPctPoints: number
  sanitized?: { removedFavonius: string[] }
}

const compareElements = ['pyro', 'hydro', 'electro', 'cryo', 'dendro', 'anemo', 'geo', 'physical'] as const

/**
 * Whether `baseline`'s rotation script and `evalSeed` can be safely reused for
 * a paired dual-metric (same-rotation vs re-optimized) comparison on `state`.
 */
export function canReuseBaselineRotation(
  baseline: CompareSnapshot | null | undefined,
  state: any,
  buildId?: string,
  conditionsKey?: string,
): boolean {
  if (!baseline || typeof baseline.script !== 'string' || !baseline.script.trim()) return false
  if (!Array.isArray(state?.team) || state.team.length !== 4) return false
  if (!Array.isArray(baseline.characters) || baseline.characters.length !== 4) return false

  const baseIds = new Set(baseline.characters.map((c) => c.id))
  if (baseIds.size !== 4 || !state.team.every((c: any) => baseIds.has(c.id))) return false

  if (baseline.engineId && baseline.engineId !== 'axis') return false
  if (baseline.buildId && buildId && baseline.buildId !== buildId) return false
  if (state.driver && baseline.driver && state.driver !== baseline.driver) return false

  const baseState = baseline.state
  if (baseState && Array.isArray(baseState.team) && baseState.team.length === 4) {
    if (Number(state.duration) !== Number(baseState.duration)) return false
    if (Number(state.delay) !== Number(baseState.delay)) return false
    if (Number(state.particleDelay ?? 100) !== Number(baseState.particleDelay ?? 100)) return false
    if (Number(state.polestarMs ?? 4000) !== Number(baseState.polestarMs ?? 4000)) return false
    const eA = baseState.enemy ?? {}
    const eB = state.enemy ?? {}
    if (Number(eA.level) !== Number(eB.level)) return false
    if (Number(eA.count) !== Number(eB.count)) return false
    if (Number(eA.count) > 1 && Number(eA.spacing ?? 1.5) !== Number(eB.spacing ?? 1.5)) return false
    if (Number(eA.particles ?? 0) !== Number(eB.particles ?? 0)) return false
    if (Boolean(eA.immune) !== Boolean(eB.immune)) return false
    for (const el of compareElements) {
      if (Number(eA.res?.[el] ?? 0) !== Number(eB.res?.[el] ?? 0)) return false
    }
    const baseById = new Map<string, any>(baseState.team.map((c: any) => [c.id, c]))
    for (const c of state.team) {
      const emptyA = Boolean(baseState.emptyById?.[c.id] ?? baseState.empty ?? false)
      const emptyB = Boolean(state.emptyById?.[c.id] ?? state.empty ?? false)
      if (emptyA !== emptyB) return false
      const techA = baseById.get(c.id)?.technique ?? 'standard'
      const techB = c.technique ?? 'standard'
      if (techA !== techB) return false
    }
    return true
  }

  return !baseline.conditions || !conditionsKey || baseline.conditions === conditionsKey
}

/** Builds the optional `baselineRotation` payload for `/simulate` when compatible. */
export function buildBaselineRotationRequest(
  baseline: CompareSnapshot | null | undefined,
  state: any,
  buildId?: string,
  conditionsKey?: string,
) {
  if (!canReuseBaselineRotation(baseline, state, buildId, conditionsKey) || !baseline?.script) return undefined
  const evalSeed =
    baseline.evalSeed != null
      ? baseline.evalSeed
      : baseline.verified && baseline.firstSeed != null
        ? baseline.firstSeed
        : undefined
  const retestIterations =
    baseline.verified &&
    Number.isInteger(baseline.iterations) &&
    baseline.iterations! >= 8 &&
    baseline.iterations! <= 160
      ? baseline.iterations
      : undefined
  return {
    script: baseline.script,
    ...(baseline.driver ? { driver: baseline.driver } : {}),
    ...(baseline.rotationTitle ? { title: baseline.rotationTitle } : {}),
    ...(baseline.order?.length ? { order: baseline.order } : {}),
    ...(evalSeed != null ? { evalSeed } : {}),
    ...(retestIterations != null ? { retestIterations } : {}),
  }
}

export function buildDualComparison(
  baseline: CompareSnapshot,
  bestSnapshot: CompareSnapshot,
  fixedSnapshot?: CompareSnapshot | null,
): DualComparisonReport {
  const bestReport = compareSnapshots(baseline, bestSnapshot)
  if (!fixedSnapshot) {
    return {
      bestReport,
      fixedReport: null,
      sameAsFixed: false,
      rotationDeltaDps: 0,
      rotationDeltaPct: 0,
      rotationPctPoints: 0,
    }
  }
  const fixedReport = compareSnapshots(baseline, fixedSnapshot)
  const sameAsFixed = Boolean(
    bestSnapshot.script && fixedSnapshot.script && bestSnapshot.script.trim() === fixedSnapshot.script.trim(),
  )
  const rotationDeltaDps = sameAsFixed ? 0 : bestSnapshot.dps - fixedSnapshot.dps
  const rotationDeltaPct = sameAsFixed || fixedSnapshot.dps <= 0 ? 0 : rotationDeltaDps / fixedSnapshot.dps
  const rotationPctPoints = sameAsFixed ? 0 : bestReport.significance.diffPct - fixedReport.significance.diffPct
  return {
    bestReport,
    fixedReport,
    sameAsFixed,
    rotationDeltaDps,
    rotationDeltaPct,
    rotationPctPoints,
    sanitized: fixedSnapshot.sanitized,
  }
}

export function buildCompareSnapshot(
  result: any,
  members: any[],
  partyLabel: string,
  conditionsKey: string,
  findChar: (id: string) => any,
  opts: {
    team?: any[]
    db?: any
    state?: any
    label?: string
    verified?: boolean
    fixedScript?: boolean
    source?: 'best' | 'fixed'
  } = {},
): CompareSnapshot {
  const isFixedSource = opts.source === 'fixed' && Boolean(result.fixed)
  const b = isFixedSource ? result.fixed : result.best
  const sample = isFixedSource ? (result.fixed.sample ?? result.sample) : result.sample
  const driverMeta = findChar(b.driver)
  const driverName = driverMeta?.name ?? b.driver
  const verified =
    opts.verified !== undefined
      ? Boolean(opts.verified)
      : isFixedSource || Boolean(result.verified || result.optimization?.retested)
  const fixedScript =
    opts.fixedScript !== undefined ? Boolean(opts.fixedScript) : isFixedSource || Boolean(result.fixedScript)
  const evalSeed = isFixedSource
    ? (b.evalSeed ?? result.optimization?.evalSeed ?? result.optimization?.firstSeed)
    : (result.optimization?.evalSeed ?? result.optimization?.firstSeed)
  return {
    names: opts.label ?? `${driverName}站场 · ${partyLabel}`,
    partyLabel,
    driver: b.driver,
    driverName,
    order: Array.isArray(b.order) ? [...b.order] : undefined,
    rotationTitle: b.title,
    script: b.script,
    dps: b.dps,
    sd: b.sd,
    iterations: b.iterations,
    total: b.total,
    q1: b.q1,
    q3: b.q3,
    duration: b.duration,
    bucketFrames: b.bucketFrames,
    damage: b.damage,
    characters: b.characters.map((c: any, idx: number) => ({
      id: c.id,
      name: members[idx]?.name ?? c.id,
      dps: c.dps,
      field: c.field,
      skill: c.actions?.skill ?? 0,
      burst: c.actions?.burst ?? 0,
      actions: c.actions ? { ...c.actions } : undefined,
      reactions: c.reactions ?? {},
      sources: c.sources ? { ...c.sources } : undefined,
    })),
    conditions: conditionsKey,
    engine: result.engine,
    engineId: result.engineId,
    buildId: result.buildId,
    firstSeed: result.optimization?.firstSeed,
    evalSeed,
    retestIterations: isFixedSource ? b.iterations : (result.optimization?.retestIterations ?? b.iterations),
    retested: isFixedSource ? true : Boolean(result.optimization?.retested),
    sampleSeed: sample?.seed != null ? String(sample.seed) : undefined,
    verified,
    fixedScript,
    sanitized: isFixedSource ? b.sanitized : result.sanitized,
    builds: buildSummariesFromState(opts.team ?? opts.state?.team, members, opts.db),
    profile: extractCompareProfile(sample, members),
    state: opts.state ? structuredClone(opts.state) : undefined,
  }
}
