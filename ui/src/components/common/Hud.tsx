import React, { useState } from 'react'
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

/** The character's own burst icon, or their element where the picture is missing. */
function BurstIcon({ char }: { char: any }) {
  const [failed, setFailed] = useState(false)
  const src = char.skills?.find((skill: any) => skill.kind === 'burst')?.image
  if (!src || failed) return <ElementIcon element={char.element} />
  return <img alt="" decoding="async" src={src} onError={() => setFailed(true)} />
}

/** A burst button as in the game's corner of the screen: its element fills it like a liquid. */
export function BurstOrb({ char, fill, index = 0 }: { char: any; fill: number; index?: number }) {
  const full = fill >= 1
  return (
    <span aria-hidden="true" className={cn(char.element, 'hud-burst', full && 'is-full')} style={nth(index)}>
      <i style={{ '--fill': Math.max(0, Math.min(1, fill)) } as React.CSSProperties} />
      <BurstIcon char={char} />
    </span>
  )
}

/** The game's burst button in small: lit when used, otherwise dim, as full as it was, with the cooldown left on it. */
function BurstButton({ char, used, fill = 1, wait }: { char: any; used: boolean; fill?: number; wait?: string }) {
  return (
    <i
      className={cn('hud-lane-burst', !used && 'is-skip', wait && 'is-waiting')}
      style={{ '--fill': Math.max(0, Math.min(1, fill)) } as React.CSSProperties}
    >
      <BurstIcon char={char} />
      {wait && <b>{wait}</b>}
    </i>
  )
}

const second = (frame: number) => `${(frame / 60).toFixed(2)}s`

/** What the marks on the burst lanes stand for. */
export function BurstLegend({ char }: { char: any }) {
  const t = useT()
  return (
    <ul className={cn(char.element, 'hud-lanes-legend')}>
      <li>
        <BurstButton char={char} used />
        {t('energy.lanes.cast')}
      </li>
      <li>
        <BurstButton char={char} used={false} fill={0.5} />
        {t('energy.lanes.skipped')}
      </li>
      <li>
        <i className="hud-lane-cd" />
        {t('energy.lanes.cooldown')}
      </li>
      <li>
        <i className="hud-lane-charge-key" />
        {t('energy.lanes.energy')}
      </li>
    </ul>
  )
}

/** Stored energy as steps in a box as wide as the fight and 1 high. */
function chargePath(series: any[], frames: number) {
  const steps = series
    .filter((row) => row.frame <= frames)
    .map(({ frame, data }) => `H${frame}V${data.max > 0 ? +(1 - Math.min(1, data.value / data.max)).toFixed(4) : 0}`)
  return `M0 1${steps.join('')}H${frames}V1Z`
}

/** Marks closer than this many frames put their captions on opposite sides. */
const CROWDED = 210

/**
 * Everyone's burst through the fight: energy charging up behind, each use as the lit burst button with its
 * cooldown trailing, each skipped use as the dim button with what was missing written below.
 */
export function BurstLanes({
  players,
  bursts,
  chars,
  frames,
  describe,
  onJump,
}: {
  players: any[]
  /** Each character's stored energy over time. */
  bursts: any[][]
  chars: any[]
  frames: number
  /** A decision in words: `title` in full, `note` under the mark, `wait` the cooldown left. */
  describe: (decision: any) => { title: string; note: React.ReactNode; wait?: string }
  onJump: (frame: number) => void
}) {
  const at = (frame: number) => `${(100 * Math.max(0, Math.min(frame, frames))) / frames}%`
  const step = frames > 5400 ? 1200 : frames > 1800 ? 600 : 300
  const ticks = Array.from({ length: Math.floor(frames / step) + 1 }, (_, i) => i * step)
  return (
    <div className="hud-lanes" style={{ '--seconds': frames / 60 } as React.CSSProperties}>
      <div className="hud-lanes-scale" aria-hidden="true">
        <span>
          {ticks.map((frame) => (
            <i key={frame} style={{ left: at(frame) }}>
              {frame / 60}s
            </i>
          ))}
        </span>
      </div>
      {players.map((player, i) => {
        const marks = [...player.skips, ...player.casts].sort((a, b) => a.frame - b.frame)
        let raised = false
        return (
          <div key={chars[i].id} className={cn(chars[i].element, 'hud-lane')} style={nth(i)}>
            <span className="hud-lane-who">
              <Avatar char={chars[i]} />
              <b>{compactName(chars[i].name)}</b>
            </span>
            <span className="hud-lane-track">
              <svg
                aria-hidden="true"
                className="hud-lane-charge"
                viewBox={`0 0 ${frames} 1`}
                preserveAspectRatio="none"
              >
                <path d={chargePath(bursts[i], frames)} />
              </svg>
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
              {marks.map((q: any, n: number) => {
                const { title, note, wait } = describe(q)
                const label = `${chars[i].name} · ${second(q.frame)} · ${title}`
                raised = n > 0 && q.frame - marks[n - 1].frame < CROWDED && !raised
                return (
                  <button
                    key={n}
                    type="button"
                    title={label}
                    aria-label={label}
                    onClick={() => onJump(q.frame)}
                    className={cn('hud-lane-mark', raised && 'is-raised')}
                    style={{ ...nth(n), left: at(q.frame) }}
                  >
                    <BurstButton char={chars[i]} used={q.cast} fill={q.max > 0 ? q.value / q.max : 1} wait={wait} />
                    <small className={q.cast ? undefined : 'is-skip'}>{note}</small>
                  </button>
                )
              })}
            </span>
          </div>
        )
      })}
    </div>
  )
}
