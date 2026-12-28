import { streamSSE } from 'hono/streaming'
import { Invalid, prepare } from '../lib/config.ts'
import type { ScriptRequest } from '../lib/simulation/fixed-script.ts'
import { evaluateScript, search } from '../lib/node/engine.ts'
import { createPanelCache } from '../lib/node/panel.ts'
import { createRoutes, fail, jsonBody } from './http.ts'
import type { ServerOptions } from './options.ts'

interface Job {
  run(input: any, signal: AbortSignal, onProgress?: (ev: any) => void): Promise<any>
  /** Requests beyond this many at once are turned away. */
  max: number
  active: number
  /** Report progress as server-sent events when the client asks for them. */
  streams?: boolean
  /** Bytes accepted in the body. */
  maxBody?: number
}

/** Simulations on the native engine: POST a team as JSON. */
export function jobRoutes(options: ServerOptions) {
  const jobs = new Map<string, Job>([
    [
      '/simulate',
      {
        run: (input, signal, onProgress) => search(input, signal, onProgress, options),
        max: 2,
        active: 0,
        streams: true,
        maxBody: 80000,
      },
    ],
    [
      '/evaluate',
      {
        run(payload: ScriptRequest | null, signal) {
          const { input, script, ...info } = payload ?? { input: null, script: '' }
          return evaluateScript(input, script, info, signal, options)
        },
        max: 4,
        active: 0,
        maxBody: 80000,
      },
    ],
    ['/panel', { run: createPanelCache(options), max: 4, active: 0 }],
  ])

  const app = createRoutes()
  for (const [path, job] of jobs) {
    app.post(path, ...jsonBody(job.maxBody ?? 48000, '提交配置过大'), async (c) => {
      if (job.active >= job.max) return fail(c, 429, '计算繁忙，请稍后重试。')
      job.active++
      const { signal } = c.req.raw
      // A stream outlives this handler and gives its slot back when it ends.
      let streaming = false
      try {
        const input = await c.req.json()
        if (!job.streams || !c.req.header('accept')?.includes('text/event-stream'))
          return c.json(await job.run(input, signal))
        // Reject an invalid team with a plain 400 before the stream starts.
        prepare(input)
        streaming = true
        return streamSSE(c, async (stream) => {
          const send = async (event: string, data: any) => {
            if (!signal.aborted) await stream.writeSSE({ event, data: JSON.stringify(data) })
          }
          try {
            await send('done', await job.run(input, signal, (progress) => void send('progress', progress)))
          } catch (e) {
            await send('error', { error: e.message })
          } finally {
            job.active--
          }
        })
      } catch (e) {
        if (signal.aborted) throw e
        return fail(c, e instanceof Invalid || e instanceof SyntaxError ? 400 : 422, e.message)
      } finally {
        if (!streaming) job.active--
      }
    })
  }
  return app
}
