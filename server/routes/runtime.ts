import { getPublicRuntimeInfo } from '../../lib/node/axis.ts'
import { rustWasmAsset, rustWasmRuntime, wasmAsset, wasmRuntime } from '../../lib/node/wasm.ts'
import type { WasmRuntime } from '../../lib/simulation/runtime.ts'
import { immutable, type Route } from '../http.ts'
import { isWasmOnly, servesRustWasm, type ServerOptions } from '../options.ts'

/** Which engine the page should use, and the engine files themselves. */
export function runtimeRoutes(options: ServerOptions): Route[] {
  const { split } = options
  const rustWasm = servesRustWasm(options)

  function readWasmRuntime(): WasmRuntime | undefined {
    try {
      return rustWasm ? rustWasmRuntime(options) : wasmRuntime(options)
    } catch {
      /* Optional with a native server. */
    }
  }

  const runtimeInfo: Route = ({ path, respond }) => {
    if (path !== '/runtime.json') return false
    let wasm = readWasmRuntime()
    if (isWasmOnly(options)) {
      if (!wasm || (split && split.version !== wasm.version))
        return respond(503, {
          error: rustWasm ? '请运行 bun run build:rust 并重启服务。' : '请运行 bun run build:wasm 并重启服务。',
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
    let info: ReturnType<typeof getPublicRuntimeInfo>
    try {
      info = getPublicRuntimeInfo(options)
    } catch {
      return respond(503, {
        error:
          options.engine === 'rust'
            ? 'Rust 引擎校验失败，请运行 bun run build:rust 并重启服务。'
            : 'Axis 引擎校验失败，请运行 bun run build:engine 并重启服务。',
      })
    }
    respond(200, { ...info, wasm })
  }

  const engineFiles: Route = async ({ path, acceptEncoding, respond, sendEncoded }) => {
    if (
      !(split && path.startsWith('/axis-parts/')) &&
      !/^\/(?:axis(?:|-rust)-[a-f0-9]{64}\.wasm|wasm_exec-[a-f0-9]{64}\.mjs)$/.test(path)
    )
      return false
    try {
      const asset = path.startsWith('/axis-rust-')
        ? await rustWasmAsset(options, path, acceptEncoding)
        : await wasmAsset(options, path, acceptEncoding, split)
      sendEncoded(asset, immutable)
    } catch {
      respond(404, { error: 'WASM 文件缺失或版本已变化，请重新构建并刷新页面。' })
    }
  }

  return [runtimeInfo, engineFiles]
}
