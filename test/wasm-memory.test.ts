import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { test } from 'bun:test'
import { compactMemory, functionTable } from '../scripts/wasm-memory.ts'
import { compressCore } from '../scripts/wasm-parts.ts'
import { transformFunctionTable } from '../ui/src/engine/wasm-parts.ts'

function moduleWith(...segments: number[][]) {
  const data = [segments.length, ...segments.flat()]
  return Buffer.from([
    0,
    97,
    115,
    109,
    1,
    0,
    0,
    0,
    5,
    3,
    1,
    0,
    1, // one fresh page
    7,
    5,
    1,
    1,
    109,
    2,
    0, // export memory as m
    11,
    data.length,
    ...data,
    0,
    5,
    4,
    110,
    97,
    109,
    101, // trailing name section
  ])
}

test('compacting unordered Go segments preserves addresses, zero gaps and custom sections', () => {
  const bytes = moduleWith([0, 65, 0xca, 0, 11, 2, 1, 2], [0, 65, 0xc0, 0, 11, 1, 3])
  const merged = compactMemory(bytes)
  function image(source: Buffer) {
    const { exports } = new WebAssembly.Instance(new WebAssembly.Module(source))
    return new Uint8Array((exports.m as WebAssembly.Memory).buffer)
  }
  assert.deepEqual(image(merged), image(bytes))
  assert.deepEqual(merged.subarray(-7), bytes.subarray(-7))
  assert.deepEqual(compactMemory(merged), merged)
})

test('compacting fails closed on unsupported memory and invalid segments', () => {
  const segment = [0, 65, 1, 11, 1, 7]
  assert.throws(() => compactMemory(moduleWith(segment, segment)), /重叠/)
  assert.throws(() => compactMemory(moduleWith([1, 1, 7])), /模式/)
  assert.throws(() => compactMemory(moduleWith([0, 65, 127, 11, 1, 7])), /地址/)
  assert.throws(() => compactMemory(moduleWith([0, 65, 0x80, 0x80, 4, 11, 1, 7])), /越界/)
  assert.throws(() => compactMemory(moduleWith(segment.slice(0, -1))), /越界/)
})

test('Go function table delta encoding restores non-monotone names and rejects bad offsets', () => {
  const image = Buffer.alloc(128)
  image.write('f1ffffff00000108', 0, 'hex')
  image.writeBigUInt64LE(2n, 8)
  image.writeBigUInt64LE(72n, 64)
  const { table, count } = functionTable(image, 0)
  // Two (PC, offset) pairs, a sentinel, then (entry PC, name) records.
  ;[1, 20, 17, 28, 18, 1, 500, 17, 2].forEach((v, i) => image.writeUInt32LE(v, table + i * 4))
  const bytes = Buffer.from(image)
  transformFunctionTable(bytes, table, count, false)
  assert.equal(bytes.readInt32LE(table + 32), -498)
  transformFunctionTable(bytes, table, count, true)
  assert.deepEqual(bytes, image)
  bytes.writeUInt32LE(0, table + 4)
  assert.throws(() => transformFunctionTable(bytes, table, count, false), /越界/)
  image.writeUInt32LE(0, table + 20)
  assert.throws(() => transformFunctionTable(image, table, count, false), /入口/)
  assert.throws(() => functionTable(image, 1), /定位/)
})

test('compact mode reuses only a valid Brotli encoding of the current core', () => {
  const dir = mkdtempSync(join(tmpdir(), 'axis-core-test-'))
  try {
    const core = Buffer.from('test core')
    const br = compressCore(core, dir)
    assert.deepEqual(compressCore(core, dir), br)
    const next = Buffer.from('next core')
    assert.deepEqual(brotliDecompressSync(compressCore(next, dir)), next)
    writeFileSync(join(dir, 'axis-core.br'), br.subarray(0, 2))
    assert.deepEqual(brotliDecompressSync(compressCore(next, dir)), next)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
