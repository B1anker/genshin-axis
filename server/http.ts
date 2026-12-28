import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

/** Bun hands every request the server it came in through. */
export type Env = { Bindings: Pick<Bun.Server<undefined>, 'port'> }
type C = Context<Env>

/** Routes for one file in routes/. A handler that does not know the path passes it on with `next()`. */
export const createRoutes = () => new Hono<Env>()

// blob: lets the review page play a recording the user picked. It never leaves the browser.
export const contentPolicy =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'"
/** For URLs that carry a content hash. */
export const immutable = 'private, max-age=31536000, immutable'

/** Sent with every response unless its route says otherwise. */
export const defaultHeaders: MiddlewareHandler<Env> = async (c, next) => {
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Content-Security-Policy', contentPolicy)
  c.header('Cache-Control', 'no-store')
  await next()
}

/** Other sites, and names that merely resolve to this machine, stay out. */
export const localPageOnly =
  (host: string): MiddlewareHandler<Env> =>
  async (c, next) => {
    const authority = host + ':' + c.env.port
    const origin = c.req.header('origin')
    if (c.req.header('host') !== authority || (origin && origin !== 'http://' + authority))
      return fail(c, 403, '仅允许从本机页面访问')
    await next()
  }

export const fail = (c: C, status: ContentfulStatusCode, error: string) => c.json({ error }, status)

/** Send bytes read from disk. Only images and fonts may be cached. */
export function sendFile(c: C, bytes: Uint8Array, type = 'application/json') {
  const asset = /^(image|font)\//.test(type)
  if (asset) c.header('Cache-Control', 'private, max-age=86400')
  return c.body(new Uint8Array(bytes), 200, { 'Content-Type': asset ? type : type + '; charset=utf-8' })
}

/** Name the download of the response that follows. */
export const attachment = (c: C, filename: string) =>
  c.header('Content-Disposition', 'attachment; filename="' + filename + '"')

export const acceptEncoding = (c: C) => c.req.header('accept-encoding') ?? ''

/** Send bytes that were negotiated against Accept-Encoding. */
export function sendEncoded(
  c: C,
  { bytes, br, type }: { bytes: Uint8Array; br: boolean; type: string },
  cacheControl: string,
) {
  return c.body(new Uint8Array(bytes), 200, {
    'Content-Type': type,
    'Content-Length': String(bytes.length),
    'Cache-Control': cacheControl,
    Vary: 'Accept-Encoding',
    ...(br ? { 'Content-Encoding': 'br' } : {}),
  })
}

/** Accept a JSON body of up to `maxSize` bytes. */
export const jsonBody = (maxSize: number, tooLarge: string): [MiddlewareHandler<Env>, MiddlewareHandler<Env>] => [
  async (c, next) => {
    if (c.req.header('content-type')?.split(';')[0] !== 'application/json') return fail(c, 415, '请提交 JSON')
    await next()
  },
  bodyLimit({ maxSize, onError: (c) => fail(c as C, 413, tooLarge) }),
]
