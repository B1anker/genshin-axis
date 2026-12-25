import { afterAll, test } from 'bun:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { createAppServer } from '../server.ts'
import { isWasmOnly, optionsFromFlags, servesRustWasm } from '../server/options.ts'
import type { WasmParts } from '../lib/node/wasm.ts'

const server = createAppServer({ wasmOnly: true })
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
afterAll(() => {
  server.close()
})
const get = (path: string, init?: RequestInit) => fetch(origin + path, init)

test('validation files are served from their own folder and scripts download under their page name', async () => {
  for (const path of ['/video-policy.json', '/video-audit.json', '/video-energy.json', '/video-results.json'])
    assert.equal((await get(path)).headers.get('content-type'), 'application/json; charset=utf-8', path)
  for (const [path, file] of [
    ['/video-ice.txt', 'video-ice.txt'],
    ['/video-ice-adaptive.txt', 'video-ice-adaptive.txt'],
    ['/recording-team.txt', 'team.txt'],
  ]) {
    const res = await get(path)
    assert.equal(res.headers.get('content-disposition'), `attachment; filename="${file}"`)
    assert.match(await res.text(), /char lvl=/)
  }
  // Not a validation file, so the static route answers from public/.
  assert.equal((await get('/recording-team.json')).status, 200)
  assert.equal((await get('/recording-image.jpg')).status, 404)
})

test('unknown paths, inherited object keys and traversal all end in the same 404', async () => {
  for (const path of ['/nope.html', '/constructor', '/__proto__', '/%2e%2e/package.json', '/icons/none.png']) {
    const res = await get(path)
    assert.equal(res.status, 404, path)
    assert.deepEqual(await res.json(), { error: '地址无效' })
  }
  assert.equal((await get('/simulate')).status, 404)
  assert.equal((await get('/', { method: 'POST' })).status, 404)
  // A WASM-only server never starts a native simulation.
  const json = { 'Content-Type': 'application/json' }
  assert.equal((await get('/simulate', { method: 'POST', headers: json, body: '{}' })).status, 404)
})

test('each start command picks the engine for the server and for the page', () => {
  const choose = (line: string, split?: WasmParts) => {
    const options = optionsFromFlags((name) => line.split(' ').includes('--' + name), split)
    return [isWasmOnly(options) ? 'browser' : options.engine, servesRustWasm(options) ? 'rust' : 'go']
  }
  // [who runs simulations, which WASM the page gets]
  assert.deepEqual(choose(''), ['rust', 'rust'])
  assert.deepEqual(choose('--go'), ['go', 'go'])
  assert.deepEqual(choose('--wasm'), ['browser', 'rust'])
  assert.deepEqual(choose('--wasm-rust'), ['browser', 'rust'])
  assert.deepEqual(choose('--wasm --go'), ['browser', 'go'])
  assert.deepEqual(choose('--wasm-split', {} as WasmParts), ['browser', 'go'])
})
