import { expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { axisExecutable, engineDir } from '../lib/node/axis.ts'
import { replay } from '../scripts/rust-replay.ts'
import { combatRegressions } from './combat-regressions.ts'

const rust = join(engineDir(), process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust')
for (const [name, bin] of [
  ['Go', axisExecutable()],
  ['Rust', rust],
]) {
  test.skipIf(bin === rust && !existsSync(bin))(
    `${name}: zero-HP loops either advance time or stop with a diagnostic`,
    async () => {
      const input = readFileSync(join(import.meta.dir, '../rust/fixtures/regressions/zero-hp.txt'), 'utf8')
      const start = input.split('delay(50);')[0] + 'wait(50);\n'
      const attempts = await replay(bin, start + 'while 1 { kaeya attack; }', 1)
      if (attempts.kind !== 'ok') throw Error(attempts.reason)
      expect(attempts.trace.frames).toBe(480)
      expect(attempts.trace.logs.some((e) => e.msg === 'executed attack')).toBe(false)
      const stalled = await replay(bin, start + 'while 1 { if .kaeya.skill.ready { kaeya skill; } }', 1)
      expect(stalled).toEqual({ kind: 'error', reason: 'loop exceeded 100000 iterations without advancing a frame' })
    },
  )
  for (const scenario of combatRegressions) {
    test.skipIf(bin === rust && !existsSync(bin))(`${name}: ${scenario.name}`, async () => {
      const result = await replay(bin, scenario.config, scenario.seed)
      if (result.kind !== 'ok') throw Error(result.reason)
      scenario.check(result.trace)
    })
  }
}
