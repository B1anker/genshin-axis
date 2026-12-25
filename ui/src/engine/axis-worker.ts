import { evaluateScriptWith } from '@lib/simulation/fixed-script.ts'
import { initialPanelWith } from '@lib/simulation/panel.ts'
import { searchWith } from '@lib/simulation/search.ts'
import type { SimulationRunner, WasmRuntime } from '@lib/simulation/runtime.ts'
import { compileTeam } from './wasm-parts.ts'
import formulas from '@lib/active-formulas.ts'
import capabilities from '../../../engine/cmd/axis/capabilities.json' with { type: 'json' }
import { getLocale, translate } from '../lib/i18n/core'
import '../lib/locales/audit'

declare const Go: new () => {
  importObject: WebAssembly.Imports
  run(instance: WebAssembly.Instance): Promise<void>
}
declare function axisRun(mode: string, config?: string, seed?: string): string

interface RustAxisExports {
  memory: WebAssembly.Memory
  axis_alloc(len: number): number
  axis_free(ptr: number, len: number): void
  axis_run(modePtr: number, modeLen: number, cfgPtr: number, cfgLen: number, seed: bigint): number
  axis_result_ptr(): number
  axis_result_len(): number
  axis_result_free(): void
}

let invokeWasm: (mode: string, config?: string, seed?: string) => string = (mode, config, seed) =>
  axisRun(mode, config, seed)

function bindRustWasm(instance: WebAssembly.Instance) {
  const ex = instance.exports as unknown as RustAxisExports
  const enc = new TextEncoder()
  const dec = new TextDecoder()
  invokeWasm = (mode, config = '', seed = '') => {
    const mb = enc.encode(mode)
    const cb = enc.encode(config)
    const mp = ex.axis_alloc(mb.length)
    const cp = ex.axis_alloc(cb.length)
    new Uint8Array(ex.memory.buffer, mp, mb.length).set(mb)
    new Uint8Array(ex.memory.buffer, cp, cb.length).set(cb)
    const seedVal = seed ? BigInt(seed) : 1n
    const code = ex.axis_run(mp, mb.length, cp, cb.length, seedVal)
    const ptr = ex.axis_result_ptr()
    const len = ex.axis_result_len()
    const out = dec.decode(new Uint8Array(ex.memory.buffer, ptr, len))
    ex.axis_free(mp, mb.length)
    ex.axis_free(cp, cb.length)
    ex.axis_result_free()
    if (code !== 0) return JSON.stringify({ error: out })
    return out
  }
}

async function load(runtime: WasmRuntime, input: any, compiled?: WebAssembly.Module) {
  if (runtime.abi === 'rust') {
    let module = compiled
    if (!module) {
      const response = await fetch('/axis-rust-' + runtime.buildId + '.wasm')
      if (!response.ok) throw Error(translate(getLocale(), 'engine.worker.rebuildRustWasm'))
      const [m, snapshot] = await Promise.all([WebAssembly.compileStreaming(response), import('@lib/formula-data.ts')])
      Object.assign(formulas, snapshot.default)
      module = m
    }
    const instance = await WebAssembly.instantiate(module, {})
    bindRustWasm(instance)
    const info = JSON.parse(invokeWasm('version'))
    if (info.version !== runtime.version || JSON.stringify(info.capabilities) !== JSON.stringify(capabilities)) {
      throw Error(translate(getLocale(), 'engine.worker.versionMismatch'))
    }
    return module
  }
  const glue = '/wasm_exec-' + runtime.glueId + '.mjs'
  async function compile() {
    if (compiled) return compiled
    if (runtime.split) return compileTeam(runtime, input, formulas)
    const response = await fetch('/axis-' + runtime.buildId + '.wasm')
    if (!response.ok) throw Error(translate(getLocale(), 'engine.worker.rebuildWasm'))
    const [module, snapshot] = await Promise.all([
      WebAssembly.compileStreaming(response),
      import('@lib/formula-data.ts'),
    ])
    Object.assign(formulas, snapshot.default)
    return module
  }
  const [module] = await Promise.all([compile(), import(/* @vite-ignore */ glue)])
  const go = new Go()
  const instance = await WebAssembly.instantiate(module, go.importObject)
  // Go registers axisRun synchronously and keeps its event loop alive.
  go.run(instance).then(
    () => postMessage({ fatal: translate(getLocale(), 'engine.worker.exited') }),
    (err) => postMessage({ fatal: err.message }),
  )
  invokeWasm = (mode, config, seed) => axisRun(mode, config, seed)
  const info = JSON.parse(invokeWasm('version'))
  if (info.version !== runtime.version || JSON.stringify(info.capabilities) !== JSON.stringify(capabilities)) {
    throw Error(translate(getLocale(), 'engine.worker.versionMismatch'))
  }
  return module
}

const run: SimulationRunner = async (mode, config, seed) => {
  // Let panel previews be processed between candidates of a long search.
  if (mode !== 'panel') await new Promise((resolve) => setTimeout(resolve, 0))
  const raw = JSON.parse(invokeWasm(mode, config, seed == null ? '' : String(seed)))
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

type RunJob = (runtime: WasmRuntime, input: any, module: WebAssembly.Module, id: number) => Promise<any>
const jobs: Record<string, RunJob> = {
  batch: (_runtime, { config, seed }) => run('batch', config, seed),
  panel: (runtime, input) => initialPanelWith(runtime, run, input),
  evaluate: (runtime, { input, script, ...info }) => evaluateScriptWith(runtime, run, input, script, info),
  simulate: (runtime, input, module, id) => search(runtime, module, input, id),
}

let ready: Promise<WebAssembly.Module>
self.onmessage = async ({ data: { id, runtime, job, input, module } }) => {
  let compiled: WebAssembly.Module
  try {
    compiled = await (ready ??= load(runtime, input, module))
  } catch (err) {
    postMessage({ fatal: translate(getLocale(), 'engine.worker.loadFailed', { message: err.message }) })
    return
  }
  try {
    postMessage({ id, result: await jobs[job](runtime, input, compiled, id) })
  } catch (err) {
    postMessage({ id, error: err.message })
  }
}
