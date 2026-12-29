import { expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuraOrbs, BurstLanes, PartyFilter } from '../ui/src/components/common/Hud.tsx'

const chars = [
  { id: 'a', name: '甲', element: 'cryo', icon: 'a', skills: [{ kind: 'burst', image: '/icons/skills/q.png' }] },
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

const lanes = (player: any, burst: any[]) =>
  renderToStaticMarkup(
    createElement(BurstLanes, {
      players: [player, { casts: [], skips: [] }],
      bursts: [burst, [{ frame: 0, data: { value: 0, max: 0 } }]],
      chars,
      frames: 1800,
      describe: (q: any) => ({ title: q.cast ? 'cast' : 'skip', note: q.cast ? 'used' : '45/60', wait: q.wait }),
      onJump: () => undefined,
    }),
  )

test('burst lanes place casts by time and draw cooldowns that outlast the fight to its end', () => {
  const html = lanes(
    {
      casts: [
        { cast: true, frame: 180, cdStart: 180, cdEnd: 720 },
        { cast: true, frame: 900, cdStart: 960, cdEnd: null },
        { cast: true, frame: 1764, cdStart: null, cdEnd: null },
      ],
      skips: [],
    },
    [{ frame: 0, data: { value: 60, max: 60 } }],
  )
  const bars = [...html.matchAll(/class="(hud-lane-cd[^"]*)" style="[^"]*left:([^;]*);width:([^"]*)"/g)]
  expect(bars.map((m) => m.slice(1))).toEqual([
    ['hud-lane-cd', '10%', '30%'],
    // The replay ends before this cooldown does, so it has no end to report.
    ['hud-lane-cd is-open', '50%', '50%'],
  ])
  expect(html).toContain('甲 · 15.00s · cast')
  // The character's own burst icon, not the emblem of their element.
  expect(html.match(/class="hud-lane-burst"[^>]*><img[^>]*src="\/icons\/skills\/q.png"/g)).toHaveLength(3)
})

test('a skipped burst shows how full it was, the cooldown left and the reason in words', () => {
  const html = lanes(
    {
      casts: [{ cast: true, frame: 600, value: 60, max: 60, cdStart: null }],
      skips: [{ cast: false, frame: 450, value: 45, max: 60, wait: '4.5' }],
    },
    [
      { frame: 0, data: { value: 0, max: 60 } },
      { frame: 300, data: { value: 45, max: 60 } },
    ],
  )
  expect(html).toContain('甲 · 7.50s · skip')
  expect(html).toMatch(/is-skip is-waiting" style="--fill:0.75">.*?<b>4.5<\/b>.*?45\/60/)
  // Marks come in order, and one right after another moves its caption out of the way.
  expect(html).toMatch(/hud-lane-mark"[^>]*left:25%.*hud-lane-mark is-raised"[^>]*left:33/)
  expect(html).toContain('d="M0 1H0V1H300V0.25H1800V1Z"')
})
