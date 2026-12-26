import { ElementIcon } from '@/components/calculator/PartyArt'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'

/** White element emblem on a disc of its colour. */
export function Vision({ element, className }: { element?: string; className?: string }) {
  return (
    <span className={cn('vision', element, className)} aria-hidden="true">
      <ElementIcon element={element} className="vision-glyph" />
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
