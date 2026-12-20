import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import catalog from '../public/catalog.json' with { type: 'json' }
import recordingTeam from '../public/recording-team.json' with { type: 'json' }
import { initial } from '../public/settings.ts'
import { abilityName } from '../public/ability-names.ts'
import { createAppServer } from '../server.ts'
import {
  getEngineMode,
  getPublicRuntimeInfo,
  loadEngineBinaryInfo,
  selectRuntimeForTeam,
  verifyRuntime,
} from '../lib/engine-runtime.ts'
import { matchesReplay } from '../lib/replay.ts'
import { initialPanel } from '../lib/panel.ts'
import { simulate } from '../lib/engine.ts'
import { prepare } from '../lib/config.ts'
import {
  ensureGcsimSource,
  ensureKqmSource,
  getEngineCacheRoot,
  getKqmSourceRoot,
} from '../scripts/build-sources.ts'
import { combatOverlay } from '../scripts/kqm.ts'
import { withPreviousObserver } from '../scripts/validate-recording.ts'
import { hasBaselineEngineMismatch, isLastSimCompatible, makeBaselineSnapshot } from '../ui/src/entries/app.tsx'
import { isKqmEngine } from '../ui/src/components/calculator/ReportView.tsx'

const realEngineRoot = getEngineCacheRoot()
const suffix = process.platform === 'win32' ? '.exe' : ''
const tempDirs: string[] = []

process.on('exit', () => {
  for (const d of tempDirs) rmSync(d, { recursive: true, force: true })
})

function makeKqmOnlyEngineRoot({ includeRunner = true, includeObserver = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'teyvat-rt-kqm-'))
  tempDirs.push(dir)
  const kqmDir = join(dir, 'kqm')
  mkdirSync(kqmDir, { recursive: true })
  writeFileSync(join(kqmDir, 'build.json'), readFileSync(join(realEngineRoot, 'kqm', 'build.json')))
  if (includeRunner) {
    symlinkSync(join(realEngineRoot, 'kqm', 'run' + suffix), join(kqmDir, 'run' + suffix))
  }
  if (includeObserver) {
    symlinkSync(join(realEngineRoot, 'kqm', 'observe' + suffix), join(kqmDir, 'observe' + suffix))
  }
  return dir
}

async function withServer(opts: Parameters<typeof createAppServer>[0], fn: (baseUrl: string) => Promise<void>) {
  const server = createAppServer(opts)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as any).port
  try {
    await fn(`http://127.0.0.1:${port}`)
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
}

