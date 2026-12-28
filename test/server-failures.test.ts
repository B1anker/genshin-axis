import { afterAll, spyOn, test } from 'bun:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type RequestListener, type Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAppServer } from '../server.ts'
import { createExchange, dispatch, requestUrl, type Route } from '../server/http.ts'

const engineRoot = mkdtempSync(join(tmpdir(), 'axis-failures-'))
const folder = join(engineRoot, 'recordings', 'clip')
mkdirSync(folder, { recursive: true })
writeFileSync(join(folder, 'log.json'), '{"hits":[]}')

const open: Server[] = []
async function listen(server: Server) {
  open.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}
afterAll(() => {
  for (const server of open) server.close()
  rmSync(engineRoot, { recursive: true })
})
const port = await listen(createAppServer({ wasmOnly: true, engineRoot }))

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
  assert.equal(await alive(), 200)

  assert.equal(requestUrl('//', '127.0.0.1:1')?.pathname, '//')
  assert.equal(requestUrl('/a?b=c', '127.0.0.1:1')?.search, '?b=c')
  assert.equal(requestUrl('*', '127.0.0.1:1'), null)
  assert.equal(requestUrl('@example.com/', '127.0.0.1:1'), null)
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

test('a failing route answers 500 without its details, or cuts off a response already under way', async () => {
  const routes: Route[] = [
    ({ path, res }) => {
      if (path === '/late') {
        res.writeHead(200, { 'Content-Length': 10 })
        res.write('half')
      }
      if (path !== '/fine') throw Error('secret path /home/me')
      return false
    },
  ]
  const listener: RequestListener = (req, res) =>
    void dispatch(createExchange(req, res, requestUrl(req.url!, 'localhost')!), routes)
  const base = 'http://127.0.0.1:' + (await listen(createServer(listener)))
  const log = spyOn(console, 'error').mockImplementation(() => {})
  try {
    const failed = await fetch(base + '/early')
    assert.equal(failed.status, 500)
    assert.doesNotMatch(await failed.text(), /secret/)
    assert.match(String(log.mock.calls[0]), /secret/)
    await assert.rejects(fetch(base + '/late').then((r) => r.text()))
    assert.equal((await fetch(base + '/fine')).status, 404)
  } finally {
    log.mockRestore()
  }
})
