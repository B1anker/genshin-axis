import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { engineDir } from '../lib/node/axis.ts'
import { rustWasmRuntime, wasmRuntime } from '../lib/node/wasm.ts'
import { createAppServer } from '../server.ts'
import { createWasmClient } from '../ui/src/engine/wasm-client.ts'
import { combatRegressions } from './combat-regressions.ts'

test('WASM-only server needs no native program, serves verified assets lazily and rejects stale URLs', async () => {
  const root = mkdtempSync(join(tmpdir(), 'axis-browser-'))
  const server = createAppServer({ engineRoot: root, wasmOnly: true })
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = 'http://127.0.0.1:' + (server.address() as any).port
    const copy = (file) => copyFileSync(join(engineDir(), file), join(root, file))
    assert.equal((await fetch(base + '/runtime.json')).status, 503)
    copy('wasm.json')
    const info = (await (await fetch(base + '/runtime.json')).json()) as any
    assert.equal(info.mode, 'wasm')
    assert.equal(info.buildId, wasmRuntime({}).buildId)
    assert.equal(JSON.stringify(info).includes(root), false)
    for (const job of ['/simulate', '/panel']) {
      assert.equal((await fetch(base + job, { method: 'POST' })).status, 404)
    }
    const glue = base + '/wasm_exec-' + info.wasm.glueId + '.mjs'
    const binary = base + '/axis-' + info.buildId + '.wasm'
    const get = (encoding) => fetch(binary, { headers: { 'Accept-Encoding': encoding } })
    assert.equal((await get('br')).status, 404)
    copy('wasm_exec.js')
    assert.equal((await fetch(glue)).status, 200)
    writeFileSync(join(root, 'wasm_exec.js'), 'corrupt')
    assert.equal((await fetch(glue)).status, 404)
    copy('axis.wasm.br')
    const compressed = await get('gzip, br')
    assert.equal(compressed.headers.get('content-type'), 'application/wasm')
    assert.equal(compressed.headers.get('content-encoding'), 'br')
    assert.match(compressed.headers.get('cache-control'), /immutable/)
    assert.equal(
      createHash('sha256')
        .update(await compressed.bytes())
        .digest('hex'),
      info.buildId,
    )
    assert.equal((await get('gzip, br;q=0')).status, 404)
    assert.equal((await fetch(binary.replace(info.buildId, '0'.repeat(64)))).status, 404)
    writeFileSync(join(root, 'axis.wasm.br'), 'corrupt')
    assert.equal((await get('br')).status, 404)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    rmSync(root, { recursive: true, force: true })
  }
})

test('Rust WASM runtime reports a missing build stamp with the build command', () => {
  const root = mkdtempSync(join(tmpdir(), 'axis-rust-missing-'))
  try {
    assert.throws(() => rustWasmRuntime({ engineRoot: root }), /bun run build:rust/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

function fakeClient(split = false) {
  const workers = []
  const client = createWasmClient({ ...wasmRuntime({}), split }, () => {
    const worker = {
      requests: [],
      stopped: false,
      postMessage(request) {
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

test('split WASM reuses matching parts and retires superseded workers only after their last job', async () => {
  const { workers, client } = fakeClient(true)
  const signal = new AbortController().signal
  const raiden = {
    id: 'raidenshogun',
    weapon: 'engulfinglightning',
    sets: ['emblemofseveredfate', 'emblemofseveredfate'],
  }
  const support = { id: 'xingqiu', weapon: 'favoniussword', sets: ['', ''] }
  const cancel = new AbortController()
  const search = client.simulate({ team: [raiden, support] }, cancel.signal, undefined)
  const panel = client.panel({ team: [support, { ...raiden, cons: 2, level: 80 }] }, signal)
  assert.equal(workers.length, 1)
  const gear = { ...raiden, weapon: 'thecatch' }
  const preview = client.panel({ team: [gear, support] }, signal)
  assert.equal(workers.length, 2)
  assert.equal(workers[0].stopped, false)
  workers[0].onmessage({ data: { id: workers[0].requests[1].id, result: 'panel' } })
  assert.equal(await panel, 'panel')
  assert.equal(workers[0].stopped, false)
  cancel.abort()
  await assert.rejects(search, { name: 'AbortError' })
  assert.equal(workers[0].stopped, true)
  assert.equal(workers[1].stopped, false)
  workers[1].onmessage({ data: { id: workers[1].requests[0].id, result: 'preview' } })
  assert.equal(await preview, 'preview')
  const newSet = client.panel({ team: [{ ...gear, sets: ['', ''] }, support] }, signal)
  assert.equal(workers[1].stopped, true)
  workers[2].onmessage({ data: { fatal: 'missing part' } })
  await assert.rejects(newSet, /missing part/)
})

test.skipIf(!existsSync(join(engineDir(), 'rust-wasm.json')))(
  'Rust WASM serves verified assets and runs panel, combat regressions and batch statistics',
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'axis-rust-browser-'))
    const server = createAppServer({ engineRoot: root, wasmRust: true })
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const base = 'http://127.0.0.1:' + (server.address() as any).port
      const copy = (file: string) => copyFileSync(join(engineDir(), file), join(root, file))
      assert.equal((await fetch(base + '/runtime.json')).status, 503)
      copy('rust-wasm.json')
      const info = (await (await fetch(base + '/runtime.json')).json()) as any
      assert.equal(info.mode, 'wasm')
      assert.equal(info.wasm.abi, 'rust')
      assert.equal(info.buildId, rustWasmRuntime({}).buildId)
      const binary = base + '/axis-rust-' + info.buildId + '.wasm'
      const get = (encoding: string) => fetch(binary, { headers: { 'Accept-Encoding': encoding } })
      assert.equal((await get('br')).status, 404)
      copy('axis-rust.wasm.br')
      const compressed = await get('gzip, br')
      assert.equal(compressed.headers.get('content-type'), 'application/wasm')
      assert.equal(compressed.headers.get('content-encoding'), 'br')
      const rawBytes = await compressed.bytes()
      assert.equal(createHash('sha256').update(rawBytes).digest('hex'), info.buildId)
      assert.equal((await fetch(binary.replace(info.buildId, '0'.repeat(64)))).status, 404)
      writeFileSync(join(root, 'axis-rust.wasm.br'), 'corrupt')
      assert.equal((await get('br')).status, 404)

      // Use the actual module served by the app for all calls.
      const { instance } = await WebAssembly.instantiate(rawBytes, {})
      const ex = instance.exports as any
      const enc = new TextEncoder()
      const dec = new TextDecoder()
      const call = (mode: string, cfg = '', seed = 1n) => {
        const mb = enc.encode(mode)
        const cb = enc.encode(cfg)
        const mp = ex.axis_alloc(mb.length)
        const cp = ex.axis_alloc(cb.length)
        new Uint8Array(ex.memory.buffer, mp, mb.length).set(mb)
        new Uint8Array(ex.memory.buffer, cp, cb.length).set(cb)
        const code = ex.axis_run(mp, mb.length, cp, cb.length, seed)
        const out = dec.decode(new Uint8Array(ex.memory.buffer, ex.axis_result_ptr(), ex.axis_result_len()))
        ex.axis_free(mp, mb.length)
        ex.axis_free(cp, cb.length)
        ex.axis_result_free()
        assert.equal(code, 0, out)
        return JSON.parse(out)
      }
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
      assert.ok(Math.abs(stats.source_reactions[2].sources.hyperbloom.mean * stats.iterations - 7075) < 1e-8)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      rmSync(root, { recursive: true, force: true })
    }
  },
  60_000,
)
