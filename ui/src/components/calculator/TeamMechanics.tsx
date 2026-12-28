import { useMemo } from 'react'
import { Alert } from '@/components/ui/alert'
import { localizeReaction, useLocale, useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { dec } from '@shared/format.ts'
import { coverage } from '@shared/team/mechanics.ts'

/** Resonances and reactions the team can trigger, with measured averages once there is a result. */
export function TeamMechanics({
  team: builds,
  expanded,
  members,
  enemyCount,
  best,
}: {
  team: any[]
  expanded: boolean
  members: any[]
  enemyCount: number
  best: any
}) {
  const [locale] = useLocale()
  const t = useT()
  const { labels, reactions, warnings } = useMemo(() => {
    const team = members.map((c, i) => ({ ...c, unlocks: builds[i].unlocks, cons: builds[i].cons }))
    const info = coverage(team, best)
    if (enemyCount > 1 && info.reactions.some((r) => r.key === 'stellar-swirl')) {
      info.warnings.push(t('app.limit.swirl') + (locale === 'en' ? '.' : '。'))
    }
    return info
  }, [builds, members, enemyCount, best, locale, t])
  if (!expanded && !warnings.length) return null
  return (
    <section aria-label={t('party.mechanicsAria')} className="lab-mechanics mt-3 space-y-2">
      {expanded && (labels.length > 0 || reactions.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs">
          <b className="font-semibold text-foreground">{t('party.mechanics')}</b>
          {labels.map((label, idx) => {
            const inactive = label.includes('未') || label.includes('缺少')
            return (
              <span key={idx} className={cn('hud-trait', inactive && 'is-off')}>
                {label}
              </span>
            )
          })}
          {reactions.map(({ key, mean }) => {
            const countText = !best
              ? t('party.reactionCanTrigger')
              : mean > 0
                ? t('party.reactionAvg', { val: mean < 0.05 ? t('party.reactionLt01') : dec(mean) })
                : t('party.reactionNone')
            return (
              <span key={key} className={cn('hud-trait', mean === 0 && 'is-off')}>
                {localizeReaction(key, locale)} · {countText}
              </span>
            )
          })}
        </div>
      )}
      {warnings.map((w, i) => (
        <Alert key={i} variant="warning" className="py-2 text-xs">
          {w}
        </Alert>
      ))}
    </section>
  )
}
