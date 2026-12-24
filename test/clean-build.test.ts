import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { createAppServer } from '../server.ts'
import { verifyRuntime } from '../lib/node/axis.ts'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const tempDirs: string[] = []
process.on('exit', () => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

test('isolated build creates one native program and serves saved builds', async () => {
  const isolatedEngineDir = mkdtempSync(join(tmpdir(), 'axis-clean-'))
  tempDirs.push(isolatedEngineDir)
  execFileSync(process.execPath, ['scripts/build-engine.ts'], {
    cwd: repoRoot,
    env: { ...process.env, TEYVAT_ENGINE_DIR: isolatedEngineDir, GOPROXY: 'off' },
    stdio: 'pipe',
  })
  const files = readdirSync(isolatedEngineDir).sort()
  assert.deepEqual(files, [process.platform === 'win32' ? 'axis.exe' : 'axis', 'build.json'])
  const stamp = JSON.parse(readFileSync(join(isolatedEngineDir, 'build.json'), 'utf8'))
  const verified = verifyRuntime({ engineRoot: isolatedEngineDir })
  assert.equal(verified.buildId, stamp.binary)
  assert.equal(verified.version, stamp.version)

  const server = createAppServer({ engineRoot: isolatedEngineDir })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as any).port
  const baseUrl = `http://127.0.0.1:${port}`
  try {
    // Include one of the 8 ported gcsim v2.52.1 weapons (whitelakefrostfeather) + legacy set + historical unlock archive
    const savedState = {
      ...initial(catalog, '丝柯克冻结'),
      duration: 25,
      iterations: 8,
      driver: 'skirk',
    }
    savedState.team[0].weapon = 'whitelakefrostfeather'
    const panelRes = await fetch(`${baseUrl}/panel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(savedState),
    })
    assert.equal(panelRes.status, 200)
    const panel: any = await panelRes.json()
    assert.equal(panel.engineId, 'axis')
    assert.equal(panel.characters.length, 4)

    const simRes = await fetch(`${baseUrl}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(savedState),
    })
    assert.equal(simRes.status, 200)
    const sim: any = await simRes.json()
    assert.equal(sim.engineId, 'axis')
    assert.equal(sim.sample.trace.warning, undefined)
    assert.ok(sim.best.dps > 10000)
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
  }
}, 120000)
