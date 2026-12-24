import { compactName } from '@/components/common/GenshinMedia'
import { getLocale, translate } from '@/lib/i18n'
import { auraText } from '@shared/combat/aura.ts'
import { formatEffectDetail } from '@shared/combat/effect-labels.ts'
import { reactions } from '@shared/labels.ts'
import { elementSlot, fxElementTint } from './tones'
import '@/lib/locales/analysis'

/** Every row of effects from the same source shares this key across lenses. */
export const rowKeyOf = (row: { kind: string; source?: number | null; label: string }) =>
  [row.kind, row.source, row.label].join('/')

export function computeRowCoverage(
  spans: { start: number; end: number; instant: boolean }[],
  start: number,
  end: number,
) {
  const spanLen = Math.max(0, end - start)
  const visibleNonInstant = spans.filter((s) => !s.instant && s.end > start && s.start < end)
  const covered = visibleNonInstant.reduce(
    (sum, s) => sum + Math.max(0, Math.min(end, s.end) - Math.max(start, s.start)),
    0,
  )
  const ratio = spanLen > 0 ? covered / spanLen : 0
  const uptimePct = Math.round(ratio * 100)
  const instantCount = spans.filter((s) => s.instant && s.start >= start && s.start <= end).length
  const hasGap = visibleNonInstant.length > 1
  const isAlwaysOn = instantCount === 0 && !hasGap && visibleNonInstant.length === 1 && ratio >= 0.96
  return { ratio, uptimePct, instantCount, hasGap, isAlwaysOn }
}

export function filterUnpinnedRows<T extends { rowKey: string }>(rows: T[], pinnedKeySet: ReadonlySet<string>): T[] {
  if (pinnedKeySet.size === 0) return rows
  return rows.filter((m) => !pinnedKeySet.has(m.rowKey))
}

export function buildActiveIntervals(
  activeSeries: { frame: number; data: number }[] | null | undefined,
  groups: { index: number; start: number; end: number }[],
  total: number,
) {
  const raw = activeSeries?.length
    ? activeSeries.map((pt, i) => ({
        index: pt.data,
        start: pt.frame,
        end: activeSeries[i + 1]?.frame ?? total,
      }))
    : groups.map((g) => ({ index: g.index, start: g.start, end: g.end }))
  return raw.filter((iv) => iv.end > iv.start).sort((a, b) => a.start - b.start)
}

