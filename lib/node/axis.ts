import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import capabilities from '../../shared/team/capabilities.json' with { type: 'json' }

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const defaultDir = fileURLToPath(new URL('../../.engine', import.meta.url))
export const engineDir = (root?: string) => resolve(root ?? process.env.TEYVAT_ENGINE_DIR ?? defaultDir)
export const axisExecutable = (root?: string) =>
  join(engineDir(root), process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust')
export const rustAxisExecutable = axisExecutable
export const hashFile = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')

// A process serves a single source revision. Check the executable and stamp
// on subsequent requests as well, including replacements at the same path.
let source: string
export function sourceHash() {
  if (source) return source
  const files = ['shared/team/capabilities.json']
  const walk = (dir: string) => {
    for (const e of readdirSync(join(repoRoot, dir), { withFileTypes: true })) {
      if (['target', 'dist'].includes(e.name)) continue
      const path = dir + '/' + e.name
      if (e.isDirectory()) walk(path)
      else if (/\.(rs|toml|json)$/.test(e.name) || e.name === 'Cargo.lock') files.push(path)
    }
  }
  walk('rust')
  const hash = createHash('sha256')
  for (const path of files.sort())
    hash
      .update(path)
      .update('\0')
      .update(hashFile(join(repoRoot, path)))
  return (source = hash.digest('hex'))
}

export interface RuntimeOptions {
  engineRoot?: string
}

const verified = new Map<string, { key: string; hash: string }>()
export function verifyRuntime({ engineRoot }: RuntimeOptions = {}) {
  const runner = axisExecutable(engineRoot)
  const stampPath = join(engineDir(engineRoot), 'rust-build.json')
  try {
    const stamp = JSON.parse(readFileSync(stampPath, 'utf8'))
    const { version, platform, arch, binary, source: stampSource } = stamp
    if (
      platform !== process.platform ||
      arch !== process.arch ||
      !version ||
      !/^[a-f0-9]{64}$/.test(binary) ||
      stampSource !== sourceHash()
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
      sourceVersion: stampSource as string,
      engine: 'Genshin Axis',
      buildId: binary as string,
      runner,
      capabilities,
    }
  } catch (err: any) {
    throw Error('Axis 引擎校验失败，请运行 bun run build:rust 并重启服务。' + (err.code ?? err.message))
  }
}
export const verifyRustRuntime = verifyRuntime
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
