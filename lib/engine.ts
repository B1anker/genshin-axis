import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { verifyRuntime, type EngineRuntime, type RuntimeOptions } from './axis.ts'
import { evaluateScriptWith, searchWith, simulateWith, type SimulationRunner } from './simulation.ts'

export { summary } from './simulation.ts'

const run = promisify(execFile)

export function nativeRunner(engine: EngineRuntime, signal?: AbortSignal): SimulationRunner {
  return async (mode, config, firstSeed) => {
    const dir = await mkdtemp(join(tmpdir(), 'teyvat-'))
    try {
      await writeFile(join(dir, 'team.txt'), config)
      const args = firstSeed == null ? [mode] : [mode, String(firstSeed)]
      await run(engine.runner, args, { cwd: dir, timeout: 18000, signal, windowsHide: true })
      return JSON.parse(await readFile(join(dir, mode === 'replay' ? 'trace.json' : 'out.json'), 'utf8'))
    } catch (e) {
      if (signal?.aborted) throw signal.reason
      if (e.killed) throw Error('手法计算超时')
      const msg = (e.stderr || e.stdout || e.message || '').trim().split('\n').slice(0, 2).join(' ')
      throw Error(msg.slice(0, 260) || '引擎未返回结果，请检查配置')
    } finally {
      await rm(dir, { force: true, recursive: true })
    }
  }
}

export async function simulate(
  config: string,
  sample = false,
  signal?: AbortSignal,
  record = false,
  firstSeed?: number | string,
  runtime?: EngineRuntime,
  panel = false,
) {
  const engine = runtime ?? verifyRuntime()
  const mode = panel ? 'panel' : sample ? (record ? 'replay' : 'sample') : 'batch'
  return simulateWith(engine, nativeRunner(engine, signal), mode, config, firstSeed)
}

export async function search(
  input: any,
  signal?: AbortSignal,
  onProgress?: (ev: any) => void,
  runtimeOpts?: RuntimeOptions,
) {
  const runtime = verifyRuntime(runtimeOpts)
  return searchWith(runtime, nativeRunner(runtime, signal), input, signal, onProgress)
}

export async function evaluateScript(
  input: any,
  script: string,
  meta: { driver?: string; title?: string; order?: string[]; reason?: string; verified?: boolean } = {},
  signal?: AbortSignal,
  runtimeOpts?: RuntimeOptions,
) {
  const runtime = verifyRuntime(runtimeOpts)
  return evaluateScriptWith(runtime, nativeRunner(runtime, signal), input, script, meta, signal)
}
