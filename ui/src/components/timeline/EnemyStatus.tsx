import { getLocale, localizeElement, useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { auraText } from '@shared/combat/aura.ts'
import { atFrame, resistanceNotes } from '@shared/combat/timeline.ts'
import { dec } from '@shared/format.ts'
import { pct } from './format'
import { fxElementTint } from './tones'
import '@/lib/locales/analysis'

const auraElementKey: Record<string, keyof typeof fxElementTint> = {
  pyro: 'pyro',
  burning: 'pyro',
  hydro: 'hydro',
  cryo: 'cryo',
  frozen: 'cryo',
  electro: 'electro',
  anemo: 'anemo',
  geo: 'geo',
  dendro: 'dendro',
  quicken: 'dendro',
  'dendro-fuel': 'dendro',
}

function parseAuraEntries(raw: unknown): { key: string; tint: keyof typeof fxElementTint; text: string }[] {
  if (!Array.isArray(raw) || raw.length === 0) return []
  return raw.map((entry) => {
    const str = String(entry)
    const m = /^([a-z-]+):\s*([0-9]+(?:\.[0-9]+)?)$/.exec(str)
    if (!m) return { key: str, tint: 'team', text: str }
    return { key: str, tint: auraElementKey[m[1]] ?? 'team', text: auraText([str]) }
  })
}

const resistanceKeys = ['def', 'pyro', 'hydro', 'dendro', 'electro', 'cryo', 'anemo', 'geo', 'physical']

/** Elements on each enemy and how their resistances changed. */
export function EnemyStatus({
  trace,
  f,
  hits,
}: {
  trace: any
  f: number
  /** The hits on this very frame. */
  hits: any[] | undefined
}) {
  const t = useT()
  const locale = getLocale()
  const notes = resistanceNotes(trace, f, hits)
  return (
    <div className="space-y-2 rounded-lg border border-border/70 bg-muted/45 px-3 py-2.5 text-muted-foreground">
      {Object.entries<any>(trace.enemies).map(([id, row]) => {
        const cur = atFrame(row, f)
        const base = row[0].data
        const changed = resistanceKeys.flatMap((e, i) => {
          const label =
            i === 0 ? t('timeline.live.defAdj') : t('timeline.live.resLabel', { elem: localizeElement(e, locale) })
          if (Math.abs(cur[i] - base[i]) < 1e-7) return []
          return [
            {
              label,
              value: `${dec(cur[i] * 100)}%`,
              tip: `${label} ${dec(base[i] * 100)}% → ${dec(cur[i] * 100)}%`,
            },
          ]
        })
        const full = resistanceKeys
          .map(
            (e, i) =>
              (i === 0
                ? t('timeline.live.defAdj')
                : t('timeline.live.resLabel', { elem: localizeElement(e, locale) })) +
              ' ' +
              pct(cur[i]),
          )
          .join('　')
        const rawAura = trace.auras?.[id] ? atFrame(trace.auras[id], f) : undefined
        const auraPills = parseAuraEntries(rawAura)
        const bottom = rawAura !== undefined ? auraText(rawAura) : t('timeline.live.unrecorded')
        return (
          <div key={id} title={full} className="space-y-1.5 text-[0.71875rem]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="shrink-0 font-semibold text-foreground">{t('analysis.target', { id })}</span>
              {auraPills.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1">
                  {auraPills.map((pill) => (
                    <span
                      key={pill.key}
                      className={cn(
                        'inline-flex items-center rounded-md px-1.5 py-0.5 font-semibold tabular-nums',
                        fxElementTint[pill.tint],
                      )}
                    >
                      {pill.text}
                    </span>
                  ))}
                </div>
              ) : (
                <span
                  title={t('timeline.collapsed.aura', { aura: bottom })}
                  className="rounded-md bg-secondary px-1.5 py-0.5 font-medium tabular-nums text-secondary-foreground"
                >
                  {t('timeline.collapsed.aura', { aura: bottom })}
                </span>
              )}
              <span className="ml-auto flex flex-wrap items-center gap-1">
                {changed.length ? (
                  changed.map((ch) => (
                    <span
                      key={ch.label}
                      title={ch.tip}
                      className="shrink-0 whitespace-nowrap rounded-md border border-[var(--info-border)] bg-[var(--info-soft)] px-1.5 py-0.5 font-semibold tabular-nums text-primary"
                    >
                      {ch.label} {ch.value}
                    </span>
                  ))
                ) : (
                  <span className="shrink-0 text-[0.6875rem] text-muted-foreground">
                    {t('timeline.live.resUnchanged')}
                  </span>
                )}
              </span>
            </div>
          </div>
        )
      })}
      {notes && <div className="text-[0.6875rem] text-[var(--warning)]">{notes}</div>}
    </div>
  )
}
