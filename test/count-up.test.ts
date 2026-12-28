import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'bun:test'
import { act, createElement } from 'react'
import { useCountUp } from '../ui/src/hooks/useCountUp.ts'

// Just enough of a page for React to run a component that draws nothing.
const events = { addEventListener() {}, removeEventListener() {} }
const page: any = { ...events, nodeType: 9, activeElement: null }
const container: any = { ...events, nodeType: 1, nodeName: 'DIV', tagName: 'DIV', ownerDocument: page }
const names = ['window', 'document', 'matchMedia', 'requestAnimationFrame', 'cancelAnimationFrame'] as const
const original = Object.fromEntries(
  [...names, 'IS_REACT_ACT_ENVIRONMENT'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
)
let frames = new Map<number, (now: number) => void>()

beforeEach(() => {
  frames = new Map()
  let id = 0
  const set = (name: string, value: unknown) =>
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  page.defaultView = { ...events, document: page, HTMLIFrameElement: class {} }
  set('window', page.defaultView)
  set('document', page)
  set('matchMedia', () => ({ matches: false }))
  set('requestAnimationFrame', (step: (now: number) => void) => (frames.set(++id, step), id))
  set('cancelAnimationFrame', (frame: number) => frames.delete(frame))
  set('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  for (const [name, descriptor] of Object.entries(original)) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else delete (globalThis as any)[name]
  }
})

test('a new run counts its best DPS up from zero, not down from the last result', async () => {
  const { createRoot } = await import('react-dom/client')
  let shown = 0
  const Probe = ({ value }: { value: number | null }) => {
    shown = useCountUp(value, 900)
    return null
  }
  const root = createRoot(container)
  const give = (value: number | null) => act(async () => root.render(createElement(Probe, { value })))
  const frame = (after: number) =>
    act(async () => {
      const steps = [...frames.values()]
      frames.clear()
      for (const step of steps) step(performance.now() + after)
    })

  await give(220_494)
  assert.equal(shown, 220_494)
  // Another team starts, and its first result arrives before a full count would have ended.
  await give(null)
  await frame(200)
  assert.equal(shown, 0)
  await give(34_547)
  await frame(200)
  assert.ok(shown > 0 && shown < 34_547, String(shown))
  await frame(1000)
  assert.equal(shown, 34_547)
  await act(async () => root.unmount())
})
