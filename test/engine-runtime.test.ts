import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { engineDir, verifyRuntime } from '../lib/node/axis.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import recordingTeam from '../public/recording-team.json' with { type: 'json' }
import { initial } from '../shared/team/settings.ts'
import { abilityName } from '../shared/combat/ability-names.ts'
import { startAppServer } from '../server/app.ts'
import { matchesReplay } from '../lib/replay.ts'
import { createPanelCache, initialPanel } from '../lib/node/panel.ts'
import { simulate } from '../lib/node/engine.ts'
import { prepare } from '../lib/config.ts'
import {
  hasBaselineEngineMismatch,
  isLastSimCompatible,
  makeBaselineSnapshot,
  simulationVersion,
} from '../ui/src/lib/results.ts'

async function withServer(opts: Parameters<typeof startAppServer>[0], fn: (baseUrl: string) => Promise<void>) {
  const server = startAppServer(opts, 0)
  try {
    await fn(server.url.origin)
  } finally {
    await server.stop()
  }
}

test('one verified Axis build serves JSON and SSE across gear and party swaps', async () => {
  const engineRoot = relative(process.cwd(), engineDir())
  const verified = verifyRuntime({ engineRoot })
  assert.equal(verified.mode, 'native')
  assert.equal(verified.engineId, 'axis')
  assert.ok(verified.buildId.length === 64)

  await withServer({ engineRoot }, async (baseUrl) => {
    const rtRes = await fetch(`${baseUrl}/runtime.json`)
    assert.equal(rtRes.status, 200)
    const rtJson: any = await rtRes.json()
    assert.equal(rtJson.mode, 'native')
    assert.equal(rtJson.defaultEngineId, 'axis')
    assert.equal(rtJson.buildId, verified.buildId)
    assert.equal(rtJson.engines.standard, undefined)
    assert.equal((rtJson.engines.axis as any).runner, undefined) // must never leak host filesystem paths
    assert.ok(rtJson.engines.axis.capabilities.hexerei.includes('venti'))
    assert.ok(rtJson.engines.axis.capabilities.hexerei.includes('klee'))
    assert.ok(rtJson.engines.axis.capabilities.hexerei.includes('albedo'))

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
      assert.equal(panel.engineId, 'axis')
      assert.equal(panel.engineMode, 'native')
      assert.equal(panel.buildId, verified.buildId)
      assert.equal(panel.characters.length, 4)
    }

    // Panel cache hit returns identical result
    const cachedRes = await fetch(`${baseUrl}/panel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(meltNormal),
    })
    assert.equal(cachedRes.status, 200)
    assert.equal(((await cachedRes.json()) as any).buildId, verified.buildId)

    // Full /simulate (JSON & SSE) across 雷神国家队, 火神融化, and 冰神录像队
    const national = { ...initial(catalog, '雷神国家队'), duration: 30, iterations: 8, driver: 'raidenshogun' }
    const recording = { ...structuredClone(recordingTeam), duration: 30, iterations: 8, driver: 'anastasya' }

    const jsonSimRes = await fetch(`${baseUrl}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(national),
    })
    assert.equal(jsonSimRes.status, 200)
    const nationalOut: any = await jsonSimRes.json()
    assert.equal(nationalOut.engineId, 'axis')
    assert.equal(nationalOut.engineMode, 'native')
    assert.equal(nationalOut.buildId, verified.buildId)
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
      const doneBlock = rawText.split('\n\n').find((b) => b.startsWith('event: done\n'))!
      const payload = JSON.parse(doneBlock.replace(/^event: done\ndata: /, ''))
      assert.equal(payload.engineId, 'axis')
      assert.equal(payload.buildId, verified.buildId)
      assert.equal(payload.sample.trace.warning, undefined)
      assert.ok(payload.best.dps > 10000)
    }
  })
}, 45000)

