// Clips of the calculator's other views, for the long cut. Every clip starts from the finished example simulation.
import type { Stage } from './stage.ts'

export interface Clip {
  frames: number
  /** Frame that has to land on a beat of the film. */
  cue?: number
  /** Frames in which one more upgrade was finished. */
  /** The best gain per 5-star, as fractions of the last frame. */
  best?: { x: number; y: number; w: number; h: number }
  ticks?: number[]
  characters?: number
}

const STEP = 1000 / 60
/** Filmed part of the page, below the sticky tab bar. */
const area = { tall: { y: 48, height: 600 }, wide: { y: 54, height: 520 } }

const ease = (x: number) => {
  const k = Math.max(0, Math.min(1, x))
  return k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2
}
/** 0 until frame `a`, 1 after frame `b`. */
const between = (n: number, a: number, b: number) => ease((n - a) / (b - a))

/** Page offset that puts an element just below the tab bar. */
const offset = ({ page, shape }: Stage, selector: string): Promise<number> =>
  page.evaluate(
    ([selector, top]) => document.querySelector(selector).getBoundingClientRect().top + scrollY - Number(top),
    [selector, area[shape].y + 14] as const,
  )
const scrollPage = (page: Stage['page'], y: number) => page.evaluate((y) => window.scrollTo(0, y), y)
const read = (page: Stage['page'], selector: string): Promise<string> =>
  page.evaluate((selector) => document.querySelector(selector)?.textContent ?? '', selector)

const openTab = async ({ page, settle, label }: Stage, key: string) => {
  await page.getByRole('tab', { name: label(key) }).click()
  await settle(12)
}
/** Buttons of a character card in party order: configure, edit, swap, more. */
const card = (page: Stage['page'], member: number, button: number) =>
  page.locator('.lab-team button').nth(member * 4 + button)

/** Film a dialog from its header down, running `act` before every frame. */
async function dialog(
  { page, shape, step, settle, loadFonts, shoot }: Stage,
  clip: string,
  frames: number,
  act: (n: number) => Promise<unknown>,
) {
  await settle(20)
  await loadFonts()
  const box = (): Promise<DOMRect> =>
    page.evaluate(() => [...document.querySelectorAll('[role=dialog]')].at(-1).getBoundingClientRect().toJSON())
  const phone = { y: Math.round((await box()).y), height: 600 }
  /** On a desktop the whole dialog is in the picture, and its height changes with its content. */
  const desktop = ({ x, y, width, height }: DOMRect) => ({
    x: Math.ceil(x),
    y: Math.ceil(y),
    width: Math.floor(width),
    height: Math.floor(height) - 1,
  })
  for (let n = 0; n < frames; n++) {
    await act(n)
    await step(STEP)
    await shoot(clip, n, shape === 'wide' ? desktop(await box()) : phone)
  }
}

/** Scroll the list in the newest dialog to a share of its first stretch. */
const scrollList = (page: Stage['page'], distance: number) =>
  page.evaluate((distance) => {
    const list = [...document.querySelectorAll('[role=dialog] .grid.overflow-y-auto')].at(-1)
    list.scrollTop = distance
  }, distance)

