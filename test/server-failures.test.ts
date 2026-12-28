import { afterAll, spyOn, test } from 'bun:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, startAppServer } from '../server/app.ts'

const engineRoot = mkdtempSync(join(tmpdir(), 'axis-failures-'))
const folder = join(engineRoot, 'recordings', 'clip')
mkdirSync(folder, { recursive: true })
writeFileSync(join(folder, 'log.json'), '{"hits":[]}')

const server = startAppServer({ wasmOnly: true, engineRoot }, 0)
const { port } = server
afterAll(() => {
  void server.stop()
  rmSync(engineRoot, { recursive: true })
})

/** Send bytes fetch() would refuse to. `leave` hangs up without waiting for an answer. */
function raw(head: string, { body = '', leave = false } = {}) {
  return new Promise<string>((resolve, reject) => {
    let answer = ''
    const socket = connect(port, '127.0.0.1', () => {
      socket.write(`${head}\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n${body}`, () => {
        if (leave) setTimeout(() => socket.destroy(), 50)
      })
    })
    socket.on('data', (chunk) => (answer += chunk))
    socket.on('close', () => resolve(answer))
    socket.on('error', reject)
  })
}
const alive = async () => (await fetch(`http://127.0.0.1:${port}/sets.json`)).status

test('an odd request target gets an answer and leaves the server running', async () => {
  // Any web page can ask for this one with an <img>.
  assert.match(await raw('GET // HTTP/1.1'), /^HTTP\/1\.1 404 /)
  assert.match(await raw('GET //example.com/sets.json HTTP/1.1'), /^HTTP\/1\.1 404 /)
  assert.match(await raw('GET /%zz HTTP/1.1'), /^HTTP\/1\.1 404 /)
  assert.match(await raw('GET * HTTP/1.1'), /^HTTP\/1\.1 400 /)
  assert.equal(await alive(), 200)
})

test('leaving while a review is being sent saves nothing and leaves the server running', async () => {
  const head = 'POST /recordings/review?name=clip HTTP/1.1\r\nContent-Type: application/json\r\nContent-Length: 900'
  const log = spyOn(console, 'error').mockImplementation(() => {})
  try {
    await raw(head, { body: '{"version":1', leave: true })
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(await alive(), 200)
    assert.equal(existsSync(join(folder, 'review.json')), false)
    // Closing a tab is not worth a stack trace.
    assert.equal(log.mock.calls.length, 0)
  } finally {
    log.mockRestore()
  }
})

test('a failing route answers 500 without its details', async () => {
  const app = createApp({ wasmOnly: true, engineRoot })
  app.get('/broken', () => {
    throw Error('secret path /home/me')
  })
  const log = spyOn(console, 'error').mockImplementation(() => {})
  try {
    const res = await app.request('/broken', { headers: { host: '127.0.0.1:1' } }, { port: 1 })
    assert.equal(res.status, 500)
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    assert.doesNotMatch(await res.text(), /secret/)
    assert.match(String(log.mock.calls[0]), /secret/)
  } finally {
    log.mockRestore()
  }
})
