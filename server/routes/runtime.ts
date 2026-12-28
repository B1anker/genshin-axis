import { getPublicRuntimeInfo } from '../../lib/node/axis.ts'
import { wasmAsset, wasmRuntime } from '../../lib/node/wasm.ts'
import type { WasmRuntime } from '../../lib/simulation/runtime.ts'
import { acceptEncoding, createRoutes, fail, immutable, sendEncoded } from '../http.ts'
import { isWasmOnly, type ServerOptions } from '../options.ts'

/** Which engine the page should use, and the engine files themselves. */
export function runtimeRoutes(options: ServerOptions) {
  function readWasmRuntime(): WasmRuntime | undefined {
    try {
      return wasmRuntime(options)
    } catch {
      /* Optional with a native server. */
    }
  }

  const app = createRoutes()

  app.get('/runtime.json', (c) => {
    const wasm = readWasmRuntime()
    if (isWasmOnly(options)) {
      if (!wasm) return fail(c, 503, '请运行 bun run build:wasm 并重启服务。')
      return c.json({
        mode: 'wasm',
        defaultEngineId: 'axis',
        buildId: wasm.buildId,
        engines: { axis: wasm },
        wasm,
      })
    }
    let info: ReturnType<typeof getPublicRuntimeInfo>
    try {
      info = getPublicRuntimeInfo(options)
    } catch {
      return fail(c, 503, 'Axis 引擎校验失败，请运行 bun run build:rust 并重启服务。')
    }
    return c.json({ ...info, wasm })
  })

  app.get('/:file{axis-rust-[a-f0-9]+\\.wasm}', async (c) => {
    try {
      return sendEncoded(c, await wasmAsset(options, c.req.path, acceptEncoding(c)), immutable)
    } catch {
      return fail(c, 404, 'WASM 文件缺失或版本已变化，请重新构建并刷新页面。')
    }
  })

  return app
}
