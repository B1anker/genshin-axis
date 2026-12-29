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

test('burst lanes place casts by time and draw cooldowns that outlast the fight to its end', () => {
  const player = {
    casts: [
      { cast: true, frame: 180, cdStart: 180, cdEnd: 720 },
      { cast: true, frame: 900, cdStart: 960, cdEnd: null },
      { cast: true, frame: 1764, cdStart: null, cdEnd: null },
    ],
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
  const bars = [...html.matchAll(/class="(hud-lane-cd[^"]*)" style="[^"]*left:([^;]*);width:([^"]*)"/g)]
  expect(bars.map((m) => m.slice(1))).toEqual([
    ['hud-lane-cd', '10%', '30%'],
    // The replay ends before this cooldown does, so it has no end to report.
    ['hud-lane-cd is-open', '50%', '50%'],
  ])
  expect(html).toContain('甲 · 15.00s · cast')
  expect(html).toContain('甲 · 7.50s · skip')
  expect(html).toMatch(/is-skip[^>]*left:25%/)
})
