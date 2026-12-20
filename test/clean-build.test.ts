import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import catalog from '../public/catalog.json' with { type: 'json' }
import { initial } from '../public/settings.ts'
import { createAppServer } from '../server.ts'
import { verifyRuntime } from '../lib/engine-runtime.ts'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))
const tempDirs: string[] = []
process.on('exit', () => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

test('clean isolated build:engine compiles and serves unified mode without .engine/gcsim or trace/{run,observe,build.json}', async () => {
  const isolatedEngineDir = mkdtempSync(join(tmpdir(), 'teyvat-clean-engine-'))
  tempDirs.push(isolatedEngineDir)

  // Reuse read-only GOMODCACHE / GOCACHE so compilation runs offline without network calls,
  // while isolatedEngineDir starts completely empty (zero .engine/gcsim, zero trace/*).
  const existingModules = join(repoRoot, '.engine', 'trace', 'modules')
  const existingGoCache = join(repoRoot, '.engine', 'trace', 'cache')
  execFileSync(process.execPath, ['scripts/kqm.ts'], {
    cwd: repoRoot,
    env: {
      ...process.env,
      TEYVAT_ENGINE_DIR: isolatedEngineDir,
      ...(existsSync(existingModules) ? { GOMODCACHE: existingModules } : {}),
      ...(existsSync(existingGoCache) ? { GOCACHE: existingGoCache } : {}),
    },
    stdio: 'pipe',
  })

  // 1. Verify zero legacy artifacts were created in isolatedEngineDir
  assert.equal(existsSync(join(isolatedEngineDir, 'gcsim')), false)
  assert.equal(existsSync(join(isolatedEngineDir, 'trace', 'run')), false)
  assert.equal(existsSync(join(isolatedEngineDir, 'trace', 'observe')), false)
  assert.equal(existsSync(join(isolatedEngineDir, 'trace', 'build.json')), false)

  // 2. Verify required AGPL LICENSE files and decoupled KQM build stamp metadata exist
  assert.equal(existsSync(join(isolatedEngineDir, 'sources', 'gcsim-2.52.1', 'LICENSE')), true)
  assert.equal(
    existsSync(join(isolatedEngineDir, 'kqm', 'kqmsim-9ce7ab83049dbabffbb456e9a29ada595f8e96c2', 'LICENSE')),
    true
  )
  const stamp = JSON.parse(readFileSync(join(isolatedEngineDir, 'kqm', 'build.json'), 'utf8'))
  assert.equal(stamp.sourceRevision, '9ce7ab83049dbabffbb456e9a29ada595f8e96c2')
  assert.equal(stamp.gcsimSourceVersion, 'v2.52.1')
  assert.match(stamp.patchesHash, /^[0-9a-f]{64}$/)
  assert.match(stamp.runner, /^[0-9a-f]{64}$/)
  assert.match(stamp.observer, /^[0-9a-f]{64}$/)
  assert.equal(stamp.platform, process.platform)
  assert.equal(stamp.arch, process.arch)
  assert.match(stamp.goVersion, /^go version /)

  // 3. Verify server startup, legacy weapon/set IDs, and saved archive execution against the clean directory
  const verified = verifyRuntime({ mode: 'unified', engineRoot: isolatedEngineDir })
  assert.equal(verified.kqm.engineId, 'kqm')

  const server = createAppServer({ mode: 'unified', engineRoot: isolatedEngineDir })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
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
    assert.equal(panel.engineId, 'kqm')
    assert.equal(panel.characters.length, 4)

    const simRes = await fetch(`${baseUrl}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(savedState),
    })
    assert.equal(simRes.status, 200)
    const sim: any = await simRes.json()
    assert.equal(sim.engineId, 'kqm')
    assert.equal(sim.sample.trace.warning, undefined)
    assert.ok(sim.best.dps > 10000)
  } finally {
    await new Promise<void>(r => server.close(() => r()))
  }
}, 60000)
