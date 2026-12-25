// Keep the build stamp and the field replay on the same inputs, including
// the tables read by build.rs and the CLI's embedded capabilities.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { engineDir, hashFile } from '../lib/node/axis.ts'

export function rustSourceHash() {
  const root = join(import.meta.dir, '..')
  const files = ['engine/cmd/axis/capabilities.json']
  const walk = (dir: string) => {
    for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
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
      .update(hashFile(join(root, path)))
  return hash.digest('hex')
}

export function verifiedRust(dir = engineDir()) {
  const path = join(dir, process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust')
  const stamp = JSON.parse(readFileSync(join(dir, 'rust-build.json'), 'utf8'))
  if (
    stamp.platform !== process.platform ||
    stamp.arch !== process.arch ||
    stamp.binary !== hashFile(path) ||
    stamp.source !== rustSourceHash()
  ) {
    throw Error('Rust 构建与当前源码或可执行文件不符，请运行 bun run build:rust')
  }
  return { path, source: stamp.source as string, binary: stamp.binary as string }
}