export function describeRowScope(
  row: { kind: string; source?: number | null; shield?: boolean; items?: any[] },
  chars: { name: string }[],
  activeIntervals: { index: number; start: number; end: number }[],
): string {
  if (row.kind === 'energy' || row.kind === 'aura') return ''
  if (row.shield || row.items?.some((e: any) => e.shield)) return ''
  const charItems = (row.items ?? []).filter(
    (e: any) => e.recipient != null && Number.isFinite(e.start) && Number.isFinite(e.end) && e.end > e.start,
  )
  if (!charItems.length) return ''
  if (row.kind === 'weapon' && charItems.every((e: any) => e.end - e.start === 1)) return ''

  let minStart = Infinity
  let maxEnd = -Infinity
  const recipientSet = new Set<number>()
  const boundarySet = new Set<number>()
  for (const item of charItems) {
    if (item.start < minStart) minStart = item.start
    if (item.end > maxEnd) maxEnd = item.end
    recipientSet.add(item.recipient)
    boundarySet.add(item.start)
    boundarySet.add(item.end)
  }
  for (const iv of activeIntervals) {
    if (iv.end <= minStart) continue
    if (iv.start >= maxEnd) break
    if (iv.start > minStart && iv.start < maxEnd) boundarySet.add(iv.start)
    if (iv.end > minStart && iv.end < maxEnd) boundarySet.add(iv.end)
  }
  const boundaries = [...boundarySet].sort((a, b) => a - b)

  let totalFrames = 0
  let recipientSumFrames = 0
  let fullTeamFrames = 0
  let teammatesFrames = 0
  let knownActiveFrames = 0
  let onFieldOnlyFrames = 0
  let hasOnFieldFrames = 0
  let offFieldOnlyFrames = 0
  let ivPtr = 0

  for (let i = 0; i < boundaries.length - 1; i++) {
    const a = boundaries[i]
    const b = boundaries[i + 1]
    const len = b - a
    if (len <= 0) continue

    const cur = new Set<number>()
    for (const item of charItems) {
      if (item.start <= a && item.end >= b) cur.add(item.recipient)
    }
    if (cur.size === 0) continue

    while (ivPtr < activeIntervals.length && activeIntervals[ivPtr].end <= a) ivPtr++
    const iv = activeIntervals[ivPtr]
    const act = iv && iv.start <= a && iv.end >= b ? iv.index : null

    totalFrames += len
    recipientSumFrames += len * cur.size
    if (chars.length > 1 && cur.size >= chars.length) fullTeamFrames += len
    if (row.source != null && chars.length > 2 && cur.size === chars.length - 1 && !cur.has(row.source)) {
      teammatesFrames += len
    }
    if (act != null) {
      knownActiveFrames += len
      if (cur.size === 1 && cur.has(act)) onFieldOnlyFrames += len
      if (cur.has(act)) hasOnFieldFrames += len
      else offFieldOnlyFrames += len
    }
  }

  if (totalFrames <= 0) return ''
  const hasActiveInfo = knownActiveFrames > 0
  const onOnlyRatio = hasActiveInfo ? onFieldOnlyFrames / knownActiveFrames : 0
  const hasOnRatio = hasActiveInfo ? hasOnFieldFrames / knownActiveFrames : 0
  const offOnlyRatio = hasActiveInfo ? offFieldOnlyFrames / knownActiveFrames : 0
  const avgConcurrent = recipientSumFrames / totalFrames

  const locale = getLocale()
  if (fullTeamFrames / totalFrames >= 0.7) return translate(locale, 'timeline.scope.fullTeam')
  if (teammatesFrames / totalFrames >= 0.7) {
    return translate(
      locale,
      hasActiveInfo && offOnlyRatio >= 0.85 ? 'timeline.scope.offFieldTeammates' : 'timeline.scope.otherTeammates',
    )
  }

  const allRecipients = [...recipientSet].sort((a, b) => a - b)
  if (allRecipients.length >= 2) {
    if (hasActiveInfo && hasOnRatio >= 0.7 && (onOnlyRatio >= 0.45 || avgConcurrent <= 1.5)) {
      return translate(locale, 'timeline.scope.onFieldChar')
    }
    if (hasActiveInfo && offOnlyRatio >= 0.85) {
      return translate(locale, 'timeline.scope.offFieldChar')
    }
    const label = allRecipients
      .map((idx) => compactName(chars[idx]?.name ?? ''))
      .filter(Boolean)
      .join(translate(locale, 'timeline.scope.listSep'))
    if (!label) return ''
    if (hasActiveInfo && onOnlyRatio >= 0.99) return translate(locale, 'timeline.scope.onFieldLabel', { label })
    if (hasActiveInfo && offOnlyRatio >= 0.99) return translate(locale, 'timeline.scope.offFieldLabel', { label })
    return label
  }

  const only = allRecipients[0]
  if (only === row.source) {
    if (hasActiveInfo && onOnlyRatio >= 0.99) return translate(locale, 'timeline.scope.selfOnField')
    if (hasActiveInfo && offOnlyRatio >= 0.99) return translate(locale, 'timeline.scope.selfOffField')
    return translate(locale, 'timeline.scope.self')
  }
  const recName = compactName(chars[only]?.name ?? '')
  if (hasActiveInfo && onOnlyRatio >= 0.99)
    return recName
      ? translate(locale, 'timeline.scope.onFieldLabel', { label: recName })
      : translate(locale, 'timeline.scope.onFieldChar')
  if (hasActiveInfo && offOnlyRatio >= 0.99)
    return recName
      ? translate(locale, 'timeline.scope.offFieldLabel', { label: recName })
      : translate(locale, 'timeline.scope.offFieldChar')
  return recName
}

// Pick the most relevant span to jump to (preferring viewport/nearest span and cycling on repeats)
// instead of yanking the user back to the start of the fight.
export function pickSpanJumpFrame(
  spans: { start: number; end: number; instant: boolean }[],
  currentFrame: number,
  viewStart: number,
  viewEnd: number,
  cycleOffset = 0,
): { frame: number; index: number; total: number } | null {
  if (!spans.length) return null
  const inViewIndices: number[] = []
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i]
    if (s.end > viewStart && s.start < viewEnd) inViewIndices.push(i)
  }
  const pool = inViewIndices.length ? inViewIndices : spans.map((_, i) => i)
  let baseIdx = pool[0]
  let bestDist = Infinity
  for (const idx of pool) {
    const s = spans[idx]
    const dist =
      currentFrame >= s.start && currentFrame < s.end
        ? 0
        : Math.min(Math.abs(s.start - currentFrame), Math.abs(s.end - currentFrame))
    if (dist < bestDist) {
      bestDist = dist
      baseIdx = idx
    }
  }
  const chosenIdx = cycleOffset > 0 ? (baseIdx + cycleOffset) % spans.length : baseIdx
  return {
    frame: spans[chosenIdx].start,
    index: chosenIdx,
    total: spans.length,
  }
}

export function auraTracks(sample: any, chars: any[], total: number) {
  const tracks = []
  for (const [id, series] of Object.entries<any[]>(sample.trace.auras ?? {})) {
    const open = new Map()
    for (const { frame, data } of series) {
      const active = new Set((data ?? []).map((x) => x.split(':')[0]))
      for (const [key, span] of open) {
        if (!active.has(key)) {
          span.end = frame
          open.delete(key)
        }
      }
      for (const key of active) {
        if (!open.has(key)) {
          const name = auraText([key + ': 25']).split(' ')[0]
          const span = {
            kind: 'aura',
            key,
            source: null,
            target: +id,
            label: translate(getLocale(), 'timeline.aura.label', { id, name }),
            start: frame,
            end: total,
            detail: translate(getLocale(), 'timeline.aura.endOfFrame'),
          }
          open.set(key, span)
          tracks.push(span)
        }
      }
    }
  }
  for (const h of sample.hits) {
    for (const key of h.aura?.triggers ?? []) {
      const mult = h.calc?.react_mult && key === h.reaction ? ' ×' + h.calc.react_mult : ''
      tracks.push({
        kind: 'aura',
        key,
        source: h.index,
        target: h.target,
        label: `${chars[h.index].name} · ${reactions[key] ?? key}`,
        start: h.frame,
        end: h.frame + 1,
        detail: `${auraText(h.aura.before)} → ${auraText(h.aura.after)}${mult}`,
      })
    }
  }
  return tracks.sort((a, b) => a.start - b.start)
}

