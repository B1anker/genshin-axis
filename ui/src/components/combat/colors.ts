import type { CombatHitStatus } from '@lib/recording/combat-report.ts'

export const ELEMENT_COLORS: Record<string, string> = {
  pyro: '#e06247',
  hydro: '#3d8ee6',
  cryo: '#56b9d8',
  electro: '#9e6be8',
  anemo: '#46b599',
  geo: '#d4a33b',
  dendro: '#6db542',
  physical: '#8c93a3',
  unknown: '#8c93a3',
}

export const STATUS_COLORS: Record<CombatHitStatus, string> = {
  matched: '#2d9378',
  damage: '#d48b28',
  unmatched: '#c45348',
}

export function elementColor(element?: string | null): string {
  return ELEMENT_COLORS[(element ?? '').toLowerCase()] ?? ELEMENT_COLORS.unknown
}

export function ratioTone(ratio: number | null): 'positive' | 'warning' | 'danger' | 'muted' {
  if (ratio === null || !Number.isFinite(ratio) || ratio <= 0) return 'muted'
  const gap = Math.abs(ratio - 1)
  if (gap <= 0.05) return 'positive'
  if (gap <= 0.15) return 'warning'
  return 'danger'
}

export function ratioTextClass(ratio: number | null): string {
  const tone = ratioTone(ratio)
  if (tone === 'positive') return 'text-[var(--positive)]'
  if (tone === 'warning') return 'text-[var(--warning)]'
  if (tone === 'danger') return 'text-[var(--danger)]'
  return 'text-muted-foreground'
}

export function formatInt(n: number): string {
  return Math.round(n).toLocaleString('en-US')
}

export function formatCompact(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M'
  if (n >= 10_000) return (n / 1_000).toFixed(1) + 'k'
  return Math.round(n).toLocaleString('en-US')
}

export function formatRatioPct(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio) || ratio <= 0) return '—'
  return (ratio * 100).toFixed(1) + '%'
}

export function formatDiffPct(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio) || ratio <= 0) return '—'
  const diff = (ratio - 1) * 100
  return (diff >= 0 ? '+' : '') + diff.toFixed(2) + '%'
}
