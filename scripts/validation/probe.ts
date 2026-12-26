import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type Observer = string

export function replayTrace(binary: Observer, config: string, seed: string | number, marks?: Record<string, boolean>) {
  if (marks) throw Error('录像判暴仅允许在离线历史实验中使用')
  const cwd = mkdtempSync(join(tmpdir(), 'axis-replay-'))
  try {
    writeFileSync(join(cwd, 'team.txt'), config)
    execFileSync(binary, ['replay', String(seed)], { cwd, timeout: 180000 })
    return JSON.parse(readFileSync(join(cwd, 'trace.json'), 'utf8'))
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}
