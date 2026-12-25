import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getPublicRuntimeInfo, verifyRuntime, type RuntimeOptions } from './lib/axis.ts'
import { acceptsBrotli, rustWasmAsset, rustWasmRuntime, wasmAsset, wasmRuntime, type WasmParts } from './lib/wasm.ts'
import { evaluateScript, search } from './lib/engine.ts'
import { createPanelCache } from './lib/panel.ts'
import { Invalid, prepare } from './lib/config.ts'
import { loadEquipment, splitEquipment } from './lib/equipment.ts'

const { catalog, images } = loadEquipment()
const catalogBody = Buffer.from(JSON.stringify(catalog))
const sets = catalog.sets.map(({ id, rarities, bonuses }) => ({ id, rarities, bonuses }))
const defaultHost = '127.0.0.1'
const defaultPort = Number(process.env.PORT || 4371)
const mime = {
  html: 'text/html',
  css: 'text/css',
  mjs: 'text/javascript',
  json: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  webp: 'image/webp',
}
const secHeaders = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'",
}
const enkaErrors: Record<number, string> = {
  400: 'UID 格式无效，请检查 9–10 位数字 UID。',
  404: '未找到该 UID，请确认区服与数字无误。',
  424: '游戏服务器维护中，Enka 暂不可用。',
  429: 'Enka 请求过于频繁，请稍后再试。',
  500: 'Enka 服务暂时异常，可改用离线粘贴 JSON。',
  503: 'Enka 服务维护中，可改用离线粘贴 JSON。',
}

