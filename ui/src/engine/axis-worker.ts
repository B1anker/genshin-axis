import { initialPanelWith, searchWith, type SimulationRunner } from '../../../lib/simulation.ts'
import type { WasmRuntime } from '../../../lib/wasm.ts'
import { compileTeam } from './wasm-parts.ts'
import formulas from '../../../lib/active-formulas.ts'
import capabilities from '../../../engine/cmd/axis/capabilities.json' with { type: 'json' }

declare const Go: new () => {
  importObject: WebAssembly.Imports
  run(instance: WebAssembly.Instance): Promise<void>
}
declare function axisRun(mode: string, config?: string, seed?: string): string

async function load(runtime: WasmRuntime, input: any, compiled?: WebAssembly.Module) {
  const glue = '/wasm_exec-' + runtime.glueId + '.mjs'
  async function compile() {
    if (compiled) return compiled
    if (runtime.split) return compileTeam(runtime, input, formulas)
    const response = await fetch('/axis-' + runtime.buildId + '.wasm')
    if (!response.ok) throw Error('请重新构建 WASM 并刷新页面')
    const [module, snapshot] = await Promise.all([
      WebAssembly.compileStreaming(response),
      import('../../../lib/formula-data.ts'),
    ])
    Object.assign(formulas, snapshot.default)
    return module
  }
  const [module] = await Promise.all([compile(), import(/* @vite-ignore */ glue)])
  const go = new Go()
  const instance = await WebAssembly.instantiate(module, go.importObject)
  // Go registers axisRun synchronously and keeps its event loop alive.
  go.run(instance).then(
    () => postMessage({ fatal: 'WASM 引擎已退出' }),
    (err) => postMessage({ fatal: err.message }),
  )
  const info = JSON.parse(axisRun('version'))
  if (info.version !== runtime.version || JSON.stringify(info.capabilities) !== JSON.stringify(capabilities)) {
    throw Error('WASM 版本或能力表不匹配，请刷新页面')
  }
  return module
}

const run: SimulationRunner = async (mode, config, seed) => {
  // Let panel previews be processed between candidates of a long search.
  if (mode !== 'panel') await new Promise((resolve) => setTimeout(resolve, 0))
  const raw = JSON.parse(axisRun(mode, config, seed == null ? '' : String(seed)))
  if (raw.error) throw Error(raw.error)
  return raw
}

// Each runner gets one candidate at a time from the shared optimizer. Share
// compiled code, but keep Go heaps independent and release them after search.
function batchRunner(w: Worker, runtime: WasmRuntime, module: WebAssembly.Module): SimulationRunner {
  let disabled = false
  return async (mode, config, seed) => {
    if (disabled) return run(mode, config, seed)
    return new Promise((resolve, reject) => {
      const fallback = () => {
        disabled = true
        w.terminate()
        resolve(run(mode, config, seed))
      }
      w.onerror = fallback
      w.onmessageerror = fallback
      w.onmessage = ({ data }) => {
        if (data.fatal) fallback()
        else if (data.error) reject(Error(data.error))
        else resolve(data.result)
      }
      try {
        w.postMessage({ job: 'batch', runtime, module, input: { config, seed } })
      } catch {
        fallback()
      }
    })
  }
}

async function search(runtime: WasmRuntime, module: WebAssembly.Module, input: any, id: number) {
  const runners = [run]
  const helpers: Worker[] = []
  // Small jobs cost less than starting more Go runtimes.
  const cores = navigator.hardwareConcurrency || 1
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const parallel = typeof Worker !== 'undefined' && cores >= 4 && (!memory || memory >= 4)
  try {
    if (parallel && (input.deep || input.iterations > 8)) {
      for (let i = 1; i < Math.min(3, Math.floor(cores / 2)); i++) {
        let helper: Worker
        try {
          helper = new Worker(self.location.href, { type: 'module' })
        } catch {
          break
        }
        helpers.push(helper)
        runners.push(batchRunner(helper, runtime, module))
      }
    }
    return await searchWith(runtime, run, input, undefined, (progress) => postMessage({ id, progress }), runners)
  } finally {
    for (const worker of helpers) worker.terminate()
  }
}

let ready: Promise<WebAssembly.Module>
self.onmessage = async ({ data: { id, runtime, job, input, module } }) => {
  let compiled: WebAssembly.Module
  try {
    compiled = await (ready ??= load(runtime, input, module))
  } catch (err) {
    postMessage({ fatal: 'WASM 引擎加载失败，' + err.message })
    return
  }
  try {
    const result =
      job === 'batch'
        ? await run('batch', input.config, input.seed)
        : job === 'panel'
          ? await initialPanelWith(runtime, run, input)
          : await search(runtime, compiled, input, id)
    postMessage({ id, result })
  } catch (err) {
    postMessage({ id, error: err.message })
  }
}
