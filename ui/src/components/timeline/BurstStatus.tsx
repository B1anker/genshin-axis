import { getLocale, translate, useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { atFrame } from '@shared/combat/timeline.ts'
import { dec } from '@shared/format.ts'
import { clock } from './format'
import '@/lib/locales/analysis'

const qLabel = (mode: string) => translate(getLocale(), `timeline.q.${mode}`)

const qIndependent = (mode: string) => mode === 'symphony' || mode === 'apex'

const qResource = (id: string) => {
  const locale = getLocale()
  if (id === 'mavuika') return translate(locale, 'timeline.q.resource.mavuika')
  if (id === 'skirk') return translate(locale, 'timeline.q.resource.skirk')
  return translate(locale, 'timeline.q.resource.default')
}

const qShortfall = (q: any) =>
  q.value < q.need
    ? translate(getLocale(), 'timeline.q.shortfall', { amount: Math.ceil((q.need - q.value) * 100) / 100 })
    : ''

function qCurrent(v: any) {
  const rounded = dec(v.value)
  return v.value < v.need && rounded >= v.need ? '<' + v.need : rounded
}

/** Energy, cooldown and readiness of every burst at one frame. */
export function BurstStatus({
  trace,
  energy,
  chars,
  seals,
  f,
  activeIndex,
  focusedChar,
}: {
  trace: any
  energy: any
  chars: any[]
  seals: any[]
  f: number
  activeIndex: number
  focusedChar: number | null
}) {
  const t = useT()
  return (
    <div className="mt-1 border-t border-border/80 pt-1">
      {[t('timeline.q.labelResource'), t('timeline.q.labelCd'), t('timeline.q.labelStatus')].map(
        (rowLabel, rowKind) => (
          <div
            key={rowLabel}
            className="grid min-h-7 grid-cols-[7.2em_repeat(4,minmax(0,1fr))] items-center gap-1 border-b border-border/45 px-2 text-right transition-colors hover:bg-muted/45"
          >
            <span className="text-left text-muted-foreground">{rowLabel}</span>
            {chars.map((c, i) => {
              const q = atFrame(trace.bursts[i], f)
              const inCast = energy.players[i].pending.some(([a, b]: [number, number]) => f >= a && f < b)
              const small = qIndependent(q.mode)
              const seal = seals.find((e: any) => e.recipient === i && e.start <= f && f < e.end)
              const colTint =
                focusedChar === i
                  ? 'bg-[var(--info-soft)]/55'
                  : i === activeIndex
                    ? `${c.element} bg-[var(--pastel)]/25`
                    : ''
              if (rowKind === 0) {
                return (
                  <span
                    key={c.id}
                    title={t('timeline.q.resourceTitle', {
                      resource: qResource(c.id),
                      value: Number(q.value.toFixed(2)),
                      max: q.max,
                      mode: qLabel(q.mode),
                      need: q.need,
                    })}
                    className={cn(
                      'flex flex-col justify-center rounded-sm px-1.5 py-1 whitespace-nowrap font-medium',
                      colTint,
                    )}
                  >
                    <span className="tabular-nums">
                      {qCurrent(q)}/{q.max}
                    </span>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          'h-full rounded-full transition-[width]',
                          q.value >= q.need ? 'bg-[var(--positive)]' : 'bg-primary/45',
                        )}
                        style={{
                          width: `${Math.min(100, Math.max(0, (q.value / (q.max || 1)) * 100))}%`,
                        }}
                      />
                    </div>
                  </span>
                )
              }
              if (rowKind === 1) {
                return (
                  <span
                    key={c.id}
                    title={t('timeline.q.cdTitle', {
                      independent: small ? t('timeline.q.cdIndependent') : '',
                      endsAt: q.until > f ? t('timeline.q.cdEndsAt', { time: clock(q.until) }) : '',
                    })}
                    className={cn('rounded-sm px-1.5 py-0.5 whitespace-nowrap font-medium tabular-nums', colTint)}
                  >
                    {inCast ? t('timeline.q.pendingCd') : q.until > f ? clock(q.until - f) : '0s'}
                  </span>
                )
              }
              let statusText = inCast
                ? t('timeline.q.casting')
                : q.ready
                  ? q.mode === 'flash'
                    ? t('timeline.q.flashReady')
                    : small
                      ? t('timeline.q.smallReady')
                      : t('timeline.q.ready')
                  : q.charges < 1 && !small
                    ? t('timeline.q.cooling')
                    : qShortfall(q) || t('timeline.q.notReady')
              let statusPill =
                !inCast && q.ready
                  ? 'bg-[var(--positive-soft)] text-[var(--positive)]'
                  : !inCast && (q.value < q.need || q.charges < 1)
                    ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                    : 'text-muted-foreground'
              if (seal) {
                const meter = atFrame(trace.seal ?? [], f)
                statusText = meter
                  ? t('timeline.q.sealedProgress', { progress: meter.progress, total: meter.total })
                  : t('timeline.q.sealed')
                statusPill = 'bg-[var(--warning-soft)] text-[var(--warning)]'
              }
              return (
                <span key={c.id} className={cn('rounded-sm px-1 py-0.5', colTint)}>
                  <span
                    className={cn(
                      'inline-block rounded px-1.5 py-0.5 text-[0.6875rem] font-semibold whitespace-nowrap',
                      statusPill,
                    )}
                  >
                    {statusText}
                  </span>
                </span>
              )
            })}
          </div>
        ),
      )}
    </div>
  )
}
