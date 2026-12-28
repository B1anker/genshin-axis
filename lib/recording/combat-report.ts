// Pure data model, legacy folder parser, and chart aggregators for `bun run read:combat` reports.
// Used by scripts/read-combat.ts, server/routes/combat.ts, and the /combat.html UI.

export type CombatHitStatus = 'matched' | 'damage' | 'unmatched'

export interface CombatReportMeta {
  start: number
  end: number
  duration: number
  hudMode?: string
  fps?: number
  width?: number
  height?: number
  droppedFragments?: number
  matchedBase?: number
  activeFallback?: number
  rescued?: number
}

export interface CombatPartyMember {
  slot: number
  id: string
  name: string
}

export interface CombatGearRow {
  id: string
  count: number
  ratio: number
  diff: number
  totalDamage: number
  matchedCount: number
  damageCount: number
  unmatchedCount: number
}

export interface CombatStretch {
  slot: number
  id: string
  name: string | null
  start: number
  end: number
  duration: number
  frame: number
  pts: number
  damage: number
  hitCount: number
}

export interface CombatCast {
  time: number
  id: string
  action: 'E' | 'Q' | 'Switch-in'
  status: string
  reason?: string
  hold?: boolean
  icon?: number | null
  cooldown?: number | null
  frame?: number | null
  pts?: number | null
  damage: number
  hitCount: number
}

export interface CombatAttack {
  time: number
  id: string
  name: string
  damage: number
  hitCount: number
}

export interface CombatObsKey {
  time: number
  frame: number
  slot: number
  char: string
  action: string
  key: string
  durationMs: number
}

export interface CombatHit {
  index: number
  time: number
  firstFrame: number | null
  peakFrame: number | null
  pts: number | null
  id: string
  element: string
  elementEst: string
  damage: number
  simDamage: number | null
  skill: string | null
  action: string | null
  pressed: number | null
  crit: boolean | null
  status: CombatHitStatus
  ratio: number | null
  confidence: number | null
  trackLen: number | null
}

export interface CombatReportSummary {
  totalHits: number
  matched: number
  damageMismatch: number
  unmatched: number
  stretchesCount: number
  observedCasts: number
  inferredCasts: number
  attacksCount: number
  obsKeysCount: number
  totalDamage: number
  matchedDamage: number
}

export interface CombatReportData {
  version: 1
  clipStem: string
  meta: CombatReportMeta
  party: CombatPartyMember[]
  summary: CombatReportSummary
  gear: CombatGearRow[]
  stretches: CombatStretch[]
  casts: CombatCast[]
  attacks: CombatAttack[]
  obsKeys: CombatObsKey[]
  hits: CombatHit[]
  reconstructed: string
  reportMarkdown: string
}

export interface CombatReportListItem {
  name: string
  clipStem: string
  modified: number
  duration: number
  hudMode?: string
  party: CombatPartyMember[]
  totalHits: number
  matched: number
  damageMismatch: number
  unmatched: number
  totalDamage: number
}

export interface DpsBucket {
  start: number
  end: number
  total: number
  matched: number
  damageMismatch: number
  unmatched: number
  byActor: Record<string, number>
}

export interface RatioBin {
  id: string
  min: number
  max: number
  count: number
  tone: 'danger' | 'warning' | 'positive'
}