export function summarizeRowDetail(row: any, f: number, isLedger: boolean, energyEvents?: any[]): string {
  const items = Array.isArray(row.items) ? row.items : []
  if (isLedger) {
    const first = items.find((e: any) => e.detail)
    return first ? formatEffectDetail(first, energyEvents) : formatEffectDetail(row, energyEvents)
  }
  const active = items.filter((e: any) => e.detail && e.start <= f && f < e.end)
  const source = active.length > 0 ? active : items.filter((e: any) => e.detail)
  if (!source.length) return formatEffectDetail(row, energyEvents)
  const seenKeys = new Set<string>()
  const details: string[] = []
  for (const e of source) {
    const key = String(e.key ?? e.detail)
    if (seenKeys.has(key)) continue
    seenKeys.add(key)
    const text = formatEffectDetail(e, energyEvents)
    if (text && !details.includes(text)) details.push(text)
  }
  return details.join(' · ')
}

export function buildRowMeta(
  rowList: any[],
  chars: any[],
  f: number,
  start: number,
  end: number,
  total: number,
  isLedger: boolean,
  scopeByRowKey?: Map<string, string>,
  energyEvents?: any[],
) {
  const shortLabels = rowList.map((row) => {
    const ownerName = row.source != null ? (chars[row.source]?.name ?? '') : ''
    const baseLabel = row.label.replace(/ · ([24])件套/, ' $1件').replace(/(^| · )\d+阶突破天赋 · /, '$1')
    return ownerName && baseLabel.startsWith(ownerName + ' · ') ? baseLabel.slice(ownerName.length + 3) : baseLabel
  })
  const shortCounts = new Map<string, number>()
  for (const s of shortLabels) {
    shortCounts.set(s, (shortCounts.get(s) ?? 0) + 1)
  }

  return rowList.map((row, idx) => {
    const rowKey = rowKeyOf(row)
    const ownerName = row.source != null ? (chars[row.source]?.name ?? '') : ''
    const shortOwner = ownerName ? compactName(ownerName) : ''
    const owner = row.source == null || row.label.startsWith(ownerName + ' · ') ? '' : ownerName + ' · '
    const title = owner + row.label
    const shortLabel = shortLabels[idx]
    const repeated = (shortCounts.get(shortLabel) ?? 0) > 1
    const strippedLabel = repeated && shortOwner ? `${shortOwner} · ${shortLabel}` : shortLabel
    const tone =
      row.kind === 'aura' && elementSlot[row.key]
        ? row.key
        : row.source != null
          ? (chars[row.source]?.element ?? '')
          : ''
    const tintKey = tone && fxElementTint[tone] ? tone : 'team'
    const isLit = row.items.some((e: any) => e.start <= f && f < e.end)
    const fullCov = computeRowCoverage(row.spans, 0, total)
    const cov = computeRowCoverage(row.spans, start, end)
    const detail = summarizeRowDetail(row, f, isLedger, energyEvents)
    const scope = !isLedger ? (scopeByRowKey?.get(rowKey) ?? '') : ''
    const isAlwaysOn = !isLedger && fullCov.isAlwaysOn
    const inViewport = cov.ratio > 0 || cov.instantCount > 0
    return {
      row,
      rowKey,
      title,
      label: strippedLabel,
      scope,
      detail,
      kind: row.kind,
      kindBadge: translate(
        getLocale(),
        ['skill', 'set', 'weapon', 'team', 'energy', 'aura'].includes(row.kind)
          ? `timeline.badge.${row.kind}`
          : 'timeline.badge.effect',
      ),
      tone,
      tintKey,
      isLit,
      spans: row.spans,
      cov,
      isAlwaysOn,
      inViewport,
    }
  })
}

export type RowMeta = ReturnType<typeof buildRowMeta>[number]

/** Effects running at a frame, newest first. The same one on several recipients is one group. */
export function groupActiveEffects(tracks: any[], f: number, focusedRowKey: string | null): any[][] {
  const grouped = new Map<string, any[]>()
  const priority = (e: any) => (focusedRowKey && rowKeyOf(e) === focusedRowKey ? 1 : 0)
  const active = tracks.filter((e: any) => e.start <= f && f < e.end)
  for (const e of active.sort((a, b) => priority(b) - priority(a) || b.start - a.start)) {
    const key = [e.key, e.label, e.detail, e.source, e.start, e.end].join('/')
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key).push(e)
  }
  return [...grouped.values()]
}