test('missing Axis fails cleanly and HTTP protection, limits and aborts hold', async () => {
  const noRunnerRoot = mkdtempSync(join(tmpdir(), 'axis-missing-'))
  try {
    assert.throws(() => verifyRuntime({ engineRoot: noRunnerRoot }), /Axis 引擎校验失败/)
    await withServer({ engineRoot: noRunnerRoot }, async (baseUrl) => {
      for (const stamp of [null, '{invalid stamp']) {
        if (stamp) writeFileSync(join(noRunnerRoot, 'build.json'), stamp)
        const info = await fetch(`${baseUrl}/runtime.json`)
        assert.equal(info.status, 503)
        const message = ((await info.json()) as any).error
        assert.match(message, /Axis 引擎校验失败/)
        assert.ok(!message.includes(noRunnerRoot))
      }
      const res = await fetch(`${baseUrl}/panel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(initial(catalog, '雷神国家队')),
      })
      assert.equal(res.status, 422)
      const body: any = await res.json()
      assert.match(body.error, /Axis 引擎校验失败/)
    })
  } finally {
    rmSync(noRunnerRoot, { recursive: true, force: true })
  }
  await withServer({}, async (baseUrl) => {
    const state = { ...initial(catalog, '雷神国家队'), duration: 30, iterations: 8, driver: 'raidenshogun' }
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

    await new Promise((r) => setTimeout(r, 80))
    const p3 = await fetch(`${baseUrl}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    })
    assert.equal(p3.status, 429)

    ctrl1.abort()
    ctrl2.abort()
    await Promise.all([p1, p2])
    await new Promise((r) => setTimeout(r, 80))

    // Slot released cleanly after abort
    const afterAbort = await fetch(`${baseUrl}/panel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    })
    assert.equal(afterAbort.status, 200)

    // A stream holds its slot until it ends, not just until its headers are sent, and leaving frees it.
    const stream = (body: any, signal?: AbortSignal) =>
      fetch(`${baseUrl}/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(body),
        signal,
      })
    const leave = new AbortController()
    const running = await Promise.all([stream(slowState, leave.signal), stream(slowState, leave.signal)])
    assert.deepEqual(
      running.map((r) => r.status),
      [200, 200],
    )
    assert.equal((await stream(state)).status, 429)
    leave.abort()
    await new Promise((r) => setTimeout(r, 150))
    const next = await stream(state)
    assert.equal(next.status, 200)
    assert.match(await next.text(), /event: done/)
    assert.equal((await stream({ team: [] })).status, 400)
  })
}, 30000)