export function median(values: number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function computeGearStats(hits: CombatHit[], partyIds: string[]): CombatGearRow[] {
  const byId = new Map<
    string,
    { ratios: number[]; totalDamage: number; matchedCount: number; damageCount: number; unmatchedCount: number }
  >()
  const ensure = (id: string) => {
    let row = byId.get(id)
    if (!row) {
      row = { ratios: [], totalDamage: 0, matchedCount: 0, damageCount: 0, unmatchedCount: 0 }
      byId.set(id, row)
    }
    return row
  }
  for (const pid of partyIds) ensure(pid)
  for (const h of hits) {
    const row = ensure(h.id)
    row.totalDamage += h.damage
    if (h.status === 'matched') row.matchedCount++
    else if (h.status === 'damage') row.damageCount++
    else row.unmatchedCount++
    if (h.ratio !== null && Number.isFinite(h.ratio) && h.ratio > 0) row.ratios.push(h.ratio)
  }

  const order = new Map(partyIds.map((id, idx) => [id, idx]))
  return [...byId.entries()]
    .filter(([, v]) => v.ratios.length > 0 || v.totalDamage > 0)
    .map(([id, v]): CombatGearRow => {
      const ratio = v.ratios.length ? median(v.ratios) : 0
      return {
        id,
        count: v.ratios.length,
        ratio,
        diff: v.ratios.length ? ratio - 1 : 0,
        totalDamage: v.totalDamage,
        matchedCount: v.matchedCount,
        damageCount: v.damageCount,
        unmatchedCount: v.unmatchedCount,
      }
    })
    .sort((a, b) => {
      const oa = order.get(a.id) ?? 99
      const ob = order.get(b.id) ?? 99
      if (oa !== ob) return oa - ob
      return b.totalDamage - a.totalDamage
    })
}

export function computeSummary(params: {
  hits: CombatHit[]
  stretches: CombatStretch[]
  casts: CombatCast[]
  attacks: CombatAttack[]
  obsKeys: CombatObsKey[]
}): CombatReportSummary {
  const { hits, stretches, casts, attacks, obsKeys } = params
  let matched = 0
  let damageMismatch = 0
  let unmatched = 0
  let totalDamage = 0
  let matchedDamage = 0
  for (const h of hits) {
    totalDamage += h.damage
    if (h.status === 'matched') {
      matched++
      matchedDamage += h.damage
    } else if (h.status === 'damage') {
      damageMismatch++
    } else {
      unmatched++
    }
  }
  return {
    totalHits: hits.length,
    matched,
    damageMismatch,
    unmatched,
    stretchesCount: stretches.length,
    observedCasts: casts.filter((c) => c.status === 'observed').length,
    inferredCasts: casts.filter((c) => c.status !== 'observed').length,
    attacksCount: attacks.length,
    obsKeysCount: obsKeys.length,
    totalDamage,
    matchedDamage,
  }
}

export function computeDpsBuckets(hits: CombatHit[], duration: number, bucketSec?: number): DpsBucket[] {
  const span = Math.max(1, duration)
  const step = bucketSec ?? (span > 90 ? 2 : span > 40 ? 1 : 0.5)
  const count = Math.max(1, Math.ceil(span / step))
  const buckets: DpsBucket[] = Array.from({ length: count }, (_, i) => ({
    start: +(i * step).toFixed(2),
    end: +Math.min(span, (i + 1) * step).toFixed(2),
    total: 0,
    matched: 0,
    damageMismatch: 0,
    unmatched: 0,
    byActor: {},
  }))
  for (const h of hits) {
    const idx = Math.min(count - 1, Math.max(0, Math.floor(h.time / step)))
    const b = buckets[idx]
    b.total += h.damage
    if (h.status === 'matched') b.matched += h.damage
    else if (h.status === 'damage') b.damageMismatch += h.damage
    else b.unmatched += h.damage
    b.byActor[h.id] = (b.byActor[h.id] ?? 0) + h.damage
  }
  return buckets
}

const RATIO_EDGES: { id: string; min: number; max: number; tone: RatioBin['tone'] }[] = [
  { id: 'lt70', min: 0, max: 0.7, tone: 'danger' },
  { id: '70_85', min: 0.7, max: 0.85, tone: 'warning' },
  { id: '85_95', min: 0.85, max: 0.95, tone: 'warning' },
  { id: '95_105', min: 0.95, max: 1.05, tone: 'positive' },
  { id: '105_115', min: 1.05, max: 1.15, tone: 'warning' },
  { id: '115_130', min: 1.15, max: 1.3, tone: 'warning' },
  { id: 'gt130', min: 1.3, max: Infinity, tone: 'danger' },
]

export function computeRatioHistogram(hits: CombatHit[]): RatioBin[] {
  const bins: RatioBin[] = RATIO_EDGES.map((e) => ({ ...e, count: 0 }))
  for (const h of hits) {
    if (h.ratio === null || !Number.isFinite(h.ratio) || h.ratio <= 0) continue
    const bin = bins.find((b) => h.ratio >= b.min && h.ratio < b.max) ?? bins[bins.length - 1]
    bin.count++
  }
  return bins
}

// --- Legacy TSV / report.md parser for folders created before combat.json existed ---

function parseTsv(text: string | undefined): Record<string, string>[] {
  if (!text) return []
  const lines = text.trim().split(/\r?\n/).filter(Boolean)
  if (lines.length < 2) return []
  const headers = lines[0].split('\t')
  return lines.slice(1).map((line) => {
    const cols = line.split('\t')
    const row: Record<string, string> = {}
    for (let i = 0; i < headers.length; i++) row[headers[i]] = cols[i] ?? ''
    return row
  })
}

const numOr = (v: string | undefined, fallback: number): number => {
  if (v === undefined || v === '') return fallback
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

const numOrNull = (v: string | undefined): number | null => {
  if (v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const countList = (v: string | undefined): number => (v ? v.split(',').filter(Boolean).length : 0)

export interface CombatFolderFiles {
  fieldTsv?: string
  castsTsv?: string
  attacksTsv?: string
  skillsTsv?: string
  floatingHitsTsv?: string
  obsKeysTsv?: string
  reconstructedTxt?: string
  reportMd?: string
  visionMeta?: Record<string, unknown> | null
}

/** Reconstruct a full CombatReportData object from the TSV + report.md artifacts in a combat folder. */
export function parseCombatFolderFiles(clipStem: string, files: CombatFolderFiles): CombatReportData {
  const reportMd = files.reportMd ?? ''
  const windowMatch = reportMd.match(/战斗窗口[^`]*`([\d.]+)s\s*~\s*([\d.]+)s`[^`]*`([\d.]+)s`/)
  const hudModeMatch = reportMd.match(/模式\s*`([^`]+)`/)
  const rescuedMatch = reportMd.match(/二次跨角色补齐\s*(\d+)\s*击/)
  const partyLineMatch = reportMd.match(/识别队伍[^：]*：(.+)/)
  const partyNamesFromMd = partyLineMatch
    ? partyLineMatch[1]
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean)
    : []

  const fieldRows = parseTsv(files.fieldTsv)
  const stretches: CombatStretch[] = fieldRows.map((r) => ({
    slot: numOr(r.slot, 0),
    id: r.id || 'unknown',
    name: null,
    start: numOr(r.seconds, 0),
    end: numOr(r.end, 0),
    duration: numOr(r.duration, 0),
    frame: numOr(r.frame, 0),
    pts: numOr(r.pts, 0),
    damage: numOr(r.damage, 0),
    hitCount: countList(r.hits),
  }))

  // Derive party list from slots in field.tsv + names in report.md
  const slotToId = new Map<number, string>()
  for (const s of stretches) {
    if (s.slot > 0 && s.id && !slotToId.has(s.slot)) slotToId.set(s.slot, s.id)
  }
  const slots = [...slotToId.keys()].sort((a, b) => a - b)
  const party: CombatPartyMember[] = slots.map((slot, idx) => ({
    slot,
    id: slotToId.get(slot)!,
    name: partyNamesFromMd[idx] ?? slotToId.get(slot)!,
  }))
  const idToName = new Map(party.map((p) => [p.id, p.name]))
  for (const s of stretches) s.name = idToName.get(s.id) ?? s.id

  const castRows = parseTsv(files.castsTsv)
  const casts: CombatCast[] = castRows.map((r) => ({
    time: numOr(r.seconds, 0),
    id: r.id || 'unknown',
    action: (r.action === 'Q' || r.action === 'Switch-in' ? r.action : 'E') as CombatCast['action'],
    status: r.status || 'observed',
    reason: r.reason || undefined,
    icon: numOrNull(r.icon),
    cooldown: numOrNull(r.cooldown),
    frame: numOrNull(r.frame),
    pts: numOrNull(r.pts),
    damage: numOr(r.damage, 0),
    hitCount: countList(r.hits),
  }))

  const attackRows = parseTsv(files.attacksTsv)
  const attacks: CombatAttack[] = attackRows.map((r) => ({
    time: numOr(r.seconds, 0),
    id: r.id || 'unknown',
    name: r.name || '',
    damage: numOr(r.damage, 0),
    hitCount: countList(r.hits),
  }))

  const obsKeyRows = parseTsv(files.obsKeysTsv)
  const obsKeys: CombatObsKey[] = obsKeyRows.map((r) => ({
    time: numOr(r.time, 0),
    frame: numOr(r.frame, 0),
    slot: numOr(r.slot, 0),
    char: r.char || '',
    action: r.action || '',
    key: r.key || '',
    durationMs: numOr(r.duration_ms, 0),
  }))

  const floatRows = parseTsv(files.floatingHitsTsv)
  const skillRows = parseTsv(files.skillsTsv)

  const start = windowMatch ? Number(windowMatch[1]) : (stretches[0]?.pts ?? 0)
  const maxStretchEnd = stretches.reduce((m, s) => Math.max(m, s.end), 0)
  const maxFloatSec = floatRows.reduce((m, r) => Math.max(m, numOr(r.seconds, 0)), 0)
  const duration = windowMatch ? Number(windowMatch[3]) : Math.max(maxStretchEnd, maxFloatSec, 1)
  const end = windowMatch ? Number(windowMatch[2]) : +(start + duration).toFixed(3)

  const hits: CombatHit[] =
    skillRows.length > 0
      ? skillRows.map((r, i) => {
          const f = floatRows[i]
          const time = numOr(r.seconds, numOr(f?.seconds, 0))
          const damage = numOr(r.damage, numOr(f?.damage, 0))
          const ratio = numOrNull(r.ratio)
          const status: CombatHitStatus =
            r.status === 'matched' || r.status === 'damage' || r.status === 'unmatched' ? r.status : 'unmatched'
          const crit = r.tier === 'crit' ? true : r.tier === 'normal' ? false : null
          return {
            index: i,
            time,
            firstFrame: numOrNull(f?.first_frame),
            peakFrame: numOrNull(f?.peak_frame),
            pts: +(start + time).toFixed(3),
            id: r.id || 'unknown',
            element: r.element || f?.element_est || 'unknown',
            elementEst: f?.element_est || r.element || 'unknown',
            damage,
            simDamage: ratio && ratio > 0 ? Math.round(damage / ratio) : null,
            skill: r.skill || null,
            action: r.action || null,
            pressed: numOrNull(r.pressed),
            crit,
            status,
            ratio,
            confidence: numOrNull(f?.confidence),
            trackLen: numOrNull(f?.track_len),
          }
        })
      : floatRows.map((f, i) => {
          const time = numOr(f.seconds, 0)
          return {
            index: i,
            time,
            firstFrame: numOrNull(f.first_frame),
            peakFrame: numOrNull(f.peak_frame),
            pts: +(start + time).toFixed(3),
            id: 'unknown',
            element: f.element_est || 'unknown',
            elementEst: f.element_est || 'unknown',
            damage: numOr(f.damage, 0),
            simDamage: null,
            skill: null,
            action: null,
            pressed: null,
            crit: null,
            status: 'unmatched',
            ratio: null,
            confidence: numOrNull(f.confidence),
            trackLen: numOrNull(f.track_len),
          }
        })

  const vm = files.visionMeta ?? {}
  const meta: CombatReportMeta = {
    start,
    end,
    duration,
    hudMode: (typeof vm.hud_mode === 'string' ? vm.hud_mode : undefined) ?? hudModeMatch?.[1],
    fps: typeof vm.fps === 'number' ? vm.fps : undefined,
    width: typeof vm.width === 'number' ? vm.width : undefined,
    height: typeof vm.height === 'number' ? vm.height : undefined,
    rescued: rescuedMatch ? Number(rescuedMatch[1]) : undefined,
  }

  return {
    version: 1,
    clipStem,
    meta,
    party,
    summary: computeSummary({ hits, stretches, casts, attacks, obsKeys }),
    gear: computeGearStats(
      hits,
      party.map((p) => p.id),
    ),
    stretches,
    casts,
    attacks,
    obsKeys,
    hits,
    reconstructed: files.reconstructedTxt ?? '',
    reportMarkdown: reportMd,
  }
}

export function isCombatReportData(value: unknown): value is CombatReportData {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    v.version === 1 &&
    typeof v.clipStem === 'string' &&
    typeof v.meta === 'object' &&
    v.meta !== null &&
    Array.isArray(v.party) &&
    Array.isArray(v.hits) &&
    Array.isArray(v.stretches)
  )
}
