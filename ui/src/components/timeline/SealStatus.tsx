import { ChevronRight, Snowflake } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { clock } from './format'
import '@/lib/locales/analysis'

/** Progress of the seal that ends next, above the timeline. */
export function SealStatus({
  seal,
  count,
  meter,
  total,
  onLocate,
  onRelease,
}: {
  seal: any
  /** How many members are sealed right now. */
  count: number
  meter: { progress: number; total: number } | null
  total: number
  onLocate: () => void
  onRelease: () => void
}) {
  const t = useT()
  return (
    <div className="timeline-seal-status absolute inset-0">
      <button type="button" title={t('timeline.seal.locateAria')} onClick={onLocate}>
        <Snowflake className="size-3.5" />
        {t('timeline.seal.sealedLabel')}{' '}
        {meter ? meter.progress + '/' + meter.total : t('timeline.seal.people', { count: count })}
      </button>
      {seal.end < total ? (
        <button type="button" title={t('timeline.seal.jumpReleaseTitle')} onClick={onRelease}>
          {t('timeline.seal.jumpRelease', { time: clock(seal.end) })} <ChevronRight className="size-3" />
        </button>
      ) : (
        <span>{t('timeline.seal.untilEnd')}</span>
      )}
    </div>
  )
}
