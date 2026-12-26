import { getPublicRuntimeInfo } from '../../lib/node/axis.ts'
import { wasmAsset, wasmRuntime } from '../../lib/node/wasm.ts'
import type { WasmRuntime } from '../../lib/simulation/runtime.ts'
import { immutable, type Route } from '../http.ts'
import { isWasmOnly, type ServerOptions } from '../options.ts'

/** Which engine the page should use, and the engine files themselves. */
export function runtimeRoutes(options: ServerOptions): Route[] {
  function readWasmRuntime(): WasmRuntime | undefined {
    try {
      return wasmRuntime(options)
    } catch {
      /* Optional with a native server. */
    }
  }

  const runtimeInfo: Route = ({ path, respond }) => {
    if (path !== '/runtime.json') return false
    const wasm = readWasmRuntime()
    if (isWasmOnly(options)) {
      if (!wasm)
        return respond(503, {
          error: '请运行 bun run build:wasm 并重启服务。',
        })
      return respond(200, {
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
      return respond(503, {
        error: 'Axis 引擎校验失败，请运行 bun run build:rust 并重启服务。',
      })
    }
    respond(200, { ...info, wasm })
  }

  const engineFiles: Route = async ({ path, acceptEncoding, respond, sendEncoded }) => {
    if (!/^\/axis-rust-[a-f0-9]{64}\.wasm$/.test(path)) return false
    try {
      const asset = await wasmAsset(options, path, acceptEncoding)
      sendEncoded(asset, immutable)
    } catch {
      respond(404, { error: 'WASM 文件缺失或版本已变化，请重新构建并刷新页面。' })
    }
  }

  return [runtimeInfo, engineFiles]
}
