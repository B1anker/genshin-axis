import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { axisExecutable, rustAxisExecutable } from '../lib/node/axis.ts'
import { compareCombat, compareHitLogs, replay, replayError } from '../scripts/rust-replay.ts'
import { checkRust, rustWasm } from '../scripts/rust-validation.ts'

const fixture = (name: string) => readFileSync(join(import.meta.dir, '../rust/fixtures', name + '.txt'), 'utf8')
const config = fixture('charlotte-c0')
const wasm = rustWasm()
const seed = 1

async function matchingClis(input: string) {
  const [go, native] = await Promise.all(
    [axisExecutable(), rustAxisExecutable()].map((bin) => replay(bin, input, seed)),
  )
  if (go.kind === 'ok' && native.kind === 'ok') expect(compareCombat(go.trace, native.trace)).toBeUndefined()
  else expect(native).toEqual(go)
  return native
}

// Keep the real ABI and parser. Corrupt one field only after each fresh WASM replay.
function changing(mutate: (trace: any) => void): typeof wasm {
  return (...args) => {
    const trace = wasm(...args)
    mutate(trace)
    return trace
  }
}

const enemyHit = (trace: any) => trace.logs.find((e: any) => e.event === 'damage' && e.logs.target > 0)
const changeTalent = (trace: any) => {
  trace.logs.find((e: any) => e.event === 'calc' && e.logs.talent > 0).logs.talent += 1
}

test('matching CLI replays still require the same WASM seed, hits and valid calculations', async () => {
  const native = await matchingClis(config)
  if (native.kind !== 'ok') throw Error(native.reason)
  checkRust(wasm, config, seed, native)
  const verify = (mutate: (trace: any) => void) => () => checkRust(changing(mutate), config, seed, native)
  expect(verify((t) => t.seed++)).toThrow('wrong WASM seed')
  expect(verify((t) => enemyHit(t).frame++)).toThrow('native Rust vs WASM: hits')
  expect(verify(changeTalent)).toThrow(/native Rust vs WASM: hitLogs.*talent/)
  expect(verify((t) => enemyHit(t).logs.actual_damage++)).toThrow(/native Rust vs WASM: hitLogs.*actual_damage/)
})

test('matching CLI rejections still require WASM to reject for the same supported reason', async () => {
  const jump = fixture('fuzz/fuzz-0086')
  const charge = fixture('fuzz/fuzz-5k-0311')
  const [valid, rejected, other] = await Promise.all([config, jump, charge].map(matchingClis))
  expect(valid.kind).toBe('ok')
  if (rejected.kind !== 'rejected') throw Error('expected the jump to be rejected')
  expect(other.kind).toBe('rejected')
  expect(other).not.toEqual(rejected)
  checkRust(wasm, jump, seed, rejected)
  checkRust(wasm, charge, seed, other)
  expect(() => checkRust(wasm, config, seed, rejected)).toThrow('native Rust rejected')
  expect(() => checkRust(wasm, jump, seed, valid)).toThrow('WASM replay failed')
  expect(() => checkRust(wasm, charge, seed, rejected)).toThrow('WASM replay failed')
  const failed = replayError(rejected.reason, 2)
  expect(failed.kind).toBe('error')
  expect(() => checkRust(wasm, jump, seed, failed)).toThrow('WASM replay failed')
})

test('identical Rust regressions must fail formula and total checks even when the targets agree', async () => {
  const native = await matchingClis(config)
  if (native.kind !== 'ok') throw Error(native.reason)
  const verify = (mutate: (trace: any) => void, message: string) => {
    const corrupted = structuredClone(native)
    mutate(corrupted.trace)
    const altered = changing(mutate)
    const browser = altered('replay', config, BigInt(seed))
    expect(compareCombat(corrupted.trace, browser)).toBeUndefined()
    expect(compareHitLogs(corrupted.trace, browser)).toBeUndefined()
    expect(() => checkRust(altered, config, seed, corrupted)).toThrow(message)
  }
  verify(changeTalent, 'formula[')
  verify((t) => t.total_damage++, 'enemy damage sum')
  verify((t) => t.dps++, 'invalid dps')
  verify((t) => (enemyHit(t).logs.actual_damage = -1), 'invalid enemy damage')
  verify((t) => (enemyHit(t).logs.damage = null), 'invalid hit damage')
})
