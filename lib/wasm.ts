import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { engineDir, fingerprint, sourceHash, type RuntimeOptions } from './axis.ts'

// Only inspect the small stamp at startup. Verify the actual bytes on demand,
// before allowing the browser to cache a versioned URL.
function readStamp(opts: RuntimeOptions) {
  const stamp = JSON.parse(readFileSync(join(engineDir(opts.engineRoot), 'wasm.json'), 'utf8'))
  if (
    ![stamp.binary, stamp.glue, stamp.compressed].every((id) => /^[a-f0-9]{64}$/.test(id)) ||
    stamp.source !== sourceHash() ||
    stamp.version !== fingerprint(stamp.goVersion, 'js', 'wasm')
  ) {
    throw Error('请重新运行 bun run build:wasm')
  }
  return stamp
}

export function wasmRuntime(opts: RuntimeOptions) {
  const stamp = readStamp(opts)
  return {
    engine: 'Genshin Axis · WASM',
    engineId: 'axis',
    mode: 'wasm',
    version: stamp.version as string,
    sourceVersion: stamp.source as string,
    buildId: stamp.binary as string,
    glueId: stamp.glue as string,
  } as const
}

export type WasmRuntime = {
  readonly engine: string
  readonly engineId: 'axis'
  readonly mode: 'wasm'
  readonly abi?: 'go' | 'rust'
  readonly version: string
  readonly sourceVersion: string
  readonly buildId: string
  readonly glueId: string
  split?: boolean
}

function readRustStamp(opts: RuntimeOptions) {
  let stamp: { binary?: string; compressed?: string; source?: string; version?: string }
  try {
    stamp = JSON.parse(readFileSync(join(engineDir(opts.engineRoot), 'rust-wasm.json'), 'utf8'))
  } catch {
    throw Error('未找到 Rust WASM 产物，请先安装 wasm32-unknown-unknown 目标并运行 bun run build:rust')
  }
  if (
    ![stamp.binary, stamp.compressed, stamp.source].every(
      (id) => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id),
    ) ||
    !stamp.version
  ) {
    throw Error('请重新运行 bun run build:rust')
  }
  return stamp as { binary: string; compressed: string; source: string; version: string }
}

export function rustWasmRuntime(opts: RuntimeOptions): WasmRuntime {
  const stamp = readRustStamp(opts)
  return {
    engine: 'Genshin Axis · Rust WASM',
    engineId: 'axis',
    mode: 'wasm',
    abi: 'rust',
    version: stamp.version as string,
    sourceVersion: stamp.source as string,
    buildId: stamp.binary as string,
    glueId: '',
  } as const
}

export async function rustWasmAsset(opts: RuntimeOptions, path: string, encoding: string) {
  const stamp = readRustStamp(opts)
  if (path !== '/axis-rust-' + stamp.binary + '.wasm') throw Error('引擎版本已变化')
  const br = acceptsBrotli(encoding)
  const file = br ? 'axis-rust.wasm.br' : 'axis-rust.wasm'
  const bytes = await readFile(join(engineDir(opts.engineRoot), file))
  const expected = br ? stamp.compressed : stamp.binary
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw Error('引擎文件摘要不匹配')
  return { bytes, br, type: 'application/wasm' }
}
export interface WasmParts {
  buildId: string
  version: string
  parts: Map<string, { raw: Buffer; br: Buffer }>
}

export function acceptsBrotli(encoding: string) {
  return encoding.split(',').some((token) => {
    const [name, quality = '1'] = token.trim().split(/\s*;\s*q=/i)
    return name.toLowerCase() === 'br' && Number(quality) > 0
  })
}

export async function wasmAsset(opts: RuntimeOptions, path: string, encoding: string, split?: WasmParts) {
  if (split && path.startsWith('/axis-parts/')) {
    const match = /^\/axis-parts\/([a-f0-9]{64})\/([a-z0-9-]+)\.bin$/.exec(path)
    const part = match && match[1] === split.buildId && split.parts.get(match[2])
    if (!part) throw Error('分片或版本不存在')
    const br = acceptsBrotli(encoding)
    return { bytes: br ? part.br : part.raw, br, type: 'application/octet-stream' }
  }
  const stamp = readStamp(opts)
  const glue = path === '/wasm_exec-' + stamp.glue + '.mjs'
  if (!glue && (split || path !== '/axis-' + stamp.binary + '.wasm')) throw Error('引擎版本已变化')
  const br = !glue && acceptsBrotli(encoding)
  const file = glue ? 'wasm_exec.js' : br ? 'axis.wasm.br' : 'axis.wasm'
  const bytes = await readFile(join(engineDir(opts.engineRoot), file))
  const expected = glue ? stamp.glue : br ? stamp.compressed : stamp.binary
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw Error('引擎文件摘要不匹配')
  return { bytes, br, type: glue ? 'text/javascript' : 'application/wasm' }
}
