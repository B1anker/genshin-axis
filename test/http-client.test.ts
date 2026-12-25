import { afterEach, test } from 'bun:test'
import assert from 'node:assert/strict'
import { httpClient } from '../ui/src/engine/http-client.ts'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

function serve(chunks: string[], type = 'text/event-stream; charset=utf-8', status = 200) {
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
      controller.close()
    },
  })
  globalThis.fetch = (async () => new Response(body, { status, headers: { 'Content-Type': type } })) as any
}
const { signal } = new AbortController()

test('simulation progress survives events that are split across network chunks', async () => {
  serve([
    'event: progress\ndata: {"done":1}\n\nevent: prog',
    'ress\ndata: {"done":2}\n',
    '\nevent: done\ndata: {"best":7}',
  ])
  const seen = []
  assert.deepEqual(await httpClient.simulate({}, signal, (p) => seen.push(p.done)), { best: 7 })
  assert.deepEqual(seen, [1, 2])
})

test('simulation errors reach the caller from every kind of response', async () => {
  serve(['event: error\ndata: {"error":"引擎失败"}\n\n'])
  await assert.rejects(httpClient.simulate({}, signal), /引擎失败/)
  serve(['event: progress\ndata: {"done":1}\n\n'])
  await assert.rejects(httpClient.simulate({}, signal), Error)
  serve(['{"error":"计算繁忙"}'], 'application/json', 429)
  await assert.rejects(httpClient.simulate({}, signal), /计算繁忙/)
  serve(['{"error":"配置无效"}'], 'application/json', 400)
  await assert.rejects(httpClient.panel({}, signal), /配置无效/)
  serve(['{"best":1}'], 'application/json')
  assert.deepEqual(await httpClient.simulate({}, signal), { best: 1 })
})
