import React, { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { useCountUp } from '@/hooks/useCountUp'
import { fmt } from '@shared/format.ts'

/** A number that counts up from zero when it appears, and on to each later value. */
export function CountUp({
  value,
  format = fmt,
  ms = 800,
}: {
  value: number
  format?: (value: number) => React.ReactNode
  ms?: number
}) {
  return <>{format(useCountUp(value, ms, 0))}</>
}

/** Its content lights up whenever `value` changes, but not when it first appears. */
export function Fresh({
  value,
  as: Tag = 'span',
  className,
  ...props
}: { value: unknown; as?: 'span' | 'b' } & React.HTMLAttributes<HTMLElement>) {
  const [seen, setSeen] = useState({ value, changes: 0 })
  if (seen.value !== value) setSeen({ value, changes: seen.changes + 1 })
  // A new key restarts the animation.
  return <Tag key={seen.changes} className={cn(className, seen.changes > 0 && 'mo-fresh')} {...props} />
}

/** One ring of sparks, thrown out from the middle of its positioned parent. */
export function Sparks({ count = 16 }: { count?: number }) {
  return (
    <span className="mo-sparks" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <i
          key={i}
          style={{ '--a': `${(360 / count) * i}deg`, '--far': `${3 + ((i * 7) % 5) * 0.7}rem` } as React.CSSProperties}
        />
      ))}
    </span>
  )
}

/** True for the first moments of a component, for lists that must not replay their entrance while being filtered. */
export function useIntro(ms = 1200) {
  const [intro, setIntro] = useState(true)
  useEffect(() => {
    const timer = setTimeout(() => setIntro(false), ms)
    return () => clearTimeout(timer)
  }, [ms])
  return intro
}

/** Sets an element's place in a staggered entrance. */
export const nth = (i: number) => ({ '--i': i }) as React.CSSProperties
