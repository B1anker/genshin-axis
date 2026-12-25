import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import capabilities from '../../engine/cmd/axis/capabilities.json' with { type: 'json' }

export const moduleDir = fileURLToPath(new URL('../../engine', import.meta.url))
const defaultDir = fileURLToPath(new URL('../../.engine', import.meta.url))
export const engineDir = (root?: string) => resolve(root ?? process.env.TEYVAT_ENGINE_DIR ?? defaultDir)
export const axisExecutable = (root?: string) =>
  join(engineDir(root), process.platform === 'win32' ? 'axis.exe' : 'axis')
export const rustAxisExecutable = (root?: string) =>
  join(engineDir(root), process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust')
export const hashFile = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')

// A process serves a single source revision. Check the executable and stamp
// on subsequent requests as well, including replacements at the same path.
let source: string
export function sourceHash() {
  if (source) return source
  const hash = createHash('sha256')
  const files = readdirSync(moduleDir, { recursive: true, encoding: 'utf8' })
    .map((p) => p.replaceAll('\\', '/'))
    .filter(
      (p) =>
        ['go.mod', 'go.sum', 'cmd/axis/capabilities.json'].includes(p) ||
        (p.endsWith('.go') && !p.endsWith('_test.go')),
    )
  for (const path of files.sort())
    hash
      .update(path)
      .update('\0')
      .update(hashFile(join(moduleDir, path)))
  return (source = hash.digest('hex'))
}
export function fingerprint(goVersion: string, platform: string = process.platform, arch: string = process.arch) {
  return createHash('sha256').update([sourceHash(), goVersion, platform, arch].join('/')).digest('hex')
}

export interface RuntimeOptions {
  engineRoot?: string
  engine?: 'go' | 'rust'
}
const verified = new Map<string, { key: string; hash: string }>()
export function verifyRustRuntime({ engineRoot }: RuntimeOptions = {}) {
  const runner = rustAxisExecutable(engineRoot)
  const stampPath = join(engineDir(engineRoot), 'rust-build.json')
  try {
    const stamp = JSON.parse(readFileSync(stampPath, 'utf8'))
    const { version, platform, arch, binary, source } = stamp
    if (
      platform !== process.platform ||
      arch !== process.arch ||
      !version ||
      !/^[a-f0-9]{64}$/.test(binary) ||
      !/^[a-f0-9]{64}$/.test(source)
    )
      throw Error('Rust 源码、工具链或平台不匹配')
    const st = statSync(runner, { bigint: true })
    const key = [version, st.ino, st.size, st.ctimeNs, st.mtimeNs].join('/')
    const cached = verified.get(runner)
    if (!cached || cached.key !== key || cached.hash !== binary) {
      if (hashFile(runner) !== binary) throw Error('Rust 程序摘要不匹配')
      const info = JSON.parse(execFileSync(runner, ['version'], { encoding: 'utf8', timeout: 5000 }))
      if (!info.version || !isDeepStrictEqual(info.capabilities, capabilities))
        throw Error('Rust 内嵌版本或能力表不匹配')
      verified.set(runner, { key, hash: binary })
    }
    return {
      engineId: 'axis' as const,
      mode: 'native' as const,
      version: version as string,
      sourceVersion: source as string,
      engine: 'Genshin Axis · Rust',
      buildId: binary as string,
      runner,
      capabilities,
    }
  } catch (err) {
    throw Error('Rust 引擎校验失败，请运行 bun run build:rust 并重启服务。' + (err.code ?? err.message))
  }
}
export function verifyRuntime(opts: RuntimeOptions = {}) {
  if (opts.engine === 'rust') return verifyRustRuntime(opts)
  const { engineRoot } = opts
  const runner = axisExecutable(engineRoot)
  const stampPath = join(engineDir(engineRoot), 'build.json')
  try {
    const stamp = JSON.parse(readFileSync(stampPath, 'utf8'))
    const { goVersion, version, platform, arch, binary } = stamp
    if (
      platform !== process.platform ||
      arch !== process.arch ||
      !goVersion.startsWith('go version go') ||
      version !== fingerprint(goVersion) ||
      stamp.source !== sourceHash()
    )
      throw Error('源码、工具链或平台不匹配')
    const st = statSync(runner, { bigint: true })
    const key = [version, st.ino, st.size, st.ctimeNs, st.mtimeNs].join('/')
    const cached = verified.get(runner)
    if (!cached || cached.key !== key || cached.hash !== binary) {
      if (hashFile(runner) !== binary) throw Error('程序摘要不匹配')
      const info = JSON.parse(execFileSync(runner, ['version'], { encoding: 'utf8', timeout: 5000 }))
      if (info.version !== version || !isDeepStrictEqual(info.capabilities, capabilities))
        throw Error('内嵌版本或能力表不匹配')
      verified.set(runner, { key, hash: binary })
    }
    return {
      engineId: 'axis' as const,
      mode: 'native' as const,
      version: version as string,
      sourceVersion: stamp.source as string,
      engine: 'Genshin Axis',
      buildId: binary as string,
      runner,
      capabilities,
    }
  } catch (err) {
    throw Error('Axis 引擎校验失败，请运行 bun run build:engine 并重启服务。' + (err.code ?? err.message))
  }
}
export type EngineRuntime = ReturnType<typeof verifyRuntime>
export function getPublicRuntimeInfo(opts?: RuntimeOptions) {
  const { runner: _runner, ...runtime } = verifyRuntime(opts)
  return {
    mode: runtime.mode,
    defaultEngineId: runtime.engineId,
    buildId: runtime.buildId,
    engines: { axis: { ...runtime, hasObserver: true } },
  }
}