test('unified runtime verifies and serves KQM-only root without gcsim or trace binaries, keeping identical engineId and buildId across gear/team swaps', async () => {
  const kqmOnlyRoot = makeKqmOnlyEngineRoot()
  const verified = verifyRuntime({ mode: 'unified', engineRoot: kqmOnlyRoot })
  assert.equal(verified.mode, 'unified')
  assert.equal(verified.kqm.engineId, 'kqm')
  assert.ok(verified.kqm.buildId.length === 16)

  await withServer({ mode: 'unified', engineRoot: kqmOnlyRoot }, async baseUrl => {
    const rtRes = await fetch(`${baseUrl}/runtime.json`)
    assert.equal(rtRes.status, 200)
    const rtJson: any = await rtRes.json()
    assert.equal(rtJson.mode, 'unified')
    assert.equal(rtJson.defaultEngineId, 'kqm')
    assert.equal(rtJson.buildId, verified.kqm.buildId)
    assert.equal(rtJson.engines.standard, undefined)
    assert.equal((rtJson.engines.kqm as any).runner, undefined) // must never leak host filesystem paths
    assert.ok(rtJson.engines.kqm.capabilities.hexerei.includes('venti'))
    assert.ok(rtJson.engines.kqm.capabilities.hexerei.includes('klee'))
    assert.ok(rtJson.engines.kqm.capabilities.hexerei.includes('albedo'))

    // Swap normal gear -> extended set -> extended weapon -> extended 4th member on 火神融化
    const meltNormal = { ...initial(catalog, '火神融化'), duration: 30, iterations: 8, driver: 'mavuika' }
    const meltExtSet = structuredClone(meltNormal)
    meltExtSet.team[0].sets = ['empyreansojourn', 'empyreansojourn']
    const meltExtWeapon = structuredClone(meltNormal)
    meltExtWeapon.team[0].weapon = 'torrentsofspring'
    const meltExtMember = structuredClone(meltNormal)
    meltExtMember.team[3] = structuredClone(initial(catalog, '冰神双冰双雷').team[0])

    for (const variant of [meltNormal, meltExtSet, meltExtWeapon, meltExtMember]) {
      const pRes = await fetch(`${baseUrl}/panel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(variant),
      })
      assert.equal(pRes.status, 200)
      const panel: any = await pRes.json()
      assert.equal(panel.engineId, 'kqm')
      assert.equal(panel.engineMode, 'unified')
      assert.equal(panel.buildId, verified.kqm.buildId)
      assert.equal(panel.characters.length, 4)
    }

    // Panel cache hit returns identical result
    const cachedRes = await fetch(`${baseUrl}/panel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(meltNormal),
    })
    assert.equal(cachedRes.status, 200)
    assert.equal(((await cachedRes.json()) as any).buildId, verified.kqm.buildId)

    // Full /simulate (JSON & SSE) across 雷神国家队, 火神融化, and 冰神录像队 in KQM-only environment
    const national = { ...initial(catalog, '雷神国家队'), duration: 30, iterations: 8, driver: 'raidenshogun' }
    const recording = { ...structuredClone(recordingTeam), duration: 30, iterations: 8, driver: 'anastasya' }

    const jsonSimRes = await fetch(`${baseUrl}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(national),
    })
    assert.equal(jsonSimRes.status, 200)
    const nationalOut: any = await jsonSimRes.json()
    assert.equal(nationalOut.engineId, 'kqm')
    assert.equal(nationalOut.engineMode, 'unified')
    assert.equal(nationalOut.buildId, verified.kqm.buildId)
    assert.equal(nationalOut.sample.trace.warning, undefined)
    assert.ok(nationalOut.best.dps > 10000)

    for (const state of [meltNormal, recording]) {
      const sseRes = await fetch(`${baseUrl}/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(state),
      })
      assert.equal(sseRes.status, 200)
      assert.match(sseRes.headers.get('content-type') ?? '', /text\/event-stream/)
      const rawText = await sseRes.text()
      assert.match(rawText, /event: progress/)
      assert.match(rawText, /event: done/)
      const doneBlock = rawText
        .split('\n\n')
        .find(b => b.startsWith('event: done\n'))!
      const payload = JSON.parse(doneBlock.replace(/^event: done\ndata: /, ''))
      assert.equal(payload.engineId, 'kqm')
      assert.equal(payload.buildId, verified.kqm.buildId)
      assert.equal(payload.sample.trace.warning, undefined)
      assert.ok(payload.best.dps > 10000)
    }
  })
}, 45000)

