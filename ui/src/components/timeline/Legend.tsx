import React from 'react'
import { HelpCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { getLocale, localizeElement, localizeReaction, translate, useT } from '@/lib/i18n'
import { uiScale } from '@/lib/ui-scale'
import { elementNames, reactions } from '@shared/labels.ts'
import { HintTooltip } from './HintTooltip'
import { type CritState, type HitShape, damageColors, hitMetrics, hitShape, hitStyle, reactionPaths } from './hits'
import { useDarkClass } from './hooks'
import '@/lib/locales/analysis'

type HitExample = [shape: HitShape, label: string, element: string, reaction?: string]

const reactionLegendKeys: [shape: HitShape, key: string, element: string, reaction?: string][] = [
  ['star', 'timeline.legend.cryoStellarConduct', 'cryo'],
  ['star', 'timeline.legend.electroStellarConduct', 'electro'],
  ['star', 'timeline.legend.anemoStellarSwirl', 'anemo'],
  ['moon', 'timeline.legend.lunarCharged', 'electro'],
  ['moon', 'timeline.legend.lunarBloom', 'dendro'],
  ['moon', 'timeline.legend.lunarCrystallize', 'geo'],
  ['dot', 'timeline.legend.overload', 'pyro', 'overload'],
  ['dot', 'timeline.legend.superconduct', 'cryo', 'superconduct'],
  ['dot', 'timeline.legend.electrocharged', 'electro', 'electrocharged'],
  ['dot', 'timeline.legend.burning', 'pyro', 'burning'],
  ['dot', 'timeline.legend.shatter', 'physical', 'shatter'],
  ['swirl', 'timeline.legend.swirl', 'anemo'],
  ['bloom', 'timeline.legend.bloom', 'dendro', 'bloom'],
  ['hyperbloom', 'timeline.legend.hyperbloom', 'dendro', 'hyperbloom'],
  ['burgeon', 'timeline.legend.burgeon', 'dendro', 'burgeon'],
]

function HitGradient({ id, stops }: { id: string; stops: { offset: number; color: string }[] }) {
  return (
    <linearGradient id={id} x2="0" y2="1">
      {stops.map(({ offset, color }) => (
        <stop key={offset} offset={offset} stopColor={color} />
      ))}
    </linearGradient>
  )
}

function HitMark({
  shape,
  element,
  reaction,
  state = true,
  dark,
  tight = false,
}: {
  shape: HitShape
  element: string
  reaction?: string
  state?: CritState
  dark: boolean
  tight?: boolean
}) {
  const id = React.useId()
  const { fill, edge, stroke, details } = hitStyle(shape, element, reaction, state, dark)
  const { h, w } = hitMetrics(shape, 20, uiScale())
  const glyphScale = uiScale()
  const scale = shape in reactionPaths ? `scale(${h / 16})` : undefined
  const body = typeof fill === 'string' ? fill : `url(#${id})`
  const slash = shape === 'physical' ? `M${-h * 0.16} ${(h - w) / 2} L${h * 0.16} ${(w - h) / 2}` : null
  const boxW = tight && shape === 'bar' ? Math.ceil(w + stroke + 2) : 18
  return (
    <svg
      viewBox={`${-boxW / 2} -9 ${boxW} 18`}
      width={boxW * glyphScale}
      height={18 * glyphScale}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
      fill={body}
      stroke={stroke === 0 ? 'none' : typeof edge === 'string' ? edge : `url(#${id}-edge)`}
      strokeWidth={stroke}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {(Array.isArray(fill) || Array.isArray(edge)) && (
        <defs>
          {Array.isArray(fill) && <HitGradient id={id} stops={fill} />}
          {Array.isArray(edge) && <HitGradient id={id + '-edge'} stops={edge} />}
        </defs>
      )}
      {shape === 'bar' ? (
        <rect x={(stroke - w) / 2} y={(stroke - h) / 2} width={w - stroke} height={h - stroke} rx={(w - stroke) / 2} />
      ) : shape === 'physical' ? (
        <>
          <path d={slash} strokeWidth={w + stroke} />
          <path d={slash} stroke={body} strokeWidth={w - stroke} />
        </>
      ) : shape === 'dot' ? (
        <circle r={h / 2} />
      ) : (
        <path d={reactionPaths[shape]} transform={scale} vectorEffect="non-scaling-stroke" />
      )}
      {details.map(({ path, color, width }) => (
        <path key={path} d={path} transform={scale} fill="none" stroke={color} strokeWidth={width} />
      ))}
    </svg>
  )
}

const critOptions = [
  [false, 'analysis.nonCrit'],
  [true, 'analysis.crit'],
] as const

const defaultCritExamples: HitExample[] = [
  ['bar', '', 'cryo'],
  ['star', '', 'cryo'],
  ['moon', '', 'electro'],
]

function CritExample({ state, dark, items }: { state: CritState; dark: boolean; items?: HitExample[] }) {
  const visible = items && items.length > 0 ? items : defaultCritExamples
  return (
    <span className="inline-flex items-center gap-1">
      {visible.map(([shape, , element, reaction]) => (
        <HitMark
          key={`${shape}-${element}-${reaction ?? ''}`}
          shape={shape}
          element={element}
          reaction={reaction}
          state={state}
          dark={dark}
          tight
        />
      ))}
    </span>
  )
}

export const TimelineLegend = React.memo(function TimelineLegend({
  focus,
  onFocusChange,
  legendItems,
  critItems,
}: {
  focus: CritState | null
  onFocusChange: (value: CritState | null) => void
  legendItems: HitExample[]
  critItems: HitExample[]
}) {
  const dark = useDarkClass()
  const t = useT()
  return (
    <div
      aria-label={t('timeline.legend.aria')}
      role="group"
      className="@container flex flex-wrap items-center justify-center gap-x-5 gap-y-1 border-t border-border/65 px-2 py-1 text-[0.6875rem] font-medium sm:text-xs xl:text-[0.8125rem]"
    >
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 @lg:gap-x-4 @5xl:gap-x-6">
        {legendItems.map(([shape, label, element, reaction]) => (
          <span
            key={`${shape}-${label}-${element}`}
            className="inline-flex flex-col items-center gap-0.5 whitespace-nowrap @md:flex-row"
          >
            <HitMark shape={shape} element={element} reaction={reaction} dark={dark} />
            {label}
          </span>
        ))}
      </div>
      <div className="inline-flex gap-0.5 rounded-lg bg-muted/60 p-0.5">
        {critOptions.map(([state, key]) => {
          const label = t(key)
          const pressed = focus === state
          return (
            <HintTooltip
              key={key}
              content={pressed ? t('timeline.legend.resetCrit') : t('timeline.legend.focusCrit', { label })}
            >
              <button
                type="button"
                aria-pressed={pressed}
                onClick={() => onFocusChange(pressed ? null : state)}
                className="flex min-w-18 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md px-2 py-1 whitespace-nowrap hover:bg-background/80 aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-sm aria-pressed:ring-1 aria-pressed:ring-primary/50 @md:flex-row @md:gap-1"
              >
                <CritExample state={state} dark={dark} items={critItems} />
                {label}
              </button>
            </HintTooltip>
          )
        })}
      </div>
    </div>
  )
})

function DamageKey() {
  const dark = useDarkClass()
  const t = useT()
  const locale = getLocale()
  return (
    <>
      <p>{t('timeline.legend.keyIntro')}</p>
      <div className="flex flex-wrap justify-between">
        {Object.keys(damageColors).map((element) => (
          <span key={element} className="inline-flex items-center">
            <HitMark shape={element === 'physical' ? 'physical' : 'bar'} element={element} dark={dark} />
            {localizeElement(element, locale)}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-y-1 rounded-md bg-muted/60 py-2 px-1.5">
        {reactionLegendKeys.map(([shape, key, element, reaction]) => (
          <span key={key} className="inline-flex items-center gap-1">
            <HitMark shape={shape} element={element} reaction={reaction} dark={dark} />
            {t(key)}
          </span>
        ))}
      </div>
      <div className="flex justify-around">
        {critOptions.map(([state, key]) => (
          <span key={key} className="flex flex-col items-center gap-0.5">
            <CritExample state={state} dark={dark} />
            {t(key)}
          </span>
        ))}
      </div>
      <p>{t('timeline.legend.keyCrit')}</p>
      <p>{t('timeline.legend.keyNote')}</p>
    </>
  )
}

/** What the marks on the timeline mean, and its shortcuts. */
export function LegendPopover({ showSeals }: { showSeals: boolean }) {
  const t = useT()
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="xs"
              aria-label={t('timeline.legend.btnAria')}
              className="h-7 bg-card px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <HelpCircle className="size-3.5" />
              <span className="hidden lg:inline">{t('timeline.legend.btnLabel')}</span>
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">{t('timeline.legend.btnTip')}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="end"
        className="max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-1rem)] space-y-2.5 overflow-y-auto p-3.5 text-xs"
      >
        <div className="font-semibold text-foreground">{t('timeline.legend.popoverTitle')}</div>
        <div className="space-y-1.5 text-[0.71875rem] text-muted-foreground">
          <DamageKey />
          <p>{t('timeline.legend.stackNote')}</p>
          {showSeals && (
            <div className="flex items-center gap-2">
              <svg viewBox="0 0 36 16" className="h-4 w-9 shrink-0" aria-hidden="true">
                <polygon
                  points="4,8 9,2 27,2 32,8 27,14 9,14"
                  fill="rgba(116,212,242,0.28)"
                  stroke="#2aa8cc"
                  strokeWidth="1.4"
                />
                <path
                  d="M4,4 L5,7 L8,8 L5,9 L4,12 L3,9 L0,8 L3,7 Z"
                  fill="#ffffff"
                  stroke="#2aa8cc"
                  strokeWidth="0.6"
                />
              </svg>
              <span>{t('timeline.legend.sealNote')}</span>
            </div>
          )}
        </div>
        <div className="border-t border-border pt-2 text-[0.6875rem] leading-relaxed text-muted-foreground">
          <b className="text-foreground">{t('timeline.legend.gesturesLabel')}</b>
          {t('timeline.legend.gesturesPart1')}
          <kbd>←/→</kbd> {t('timeline.legend.keyStepFrame')}
          <kbd>Shift+←/→</kbd> {t('timeline.legend.keyStep15')}
          <kbd>[/]</kbd> {t('timeline.legend.keyStepHit')}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** Only explain the marks this fight actually has. */
export function legendFor(hitFrames: any[]) {
  const locale = getLocale()
  const t = (key: string, vars?: Record<string, string>) => translate(locale, key, vars)
  const hasShapes = new Set<HitShape>()
  let firstDot: [string, string] | null = null
  const barElems = new Set<string>()
  const starElems = new Set<string>()
  const moonEntries = new Map<string, string>() // reaction -> element
  for (const { data } of hitFrames) {
    for (const hit of data) {
      const s = hitShape(hit)
      const baseShape = s === 'hyperbloom' || s === 'burgeon' ? 'bloom' : s
      hasShapes.add(baseShape)
      if (s === 'bar' && hit.element) barElems.add(hit.element)
      if (s === 'dot' && !firstDot)
        firstDot = [hit.element || 'pyro', hit.transformReaction || hit.reaction || 'overload']
      if (s === 'star' && hit.element) starElems.add(hit.element)
      if (s === 'moon') {
        const rx =
          hit.reaction ||
          (hit.element === 'dendro' ? 'lunarbloom' : hit.element === 'geo' ? 'lunarcrystallize' : 'lunarcharged')
        if (!moonEntries.has(rx)) moonEntries.set(rx, hit.element || 'electro')
      }
    }
  }
  const legend: HitExample[] = []
  const crits: HitExample[] = []
  for (const elem of Object.keys(damageColors)) {
    if (elem === 'physical' || !barElems.has(elem)) continue
    const localized = elementNames[elem] ? localizeElement(elem, locale) : elem
    legend.push(['bar', t('timeline.legend.elemDmg', { elem: localized }), elem])
    crits.push(['bar', '', elem])
  }
  if (hasShapes.has('physical')) {
    legend.push(['physical', t('timeline.legend.physical'), 'physical'])
  }
  const starOrder = ['cryo', 'electro', 'anemo']
  for (const elem of starOrder) {
    if (!starElems.has(elem)) continue
    const localized = elementNames[elem] ? localizeElement(elem, locale) : ''
    const label =
      localized + t(elem === 'anemo' ? 'timeline.legend.stellarSwirlSuffix' : 'timeline.legend.stellarConductSuffix')
    legend.push(['star', label, elem])
    crits.push(['star', '', elem])
  }
  const moonOrder = ['lunarcharged', 'lunarbloom', 'lunarcrystallize']
  for (const rx of moonOrder) {
    const elem = moonEntries.get(rx)
    if (!elem) continue
    legend.push(['moon', reactions[rx] ? localizeReaction(rx, locale) : t('timeline.legend.lunarFallback'), elem, rx])
    crits.push(['moon', '', elem, rx])
  }
  if (hasShapes.has('dot')) {
    legend.push(['dot', t('timeline.legend.transform'), firstDot?.[0] ?? 'pyro', firstDot?.[1] ?? 'overload'])
  }
  if (hasShapes.has('swirl')) {
    legend.push(['swirl', t('timeline.legend.swirl'), 'anemo'])
  }
  if (hasShapes.has('bloom')) {
    legend.push(['bloom', t('timeline.legend.core'), 'dendro', 'bloom'])
  }
  return { legendItems: legend, critItems: crits.length > 0 ? crits : defaultCritExamples.slice(0, 1) }
}
