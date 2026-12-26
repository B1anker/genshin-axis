import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { engineDir } from '../lib/node/axis.ts'
import { wasmRuntime } from '../lib/node/wasm.ts'
import { verifiedRust } from '../scripts/rust-build.ts'
import { replay } from '../scripts/rust-replay.ts'
import { bindRust } from '../scripts/rust-validation.ts'
import { createAppServer } from '../server.ts'
import { createWasmClient } from '../ui/src/engine/wasm-client.ts'
import { combatRegressions } from './combat-regressions.ts'

test('WASM runtime reports a missing build stamp with the build command', () => {
  const root = mkdtempSync(join(tmpdir(), 'axis-rust-missing-'))
  try {
    assert.throws(() => wasmRuntime({ engineRoot: root }), /bun run build:rust/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

function fakeClient() {
  const workers: any[] = []
  const client = createWasmClient(wasmRuntime({}), () => {
    const worker = {
      requests: [] as any[],
      stopped: false,
      onmessage: (_: any) => {},
      postMessage(request: any) {
        this.requests.push(request)
      },
      terminate() {
        this.stopped = true
      },
    }
    workers.push(worker)
    return worker as unknown as Worker
  })
  return { workers, client }
}

test('WASM client starts on demand, shares one worker and recovers from cancellation and failed loads', async () => {
  const { workers, client } = fakeClient()
  const cancel = new AbortController()
  const signal = new AbortController().signal
  assert.equal(workers.length, 0)
  const panel = client.panel({}, signal)
  const search = client.simulate({}, cancel.signal, undefined)
  assert.equal(workers.length, 1)
  const [first, second] = workers[0].requests
  assert.deepEqual([first.job, second.job], ['panel', 'simulate'])
  cancel.abort()
  await assert.rejects(search, { name: 'AbortError' })
  assert.equal(workers[0].stopped, true)
  assert.deepEqual(workers[1].requests, [first])
  workers[0].onmessage({ data: { id: first.id, result: 'stale' } })
  workers[1].onmessage({ data: { id: first.id, result: 'ready' } })
  assert.equal(await panel, 'ready')
  const failed = client.panel({}, signal)
  workers[1].onmessage({ data: { fatal: 'load error' } })
  await assert.rejects(failed, /load error/)
  const retry = client.panel({}, signal)
  workers[2].onmessage({ data: { id: workers[2].requests[0].id, result: 'ok' } })
  assert.equal(await retry, 'ok')
})

test('WASM-only server needs no native program, serves verified assets lazily and runs regressions', async () => {
  const root = mkdtempSync(join(tmpdir(), 'axis-rust-browser-'))
  const server = createAppServer({ engineRoot: root, wasmOnly: true })
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = 'http://127.0.0.1:' + (server.address() as any).port
    const copy = (file: string) => copyFileSync(join(engineDir(), file), join(root, file))
    assert.equal((await fetch(base + '/runtime.json')).status, 503)
    copy('rust-wasm.json')
    const info = (await (await fetch(base + '/runtime.json')).json()) as any
    assert.equal(info.mode, 'wasm')
    assert.equal(info.buildId, wasmRuntime({}).buildId)
    assert.equal(JSON.stringify(info).includes(root), false)
    for (const job of ['/simulate', '/panel']) {
      assert.equal((await fetch(base + job, { method: 'POST' })).status, 404)
    }
    const binary = base + '/axis-rust-' + info.buildId + '.wasm'
    const get = (encoding: string) => fetch(binary, { headers: { 'Accept-Encoding': encoding } })
    assert.equal((await get('br')).status, 404)
    copy('axis-rust.wasm.br')
    const compressed = await get('gzip, br')
    assert.equal(compressed.headers.get('content-type'), 'application/wasm')
    assert.equal(compressed.headers.get('content-encoding'), 'br')
    assert.match(compressed.headers.get('cache-control') ?? '', /immutable/)
    const rawBytes = await compressed.bytes()
    assert.equal(createHash('sha256').update(rawBytes).digest('hex'), info.buildId)
    assert.equal((await get('gzip, br;q=0')).status, 404)
    assert.equal((await fetch(binary.replace(info.buildId, '0'.repeat(64)))).status, 404)
    writeFileSync(join(root, 'axis-rust.wasm.br'), 'corrupt')
    assert.equal((await get('br')).status, 404)

    // Use the actual module served by the app for all calls.
    const { instance } = await WebAssembly.instantiate(rawBytes, {})
    const call = bindRust(instance)
    const ver = call('version')
    assert.equal(ver.version, info.wasm.version)
    const cfg = readFileSync(join(import.meta.dir, '..', 'docs/engine/inputs/01.txt'), 'utf8')
    const panel = call('panel', cfg)
    assert.equal(panel.character_details.length, 4)
    for (const scenario of combatRegressions) {
      scenario.check(call('replay', scenario.config, BigInt(scenario.seed)))
    }
    const bloom = readFileSync(join(import.meta.dir, '..', 'docs/engine/inputs/03.txt'), 'utf8')
    const stats = call('batch', bloom).statistics
    assert.equal(stats.iterations, 160)
    // Reactions count on trigger, even if the last projectiles land after the simulation.
    const native = verifiedRust()
    let triggers = 0
    for (let seed = 1; seed <= stats.iterations; seed++) {
      const result = await replay(native.path, bloom, seed)
      if (result.kind !== 'ok') throw Error(result.reason)
      triggers += result.trace.logs.filter(
        (e: any) => e.event === 'element' && e.char_index === 2 && e.msg === 'hyperbloom triggered',
      ).length
    }
    // Fixed rotation regression with six-second ordinary cores, also covered
    // at the reaction boundary by axis-kits/tests/dendro_core.rs.
    assert.equal(triggers, 8101)
    assert.ok(Math.abs(stats.source_reactions[2].sources.hyperbloom.mean * stats.iterations - triggers) < 1e-8)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(root, { recursive: true, force: true })
  }
}, 120_000)
