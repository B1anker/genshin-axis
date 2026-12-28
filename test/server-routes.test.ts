import { afterAll, test } from 'bun:test'
import assert from 'node:assert/strict'
import { startAppServer } from '../server/app.ts'
import { isWasmOnly, optionsFromFlags } from '../server/options.ts'

const server = startAppServer({ wasmOnly: true }, 0)
const { origin } = server.url
afterAll(() => server.stop())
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

test('only images and fonts from public/ may be cached', async () => {
  const headers = async (path: string) => {
    const res = await get(path)
    assert.equal(res.status, 200, path)
    return [res.headers.get('content-type'), res.headers.get('cache-control')]
  }
  const day = 'private, max-age=86400'
  assert.deepEqual(await headers('/ui-asset-alegreya-sans-latin-800-normal.woff2'), ['font/woff2', day])
  assert.deepEqual(await headers('/index.html'), ['text/html; charset=utf-8', 'no-store'])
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

test('each start command selects native or browser WASM execution', () => {
  const choose = (line: string) => {
    const options = optionsFromFlags((name) => line.split(' ').includes('--' + name))
    return isWasmOnly(options) ? 'browser' : 'native'
  }
  assert.equal(choose(''), 'native')
  assert.equal(choose('--wasm'), 'browser')
  assert.equal(choose('--wasm-rust'), 'browser')
})
