import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { engineDir } from '../../lib/node/axis.ts'

// Published samples are historical evidence. A re-run must not silently
// overwrite them, including when an old hypothesis no longer reproduces.
export function outputDir() {
  const at = process.argv.indexOf('--out')
  if (at >= 0 && !process.argv[at + 1]) throw Error('--out 需要输出目录')
  const directory = at >= 0 ? resolve(process.argv[at + 1]) : join(engineDir(), 'validation')
  mkdirSync(directory, { recursive: true })
  return directory
}
