import type { IncomingMessage, ServerResponse } from 'node:http'

// blob: lets the review page play a recording the user picked. It never leaves the browser.
export const securityHeaders = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'",
}
/** For URLs that carry a content hash. */
export const immutable = 'private, max-age=31536000, immutable'

/** Send JSON, or a buffer of the given type. Only images may be cached. */
export function respond(res: ServerResponse, status: number, body: any, type = 'application/json') {
  const image = type.startsWith('image/')
  res.writeHead(status, {
    'Content-Type': image ? type : type + '; charset=utf-8',
    'Cache-Control': image ? 'private, max-age=86400' : 'no-store',
    ...securityHeaders,
  })
  res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

/** The body, or undefined once it exceeds the limit. */
export async function readBody(req: IncomingMessage, maxBody = 48000) {
  let body = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    body += chunk
    if (body.length > maxBody) return
  }
  return body
}

/** One request with the helpers every route needs. */
export function createExchange(req: IncomingMessage, res: ServerResponse, url: URL) {
  return {
    req,
    res,
    url,
    path: url.pathname,
    acceptEncoding: String(req.headers['accept-encoding'] ?? ''),

    respond: (status: number, body: any, type?: string) => respond(res, status, body, type),

    /** Name the download of the response that follows. */
    attachment(filename: string) {
      res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"')
    },

    /** Send bytes that were negotiated against Accept-Encoding. */
    sendEncoded({ bytes, br, type }: { bytes: Buffer; br: boolean; type: string }, cacheControl: string) {
      res.writeHead(200, {
        ...securityHeaders,
        'Content-Type': type,
        'Content-Length': bytes.length,
        'Cache-Control': cacheControl,
        Vary: 'Accept-Encoding',
        ...(br ? { 'Content-Encoding': 'br' } : {}),
      })
      res.end(bytes)
    },

    /** Aborted when the client disconnects before the response is complete. */
    clientSignal() {
      const controller = new AbortController()
      res.on('close', () => {
        if (!res.writableEnded) controller.abort()
      })
      return controller.signal
    },
  }
}

export type Exchange = ReturnType<typeof createExchange>

/** Answers the request, or returns false to pass it on to the next route. */
export type Route = (exchange: Exchange) => void | boolean | Promise<void | boolean>

/**
 * The URL asked for, or null if the target is not a plain path. Resolving the
 * target against a base instead would read "//name" as another host.
 */
export const requestUrl = (target: string, authority: string) =>
  target.startsWith('/') ? URL.parse('http://' + authority + target) : null

/** Try each route in turn. A failure ends its own request, never the server. */
export async function dispatch(exchange: Exchange, routes: Route[]) {
  const { req, res, path } = exchange
  try {
    for (const route of routes) {
      if ((await route(exchange)) !== false) return
    }
    exchange.respond(404, { error: '地址无效' })
  } catch (e) {
    // The client left while its body was being read, so nobody is waiting.
    if (e?.code === 'ECONNRESET') return
    console.error(req.method, path, e)
    // Too late to change the status: cut the response short so it can't pass for a complete one.
    if (res.headersSent) res.destroy()
    else exchange.respond(500, { error: '服务内部错误，详情见启动服务的终端。' })
  }
}
