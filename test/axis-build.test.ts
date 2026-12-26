import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { axisExecutable, engineDir, getPublicRuntimeInfo, verifyRuntime } from '../lib/node/axis.ts'

test('native executable and build stamp must agree even for a relative custom root', () => {
  const dir = mkdtempSync(join(tmpdir(), 'axis-build-'))
  try {
    const opts = { engineRoot: relative(process.cwd(), dir) }
    const stamp = JSON.parse(readFileSync(join(engineDir(), 'rust-build.json'), 'utf8'))
    const write = (data: unknown) => writeFileSync(join(dir, 'rust-build.json'), JSON.stringify(data))
    write(stamp)
    assert.throws(() => verifyRuntime(opts), /build:rust/)
    symlinkSync(axisExecutable(), axisExecutable(dir))
    assert.equal(verifyRuntime(opts).runner, axisExecutable(dir))
    assert.equal(getPublicRuntimeInfo(opts).engines.axis.buildId, stamp.binary)
    assert.ok(!JSON.stringify(getPublicRuntimeInfo(opts)).includes(dir))
    for (const key of ['platform', 'arch', 'source', 'binary', 'version']) {
      write({ ...stamp, [key]: 'obsolete' })
      assert.throws(() => verifyRuntime(opts), /build:rust/)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
