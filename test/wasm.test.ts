import assert from 'node:assert/strict'
import { join } from 'node:path'
import { engineDir } from '../lib/node/axis.ts'
import { search } from '../lib/node/engine.ts'
import { initialPanel } from '../lib/node/panel.ts'
import { initialPanelWith } from '../lib/simulation/panel.ts'
import { searchWith } from '../lib/simulation/search.ts'
import type { SimulationRunner } from '../lib/simulation/runtime.ts'
import { wasmRuntime } from '../lib/node/wasm.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'

const input = {
  ...initial(catalog, '雷神国家队'),
  duration: 20,
  iterations: 8,
  driver: 'raidenshogun',
  firstSeed: '18446744073709551615',
}

interface RustAxisExports {
  memory: WebAssembly.Memory
  axis_alloc(len: number): number
  axis_free(ptr: number, len: number): void
  axis_run(modePtr: number, modeLen: number, cfgPtr: number, cfgLen: number, seed: bigint): number
  axis_result_ptr(): number
  axis_result_len(): number
  axis_result_free(): void
}

async function runWasm(bytes: ArrayBuffer) {
  const runtime = wasmRuntime({})
  const { instance } = await WebAssembly.instantiate(bytes, {})
  const ex = instance.exports as unknown as RustAxisExports
  const enc = new TextEncoder()
  const dec = new TextDecoder()
  const invoke = (mode: string, config = '', seed = '') => {
    const mb = enc.encode(mode)
    const cb = enc.encode(config)
    const mp = ex.axis_alloc(mb.length)
    const cp = ex.axis_alloc(cb.length)
    new Uint8Array(ex.memory.buffer, mp, mb.length).set(mb)
    new Uint8Array(ex.memory.buffer, cp, cb.length).set(cb)
    const seedVal = seed ? BigInt(seed) : 1n
    const code = ex.axis_run(mp, mb.length, cp, cb.length, seedVal)
    const out = dec.decode(new Uint8Array(ex.memory.buffer, ex.axis_result_ptr(), ex.axis_result_len()))
    ex.axis_free(mp, mb.length)
    ex.axis_free(cp, cb.length)
    ex.axis_result_free()
    if (code !== 0) return JSON.stringify({ error: out })
    return out
  }

  assert.equal(JSON.parse(invoke('version')).version, runtime.version)
  const run: SimulationRunner = async (mode, config, seed) => {
    const raw = JSON.parse(invoke(mode, config, seed == null ? '' : String(seed)))
    if (raw.error) throw Error(raw.error)
    return raw
  }

  // A shield that starts on the last frame has zero duration.
  const config =
    'options iteration=8 duration=20 workers=1; target lvl=100 resist=0.1; ' +
    'layla char lvl=90/90 cons=0 talent=9,9,9; layla add weapon="dullblade" refine=1 lvl=1/20; ' +
    'active layla; wait(1180); layla skill;'
  const batch = await run('batch', config, '1')
  assert.equal(batch.config_file.trim(), config)
  assert.ok(batch.character_details[0].snapshot.length)
  assert.equal(batch.target_details[0].position.r, 1)
  assert.equal(batch.statistics.iterations, 8)
  assert.deepEqual(batch.statistics.dps, { min: 0, max: 0, mean: 0, sd: 0, q1: 0, q2: 0, q3: 0, histogram: [8] })

  const panel = await initialPanelWith(runtime, run, input)
  const result = await searchWith(runtime, run, input)
  return { panel, result }
}

if (Bun.isMainThread) {
  const { test } = await import('bun:test')
  test('WASM and native agree on opening stats, seeded rotation search and winning replay', async () => {
    const bytes = await Bun.file(join(engineDir(), 'axis-rust.wasm')).arrayBuffer()
    const worker = new Worker(import.meta.path)
    try {
      const output = await new Promise<Awaited<ReturnType<typeof runWasm>>>((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data)
        worker.onerror = (e) => reject(e.error ?? Error(e.message))
        worker.postMessage({ bytes }, [bytes])
      })
      const { panel, result } = output
      assert.deepEqual(panel.characters, (await initialPanel(input)).characters)
      const native = await search(input)
      assert.equal(result.engineMode, 'wasm')
      assert.equal(result.buildId, wasmRuntime({}).buildId)
      assert.equal(result.sourceVersion, native.sourceVersion)
      assert.deepEqual(result.failed, [])
      assert.equal(result.config, native.config)
      assert.ok(Math.abs(result.best.dps - native.best.dps) < 1e-6)
      assert.equal(result.sample.seed, '11') // uint64 wraps after the first trial
      assert.deepEqual(result.sample.actions, native.sample.actions)
      assert.equal(result.sample.hits.length, native.sample.hits.length)
      assert.ok(Math.abs(result.sample.totalDamage - native.sample.totalDamage) < 1e-6)
    } finally {
      worker.terminate()
    }
  }, 30_000)
} else {
  self.onmessage = async ({ data: { bytes } }) => {
    postMessage(await runWasm(bytes))
  }
}
