import type { IncomingMessage } from 'node:http'
import { Invalid, prepare } from '../lib/config.ts'
import type { ScriptRequest } from '../lib/simulation/fixed-script.ts'
import { evaluateScript, search } from '../lib/node/engine.ts'
import { createPanelCache } from '../lib/node/panel.ts'
import { securityHeaders, type Exchange } from './http.ts'
import type { ServerOptions } from './options.ts'

interface Job {
  run(input: any, signal: AbortSignal, onProgress?: (ev: any) => void): Promise<any>
  /** Requests beyond this many at once are turned away. */
  max: number
  active: number
  /** Report progress as server-sent events when the client asks for them. */
  streams?: boolean
  /** Characters accepted in the body. */
  maxBody?: number
}

/** The body, or undefined once it exceeds the limit. */
async function readBody(req: IncomingMessage, maxBody = 48000) {
  let body = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    body += chunk
    if (body.length > maxBody) return
  }
  return body
}

async function stream(job: Job, input: any, { res }: Exchange, signal: AbortSignal) {
  // Reject an invalid team with a plain 400 before the stream starts.
  prepare(input)
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    ...securityHeaders,
  })
  const send = (event: string, data: any) => {
    if (!signal.aborted && !res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }
  try {
    send('done', await job.run(input, signal, (progress) => send('progress', progress)))
  } catch (e) {
    send('error', { error: e.message })
  }
  if (!res.writableEnded) res.end()
}

/** Simulations on the native engine: POST a team as JSON. */
export function createJobs(options: ServerOptions) {
  const jobs = new Map<string, Job>([
    [
      '/simulate',
      {
        run: (input, signal, onProgress) => search(input, signal, onProgress, options),
        max: 2,
        active: 0,
        streams: true,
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

  return async function runJob(exchange: Exchange) {
    const { req, path, respond, clientSignal } = exchange
    const job = jobs.get(path)
    if (req.method !== 'POST' || !job) return false
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return respond(415, { error: '请提交 JSON' })
    if (job.active >= job.max) return respond(429, { error: '计算繁忙，请稍后重试。' })
    job.active++
    const signal = clientSignal()
    try {
      const body = await readBody(req, job.maxBody)
      if (body === undefined) return respond(413, { error: '提交配置过大' })
      const input = JSON.parse(body)
      if (job.streams && (req.headers.accept || '').includes('text/event-stream')) {
        await stream(job, input, exchange, signal)
      } else {
        respond(200, await job.run(input, signal))
      }
    } catch (e) {
      if (signal.aborted || exchange.res.writableEnded) return
      respond(e instanceof Invalid || e instanceof SyntaxError ? 400 : 422, { error: e.message })
    } finally {
      job.active--
    }
  }
}
