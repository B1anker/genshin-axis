import { createServer } from 'node:http'
import { createExchange, respond, type Route } from './http.ts'
import { createJobs } from './jobs.ts'
import { isWasmOnly, type ServerOptions } from './options.ts'
import { catalogRoutes } from './routes/catalog.ts'
import { enkaRoutes } from './routes/enka.ts'
import { recordingRoutes } from './routes/recordings.ts'
import { runtimeRoutes } from './routes/runtime.ts'
import { staticRoutes } from './routes/static.ts'
import { validationRoutes } from './routes/validation.ts'

export const defaultHost = '127.0.0.1'
export const defaultPort = Number(process.env.PORT || 4371)

export function createAppServer(options: ServerOptions = {}, host = defaultHost, fallbackPort = defaultPort) {
  const recordings = recordingRoutes(options)
  const pages: Route[] = [
    ...runtimeRoutes(options),
    ...enkaRoutes(),
    ...validationRoutes,
    ...recordings.pages,
    ...catalogRoutes(options),
    // Last: any other file name is looked up in public/.
    ...staticRoutes,
  ]
  const runJob: Route = isWasmOnly(options) ? () => false : createJobs(options)

  const server = createServer(async (req, res) => {
    const addr = server.address()
    const port = typeof addr === 'object' && addr?.port ? addr.port : fallbackPort
    const authority = host + ':' + port
    // Other sites, and names that merely resolve to this machine, stay out.
    if (req.headers.host !== authority || (req.headers.origin && req.headers.origin !== 'http://' + authority))
      return respond(res, 403, { error: '仅允许从本机页面访问' })
    const exchange = createExchange(req, res, new URL(req.url!, 'http://' + authority))
    for (const route of req.method === 'GET' ? pages : [recordings.save, runJob]) {
      if ((await route(exchange)) !== false) return
    }
    exchange.respond(404, { error: '地址无效' })
  })
  return server
}