export const tour: Record<string, (stage: Stage) => Promise<Clip>> = {
  /** Energy gauges, then every burst of the fight from left to right. */
  async energy(stage) {
    const { page, shape, step, settle, loadFonts, shoot, label } = stage
    await page.getByRole('button', { name: label('report.moreAnalysis') }).click()
    await settle(8)
    await page.getByRole('menuitem', { name: label('report.tabEnergy') }).click()
    await settle(4)
    await loadFonts()
    const from = await offset(stage, '.hud-gauges')
    const to = (await offset(stage, '.hud-lanes')) - 90
    const frames = 520
    for (let n = 0; n < frames; n++) {
      await scrollPage(page, from + (to - from) * between(n, 75, 135))
      await page.evaluate(
        (k) => {
          const lanes = document.querySelector('.hud-lanes')
          lanes.scrollLeft = k * (lanes.scrollWidth - lanes.clientWidth)
        },
        between(n, 170, 490),
      )
      await step(STEP)
      await shoot('energy', n, area[shape])
    }
    return { frames }
  },

  /** Replace Layla, a 4-star, with Citlali, a 5-star, and compare the two teams. */
  async swap(stage) {
    const { page, shape, step, settle, loadFonts, shoot, label } = stage
    await openTab(stage, 'report.tabCompare')
    await card(page, 3, 2).click()
    await settle(20)
    await page.evaluate(() =>
      document.querySelector<HTMLElement>('[role=dialog] .lab-tile:has(img[src*="Citlali"])').click(),
    )
    await settle(20)
    await page.evaluate(() => Object.assign(window, { pace: 300 }))
    await page
      .getByRole('button', { name: label('compare.reoptCompare') })
      .last()
      .click()
    const ready = () => page.evaluate(() => !!document.querySelector('.lab-verdict'))
    for (let i = 0; !(await ready()); i++) {
      if (i > 200) throw Error('The comparison did not finish')
      await step(STEP)
    }
    await loadFonts()
    const from = await offset(stage, '.lab-verdict')
    const frames = 400
    for (let n = 0; n < frames; n++) {
      await scrollPage(page, from + (shape === 'wide' ? 285 : 395) * between(n, 190, 250))
      await step(STEP)
      await shoot('swap', n, area[shape])
    }
    const verdict = await read(page, '.lab-verdict')
    // The film says that the 5-star is worse here.
    if (!/[-−]\d+\.\d%/.test(verdict)) throw Error(`The swap no longer lowers the damage: ${verdict}`)
    return { frames }
  },

  /** Race Odette's next upgrades against each other. */
  async upgrades(stage) {
    const { page, shape, step, settle, loadFonts, shoot, label } = stage
    await openTab(stage, 'report.tabUpgrades')
    await page.evaluate(() => Object.assign(window, { pace: 1000 }))
    await page.getByRole('button', { name: label('upgrade.runBtn', { count: 4 }) }).click()
    await settle(1)
    await loadFonts()
    // A desktop page is short enough to show the options and the race together.
    const from = (await offset(stage, '.mo-race')) - (shape === 'wide' ? 225 : 40)
    const ticks: number[] = []
    let cue = 0
    let after = 0
    let table = from
    for (let n = 0; n < 700 && after < 330; n++) {
      await scrollPage(page, from + (table - from) * between(after, 75, 135))
      await step(STEP)
      await shoot('upgrades', n, area[shape])
      const { done, won } = await page.evaluate(() => ({
        done:
          document.querySelectorAll('.mo-race-gain').length - document.querySelectorAll('.mo-race-gain small').length,
        won: !!document.querySelector('.mo-race .is-winner'),
      }))
      while (ticks.length < done) ticks.push(n)
      if (won) {
        cue ||= n
        if (!after) table = await offset(stage, 'table')
        after++
      }
    }
    // The film says that the weapon, the third variant, is worth the most per 5-star.
    const worth: number[] = await page.evaluate(() =>
      [...document.querySelectorAll('tbody tr')]
        .slice(1)
        .map((row) => parseFloat(row.textContent.match(/([-+][\d.]+)% *\//)?.[1])),
    )
    if (Math.max(...worth) !== worth[2]) throw Error(`The weapon is no longer the best upgrade: ${worth}`)
    const { y: top, height } = area[shape]
    const best = await page.evaluate(
      ([top, height]) => {
        const cells = [...document.querySelectorAll('tbody tr')[3].querySelectorAll('td')]
        const box = cells.find((cell) => /% *\//.test(cell.textContent)).getBoundingClientRect()
        return {
          x: box.x / innerWidth,
          y: (box.y - top) / height,
          w: box.width / innerWidth,
          h: box.height / height,
        }
      },
      [top, height] as const,
    )
    if (best.y + best.h > 1) throw Error('The best upgrade is below the picture')
    return { frames: cue + after, cue, ticks, best }
  },

  async picker(stage) {
    const { page, label } = stage
    await page
      .getByRole('button', { name: label('compose.title') })
      .first()
      .click()
    const picks = ['Mavuika', 'Citlali', 'Xilonen', 'Bennett']
    await dialog(stage, 'picker', 160, async (n) => {
      await scrollList(page, 2300 * between(n, 60, 260))
      const pick = picks[(n - 15) / 30]
      if (pick)
        await page.evaluate(
          (pick) => document.querySelector<HTMLElement>(`[role=dialog] .lab-tile:has(img[src*="${pick}"])`).click(),
          pick,
        )
    })
    const characters = Number((await read(page, '[role=dialog]')).match(/(\d{3})\s*(?:characters|名|位|个)/)?.[1])
    if (!characters) throw Error('The picker does not say how many characters there are')
    return { frames: 160, characters }
  },

  async constellations(stage) {
    const { page } = stage
    await card(page, 0, 1).click()
    await dialog(stage, 'constellations', 160, async (n) => {
      const level = (n - 15) / 15
      if (Number.isInteger(level) && level > 0 && level < 7)
        await page.evaluate((level) => {
          const slider = document.querySelector<HTMLInputElement>('[role=dialog] input[type=range]')
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, String(level))
          slider.dispatchEvent(new Event('input', { bubbles: true }))
        }, level)
    })
    return { frames: 160 }
  },

  async weapons(stage) {
    const { page, settle } = stage
    await card(page, 0, 1).click()
    await settle(20)
    await page.locator('[role=dialog] button:has(img[src*="weapons/"])').first().click()
    await dialog(stage, 'weapons', 160, (n) => scrollList(page, 1500 * between(n, 5, 200)))
    return { frames: 160 }
  },

  async importing(stage) {
    const { page, label } = stage
    await page
      .getByRole('button', { name: label('nav.importBuild') })
      .first()
      .click()
    await dialog(stage, 'importing', 160, async (n) => {
      if (n === 50) await page.getByText(label('import.uidSource')).click()
    })
    return { frames: 160 }
  },
}
