import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuraOrbs, BurstLanes, PartyFilter } from '../ui/src/components/common/Hud.tsx'

const chars = [
  { id: 'a', name: '甲', element: 'cryo', icon: 'a' },
  { id: 'b', name: '乙', element: 'electro', icon: 'b' },
]

test('element orbs fill by the remaining aura and take the colour of compound auras', () => {
  const html = renderToStaticMarkup(createElement(AuraOrbs, { entries: ['electro:25', 'frozen:80'] }))
  expect(html).toContain('electro hud-orb')
  expect(html).toContain('--fill:0.5')
  // Frozen counts as cryo, and more than 2U does not overfill the ring.
  expect(html).toContain('cryo hud-orb')
  expect(html).toContain('--fill:1')
  expect(renderToStaticMarkup(createElement(AuraOrbs, { entries: [] }))).toContain('is-empty')
})

test('the portrait filter marks one character, or everyone', () => {
  const pressed = (value: string) =>
    [
      ...renderToStaticMarkup(
        createElement(PartyFilter, { chars, value, label: 'x', onChange: () => undefined }),
      ).matchAll(/aria-pressed="(\w+)"/g),
    ].map((m) => m[1])
  expect(pressed('')).toEqual(['true', 'false', 'false'])
  // The first character is index 0, which must not read as "everyone".
  expect(pressed('0')).toEqual(['false', 'true', 'false'])
})

test('burst lanes place casts by time and keep cooldowns inside the fight', () => {
  const player = {
    casts: [{ cast: true, frame: 900, cdEnd: 2400 }],
    skips: [{ cast: false, frame: 450 }],
  }
  const html = renderToStaticMarkup(
    createElement(BurstLanes, {
      players: [player, { casts: [], skips: [] }],
      chars,
      frames: 1800,
      labelOf: (q: any) => (q.cast ? 'cast' : 'skip'),
      onJump: () => undefined,
    }),
  )
  // The cooldown would end at 40s, but the fight does at 30s.
  expect(html).toMatch(/left:50%;width:50%/)
  expect(html).toContain('甲 · 15.00s · cast')
  expect(html).toContain('甲 · 7.50s · skip')
  expect(html).toMatch(/is-skip[^>]*left:25%/)
})