test('stale builds and historical baselines are detected by the client', () => {
  const cached = {
    version: simulationVersion,
    buildId: 'build-old-11111111',
    stateKey: '{"team":[]}',
    result: { buildId: 'build-old-11111111', engineId: 'axis', best: { dps: 100 } },
  }
  assert.equal(isLastSimCompatible(cached, '{"team":[]}', 'build-old-11111111'), true)
  assert.equal(isLastSimCompatible({ ...cached, version: 3 }, cached.stateKey, cached.buildId), false)
  assert.equal(isLastSimCompatible(cached, '{"team":[]}', 'build-new-22222222'), false)
  assert.equal(
    isLastSimCompatible({ version: 2, stateKey: '{"team":[]}', result: {} }, '{"team":[]}', 'build-new-22222222'),
    false,
  )

  assert.equal(isLastSimCompatible(cached, cached.stateKey), false)
  assert.equal(isLastSimCompatible({ ...cached, engineId: 'kqm' }, cached.stateKey, cached.buildId), false)
  for (const change of [{ engineId: 'standard' }, { buildId: 'different' }, { buildId: undefined }]) {
    assert.equal(
      isLastSimCompatible({ ...cached, result: { ...cached.result, ...change } }, cached.stateKey, cached.buildId),
      false,
    )
  }

  const snap = makeBaselineSnapshot(
    {
      engine: 'Genshin Axis',
      engineId: 'axis',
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
    () => ({ name: '莱欧斯利' }),
  )
  assert.equal(snap.engineId, 'axis')
  assert.equal(snap.buildId, 'abcd1234abcd1234')
  assert.equal(
    hasBaselineEngineMismatch(snap, { engineId: 'axis', buildId: 'abcd1234abcd1234', engine: 'renamed label' }),
    false,
  )
  assert.equal(
    hasBaselineEngineMismatch(snap, { engineId: 'axis', buildId: 'ffff0000ffff0000', engine: snap.engine }),
    true,
  )
  assert.equal(
    hasBaselineEngineMismatch(snap, { engineId: 'standard', buildId: 'abcd1234abcd1234', engine: 'gcsim' }),
    true,
  )
  // Legacy localStorage baseline without engineId still compares engine string
  assert.equal(hasBaselineEngineMismatch({ engine: 'gcsim v2.52.1 · 本地充能修正' }, { engine: 'Genshin Axis' }), true)

  assert.equal(abilityName('wriothesley', 'Normal 1', 1), '第 1 段')

  // Replay verification rejects even a single frame/damage mismatch
  const orig = {
    logs: [
      { frame: 10, event: 'damage', char_index: 0, msg: 'hit', logs: { abil: 'Normal 0', damage: 1000, crit: true } },
    ],
  }
  const badReplay = {
    logs: [
      { frame: 10, event: 'damage', char_index: 0, msg: 'hit', logs: { abil: 'Normal 0', damage: 1001, crit: true } },
    ],
  }
  assert.equal(matchesReplay(orig, orig), true)
  assert.equal(matchesReplay(orig, badReplay), false)
})

test('relative engine root, maximum decimal seed and replay use the same native version', async () => {
  const opts = { engineRoot: relative(process.cwd(), engineDir()) }
  const state = initial(catalog, '雷神国家队')
  const panel = await initialPanel(state, undefined, opts)
  const runtime = verifyRuntime(opts)
  assert.equal(panel.buildId, runtime.buildId)
  const cfg = prepare(state).base + 'active raidenshogun; raidenshogun skill; wait(90);\n'
  const seed = '18446744073709551615'
  const replay = await simulate(cfg, true, undefined, true, seed, runtime)
  assert.equal(replay.seed, seed)
  assert.equal(replay.version, panel.version)
  assert.ok(matchesReplay(await simulate(cfg, true, undefined, false, seed, runtime), replay))
  await assert.rejects(simulate(cfg, true, undefined, false, Number(seed), runtime), /十进制/)
})

test('shared panels isolate cancellation, discard abandoned work and retry errors', async () => {
  const state = initial(catalog, '雷神国家队')
  const panel = await initialPanel(state)
  const jobs = []
  const cached = createPanelCache({}, (_, signal) => {
    const deferred = Promise.withResolvers<typeof panel>()
    jobs.push({ ...deferred, signal })
    return deferred.promise
  })
  await assert.rejects(cached(state, AbortSignal.abort()), { name: 'AbortError' })
  const a = new AbortController(),
    b = new AbortController()
  const first = cached(state, a.signal)
  const second = cached(state, b.signal)
  assert.equal(jobs.length, 1)
  a.abort()
  await assert.rejects(first, { name: 'AbortError' })
  assert.equal(jobs[0].signal.aborted, false)
  b.abort()
  await assert.rejects(second, { name: 'AbortError' })
  assert.equal(jobs[0].signal.aborted, true)

  const retry = cached(state)
  jobs[0].resolve({ ...panel, active: 'obsolete' })
  await Bun.sleep(0)
  const follower = cached(state)
  assert.equal(jobs.length, 2)
  jobs[1].reject(Error('failed'))
  await Promise.all([retry, follower].map((p) => assert.rejects(p, /failed/)))

  const c = new AbortController()
  const third = cached(state, c.signal)
  const fourth = cached(state)
  c.abort()
  await assert.rejects(third, { name: 'AbortError' })
  assert.equal(jobs[2].signal.aborted, false)
  jobs[2].resolve(panel)
  assert.equal(await fourth, panel)
  assert.equal(await cached(state), panel)
  assert.equal(jobs.length, 3)
})