export function createAppServer(
  runtimeOpts: RuntimeOptions & { wasmOnly?: boolean; wasmRust?: boolean; split?: WasmParts } = {},
  host = defaultHost,
  fallbackPort = defaultPort,
) {
  const { split } = runtimeOpts
  const equipment = split ? splitEquipment(catalog) : null
  const wasmRust = runtimeOpts.wasmRust ?? (runtimeOpts.engine !== 'go' && !split && !runtimeOpts.wasmOnly)
  const wasmOnly = !!split || !!runtimeOpts.wasmOnly || runtimeOpts.wasmRust === true
  const cachedPanel = createPanelCache(runtimeOpts)
  const enkaCache = new Map<string, { data: any; expires: number }>()

  async function fetchEnkaUid(uid: string, signal: AbortSignal) {
    const cached = enkaCache.get(uid)
    if (cached && cached.expires > Date.now()) return cached.data
    const res = await fetch(`https://enka.network/api/uid/${uid}`, {
      redirect: 'error',
      headers: { 'User-Agent': 'teyvat-dps-lab/0.1 (local)' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    })
    if (!res.ok) {
      throw Object.assign(Error(enkaErrors[res.status] ?? `Enka 返回状态 ${res.status}`), {
        status: res.status === 404 || res.status === 400 ? res.status : 502,
      })
    }
    const data: any = await res.json()
    const ttl = Math.max(30, Math.min(600, Number(data.ttl) || 60))
    enkaCache.set(uid, { data, expires: Date.now() + ttl * 1000 })
    if (enkaCache.size > 16) enkaCache.delete(enkaCache.keys().next().value!)
    return data
  }

  const jobs = new Map<
    string,
    { run: (input: any, signal?: AbortSignal) => Promise<any>; active: number; max: number }
  >([
    ['/simulate', { run: (input, signal) => search(input, signal, undefined, runtimeOpts), active: 0, max: 2 }],
    [
      '/evaluate',
      {
        run: (payload, signal) =>
          evaluateScript(
            payload?.input,
            payload?.script,
            {
              driver: payload?.driver,
              title: payload?.title,
              order: payload?.order,
              reason: payload?.reason,
              verified: payload?.verified,
            },
            signal,
            runtimeOpts,
          ),
        active: 0,
        max: 4,
      },
    ],
    ['/panel', { run: cachedPanel, active: 0, max: 4 }],
  ])

  const server = createServer(async (req, res) => {
    function respond(status: number, body: any, type = 'application/json') {
      const image = type.startsWith('image/')
      res.writeHead(status, {
        'Content-Type': image ? type : type + '; charset=utf-8',
        'Cache-Control': image ? 'private, max-age=86400' : 'no-store',
        ...secHeaders,
      })
      res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body))
    }
    const addr = server.address()
    const activePort = typeof addr === 'object' && addr?.port ? addr.port : fallbackPort
    const authority = host + ':' + activePort
    if (req.headers.host !== authority || (req.headers.origin && req.headers.origin !== 'http://' + authority))
      return respond(403, { error: '仅允许从本机页面访问' })
    const url = new URL(req.url!, 'http://' + authority)
    const path = url.pathname
    if (req.method === 'GET') {
      if (path === '/runtime.json') {
        let wasm
        try {
          wasm =
            wasmRust || (runtimeOpts.engine === 'rust' && !wasmOnly && !split)
              ? rustWasmRuntime(runtimeOpts)
              : wasmRuntime(runtimeOpts)
        } catch {
          /* Optional with a native server. */
        }
        if (wasmOnly) {
          if (!wasm || (split && split.version !== wasm.version))
            return respond(503, {
              error: wasmRust ? '请运行 bun run build:rust 并重启服务。' : '请运行 bun run build:wasm 并重启服务。',
            })
          if (split) wasm = { ...wasm, split: true, buildId: split.buildId }
          return respond(200, {
            mode: 'wasm',
            defaultEngineId: 'axis',
            buildId: wasm.buildId,
            engines: { axis: wasm },
            wasm,
          })
        }
        try {
          return respond(200, { ...getPublicRuntimeInfo(runtimeOpts), wasm })
        } catch {
          return respond(503, {
            error:
              runtimeOpts.engine === 'rust'
                ? 'Rust 引擎校验失败，请运行 bun run build:rust 并重启服务。'
                : 'Axis 引擎校验失败，请运行 bun run build:engine 并重启服务。',
          })
        }
      }
      if (
        (split && path.startsWith('/axis-parts/')) ||
        /^\/(?:axis(?:|-rust)-[a-f0-9]{64}\.wasm|wasm_exec-[a-f0-9]{64}\.mjs)$/.test(path)
      ) {
        try {
          const asset = path.startsWith('/axis-rust-')
            ? await rustWasmAsset(runtimeOpts, path, req.headers['accept-encoding'] ?? '')
            : await wasmAsset(runtimeOpts, path, req.headers['accept-encoding'] ?? '', split)
          res.writeHead(200, {
            ...secHeaders,
            'Content-Type': asset.type,
            'Content-Length': asset.bytes.length,
            'Cache-Control': 'private, max-age=31536000, immutable',
            Vary: 'Accept-Encoding',
            ...(asset.br ? { 'Content-Encoding': 'br' } : {}),
          })
          return res.end(asset.bytes)
        } catch {
          return respond(404, { error: 'WASM 文件缺失或版本已变化，请重新构建并刷新页面。' })
        }
      }
      if (path === '/import/enka') {
        const uid = (url.searchParams.get('uid') ?? '').trim()
        if (!/^\d{9,10}$/.test(uid)) return respond(400, { error: '请输入 9–10 位数字 UID。' })
        const ctrl = new AbortController()
        res.on('close', () => {
          if (!res.writableEnded) ctrl.abort()
        })
        try {
          return respond(200, await fetchEnkaUid(uid, ctrl.signal))
        } catch (e) {
          if (ctrl.signal.aborted) return
          const msg =
            e.name === 'TimeoutError'
              ? '连接 Enka 超时，请检查网络或改用离线粘贴 JSON。'
              : e.message || '无法连接 Enka，可改用离线粘贴 JSON。'
          return respond(e.status || 502, { error: msg })
        }
      }
      const clip = path.match(
        /^\/recording-(team\.txt|calibrated\.txt|revised\.txt|frames\.tsv|equipment\.md|checks\.json|(?:reactions|clock|combat-log|element-log|pulse|unseal-comparison|unseal-tail)\.jpg)$/,
      )
      if (clip) {
        try {
          const data = await readFile(new URL('./examples/validation/recording/' + clip[1], import.meta.url))
          if (clip[1].endsWith('.jpg')) return respond(200, data, 'image/jpeg')
          if (clip[1] === 'checks.json') return respond(200, data)
          res.setHeader('Content-Disposition', 'attachment; filename="' + clip[1] + '"')
          return respond(200, data, 'text/plain')
        } catch {
          return respond(404, { error: '未找到录像核验文件。' })
        }
      }
      if (path === '/video-policy.json' || path === '/video-ice-adaptive.txt') {
        try {
          const data = await readFile(new URL('./examples/validation/policy.json', import.meta.url))
          if (path === '/video-policy.json') return respond(200, data)
          const { adaptive } = JSON.parse(data.toString('utf8'))
          res.setHeader('Content-Disposition', 'attachment; filename="video-ice-adaptive.txt"')
          return respond(200, Buffer.from(adaptive.config), 'text/plain')
        } catch {
          return respond(404, { error: '请运行 bun run validate:policy 生成动态轴对照。' })
        }
      }
      if (path === '/video-audit.json') {
        try {
          return respond(200, await readFile(new URL('./examples/validation/audit.json', import.meta.url)))
        } catch {
          return respond(404, { error: '请运行 bun run validate:hits 生成原片逐击核验。' })
        }
      }
      if (path === '/video-energy.json') {
        try {
          return respond(200, await readFile(new URL('./examples/validation/energy.json', import.meta.url)))
        } catch {
          return respond(404, { error: '请运行 bun run validate:energy 生成充能对照。' })
        }
      }
      if (path === '/video-results.json') {
        try {
          return respond(200, await readFile(new URL('./examples/validation/results.json', import.meta.url)))
        } catch {
          return respond(404, { error: '请运行 bun run validate:video 生成实机对照。' })
        }
      }
      const replay = path.match(/^\/video-(ice|danica|swirl)\.txt$/)
      if (replay) {
        const { cases } = await import('./scripts/validation/' + replay[1] + '.ts')
        res.setHeader('Content-Disposition', 'attachment; filename="video-' + replay[1] + '.txt"')
        return respond(200, Buffer.from(cases[0].config), 'text/plain')
      }
      if (
        equipment &&
        ((path === '/catalog.json' && url.searchParams.has('calculator')) || path.startsWith('/catalog-parts/'))
      ) {
        const index = path === '/catalog.json'
        const asset = index
          ? equipment.index
          : path.startsWith(equipment.partsPath) && equipment.parts.get(path.slice(equipment.partsPath.length))
        if (!asset) return respond(404, { error: '配装数据已更新，请刷新页面。' })
        const br = acceptsBrotli(req.headers['accept-encoding'] ?? '')
        const body = br ? asset.br : asset.raw
        res.writeHead(200, {
          ...secHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': body.length,
          'Cache-Control': index ? 'no-store' : 'private, max-age=31536000, immutable',
          Vary: 'Accept-Encoding',
          ...(br ? { 'Content-Encoding': 'br' } : {}),
        })
        return res.end(body)
      }
      if (path === '/catalog.json') return respond(200, catalogBody)
      if (path === '/sets.json') return respond(200, sets)
      if (images.has(path)) {
        try {
          return respond(200, await readFile(images.get(path)), 'image/png')
        } catch {
          return respond(404, { error: '图标不存在' })
        }
      }
      const file = path === '/' ? 'index.html' : path.slice(1)
      if (/^ui-asset-axis-worker-[a-zA-Z0-9_-]+\.mjs$/.test(file)) {
        try {
          const data = await readFile(new URL('./public/' + file, import.meta.url))
          res.writeHead(200, {
            ...secHeaders,
            'Content-Type': 'text/javascript',
            'Cache-Control': 'private, max-age=31536000, immutable',
            'Content-Security-Policy': secHeaders['Content-Security-Policy'] + "; script-src 'self' 'wasm-unsafe-eval'",
          })
          return res.end(data)
        } catch {
          return respond(404, { error: '请重新构建前端。' })
        }
      }
      if (/^[a-z0-9_-]+\.(html|css|mjs|json|svg|png|webp)$/.test(file)) {
        try {
          const data = await readFile(new URL('./public/' + file, import.meta.url))
          return respond(200, data, mime[file.split('.')[1]])
        } catch {
          /* No static directory listing. */
        }
      }
    }
    const job = wasmOnly ? undefined : jobs.get(path)
    if (req.method !== 'POST' || !job) return respond(404, { error: '地址无效' })
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return respond(415, { error: '请提交 JSON' })
    if (job.active >= job.max) return respond(429, { error: '计算繁忙，请稍后重试。' })
    job.active++
    const ctrl = new AbortController()
    res.on('close', () => {
      if (!res.writableEnded) ctrl.abort()
    })
    let streaming = false
    try {
      let body = ''
      req.setEncoding('utf8')
      const maxBody = path === '/evaluate' ? 80000 : 48000
      for await (const chunk of req) {
        body += chunk
        if (body.length > maxBody) return respond(413, { error: '提交配置过大' })
      }
      const parsed = JSON.parse(body)
      if (path === '/simulate' && (req.headers.accept || '').includes('text/event-stream')) {
        prepare(parsed)
        streaming = true
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          ...secHeaders,
        })
        const send = (ev: string, data: any) => {
          if (!ctrl.signal.aborted && !res.writableEnded) res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`)
        }
        const result = await search(parsed, ctrl.signal, (p) => send('progress', p), runtimeOpts)
        send('done', result)
        if (!res.writableEnded) res.end()
      } else {
        const result = await job.run(parsed, ctrl.signal)
        respond(200, result)
      }
    } catch (e: any) {
      if (!ctrl.signal.aborted && !res.writableEnded) {
        if (streaming) {
          res.write(`event: error\ndata: ${JSON.stringify({ error: e.message })}\n\n`)
          res.end()
        } else {
          respond(e instanceof Invalid || e instanceof SyntaxError ? 400 : 422, { error: e.message })
        }
      }
    } finally {
      job.active--
    }
  })
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const split = process.argv.includes('--wasm-split')
    ? (await import('./scripts/wasm-parts.ts')).buildWasmParts({ compact: process.argv.includes('--compact') })
    : undefined
  const useGo = process.argv.includes('--go')
  const wasmRust = process.argv.includes('--wasm-rust') || (!useGo && !split && process.argv.includes('--wasm'))
  const wasmOnly = !!split || process.argv.includes('--wasm') || wasmRust
  const engine = useGo ? 'go' : 'rust'
  if (split) console.log('Axis WASM core Brotli', split.parts.get('core').br.length, 'bytes')
  if (wasmRust) rustWasmRuntime({})
  else if (wasmOnly) wasmRuntime({})
  else verifyRuntime({ engine })
  const server = createAppServer({ engine, wasmOnly, wasmRust, split })
  server.listen(defaultPort, defaultHost, () => console.log('原轴 http://' + defaultHost + ':' + defaultPort))
}
