// Everything the film claims, read from the engine and the archived recording. Nothing here is typed in by hand.
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import audit from '../../examples/validation/audit.json' with { type: 'json' }
import catalog from '../../public/catalog.json' with { type: 'json' }
import { prepare } from '../../lib/config.ts'
import { evaluateScript, search } from '../../lib/node/engine.ts'
import { plans } from '../../lib/planner.ts'
import { initial } from '../../shared/team/settings.ts'
import { work } from './site.ts'

export const preset = '奥黛塔星扩散'
/** The film shows the first 16 seconds. A little more keeps the blocks moving in from the right. */
const FRAMES = 1000

const keys = { skill: 'E', burst: 'Q', attack: 'A' }

/** One block per turn on the field, labelled the way the app's timeline does. */
function turns(sample) {
  const blocks = []
  for (const { action, index, frame } of sample.actions) {
    if (action === 'swap') continue
    const last = blocks.at(-1)
    if (last?.member === index) last.keys.push(keys[action])
    else blocks.push({ member: index, from: frame, keys: [keys[action]] })
  }
  return blocks
    .map((block, i) => {
      const label: [string, number][] = []
      for (const key of block.keys) {
        if (!key) continue
        if (label.at(-1)?.[0] === key) label.at(-1)[1]++
        else label.push([key, 1])
      }
      return {
        member: block.member,
        from: block.from,
        to: blocks[i + 1]?.from ?? 3600,
        label: label.map(([key, n]) => (n > 1 ? `${key}×${n}` : key)).join(' '),
      }
    })
    .filter((block) => block.from < FRAMES)
}

const hits = (sample) =>
  sample.hits
    .filter((hit) => hit.frame < FRAMES && hit.index >= 0 && hit.index < 4)
    .map((hit) => ({ frame: hit.frame, member: hit.index, damage: Math.round(hit.damage), crit: !!hit.crit }))

const rotation = (best, sample) => ({ dps: best.dps, turns: turns(sample), hits: hits(sample) })

export async function writeData() {
  const input = initial(catalog, preset)
  const found: any = await search(input)
  if (found.failed.length) throw Error(JSON.stringify(found.failed))

  // The first rotation in the film is the best of the regular ones, as in scripts/compare-rotations.ts.
  const regular: any[] = plans(prepare(input).team).slice(0, 16)
  const same = (row) => regular.find((plan) => plan.driver === row.driver && plan.title === row.title)
  const script = same(found.ranking.find(same)).script
  const first: any = await evaluateScript(input, script)

  const base = rotation(first.best, first.sample)
  const best = rotation(found.best, found.sample)
  // The headline says the damage doubles. Stop if an engine change makes that untrue.
  if (best.dps < 2 * base.dps) throw Error(`${best.dps} is less than twice ${base.dps}. Change the headline first.`)

  // The long cut multiplies the hardest hit out. Every factor comes from the engine's own record of that hit.
  const hardest = found.sample.hits.reduce((a, b) => (b.damage > a.damage ? b : a))
  const { calc } = hardest
  const factors = {
    skill: calc.talent * calc.total_scaling,
    base: 1 + calc.react_base_dmg_bonus,
    bonus: 1 + calc.em_bonus + calc.react_bonus,
    resistance: calc.res_mod,
    crit: calc.is_crit ? 1 + calc.cd : 1,
  }
  const product = Object.values(factors).reduce((a, b) => a * b)
  if (Math.abs(product / hardest.damage - 1) > 1e-6 || hardest.index !== 0)
    throw Error(`The hardest hit no longer breaks down as the film shows it: ${product} for ${hardest.damage}`)

  const rows = audit.rows.map((row) => ({
    t: row.t ?? row.frame / 60,
    recorded: row.damage,
    simulated: row.raw,
    matched: row.status === 'matched',
  }))
  const data = {
    rotations: found.ranking.length,
    base,
    best,
    hardest: { damage: hardest.damage, attack: calc.total_scaling, talent: calc.talent, resistance: calc.res, factors },
    audit: {
      duration: audit.duration,
      recordedDps: audit.measuredDps,
      simulatedDps: audit.stages.at(-1).dps,
      hits: audit.expectedHits,
      rows,
    },
  }
  await mkdir(work, { recursive: true })
  await writeFile(resolve(work, 'data.json'), JSON.stringify(data))
  return data
}

export type FilmData = Awaited<ReturnType<typeof writeData>>
