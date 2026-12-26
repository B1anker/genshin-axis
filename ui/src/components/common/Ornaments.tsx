import { ElementIcon } from '@/components/calculator/PartyArt'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/** Four-pointed star that marks headings, tabs and dividers. */
export function StarMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={cn('star-mark', className)}>
      <path d="M12 0Q13.6 10.4 24 12Q13.6 13.6 12 24Q10.4 13.6 0 12Q10.4 10.4 12 0Z" />
    </svg>
  )
}

/** Element emblem set in a gold Vision frame. */
export function Vision({ element, className }: { element?: string; className?: string }) {
  return (
    <span className={cn('vision', element, className)} aria-hidden="true">
      <svg viewBox="0 0 40 40" aria-hidden="true" className="vision-frame">
        <path d="M20 0l3 4.2h-6zM20 40l3-4.2h-6zM0 20l4.2-3v6zM40 20l-4.2-3v6z" />
        <circle cx="20" cy="20" r="16.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <circle cx="20" cy="20" r="14.2" fill="none" stroke="currentColor" strokeWidth=".7" opacity=".7" />
      </svg>
      <ElementIcon element={element} className="vision-glyph" />
    </span>
  )
}

/** Star chart behind a portrait, with the element emblem at its centre. */
export function StarChart({ element }: { element?: string }) {
  return (
    <span className="star-chart" aria-hidden="true">
      <svg viewBox="0 0 200 200" fill="none" stroke="currentColor">
        <circle cx="100" cy="100" r="96" opacity=".5" />
        <circle cx="100" cy="100" r="88" strokeWidth="5" strokeDasharray="1 10.52" opacity=".55" />
        <circle cx="100" cy="100" r="70" opacity=".75" />
        <path d="M100 12L176.2 144H23.8ZM100 188L23.8 56H176.2Z" opacity=".38" />
        <g fill="currentColor" stroke="none">
          <path d="M100 2q1 9 10 10q-9 1-10 10q-1-9-10-10q9-1 10-10zM100 178q1 9 10 10q-9 1-10 10q-1-9-10-10q9-1 10-10z" />
          <path d="M23.8 48q.8 7.2 8 8q-7.2.8-8 8q-.8-7.2-8-8q7.2-.8 8-8zM23.8 136q.8 7.2 8 8q-7.2.8-8 8q-.8-7.2-8-8q7.2-.8 8-8z" />
        </g>
      </svg>
      <ElementIcon element={element} className="star-chart-glyph" />
    </span>
  )
}

/** The product name, drawn for light or dark surroundings. */
export function BrandLogo() {
  const t = useT()
  return (
    <>
      <img src="/yuanzhou-light.svg" className="dark:hidden" alt={t('brand.name')} width="1178" height="632" />
      <img src="/yuanzhou-dark.svg" className="hidden dark:block" alt={t('brand.name')} width="1178" height="632" />
    </>
  )
}

const loadingElements = ['pyro', 'hydro', 'anemo', 'electro', 'dendro', 'cryo', 'geo']

/** The seven elements, lit one after another as `percent` grows. */
export function ElementProgress({ percent, label }: { percent: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="element-progress"
    >
      {loadingElements.map((element, i) => {
        const lit = Math.min(1, Math.max(0, (percent / 100) * loadingElements.length - i))
        return (
          <span key={element} aria-hidden="true">
            <ElementIcon element={element} className="element-unlit" />
            <span style={{ clipPath: `inset(0 ${100 - lit * 100}% 0 0)` }}>
              <ElementIcon element={element} />
            </span>
          </span>
        )
      })}
    </div>
  )
}