test('missing runner fails cleanly without silent fallback, missing observer returns trace warning, and security/429/abort limits hold', async () => {
  assert.throws(() => getEngineMode('invalid' as any), /无效的 SIM_ENGINE_MODE/)

  // Even if standard trace binaries existed, unified mode with missing KQM runner must fail (never fall back to standard)
  const noRunnerRoot = makeKqmOnlyEngineRoot({ includeRunner: false, includeObserver: true })
  assert.throws(
    () => selectRuntimeForTeam(initial(catalog, '雷神国家队').team, { mode: 'unified', engineRoot: noRunnerRoot }),
    /统一战斗引擎（KQMSim）未安装或版本校验失败/
  )

  await withServer({ mode: 'unified', engineRoot: noRunnerRoot }, async baseUrl => {
    const res = await fetch(`${baseUrl}/panel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(initial(catalog, '雷神国家队')),
    })
    assert.equal(res.status, 422)
    const body: any = await res.json()
    assert.match(body.error, /统一战斗引擎（KQMSim）未安装/)
  })

  // Missing observer still completes simulation and returns explicit trace warning
  const noObserverRoot = makeKqmOnlyEngineRoot({ includeRunner: true, includeObserver: false })
  const info = loadEngineBinaryInfo('kqm', 'unified', noObserverRoot)
  assert.ok(info && info.observer === null)
  await withServer({ mode: 'unified', engineRoot: noObserverRoot }, async baseUrl => {
    const state = { ...initial(catalog, '雷神国家队'), duration: 30, iterations: 8, driver: 'raidenshogun' }
    const res = await fetch(`${baseUrl}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    })
    assert.equal(res.status, 200)
    const out: any = await res.json()
    assert.equal(out.engineId, 'kqm')
    assert.match(out.sample.trace.warning, /逐帧记录器未安装/)

    // Host/Origin protection & 413 body limit
    const badOrigin = await fetch(`${baseUrl}/runtime.json`, { headers: { Origin: 'http://evil.example' } })
    assert.equal(badOrigin.status, 403)
    const hugeBody = await fetch(`${baseUrl}/panel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pad: 'x'.repeat(50000) }),
    })
    assert.equal(hugeBody.status, 413)

    // Concurrency limit (max 2 for /simulate) -> 3rd concurrent request gets 429, and abort releases slot
    const ctrl1 = new AbortController()
    const ctrl2 = new AbortController()
    const slowState = { ...initial(catalog, '雷神国家队'), duration: 60, iterations: 64 }
    const p1 = fetch(`${baseUrl}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(slowState),
      signal: ctrl1.signal,
    }).catch(() => null)
    const p2 = fetch(`${baseUrl}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(slowState),
      signal: ctrl2.signal,
    }).catch(() => null)

    await new Promise(r => setTimeout(r, 80))
    const p3 = await fetch(`${baseUrl}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    })
    assert.equal(p3.status, 429)

    ctrl1.abort()
    ctrl2.abort()
    await Promise.all([p1, p2])
    await new Promise(r => setTimeout(r, 80))

    // Slot released cleanly after abort
    const afterAbort = await fetch(`${baseUrl}/panel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    })
    assert.equal(afterAbort.status, 200)
  })
}, 30000)

test('frontend structured metadata invalidates stale lastSim on buildId change, flags baseline engine mismatches, and maps KQM Wriothesley normals', () => {
  const pubUnified = getPublicRuntimeInfo({ mode: 'unified' })
  const pubLegacy = getPublicRuntimeInfo({ mode: 'legacy' })
  assert.notEqual(pubUnified.buildId, pubLegacy.buildId)

  const cached = {
    version: 2,
    buildId: 'build-old-11111111',
    stateKey: '{"team":[]}',
    result: { buildId: 'build-old-11111111', engineId: 'kqm', best: { dps: 100 } },
  }
  assert.equal(isLastSimCompatible(cached, '{"team":[]}', 'build-old-11111111'), true)
  assert.equal(isLastSimCompatible(cached, '{"team":[]}', 'build-new-22222222'), false)
  assert.equal(isLastSimCompatible({ version: 2, stateKey: '{"team":[]}', result: {} }, '{"team":[]}', 'build-new-22222222'), false)

  const snap = makeBaselineSnapshot(
    {
      engine: 'KQMSim 9ce7ab8 · 统一引擎',
      engineId: 'kqm',
      buildId: 'abcd1234abcd1234',
      best: {
        driver: 'wriothesley',
        dps: 50000,
        total: 3000000,
        q1: 48000,
        q3: 52000,
        duration: 60,
        bucketFrames: 60,
        damage: [50000],
        characters: [{ id: 'wriothesley', dps: 50000, field: 30, actions: { burst: 2 }, reactions: {} }],
      },
    },
    [{ id: 'wriothesley', name: '莱欧斯利' }],
    '莱欧斯利',
    'cond-1',
    () => ({ name: '莱欧斯利' })
  )
  assert.equal(snap.engineId, 'kqm')
  assert.equal(snap.buildId, 'abcd1234abcd1234')
  assert.equal(hasBaselineEngineMismatch(snap, { engineId: 'kqm', buildId: 'abcd1234abcd1234', engine: 'renamed label' }), false)
  assert.equal(hasBaselineEngineMismatch(snap, { engineId: 'kqm', buildId: 'ffff0000ffff0000', engine: snap.engine }), true)
  assert.equal(hasBaselineEngineMismatch(snap, { engineId: 'standard', buildId: 'abcd1234abcd1234', engine: 'gcsim' }), true)
  // Legacy localStorage baseline without engineId still compares engine string
  assert.equal(hasBaselineEngineMismatch({ engine: 'gcsim v2.52.1 · 本地充能修正' }, { engine: 'KQMSim 9ce7ab8 · 统一引擎' }), true)

  // Structured isKqmEngine drives abilityName (Wriothesley 0-based KQM normals) without relying on display string prefix
  assert.equal(isKqmEngine({ engineId: 'kqm', engine: 'Custom Engine Label' }), true)
  assert.equal(isKqmEngine({ engineId: 'standard', engine: 'KQMSim fake prefix' }), false)
  assert.equal(isKqmEngine({ engine: 'KQMSim 9ce7ab8 · 本地扩展' }), true)
  assert.equal(abilityName('wriothesley', 'Normal 0', 1, isKqmEngine({ engineId: 'kqm', engine: 'Unified' })), '第 1 段')

  // Replay verification rejects even a single frame/damage mismatch
  const orig = { logs: [{ frame: 10, event: 'damage', char_index: 0, msg: 'hit', logs: { abil: 'Normal 0', damage: 1000, crit: true } }] }
  const badReplay = { logs: [{ frame: 10, event: 'damage', char_index: 0, msg: 'hit', logs: { abil: 'Normal 0', damage: 1001, crit: true } }] }
  assert.equal(matchesReplay(orig, orig), true)
  assert.equal(matchesReplay(orig, badReplay), false)
})

test('outdated self-consistent engine cache (matching binary hashes in build.json but stale patch/source/platform stamp) is rejected with rebuild prompt', async () => {
  const realStamp = JSON.parse(readFileSync(join(realEngineRoot, 'kqm', 'build.json'), 'utf8'))

  const makeStampedRoot = (mutateStamp: (s: any) => any) => {
    const dir = makeKqmOnlyEngineRoot()
    const mutated = mutateStamp(structuredClone(realStamp))
    writeFileSync(join(dir, 'kqm', 'build.json'), JSON.stringify(mutated))
    return dir
  }

  // 1. Pre-migration cache format: build.json only has { key, runner, observer }, runner & observer hashes match binaries on disk,
  //    but patch fingerprint in key predates current Kagura / roster patches.
  const preMigrationRoot = makeStampedRoot(s => ({
    key: `v2.52.1/9ce7ab83049dbabffbb456e9a29ada595f8e96c2/${process.platform}/${process.arch}/deadbeef00000000000000000000000000000000000000000000000000000000`,
    runner: s.runner,
    observer: s.observer,
  }))
  assert.equal(loadEngineBinaryInfo('kqm', 'unified', preMigrationRoot), null)
  assert.equal(loadEngineBinaryInfo('kqm', 'legacy', preMigrationRoot), null)
  assert.throws(
    () => verifyRuntime({ mode: 'unified', engineRoot: preMigrationRoot }),
    /源码或补丁已过期（补丁指纹已变更）.*重新构建/
  )
  assert.throws(
    () => selectRuntimeForTeam(initial(catalog, '冰神双冰双雷').team, { mode: 'legacy', engineRoot: preMigrationRoot }),
    /扩展角色引擎源码或补丁已过期（补丁指纹已变更）.*重新构建/
  )

  // 2. Source revision mismatch with matching binary hashes
  const oldSourceRoot = makeStampedRoot(s => ({
    ...s,
    sourceRevision: '0000000000000000000000000000000000000000',
  }))
  assert.throws(
    () => verifyRuntime({ mode: 'unified', engineRoot: oldSourceRoot }),
    /源码或补丁已过期（源码版本已更新）.*重新构建/
  )

  // 3. Platform/arch mismatch with matching binary hashes
  const wrongArchRoot = makeStampedRoot(s => ({
    ...s,
    arch: process.arch === 'arm64' ? 'x64' : 'arm64',
  }))
  assert.throws(
    () => verifyRuntime({ mode: 'unified', engineRoot: wrongArchRoot }),
    /源码或补丁已过期（平台架构不匹配.*）.*重新构建/
  )

  // 4. Missing runner hash field in build.json must never skip hash check
  const missingRunnerHashRoot = makeStampedRoot(s => {
    const copy = { ...s }
    delete copy.runner
    return copy
  })
  assert.equal(loadEngineBinaryInfo('kqm', 'unified', missingRunnerHashRoot), null)

  // 5. Server rejects /panel and /simulate against stale pre-migration cache instead of silently computing wrong damage
  await withServer({ mode: 'unified', engineRoot: preMigrationRoot }, async baseUrl => {
    const res = await fetch(`${baseUrl}/panel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(initial(catalog, '冰神双冰双雷')),
    })
    assert.equal(res.status, 422)
    const body: any = await res.json()
    assert.match(body.error, /源码或补丁已过期.*重新构建/)
  })
})

