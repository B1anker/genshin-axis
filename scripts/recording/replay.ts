// Run the engine for fit.ts with the gear from a calculator export.
import { existsSync, readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { prepare } from '../../lib/config.ts'
import { verifyRuntime } from '../../lib/node/axis.ts'
import { nativeRunner } from '../../lib/node/engine.ts'
import { parseSample } from '../../lib/sample.ts'
import { simulateWith } from '../../lib/simulation/runtime.ts'
import type { Simulate } from './fit.ts'

// The calculator's exported axis-team.txt, or a team in its JSON form. The
// rotation in the text is dropped, the recording supplies its own.
export function loadTeam(text: string, json: boolean) {
  const config = json ? prepare(JSON.parse(text)).base : text.replace(/^\s*active\s[\s\S]*$/m, '')
  const ids = [...config.matchAll(/^\s*(\w+) char /gm)].map((m) => m[1])
  if (ids.length !== 4 || !/^\s*options .*\bduration=\d+/m.test(config))
    throw Error('队伍文件应为计算器导出的 axis-team.txt，或含 team 的 JSON')
  // The video shows every burst that was cast, so its energy was there. Random
  // particles in the replay must not veto it.
  const base = config
    .replace(/\s+ignore_burst_energy=\w+/, '')
    .replace(/^\s*options /m, 'options ignore_burst_energy=true ')
  return { ids, base }
}

export function engine(file: string): { ids: string[]; simulate: Simulate } {
  if (!existsSync(file))
    throw Error(`找不到队伍文件 ${file}。先在计算器里按录像填好配装，计算后导出 axis-team.txt，再把它的路径填给 --team`)
  const { ids, base } = loadTeam(readFileSync(file, 'utf8'), extname(file) === '.json')
  const runtime = verifyRuntime()
  const runner = nativeRunner(runtime)
  return {
    ids,
    async simulate(script, seconds) {
      const config = base.replace(/\bduration=\d+/, 'duration=' + seconds) + '\n' + script
      const sample = parseSample(await simulateWith(runtime, runner, 'sample', config, 1))
      return {
        // Reactions are logged without an owner. Tags 17-29 are the engine's.
        hits: sample.hits.map((h) => ({ ...h, id: h.tag >= 17 && h.tag <= 29 ? 'reaction' : ids[h.index] })),
        actions: sample.actions.map((a) => ({ ...a, id: ids[a.index] })),
      }
    },
  }
}
