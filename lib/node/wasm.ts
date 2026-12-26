import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { WasmRuntime } from '../simulation/runtime.ts'
import { engineDir, sourceHash, type RuntimeOptions } from './axis.ts'

// Only inspect the small stamp at startup. Verify the actual bytes on demand,
// before allowing the browser to cache a versioned URL.
function readStamp(opts: RuntimeOptions) {
  let stamp: { binary?: string; compressed?: string; source?: string; version?: string }
  try {
    stamp = JSON.parse(readFileSync(join(engineDir(opts.engineRoot), 'rust-wasm.json'), 'utf8'))
  } catch {
    throw Error('未找到 WASM 产物，请先安装 wasm32-unknown-unknown 目标并运行 bun run build:rust')
  }
  if (
    ![stamp.binary, stamp.compressed, stamp.source].every(
      (id) => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id),
    ) ||
    stamp.source !== sourceHash() ||
    !stamp.version
  ) {
    throw Error('请重新运行 bun run build:rust')
  }
  return stamp as { binary: string; compressed: string; source: string; version: string }
}

export function wasmRuntime(opts: RuntimeOptions = {}): WasmRuntime {
  const stamp = readStamp(opts)
  return {
    engine: 'Genshin Axis · WASM',
    engineId: 'axis',
    mode: 'wasm',
    version: stamp.version,
    sourceVersion: stamp.source,
    buildId: stamp.binary,
  } as const
}
export const rustWasmRuntime = wasmRuntime

export function acceptsBrotli(encoding: string) {
  return encoding.split(',').some((token) => {
    const [name, quality = '1'] = token.trim().split(/\s*;\s*q=/i)
    return name.toLowerCase() === 'br' && Number(quality) > 0
  })
}

export async function wasmAsset(opts: RuntimeOptions, path: string, encoding: string) {
  const stamp = readStamp(opts)
  if (path !== '/axis-rust-' + stamp.binary + '.wasm') throw Error('引擎版本已变化')
  const br = acceptsBrotli(encoding)
  const file = br ? 'axis-rust.wasm.br' : 'axis-rust.wasm'
  const bytes = await readFile(join(engineDir(opts.engineRoot), file))
  const expected = br ? stamp.compressed : stamp.binary
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw Error('引擎文件摘要不匹配')
  return { bytes, br, type: 'application/wasm' }
}
export const rustWasmAsset = wasmAsset
