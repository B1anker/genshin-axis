import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getKqmSourceRoot } from '../scripts/build-sources.ts'
import { combatOverlay } from '../scripts/kqm.ts'
import { compile, traceOverlay } from '../scripts/trace.ts'

// The archived video and energy fixtures predate the hit-level corrections.
// Share one observer build per test process without touching production binaries.
let dir: string | undefined
let binary: string | undefined
let lastRoot: string | undefined
process.on('exit', () => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})
export function historicalObserver(): string {
  const root = getKqmSourceRoot()
  if (binary && lastRoot === root && existsSync(binary)) return binary
  dir ??= mkdtempSync(join(tmpdir(), 'teyvat-historical-'))
  const path = join(dir, process.platform === 'win32' ? 'observe.exe' : 'observe')
  const overlay = combatOverlay(dir, { precision: false })
  compile(root, dir, traceOverlay(root, dir, overlay), 'observe', path)
  binary = path
  lastRoot = root
  return binary
}
