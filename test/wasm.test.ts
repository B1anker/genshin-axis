import assert from 'node:assert/strict'
import { join } from 'node:path'
import { engineDir } from '../lib/node/axis.ts'
import { search } from '../lib/node/engine.ts'
import { initialPanel } from '../lib/node/panel.ts'
import formulaData from '../lib/formula-data.ts'
import { initialPanelWith } from '../lib/simulation/panel.ts'
import { searchWith } from '../lib/simulation/search.ts'
import { type SimulationRunner } from '../lib/simulation/runtime.ts'
import { wasmRuntime, wasmAsset } from '../lib/node/wasm.ts'
import { buildWasmParts } from '../scripts/wasm-parts.ts'
import { assemble, teamParts } from '../ui/src/engine/wasm-parts.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'

const input = {
  ...initial(catalog, '雷神国家队'),
  duration: 20,
  iterations: 8,
  driver: 'raidenshogun',
  firstSeed: '18446744073709551615',
}

declare const Go: new () => { importObject: WebAssembly.Imports; run(instance: WebAssembly.Instance): Promise<void> }
declare function axisRun(mode: string, config?: string, seed?: string): string

// Keep the compiler's glue globals and the resident Go runtime in a disposable worker.
interface Scenario {
  split?: boolean
  panelOnly?: ReturnType<typeof initial>
  checkJSON?: boolean
}

async function runWasm(bytes: ArrayBuffer, { split, panelOnly, checkJSON }: Scenario) {
  const runtime = wasmRuntime({})
  await import(join(engineDir(), 'wasm_exec.js'))
  const go = new Go()
  const { instance } = await WebAssembly.instantiate(bytes, go.importObject)
  void go.run(instance)
  assert.equal(JSON.parse(axisRun('version')).version, runtime.version)
  const run: SimulationRunner = async (mode, config, seed) => {
    const raw = JSON.parse(axisRun(mode, config, String(seed ?? '')))
    if (raw.error) throw Error(raw.error)
    return raw
  }
  if (!split || checkJSON) {
    // A shield that starts on the last frame has zero duration. protojson
    // quotes the non-finite mean but keeps explicitly present zero values.
    const config =
      'options iteration=8 duration=20 workers=1; target lvl=100 resist=0.1; ' +
      'layla char lvl=90/90 cons=0 talent=9,9,9; layla add weapon="dullblade" refine=1 lvl=1/20; ' +
      'active layla; wait(1180); layla skill;'
    const batch = await run('batch', config, '1')
    assert.equal(batch.config_file.trim(), config)
    assert.ok(batch.character_details[0].snapshot.length)
    assert.equal(batch.target_details[0].position.r, 1)
    assert.equal(batch.statistics.shields.effective.hp.normalized.mean, 'NaN')
    assert.deepEqual(batch.statistics.dps, { min: 0, max: 0, mean: 0, sd: 0, q1: 0, q2: 0, q3: 0, histogram: [8] })
    if (checkJSON) return null
  }
  const panel = await initialPanelWith(runtime, run, panelOnly ?? input)
  if (panelOnly) return { panel, result: null }
  const result = await searchWith(runtime, run, input)

  return { panel, result }
}

if (Bun.isMainThread) {
  const { test } = await import('bun:test')
  async function compare(bytes: ArrayBuffer, scenario: Scenario = {}) {
    const { checkJSON, panelOnly } = scenario
    const worker = new Worker(import.meta.path)
    try {
      const output = await new Promise<Awaited<ReturnType<typeof runWasm>>>((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data)
        worker.onerror = (e) => reject(e.error ?? Error(e.message))
        worker.postMessage({ bytes, scenario }, [bytes])
      })
      if (checkJSON) return
      const { panel, result } = output
      assert.deepEqual(panel.characters, (await initialPanel(panelOnly ?? input)).characters)
      if (panelOnly) return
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
  }

  test('WASM and native agree on opening stats, seeded rotation search and winning replay', async () => {
    await compare(await Bun.file(join(engineDir(), 'axis.wasm')).arrayBuffer())
  }, 30_000)

  test('split WASM assembles only the active party and preserves search and replay results', async () => {
    const build = buildWasmParts()
    const keys = teamParts(input)
    assert.equal(keys.length, 10) // 4 characters, 4 weapons, 2 distinct sets
    assert.deepEqual(teamParts({ team: [{ id: 'luminecryo', weapon: 'dullblade', sets: ['', ''] }] }), [
      'char-luminecryo',
      'shared-cryo',
      'shared-traveler',
      'weapon-dullblade',
    ])
    const paths = '/axis-parts/' + build.buildId + '/'
    const part = await wasmAsset({}, paths + keys[0] + '.bin', 'br', build)
    assert.equal(part.bytes, build.parts.get(keys[0]).br)
    await assert.rejects(wasmAsset({}, paths + 'unknown.bin', 'br', build))
    await assert.rejects(wasmAsset({}, '/axis-' + wasmRuntime({}).buildId + '.wasm', '', build))
    const base = build.parts.get('core').raw
    const pieces = keys.map((key) => build.parts.get(key).raw)
    assert.throws(() => assemble(base, [pieces[0], pieces[0]]), /重叠/)
    const formulas = { characters: {}, weapons: {} }
    const restored = assemble(base, pieces, formulas)
    const active = Buffer.from(restored.buffer)
    for (const needle of ['"key":"raidenshogun"', '"key":"engulfinglightning"', '0.39646,0.42873,0.461']) {
      assert.equal(base.includes(needle), false, needle)
      assert.ok(active.includes(needle), needle)
    }
    for (const needle of ['"key":"hutao"', '"key":"staffofhoma"']) assert.ok(!active.includes(needle))
    assert.deepEqual(Object.keys(formulas.characters).sort(), input.team.map((c) => c.id).sort())
    assert.deepEqual(formulas.characters['raidenshogun'], formulaData.characters.raidenshogun)
    assert.equal(formulas.weapons['staffofhoma'], undefined)
    await compare(restored.buffer, { split: true })

    // Spring's init reads shared growth stats. Calamity Queller itself
    // should remain unloaded, including its implementation and registration.
    const ice = initial(catalog, '冰神双冰双雷')
    const iceKeys = teamParts(ice)
    assert.ok(iceKeys.includes('weapon-torrentsofspring'))
    assert.ok(!iceKeys.includes('weapon-calamityqueller'))
    await compare(
      assemble(
        base,
        iceKeys.map((key) => build.parts.get(key).raw),
      ).buffer,
      { split: true, panelOnly: ice },
    )
    const shield = ['char-layla', 'weapon-dullblade'].map((key) => build.parts.get(key).raw)
    await compare(assemble(base, shield).buffer, { split: true, checkJSON: true })
  }, 120_000) // includes compiling the Go overlay on a cold cache
} else {
  self.onmessage = async ({ data: { bytes, scenario } }) => {
    const output = await runWasm(bytes, scenario)
    if (scenario.split && output?.result) {
      // No registration for absent gear or characters, including Faruzan
      // whose ability name is referenced by Xiangling.
      for (const [from, to] of [
        ['raidenshogun', 'faruzan'],
        ['engulfinglightning', 'staffofhoma'],
        ['emblemofseveredfate', 'gildeddreams'],
      ]) {
        const config = output.result.config.replaceAll(from, to)
        assert.match(JSON.parse(axisRun('panel', config)).error, /invalid character|unrecognized/)
      }
    }
    postMessage(output)
  }
}
