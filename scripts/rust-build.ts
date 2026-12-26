// Keep the build stamp and the field replay on the same inputs, including
// the tables read by build.rs and the CLI's embedded capabilities.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { axisExecutable, engineDir, hashFile, sourceHash } from '../lib/node/axis.ts'

export const rustSourceHash = sourceHash

export function verifiedRust(dir = engineDir()) {
  const path = axisExecutable(dir)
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
