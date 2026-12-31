import { ChevronRight } from 'lucide-react'
import { Avatar } from '@/components/common/GenshinMedia'
import { clock } from '@/components/timeline/format'
import { Card } from '@/components/ui/card'
import { gameText, useT } from '@/lib/i18n'
import { turnLabel, turns } from '@shared/combat/timeline.ts'
import '@/styles/opening.css'

type SampleAction = { frame: number; index: number; action: string; variant?: string }

export function openingSteps(actions: SampleAction[], totalFrames: number) {
  return turns(actions, totalFrames)
    .slice(0, 5)
    .map((turn) => ({ index: turn.index, frame: turn.start, moves: turnLabel(turn) }))
}

export function OpeningRotation({
  chars,
  actions,
  totalFrames,
  onJump,
}: {
  chars: { name: string; element: string; icon?: string }[]
  actions: SampleAction[]
  totalFrames: number
  onJump: (frame: number) => void
}) {
  const t = useT()
  const steps = openingSteps(actions, totalFrames)
  if (!steps.length) return null
  return (
    <Card className="lab-opening px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <h2 className="lab-title text-foreground">
          {t('report.opening')}
          <small>{t('report.openingSample')}</small>
        </h2>
        <span>{t('report.openingKeys')}</span>
        <span className="md:ml-auto">{t('report.openingHint')}</span>
      </div>
      <ol className="mt-2">
        {steps.map(({ index, frame, moves }, i) => {
          const char = chars[index]
          const time = clock(frame)
          const label = moves
            .split(' ')
            .map((move) => gameText(move))
            .join(' ')
          const title = t('report.openingJump', { time, name: char.name, moves: label })
          return (
            <li key={i} className={char.element}>
              <button type="button" title={title} aria-label={title} onClick={() => onJump(frame)}>
                <Avatar char={char} />
                <strong className="truncate text-sm font-semibold">{gameText(char.name)}</strong>
                <span className="text-xs tabular-nums text-muted-foreground">{time}</span>
                <span className="lab-opening-moves line-clamp-2 text-[0.8125rem] font-semibold">{label}</span>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ol>
    </Card>
  )
}
