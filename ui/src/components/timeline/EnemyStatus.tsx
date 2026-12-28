import { ElementIcon } from '@/components/calculator/PartyArt'
import { AuraOrbs } from '@/components/common/Hud'
import { getLocale, localizeElement, useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { atFrame, resistanceNotes } from '@shared/combat/timeline.ts'
import { dec } from '@shared/format.ts'
import { pct } from './format'
import '@/lib/locales/analysis'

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
    <div className="hud-enemy">
      {Object.entries<any>(trace.enemies).map(([id, row]) => {
        const cur = atFrame(row, f)
        const base = row[0].data
        const changed = resistanceKeys.flatMap((e, i) => {
          const label =
            i === 0 ? t('timeline.live.defAdj') : t('timeline.live.resLabel', { elem: localizeElement(e, locale) })
          if (Math.abs(cur[i] - base[i]) < 1e-7) return []
          return [
            {
              element: i === 0 ? '' : e,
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
        return (
          <div key={id} title={full}>
            <strong>{t('analysis.target', { id })}</strong>
            {rawAura === undefined ? <span>{t('timeline.live.unrecorded')}</span> : <AuraOrbs entries={rawAura} />}
            <span className="hud-enemy-res">
              {changed.length
                ? changed.map(({ element, label, value, tip }) => (
                    <span key={label} title={tip} className={cn(element, 'hud-res')}>
                      <ElementIcon element={element} />
                      {label} <b>{value}</b>
                    </span>
                  ))
                : t('timeline.live.resUnchanged')}
            </span>
          </div>
        )
      })}
      {notes && <p>{notes}</p>}
    </div>
  )
}
