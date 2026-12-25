import React, { useState } from 'react'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { actionTitle, collapseActions } from '@shared/combat/timeline.ts'
import { clock } from './format'
import '@/lib/locales/analysis'

/** What each character did in the visible window. Repeated clicks step through a move. */
export function ActionList({
  turns,
  chars,
  start,
  end,
  onJump,
}: {
  turns: any[]
  chars: any[]
  start: number
  end: number
  onJump: (frame: number) => void
}) {
  const t = useT()
  const [moveNotice, setMoveNotice] = useState<Record<number, string>>({})
  const [moveCounters, setMoveCounters] = useState<Record<string, number>>({})
  const first = Math.max(0, Math.floor(start))
  const last = Math.ceil(end)
  return (
    <div className="space-y-2 pt-2">
      <h3 className="text-[0.9375rem] font-semibold">{t('timeline.actions.title')}</h3>
      <div className="divide-y divide-border/60">
        {turns.map((g, gi) => {
          const c = chars[g.index]
          const moves = collapseActions(g.actions.filter((x: any) => x.frame >= first && x.frame < last))
          return (
            <div
              key={gi}
              className={cn(
                c.element,
                'grid grid-cols-[3.5rem_4.5rem_1fr] items-center gap-y-1 py-2 text-[0.8125rem] sm:grid-cols-[4.875rem_6.25rem_1fr]',
              )}
            >
              <time className="text-muted-foreground">
                {g.start < start ? t('timeline.actions.cont') : clock(g.start)}
              </time>
              <strong className="text-[var(--tone)]">{c.name}</strong>
              <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                {moves.length
                  ? moves.map((a: any, mi: number) => {
                      const label = actionTitle(a, chars) + (a.frames.length > 1 ? ' ×' + a.frames.length : '')
                      return (
                        <React.Fragment key={mi}>
                          {mi > 0 && <span>›</span>}
                          <button
                            type="button"
                            title={a.frames.map(clock).join('、')}
                            onClick={() => {
                              const moveId = `${gi}-${mi}`
                              const idx = (moveCounters[moveId] ?? 0) % a.frames.length
                              setMoveCounters((m) => ({ ...m, [moveId]: idx + 1 }))
                              setMoveNotice((n) => ({
                                ...n,
                                [gi]: `${label}　${a.frames
                                  .map((v: number, k: number) => (k === idx ? '[' + clock(v) + ']' : clock(v)))
                                  .join('、')}`,
                              }))
                              onJump(a.frames[idx])
                            }}
                            className={cn(
                              'cursor-pointer rounded-md px-2 py-1 text-xs transition-all active:scale-95',
                              a.action === 'burst'
                                ? 'bg-[var(--tone)] font-semibold text-white hover:brightness-110 dark:text-slate-950'
                                : a.action === 'skill'
                                  ? 'bg-[var(--pastel)] text-[var(--tone)] hover:brightness-95'
                                  : 'bg-muted text-foreground/85 hover:bg-accent',
                            )}
                          >
                            {label}
                          </button>
                        </React.Fragment>
                      )
                    })
                  : t('timeline.actions.waiting')}
              </div>
              {moveNotice[gi] && <div className="col-start-3 text-xs text-muted-foreground">{moveNotice[gi]}</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
