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

/** Send JSON, or a buffer of the given type. Only images and fonts may be cached. */
export function respond(res: ServerResponse, status: number, body: any, type = 'application/json') {
  const asset = /^(image|font)\//.test(type)
  res.writeHead(status, {
    'Content-Type': asset ? type : type + '; charset=utf-8',
    'Cache-Control': asset ? 'private, max-age=86400' : 'no-store',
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
