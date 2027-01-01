// Run the engine for fit.ts with the gear from a team or account export.
import { existsSync, readFileSync } from 'node:fs'
import { prepare } from '../../lib/config.ts'
import { verifyRuntime } from '../../lib/node/axis.ts'
import { nativeRunner } from '../../lib/node/engine.ts'
import { loadEquipment } from '../../lib/node/equipment.ts'
import { parseSample } from '../../lib/sample.ts'
import { simulateWith } from '../../lib/simulation/runtime.ts'
import { parseImport } from '../../shared/team/importer.ts'
import { initial } from '../../shared/team/settings.ts'
import { verifiedRust } from '../rust-build.ts'
import type { Simulate } from './fit.ts'

export interface Team {
  ids: string[]
  base: string
  notes: string[] // what the file left open
}
// Takes the members seen in the video, in party order.
export type PickTeam = (party: { id: string; name: string }[]) => Team

export interface TeamOptions {
  enemyCount?: number
  enemyRes?: number // percentage, e.g. 10 = 10%, 50 = 50%
}

const RES_ELEMENTS = ['pyro', 'hydro', 'electro', 'cryo', 'dendro', 'anemo', 'geo', 'physical'] as const

function applyTargetOverrides(config: string, options?: TeamOptions): string {
  let out = config
  if (options?.enemyRes !== undefined) {
    const val = String(+(options.enemyRes / 100).toFixed(4))
    out = out.replace(/^(\s*target\b[^\n;]*);/gm, (line) => {
      let updated = line
      for (const el of RES_ELEMENTS) {
        updated = updated.replace(new RegExp(`\\b${el}=-?[\\d.]+`, 'g'), `${el}=${val}`)
      }
      return updated
    })
  }
  if (options?.enemyCount !== undefined && options.enemyCount > 1) {
    const targetLines = out.match(/^\s*target\b[^\n;]*;/gm) ?? []
    if (targetLines.length === 1) {
      const base = targetLines[0]
      const extra = Array.from({ length: options.enemyCount - 1 }, (_, i) => {
        const x = ((i + 1) * 1.5).toFixed(1)
        return base.replace(/\bpos=[^\s;]+/, `pos=${x},0`)
      })
      out = out.replace(base, [base, ...extra].join('\n'))
    }
  }
  return out
}

// Accepts the calculator's axis-team.txt, a team in its JSON form, and whatever
// the calculator can import. The last kind may hold a whole account.
export function loadTeam(text: string, enemyLevel = 110, options?: TeamOptions): PickTeam {
  const json = text.trimStart().startsWith('{') ? JSON.parse(text) : null
  // The rotation in the text is dropped, the recording supplies its own.
  const config = json?.team ? prepare(json).base : text.replace(/^\s*active\s[\s\S]*$/m, '')
  const ids = [...config.matchAll(/^\s*(\w+) char /gm)].map((m) => m[1])
  if (ids.length === 4 && /^\s*options .*\bduration=\d+/m.test(config)) {
    const team = { ids, base: applyTargetOverrides(ignoreEnergy(config), options), notes: [] as string[] }
    return (party) => {
      const stray = party.find((p) => !ids.includes(p.id))
      if (stray) throw Error(`队伍文件里没有 ${stray.name}，请核对 --team`)
      return team
    }
  }

  const { catalog } = loadEquipment()
  const { characters, globalWarnings } = parseImport(json ?? text, catalog)
  return (party) => {
    const members = party.map((p) => {
      const found = characters.find((c) => c.id === p.id)
      if (!found) throw Error(`队伍文件里没有 ${p.name}，请核对 --team`)
      return found
    })
    if (members.length !== 4) throw Error(`录像里只认出 ${members.length} 名角色，无法从文件中选出队伍`)
    const settings = initial(catalog)
    const enemyRes =
      options?.enemyRes !== undefined
        ? Object.fromEntries(RES_ELEMENTS.map((el) => [el, options.enemyRes]))
        : settings.enemy.res
    const { base } = prepare({
      ...settings,
      driver: '',
      delay: 6, // swap time measured on the recording this was checked with
      team: members.map((m) => m.build),
      enemy: {
        ...settings.enemy,
        level: enemyLevel,
        count: options?.enemyCount ?? 1,
        particles: 0,
        res: enemyRes,
      },
    })
    return {
      ids: party.map((p) => p.id),
      base: ignoreEnergy(base),
      notes: [...globalWarnings, ...members.flatMap((m) => m.warnings.map((w) => `${m.name}：${w}`))],
    }
  }
}

// The video shows every burst that was cast, so its energy was there. Random
// particles in the replay must not veto it.
const ignoreEnergy = (config: string) =>
  config.replace(/\s+ignore_burst_energy=\w+/, '').replace(/^\s*options /m, 'options ignore_burst_energy=true ')

export function engine(file: string, enemyLevel?: number, options?: TeamOptions) {
  if (!existsSync(file))
    throw Error(`找不到队伍文件 ${file}。先在计算器里按录像填好配装，计算后导出 axis-team.txt，再把它的路径填给 --team`)
  const pick = loadTeam(readFileSync(file, 'utf8'), enemyLevel, options)
  verifiedRust() // also refuses a build older than the source
  const runtime = verifyRuntime()
  const runner = nativeRunner(runtime)
  return (party: Parameters<PickTeam>[0]): Team & { simulate: Simulate } => {
    const team = pick(party)
    const { ids, base } = team
    return {
      ...team,
      async simulate(script, seconds) {
        const config = base.replace(/\bduration=\d+/, 'duration=' + seconds) + '\n' + script
        // Rust logs hits in replay mode only.
        const sample = parseSample(await simulateWith(runtime, runner, 'replay', config, 1))
        return {
          // Reactions are logged without an owner, except for blooms. Tags 17-29 are the engine's.
          hits: sample.hits.map((h) => ({
            ...h,
            id: h.tag >= 17 && h.tag <= 29 && h.ability !== 'bloom' ? 'reaction' : ids[h.index],
          })),
          actions: sample.actions.map((a) => ({ ...a, id: ids[a.index] })),
        }
      },
    }
  }
}
