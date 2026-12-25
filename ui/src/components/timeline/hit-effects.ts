import { abilityName } from '@shared/combat/ability-names.ts'
import { hitKind, hitLabel } from '@shared/combat/hit-labels.ts'
import { reactions } from '@shared/labels.ts'
import { getLocale, translate } from '@/lib/i18n'
import '@/lib/locales/analysis'

type Character = { id?: string; name?: string }
type Applied = {
  source?: number | null
  key?: string
  kind?: string
  label: string
  detail?: string
}
type EffectRow = {
  rowKey: string
  kind: string
  row: {
    source?: number | null
    label: string
    items?: { key?: string; start: number; end: number }[]
  }
}

export interface HitEffectMatch {
  detail: string
  details: string[]
  isSnapshot: boolean
}

// The reaction suffix alone cannot distinguish e.g. a burst and a normal
// attack that both caused Stellar-Conduct on the same frame.
export function hitActionLabel(hit: any, char?: Character) {
  if (hit.shared || hitKind(hit) === 'transform') return hitLabel(hit)
  const reaction = reactions[hit.reaction]
  const name = abilityName(char?.id ?? hit.id, hit.ability, hit.tag)
  const suffix = ' · ' + reaction
  const action = reaction && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name
  const segment = /^第 (\d+) 段$/.exec(action)
  if (segment) {
    const locale = getLocale()
    const num = Number(segment[1])
    const seg = locale === 'zh-CN' ? ('〇一二三四五六七八九十'[num] ?? segment[1]) : segment[1]
    return translate(locale, 'timeline.hit.normalSeg', { seg })
  }
  return action === '未分类伤害' && reaction ? reaction : action
}

function appliedForHit(hit: any): Applied[] {
  const mods = Array.isArray(hit?.applied) ? hit.applied : []
  if (!hit?.shared || !Array.isArray(hit.contributors)) return mods
  return mods.concat(hit.contributors.flatMap((c) => (Array.isArray(c?.applied) ? c.applied : [])))
}

// Index once per lookup, including the inverse lookup across a whole viewport.
// Some recordings use different keys for an interval and its per-hit modifier.
function effectLookup(rows: EffectRow[], chars: Character[]) {
  const keys = new Map<string, EffectRow[]>()
  const names = new Map<string, EffectRow[]>()
  function signature(kind: string, { source, label }: Pick<Applied, 'source' | 'label'>) {
    const owner = source != null ? chars[source]?.name : ''
    let name = (label ?? '').replace(/ · ([24])件套/, ' $1件').trim()
    if (owner && name.startsWith(owner + ' · ')) name = name.slice(owner.length + 3)
    return name && kind ? kind + '/' + name : ''
  }
  function add(index: Map<string, EffectRow[]>, key: string, meta: EffectRow) {
    if (!key) return
    const list = index.get(key)
    if (!list) index.set(key, [meta])
    else if (list.at(-1) !== meta) list.push(meta)
  }
  for (const meta of rows) {
    if (meta.kind === 'energy' || meta.kind === 'aura') continue
    add(names, signature(meta.kind, meta.row), meta)
    for (const item of meta.row.items ?? []) add(keys, item.key, meta)
  }

  // Unknown owners are a fallback only. When multiple holders are possible,
  // leave the modifier unassigned rather than crediting every holder.
  function sameOwner(meta: EffectRow, mod: Applied) {
    return (meta.row.source ?? null) === (mod.source ?? null)
  }
  function choose(candidates: EffectRow[] | undefined, mod: Applied) {
    if (!candidates) return
    let fallback: EffectRow | undefined
    let ambiguous = false
    for (const meta of candidates) {
      if (mod.kind && meta.kind !== mod.kind) continue
      if (sameOwner(meta, mod)) return meta
      if (meta.row.source != null && mod.source != null) continue
      if (fallback) ambiguous = true
      fallback = meta
    }
    return ambiguous ? undefined : fallback
  }
  return (mod: Applied) => {
    const byKey = choose(keys.get(mod.key), mod)
    if (byKey && sameOwner(byKey, mod)) return byKey
    const byLabel = choose(names.get(signature(mod.kind, mod)), mod)
    if (byLabel && sameOwner(byLabel, mod)) return byLabel
    return byKey ?? byLabel
  }
}

// Always use the hit's recorded values, not the row's first interval detail.
// Count a track once even when it contributed multiple stats or recipients.
export function resolveHitEffects(hit: any, rows: EffectRow[], chars: Character[]) {
  const matched = new Map<string, HitEffectMatch>()
  const unmatched: Applied[] = []
  const mods = appliedForHit(hit)
  if (!mods.length) return { matched, unmatched }
  const lookup = effectLookup(rows, chars)
  const seen = new Set<string>()
  for (const mod of mods) {
    if (!mod) continue
    const meta = lookup(mod)
    if (!meta) {
      const id = JSON.stringify([mod.source, mod.kind, mod.key, mod.label, mod.detail])
      if (!seen.has(id)) unmatched.push(mod)
      seen.add(id)
      continue
    }
    let match = matched.get(meta.rowKey)
    if (!match) {
      const active = meta.row.items?.some((item) => item.start <= hit.frame && hit.frame < item.end)
      match = { detail: '', details: [], isSnapshot: !active }
      matched.set(meta.rowKey, match)
    }
    if (mod.detail && !match.details.includes(mod.detail)) {
      match.details.push(mod.detail)
      match.detail = match.details.join(' · ')
    }
  }
  return { matched, unmatched }
}

export function matchHitEffects(hit: any, rows: EffectRow[], chars: Character[]) {
  return resolveHitEffects(hit, rows, chars).matched
}

export function hitsMatchingEffect(
  hitFrames: { frame: number; data: any[] }[],
  start: number,
  end: number,
  rowMeta: EffectRow | null,
  chars: Character[],
  rows?: EffectRow[],
): Set<any> | null {
  if (!rowMeta || rowMeta.kind === 'energy' || rowMeta.kind === 'aura') return null
  const lookup = effectLookup(rows ?? [rowMeta], chars)
  const matched = new Set<any>()
  for (const entry of hitFrames) {
    if (entry.frame < start || entry.frame >= end) continue
    for (const hit of entry.data) {
      if (appliedForHit(hit).some((mod) => mod && lookup(mod)?.rowKey === rowMeta.rowKey)) {
        matched.add(hit)
      }
    }
  }
  return matched.size ? matched : null
}