test('relative TEYVAT_ENGINE_DIR=.engine executes simulations from temp cwd and custom TEYVAT_ENGINE_DIR aligns 100% of combatOverlay and recording-validation paths', async () => {
  const prevEnv = process.env.TEYVAT_ENGINE_DIR
  const prevCwd = process.cwd()
  const repoRoot = fileURLToPath(new URL('..', import.meta.url))
  try {
    // Part A: Relative TEYVAT_ENGINE_DIR=.engine
    process.chdir(repoRoot)
    process.env.TEYVAT_ENGINE_DIR = '.engine'
    const verifiedRel = verifyRuntime({ mode: 'unified' })
    assert.equal(verifiedRel.kqm.runner.startsWith('/'), true, 'runner path must be canonical absolute')
    assert.equal(verifiedRel.kqm.observer?.startsWith('/'), true, 'observer path must be canonical absolute')

    // initialPanel -> simulate() spawns runner in cwd=/tmp/teyvat-xxxx; relative runner path used to fail ENOENT
    const state = { ...initial(catalog, '雷神国家队'), duration: 20, iterations: 8, driver: 'raidenshogun' }
    const panel = await initialPanel(state, undefined, { mode: 'unified' })
    assert.equal(panel.characters.length, 4)
    const { base } = prepare(state, 'kqm')
    const sim = await simulate(base + 'active raidenshogun;\nraidenshogun skill;\nwait(30);\n', true)
    assert.ok(Array.isArray(sim.logs) && sim.logs.length > 0)

    // Part B: Custom TEYVAT_ENGINE_DIR outside repo .engine (real extracted directory, distinct from repo .engine)
    const customCache = mkdtempSync(join(tmpdir(), 'teyvat-custom-cache-'))
    tempDirs.push(customCache)
    ensureGcsimSource(customCache)
    ensureKqmSource(customCache)
    const existingModules = join(realEngineRoot, 'trace', 'modules')
    const existingGoCache = join(realEngineRoot, 'trace', 'cache')
    if (existsSync(existingModules) || existsSync(existingGoCache)) {
      mkdirSync(join(customCache, 'trace'), { recursive: true })
      if (existsSync(existingModules)) symlinkSync(existingModules, join(customCache, 'trace', 'modules'))
      if (existsSync(existingGoCache)) symlinkSync(existingGoCache, join(customCache, 'trace', 'cache'))
    }

    process.env.TEYVAT_ENGINE_DIR = customCache
    const resolvedKqmSrc = getKqmSourceRoot()
    assert.notEqual(resolvedKqmSrc, getKqmSourceRoot(realEngineRoot))
    const overlayOut = mkdtempSync(join(tmpdir(), 'teyvat-overlay-check-'))
    tempDirs.push(overlayOut)
    const overlay = combatOverlay(overlayOut)
    const overlayKeys = Object.keys(overlay)
    assert.ok(overlayKeys.length >= 90, `Expected >=90 overlay files, got ${overlayKeys.length}`)
    const matchedCount = overlayKeys.filter(k => k.startsWith(resolvedKqmSrc + '/')).length
    assert.equal(matchedCount, overlayKeys.length, 'Every combatOverlay key must match getKqmSourceRoot()')

    // Verify validate-recording withPreviousObserver compiles and runs against the custom cache directory
    let observedFromCustom = false
    withPreviousObserver(
      (observerBin: string) => {
        observedFromCustom = existsSync(observerBin)
      },
      {
        precision: { honorTiming: false, applicationTimer: false, handoff: false },
      },
      (ov: Record<string, string>, compileRoot: string) => {
        assert.equal(compileRoot, resolvedKqmSrc)
        assert.ok(Object.keys(ov).every(k => k.startsWith(compileRoot + '/')))
      }
    )
    assert.equal(observedFromCustom, true)
  } finally {
    process.chdir(prevCwd)
    if (prevEnv === undefined) delete process.env.TEYVAT_ENGINE_DIR
    else process.env.TEYVAT_ENGINE_DIR = prevEnv
  }
}, 45000)
