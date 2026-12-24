import { mock } from 'bun:test'
import { createElement, type ComponentType, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import * as collapsible from '../../ui/src/components/ui/collapsible'

const path = '../../ui/src/components/ui/collapsible'
const real = { ...collapsible }
const Content = real.CollapsibleContent as ComponentType<any>

/** Server-render a component with every collapsed section expanded. */
export function renderExpanded(element: ReactElement) {
  mock.module(path, () => ({
    ...real,
    CollapsibleContent: (props: any) => createElement(Content, { ...props, forceMount: true }),
  }))
  try {
    return renderToStaticMarkup(element)
  } finally {
    mock.module(path, () => real)
  }
}

/** The visible text of some markup, with one space wherever a tag was. */
export function visibleText(html: string) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Render a component and return only what a reader would see. */
export const textOf = (component: any, props: object) => visibleText(renderExpanded(createElement(component, props)))
