import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { compactName } from '@/components/common/GenshinMedia'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { getLocale, translate, useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { clock } from './format'
import '@/lib/locales/analysis'

const decisionLabel = (kind: string) => translate(getLocale(), `timeline.decision.${kind}`)

/** First shields, seals and the like, the decisions of adaptive scripts, and links to the ledgers. */
export function MechanicsSummary({
  summary,
  recovery,
  chars,
  showLedgers,
  ledgersElsewhere,
  onSummary,
  onRecovery,
  onLedger,
}: {
  summary: any[]
  /** Adaptive decisions, in order. */
  recovery: any[]
  chars: any[]
  showLedgers: boolean
  /** The ledgers are on another tab instead of further down. */
  ledgersElsewhere: boolean
  onSummary: (frame: number) => void
  onRecovery: (frame: number) => void
  onLedger: (kind: 'energy' | 'aura') => void
}) {
  const t = useT()
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
        {summary.length > 0 && (
          <>
            <span>{t('timeline.summary.label')}</span>
            {summary.map((r, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onSummary(r.frame)}
                className="cursor-pointer rounded-md bg-accent px-2 py-1 text-xs font-medium text-accent-foreground transition-colors hover:brightness-95"
              >
                {r.label}
              </button>
            ))}
          </>
        )}
        {recovery.length > 0 && (
          <Collapsible open={recoveryOpen} onOpenChange={setRecoveryOpen}>
            <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs font-medium text-primary hover:bg-accent/50">
              <ChevronDown className={cn('size-3.5 transition-transform duration-150', recoveryOpen && 'rotate-180')} />
              {t('timeline.recovery.title', { count: recovery.length })}
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 w-full space-y-2">
              <div className="text-xs text-muted-foreground">
                {t('timeline.recovery.desc')}
                {recovery.some((r: any) => r.kind === 'favonius') && t('timeline.recovery.favoniusNote')}
              </div>
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-border bg-card p-1.5 thin-scrollbar">
                {recovery.map(({ frame, kind, index, energy, max, incoming }: any, idx: number) => {
                  const now = energy < max && Number(energy.toFixed(2)) >= max ? '<' + max : Number(energy.toFixed(2))
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onRecovery(frame)}
                      className="grid w-full cursor-pointer grid-cols-[5.625rem_1fr] items-center gap-x-3 gap-y-0.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors odd:bg-muted/65 hover:bg-accent sm:grid-cols-[7.6875rem_1.3fr_1fr]"
                    >
                      <span className="font-medium text-primary">
                        {clock(frame)}{' '}
                        <small className="font-normal text-muted-foreground">{t('analysis.frame', { frame })}</small>
                      </span>
                      <span className="flex flex-wrap gap-x-2">
                        <b className={cn(chars[index].element, 'min-w-[4.875rem] text-[var(--tone)]')}>
                          {compactName(chars[index].name)}
                        </b>
                        <span className="text-foreground">{decisionLabel(kind)}</span>
                      </span>
                      <span className="col-span-2 flex gap-3 text-muted-foreground sm:col-span-1">
                        {max > 0 ? (
                          <>
                            <span>{t('timeline.recovery.energy', { now, max })}</span>
                            <span>{t('timeline.recovery.incoming', { val: Number(incoming.toFixed(2)) })}</span>
                          </>
                        ) : (
                          t('timeline.recovery.noEnergy')
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>

      {showLedgers && (
        <div className="ml-auto flex shrink-0 flex-wrap gap-1.5">
          <Button variant="secondary" size="xs" onClick={() => onLedger('energy')}>
            {t('timeline.ledgerBtn.energy', { arrow: ledgersElsewhere ? '→' : '↓' })}
          </Button>
          <Button variant="secondary" size="xs" onClick={() => onLedger('aura')}>
            {t('timeline.ledgerBtn.aura', { arrow: ledgersElsewhere ? '→' : '↓' })}
          </Button>
        </div>
      )}
    </div>
  )
}
