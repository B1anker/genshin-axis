import type React from 'react'
import { ElementIcon } from '@/components/calculator/PartyArt'
import { Avatar, compactName } from '@/components/common/GenshinMedia'
import { gameText, useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { auraText } from '@shared/combat/aura.ts'
import { fmt } from '@shared/format.ts'
import { nth } from './Motion'
import '@/lib/locales/analysis'

/** The party as a row of portraits. Clicking one shows only that character, clicking it again shows everyone. */
export function PartyFilter({
  chars,
  value,
  onChange,
  label,
}: {
  chars: any[]
  /** Index of the character as text, or '' for everyone. */
  value: string
  onChange: (value: string) => void
  label: string
}) {
  const t = useT()
  return (
    <div role="group" aria-label={label} className="hud-party">
      <button type="button" aria-pressed={value === ''} onClick={() => onChange('')} className="hud-party-all">
        {t('timeline.type.all')}
      </button>
      {chars.map((char, i) => {
        const pressed = value === String(i)
        return (
          <button
            key={char.id}
            type="button"
            aria-label={char.name}
            aria-pressed={pressed}
            title={char.name}
            onClick={() => onChange(pressed ? '' : String(i))}
            className={char.element}
          >
            <Avatar char={char} />
            <span>{compactName(char.name)}</span>
          </button>
        )
      })}
    </div>
  )
}

/** A damage number as it pops up in a fight: in its element's colour, larger with a burst behind it when it crits. */
export function DamageNumber({ hit, className }: { hit: any; className?: string }) {
  const t = useT()
  return (
    <span className={cn(hit.element, 'hud-damage', hit.crit && 'is-crit', className)}>
      {hit.crit && <small>{t('analysis.crit')}</small>}
      <b>{fmt(hit.damage)}</b>
    </span>
  )
}

/** A reaction's name on a slanted plate in the colour of the hit that caused it. */
export function ReactionTag({ element, children }: { element?: string; children: React.ReactNode }) {
  return (
    <span className={cn(element, 'hud-reaction')}>
      <span>{children}</span>
    </span>
  )
}

const auraElement: Record<string, string> = {
  burning: 'pyro',
  frozen: 'cryo',
  quicken: 'dendro',
  'dendro-fuel': 'dendro',
}
/** 2U, the strongest common application, fills the ring. */
const FULL_AURA = 50

/** The elements on a target, each an orb whose ring shows how much of it is left. */
export function AuraOrbs({ entries }: { entries: string[] | null | undefined }) {
  if (!entries?.length) return <span className="hud-orbs is-empty">{gameText(auraText(entries))}</span>
  return (
    <span className="hud-orbs">
      {entries.map((entry) => {
        const [key, amount] = entry.split(':')
        const element = auraElement[key] ?? key
        const fill = Math.min(1, Number(amount) / FULL_AURA)
        return (
          <span key={entry} className={cn(element, 'hud-orb')}>
            <i style={{ '--fill': fill } as React.CSSProperties}>
              <ElementIcon element={element} />
            </i>
            {gameText(auraText([entry]))}
          </span>
        )
      })}
    </span>
  )
}

/** A burst button as in the game's corner of the screen: its element fills it like a liquid. */
export function BurstOrb({ element, fill, index = 0 }: { element: string; fill: number; index?: number }) {
  const full = fill >= 1
  return (
    <span aria-hidden="true" className={cn(element, 'hud-burst', full && 'is-full')} style={nth(index)}>
      <i style={{ '--fill': Math.max(0, Math.min(1, fill)) } as React.CSSProperties} />
      <ElementIcon element={element} />
    </span>
  )
}

const second = (frame: number) => `${(frame / 60).toFixed(2)}s`

/**
 * When everyone's burst was used. Each cast is an emblem with its cooldown trailing behind it, each skipped
 * one a hollow mark.
 */
/** What the marks on the burst lanes stand for. */
export function BurstLegend({ element }: { element: string }) {
  const t = useT()
  return (
    <ul className={cn(element, 'hud-lanes-legend')}>
      <li>
        <i className="hud-lane-mark">
          <ElementIcon element={element} />
        </i>
        {t('energy.lanes.cast')}
      </li>
      <li>
        <i className="hud-lane-cd" />
        {t('energy.lanes.cooldown')}
      </li>
      <li>
        <i className="hud-lane-mark is-skip">!</i>
        {t('energy.lanes.skipped')}
      </li>
    </ul>
  )
}

export function BurstLanes({
  players,
  chars,
  frames,
  labelOf,
  onJump,
}: {
  players: any[]
  chars: any[]
  frames: number
  /** Describes a decision for its tooltip. */
  labelOf: (decision: any) => string
  onJump: (frame: number) => void
}) {
  const at = (frame: number) => `${(100 * Math.max(0, Math.min(frame, frames))) / frames}%`
  const step = frames > 5400 ? 1200 : frames > 1800 ? 600 : 300
  const ticks = Array.from({ length: Math.floor(frames / step) + 1 }, (_, i) => i * step)
  return (
    <div className="hud-lanes">
      <div className="hud-lanes-scale" aria-hidden="true">
        <span>
          {ticks.map((frame) => (
            <i key={frame} style={{ left: at(frame) }}>
              {frame / 60}s
            </i>
          ))}
        </span>
      </div>
      {players.map((player, i) => (
        <div key={chars[i].id} className={cn(chars[i].element, 'hud-lane')}>
          <span className="hud-lane-who">
            <Avatar char={chars[i]} />
            <b>{compactName(chars[i].name)}</b>
          </span>
          <span className="hud-lane-track">
            {ticks.map((frame) => (
              <i key={frame} aria-hidden="true" className="hud-lane-tick" style={{ left: at(frame) }} />
            ))}
            {player.casts.map(
              (q: any, n: number) =>
                // Without a start there is no cooldown to draw; without an end it outlasts the fight.
                q.cdStart != null && (
                  <i
                    key={n}
                    aria-hidden="true"
                    className={cn('hud-lane-cd', q.cdEnd == null && 'is-open')}
                    style={{
                      ...nth(n),
                      left: at(q.frame),
                      width: `${(100 * Math.max(0, (q.cdEnd ?? frames) - q.frame)) / frames}%`,
                    }}
                  />
                ),
            )}
            {[...player.skips, ...player.casts].map((q: any, n: number) => {
              const label = `${chars[i].name} · ${second(q.frame)} · ${labelOf(q)}`
              return (
                <button
                  key={n}
                  type="button"
                  title={label}
                  aria-label={label}
                  onClick={() => onJump(q.frame)}
                  className={cn('hud-lane-mark', !q.cast && 'is-skip')}
                  style={{ ...nth(n), left: at(q.frame) }}
                >
                  {q.cast ? <ElementIcon element={chars[i].element} /> : '!'}
                </button>
              )
            })}
          </span>
        </div>
      ))}
    </div>
  )
}
