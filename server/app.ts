import { createRoutes, defaultHeaders, fail, localPageOnly } from './http.ts'
import { jobRoutes } from './jobs.ts'
import { isWasmOnly, type ServerOptions } from './options.ts'
import { annotationRoutes } from './routes/annotations.ts'
import { catalogRoutes } from './routes/catalog.ts'
import { combatRoutes } from './routes/combat.ts'
import { enkaRoutes } from './routes/enka.ts'
import { recordingRoutes } from './routes/recordings.ts'
import { runtimeRoutes } from './routes/runtime.ts'
import { staticRoutes } from './routes/static.ts'
import { validationRoutes } from './routes/validation.ts'

export const defaultHost = '127.0.0.1'
export const defaultPort = Number(process.env.PORT || 4371)

export function createApp(options: ServerOptions = {}, host = defaultHost) {
  const app = createRoutes()
  app.use(defaultHeaders, localPageOnly(host))
  app.route('/', runtimeRoutes(options))
  app.route('/', enkaRoutes())
  app.route('/', validationRoutes())
  app.route('/', recordingRoutes(options))
  if (host === defaultHost) app.route('/', annotationRoutes(options))
  app.route('/', combatRoutes(options))
  app.route('/', catalogRoutes())
  if (!isWasmOnly(options)) app.route('/', jobRoutes(options))
  // Last: any other file name is looked up in public/.
  app.route('/', staticRoutes())

  app.notFound((c) => fail(c, 404, '地址无效'))
  // A failure ends its own request, never the server.
  app.onError((e, c) => {
    // The client has left, so nobody is waiting and nothing went wrong here.
    if (c.req.raw.signal.aborted) return c.body(null, 400)
    console.error(c.req.method, c.req.path, e)
    return fail(c, 500, '服务内部错误，详情见启动服务的终端。')
  })
  return app
}

/** Port 0 picks a free one; read it from the result. */
export const startAppServer = (options?: ServerOptions, port = defaultPort, hostname = defaultHost) =>
  Bun.serve({
    hostname,
    port,
    // By default Bun drops a response that stays silent for 10 seconds, as a long simulation can.
    idleTimeout: 0,
    fetch: createApp(options, hostname).fetch,
  })
