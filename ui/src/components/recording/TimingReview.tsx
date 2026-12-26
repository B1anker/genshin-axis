import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { timingCsv, timingHitCsv } from '@shared/validation/recording.ts'
import { CollapsibleBlock } from './CollapsibleBlock'
import { downloadCsv, number, percent, relative, seconds, signed } from './format'
import '@/lib/locales/audit'

export function TimingReview({ base, data }) {
  const t = useT()
  const [withCancel, setWithCancel] = useState(true)
  const { controls, timing, fixed, motion, early } = data
  const trial = withCancel ? motion : fixed
  const original = controls.original
  const blocked = trial.blocked[0]
  const attempt = blocked?.attempts[0]
  const evidenceImages = [
    ['pulse', t('audit.rec.ev.pulse')],
    ['unseal-comparison', t('audit.rec.ev.unsealComp')],
    ['unseal-tail', t('audit.rec.ev.unsealTail')],
  ]
  useEffect(() => {
    if (location.hash === '#timing') document.getElementById('timing')?.scrollIntoView()
  }, [])

  return (
    <Card id="timing" aria-label={t('audit.rec.timingAria')} className="scroll-mt-3">
      <CardHeader className="flex-wrap">
        <CardTitle>{t('audit.rec.timingTitle')}</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadCsv(timingCsv(base, data), t('audit.rec.timingCsv160'))}
          >
            <Download /> {t('audit.rec.timingCsv160Btn')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadCsv(timingHitCsv(data), t('audit.rec.timingCsvKey'))}
          >
            <Download /> {t('audit.rec.timingCsvKeyBtn')}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-[13px] leading-relaxed tabular-nums">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-xl bg-muted p-3">
            <h3 className="mb-1 font-semibold text-primary">{t('audit.rec.timingCard1Title')}</h3>
            {t('audit.rec.timingCard1Body', {
              origHit: original.read[0].frame,
              origPulse: original.pulses[2][0],
              period: timing.period / 1000,
              trialPulse: trial.pulses[2][0],
            })}
          </div>
          <div className="rounded-xl bg-muted p-3">
            <h3 className="mb-1 font-semibold text-primary">{t('audit.rec.timingCard2Title')}</h3>
            {t('audit.rec.timingCard2Body', {
              origUnseal: original.unseal[0],
              motionUnseal: motion.unseal[0],
              origEnd: seconds(original.tailEnd / 60, t),
              motionEnd: seconds(motion.tailEnd / 60, t),
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('audit.rec.timingGroupAria')}>
          {[false, true].map((add) => (
            <Button
              key={String(add)}
              size="sm"
              aria-pressed={add === withCancel}
              variant={add === withCancel ? 'default' : 'outline'}
              onClick={() => setWithCancel(add)}
            >
              {t(add ? 'audit.rec.timingBtnCancel' : 'audit.rec.timingBtnOrig')}
            </Button>
          ))}
          <span className="text-muted-foreground">{t('audit.rec.timingSwitchNote')}</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-live="polite">
          {[
            [t('audit.rec.kpiLiveDps'), number(base.reported)],
            [t('audit.rec.kpiOrigMean'), number(base.mean)],
            [t('audit.rec.kpiTrialMean'), number(trial.mean)],
            [t('audit.rec.kpiTrialGap'), percent(relative(trial.mean, base.reported))],
          ].map(([label, value]) => (
            <div key={label}>
              <div className="text-xs text-muted-foreground">{label}</div>
              <strong className="text-lg">{value}</strong>
            </div>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-right">
            <caption className="pb-2 text-left text-xs text-muted-foreground">{t('audit.rec.timingCaption')}</caption>
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                {[
                  t('audit.rec.colReportTime'),
                  t('audit.rec.colVideoFrame'),
                  t('audit.common.live'),
                  t('audit.rec.colOrigCritTier'),
                  t('audit.rec.colTrialCritTier'),
                  t('audit.rec.colDelta'),
                  t('audit.rec.colTrialLayers'),
                ].map((label) => (
                  <th className="px-2 py-2" key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trial.read
                .filter((h) => h.t === 10.68 || (h.t >= 49.92 && h.t <= 51.51))
                .map((h) => {
                  const initial = original.read.find((hit) => hit.ordinal === h.ordinal)
                  const delta = Math.round(h.critical) - h.observed
                  return (
                    <tr key={h.ordinal} className="border-b border-border">
                      <th className="px-2 py-1.5 font-medium" scope="row">
                        {seconds(h.t, t)}
                      </th>
                      <td className="px-2">{h.videoFrame}</td>
                      <td className="px-2">{number(h.observed)}</td>
                      <td className="px-2 text-muted-foreground">{number(initial.critical)}</td>
                      <td className="px-2 font-semibold">{number(h.critical)}</td>
                      <td
                        className={cn(
                          'px-2',
                          Math.abs(delta) > h.observed * 0.01 ? 'font-semibold text-[var(--warning)]' : 'text-primary',
                        )}
                      >
                        {signed(delta)}
                      </td>
                      <td className="px-2">{h.layers ?? t('audit.rec.normalCryoDmg')}</td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>
        <p>
          <b className="text-[var(--warning)]">{t('audit.rec.timing4992Lead')}</b>
          {t('audit.rec.timing4992Body', { val: number(early.read.find((h) => h.t === 49.92).critical) })}
        </p>
        <p className="text-muted-foreground">
          {t('audit.rec.timingSummaryNote', {
            expected: number(trial.expectedMean),
            c6Count: trial.critical.count,
            c6Mean: number(trial.critical.mean),
            hitCount: trial.count,
            wape: trial.wape.toFixed(2),
            complete: trial.completeCount,
            total: trial.samples.length,
          })}
          {attempt &&
            t('audit.rec.timingBlockedNote', {
              seed: blocked.seed,
              frame: attempt.frame,
              val: attempt.value.toFixed(2),
              need: attempt.need,
            })}
        </p>
        <CollapsibleBlock title={t('audit.rec.timingEvidenceToggle')}>
          <p>{t('audit.rec.timingEvidenceBody')}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {evidenceImages.map(([name, label]) => (
              <a
                key={name}
                href={`/recording-${name}.jpg`}
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline"
              >
                <img
                  className="mb-1 w-full rounded-lg border"
                  src={`/recording-${name}.jpg`}
                  alt={label}
                  loading="lazy"
                />
                {label} ↗
              </a>
            ))}
          </div>
        </CollapsibleBlock>
      </CardContent>
    </Card>
  )
}
