import React, { useEffect, useLayoutEffect, useRef } from 'react'
import { TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Avatar } from '@/components/common/GenshinMedia'
import { useT } from '@/lib/i18n'
import { fmt } from '@shared/format.ts'
import { cn } from '@/lib/utils'

/** Moves the page, smoothly unless the system asks for reduced motion. */
export function glideTo(top: number) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  scrollTo({ top, behavior: still ? 'instant' : 'smooth' })
}

/** Where an element starts on the page. */
export const topOf = (el: Element) => el.getBoundingClientRect().top + scrollY

/**
 * Changing tabs never moves the tab bar. Above the results the page stays exactly where it is. Once the bar is
 * docked at the top of the window, the next panel opens at its start, right under the bar.
 */
export function useSteadyTabs(active: string) {
  const report = useRef<HTMLElement>(null)
  const next = useRef<number | null>(null)

  /** Call before changing the tab, while the page still has the old panel's height. */
  function hold() {
    const section = report.current
    const body = section?.querySelector<HTMLElement>('.lab-panels')
    if (!section || !body) return
    // Where the results start in the window. Past its top the bar is docked, and the next panel starts there.
    const top = Math.max(0, section.getBoundingClientRect().top)
    const bar = topOf(body) - topOf(section)
    // A shorter panel would let the browser pull the page down. The footer below it fills part of the window.
    const below = document.documentElement.scrollHeight - topOf(body) - body.offsetHeight
    body.style.minHeight = `${Math.max(0, Math.ceil(innerHeight - top - bar - below) + 1)}px`
    next.current = top
  }

  // Some tabs also change the height of what is above the results, so this measures them again.
  useLayoutEffect(() => {
    if (next.current !== null && report.current) {
      const top = topOf(report.current) - next.current
      scrollTo({ top: next.current ? top : Math.ceil(top), behavior: 'instant' })
    }
    next.current = null
  }, [active])

  return { report, hold }
}

interface ReportBarProps {
  tabs: { key: string; label: string; note: string; icon: React.ElementType }[]
  active: string
  chars: any[]
  dps?: number
  notice?: React.ReactNode
  children?: React.ReactNode
}

/** The tab bar. It stays at the top of the window while reading and then also shows which team this is. */
export function ReportBar({ tabs, active, chars, dps, children, notice }: ReportBarProps) {
  const t = useT()
  const bar = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const mark = useRef<HTMLElement>(null)
  const pressed = useRef('')

  // The dark marker slides to the open tab. Its first placement, and any later change of layout, is immediate.
  useLayoutEffect(() => {
    const place = () => {
      const tab = list.current?.querySelector<HTMLElement>('[data-state=active]')
      if (!tab || !mark.current) return
      Object.assign(mark.current.style, {
        width: `${tab.offsetWidth}px`,
        height: `${tab.offsetHeight}px`,
        translate: `${tab.offsetLeft}px ${tab.offsetTop}px`,
      })
    }
    place()
    // On a narrow screen the tabs scroll sideways, just far enough to show the open one.
    const tabs = list.current!
    const tab = tabs.querySelector<HTMLElement>('[data-state=active]')
    if (tab) {
      const last = tab.offsetLeft + tab.offsetWidth - tabs.clientWidth
      tabs.scrollLeft = Math.min(tab.offsetLeft, Math.max(tabs.scrollLeft, last))
    }
    const seen = new ResizeObserver(place)
    seen.observe(list.current!)
    return () => seen.disconnect()
  }, [active, tabs.length])

  useEffect(() => {
    const seen = new IntersectionObserver(
      ([entry]) =>
        bar.current?.toggleAttribute('data-docked', !entry.isIntersecting && entry.boundingClientRect.top < 0),
      { threshold: 1 },
    )
    seen.observe(bar.current!.previousElementSibling!)
    return () => seen.disconnect()
  }, [])

  return (
    <>
      <i aria-hidden="true" className="lab-dock-line" />
      <div ref={bar} className="lab-reports-wrap">
        <div className="lab-reports-bar">
          <TabsList ref={list} aria-label={t('report.tabsAria')} className="lab-tabs">
            <i ref={mark} aria-hidden="true" className="lab-tab-mark">
              <i key={active} />
            </i>
            {tabs.map(({ key, label, note, icon: Icon }) => (
              <TabsTrigger
                key={key}
                value={key}
                title={note}
                onPointerDown={() => (pressed.current = active)}
                onClick={() => {
                  // Clicking the tab that is already open brings the results to the top.
                  if (pressed.current === key) glideTo(topOf(bar.current!.parentElement!))
                  pressed.current = ''
                }}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          {dps !== undefined && (
            <button type="button" className="lab-dock-team" title={t('report.backToTeam')} onClick={() => glideTo(0)}>
              <span aria-hidden="true">
                {chars.map((char) => (
                  <Avatar key={char.id} char={char} className={cn(char.element, 'lab-dock-face')} />
                ))}
              </span>
              <b>{fmt(dps)}</b>
              <small>DPS</small>
            </button>
          )}
          {children}
        </div>
        {notice}
      </div>
    </>
  )
}
