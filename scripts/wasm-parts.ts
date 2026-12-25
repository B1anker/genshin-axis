// Experimental Go/js build. Split after linking to preserve function indices
// and Go's internal calling convention. No toolchain runs on client requests.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib'
import { engineDir, moduleDir, fingerprint } from '../lib/node/axis.ts'
import { wasmRuntime, type WasmParts } from '../lib/node/wasm.ts'
import catalog from '../public/catalog.json' with { type: 'json' }
import formulaData from '../lib/formula-data.ts'
import { assemble, transformFunctionTable, writeSectionSize } from '../ui/src/engine/wasm-parts.ts'
import { compactMemory, functionTable } from './wasm-memory.ts'

function buildNamed() {
  const env = { ...process.env, GOOS: 'js', GOARCH: 'wasm', CGO_ENABLED: '0', GOWORK: 'off', GOFLAGS: '' }
  const goVersion = execFileSync('go', ['env', 'GOVERSION'], {
    cwd: moduleDir,
    env,
    encoding: 'utf8',
  }).trim()
  const version = fingerprint(goVersion, 'js', 'wasm')
  if (wasmRuntime({}).version !== version) throw Error('请用当前工具链运行 bun run build:wasm')
  const dir = mkdtempSync(join(tmpdir(), 'axis-parts-'))
  try {
    // Obtain an empty init-compatible function from this exact compiler.
    // A literal bare return would leave the Go stack pointer out of sync.
    const stub = join(dir, 'stub.go')
    writeFileSync(stub, 'package main\n\n//go:noinline\nfunc skipInit() {}\nfunc init() { skipInit() }\n')
    const overlay = join(dir, 'overlay.json')
    const {
      Replace,
      Spans,
    }: {
      Replace: Record<string, string>
      Spans: { Owner: string; Start: number; End: number }[]
    } = JSON.parse(
      execFileSync('go', ['run', '-mod=readonly', '../scripts/wasm-data.go', '../scripts/wasm-model.go', dir], {
        cwd: moduleDir,
        encoding: 'utf8',
        env: { ...process.env, GOWORK: 'off', GOFLAGS: '' },
      }),
    )
    Replace[join(moduleDir, 'cmd/axis/skip_js.go')] = stub
    writeFileSync(overlay, JSON.stringify({ Replace }))
    const out = join(dir, 'axis.wasm')
    // Keep inlining on the simulation hot path. Limit shared metadata
    // from per-item implementations, config parsing and serialization.
    const noInline = [
      ...['characters', 'weapons', 'artifacts'].map((pkg) => 'github.com/genshinsim/gcsim/internal/' + pkg + '/...'),
      'encoding/...',
      'reflect',
      'regexp/...',
      'fmt',
      'math/big',
      'strconv',
      'github.com/mailru/...',
      'github.com/genshinsim/gcsim/pkg/gcs/...',
    ]
    // Go 1.27 still ships the smaller v1 implementation of encoding/json.
    const flags = /^go1\.27\b/.test(goVersion) ? { GOEXPERIMENT: 'nojsonv2' } : {}
    execFileSync(
      'go',
      [
        'build',
        '-buildvcs=false',
        '-mod=readonly',
        '-trimpath',
        '-overlay',
        overlay,
        ...noInline.map((pkg) => '-gcflags=' + pkg + '=-l'),
        '-ldflags',
        '-w -X main.version=' + version,
        '-o',
        out,
        './cmd/axis',
      ],
      { cwd: moduleDir, env: { ...env, ...flags }, stdio: 'inherit' },
    )
    return {
      bytes: compactMemory(readFileSync(out)),
      version,
      spans: Spans,
      payload: readFileSync(join(dir, 'static.bin')),
    }
  } finally {
    rmSync(dir, { force: true, recursive: true })
  }
}

function packages() {
  const owners = new Map<string, string>()
  for (const [type, kind, entries] of [
    ['character', 'char', catalog.characters],
    ['weapon', 'weapon', catalog.weapons],
    ['artifact', 'set', catalog.sets],
  ] as const) {
    const imports = readFileSync(join(moduleDir, 'pkg/simulation/imports.' + type + '.dm.go'), 'utf8')
    const missing = new Set(entries.map((entry) => entry.id))
    for (const [, pkg] of imports.matchAll(/_ "github\.com\/genshinsim\/gcsim\/internal\/(.+?)"/g)) {
      const dir = join(moduleDir, 'internal', pkg)
      const src = readdirSync(dir)
        .filter((f) => f.endsWith('.go') && !f.endsWith('_test.go'))
        .map((f) => readFileSync(join(dir, f), 'utf8'))
        .join('\n')
      const id = src.match(/core\.Register(?:Char|Weapon|Set)Func\(keys\.(\w+),/)?.[1].toLowerCase()
      if (!id || !missing.delete(id)) throw Error('无法确定分片归属 ' + pkg)
      owners.set(pkg.replaceAll('/', '_'), kind + '-' + id)
    }
    if (missing.size) throw Error('缺少分片 ' + [...missing].join(', '))
  }
  return {
    owners,
    keyFor(pkg: string) {
      const traveler = /^characters_traveler_common(?:_(\w+))?$/.exec(pkg)
      const key = traveler ? 'shared-' + (traveler[1] ?? 'traveler') : owners.get(pkg)
      if (!key) throw Error('未识别的实现包 ' + pkg)
      return key
    },
  }
}

// Only accept the Go linker layout we understand. A toolchain change should
// fail this experimental build rather than silently ship a partial roster.
function inspect(bytes: Buffer) {
  let p = 8
  function u32() {
    let value = 0
    for (let shift = 0; shift < 35 && p < bytes.length; shift += 7) {
      const byte = bytes[p++]
      value |= (byte & 127) << shift
      if (!(byte & 128)) return value >>> 0
    }
    throw Error('无效的 WASM 长度')
  }
  function string() {
    const size = u32()
    return bytes.subarray(p, (p += size)).toString()
  }
  let imports = 0,
    sizeOffset = 0,
    codeEnd = 0,
    nameOffset = 0
  const starts: number[] = [],
    names: string[] = []
  while (p < bytes.length) {
    const start = p
    const id = bytes[p++]
    const length = u32()
    const end = p + length
    if (end > bytes.length) throw Error('无效的 WASM 段')
    if (id === 2) imports = u32()
    if (id === 10) {
      sizeOffset = start + 1
      if (p !== sizeOffset + 5) throw Error('未知的 Go 代码段格式')
      const count = u32()
      for (let i = 0; i < count; i++) {
        starts.push(p)
        const size = u32()
        p += size
      }
      starts.push(p)
      codeEnd = end
      if (p !== end) throw Error('代码段长度错误')
    }
    if (!id && string() === 'name') {
      if (end !== bytes.length || u32() !== 1) throw Error('未知的 Go 函数名格式')
      nameOffset = start
      u32()
      const count = u32()
      for (let i = 0; i < count; i++) {
        if (u32() !== imports + i) throw Error('函数编号不连续')
        names.push(string())
      }
    }
    p = end
  }
  const stub = names.indexOf('main.skipInit')
  if (stub < 0 || !codeEnd || !nameOffset || names.length + 1 !== starts.length) throw Error('无法读取 Go 函数表')
  return { sizeOffset, codeEnd, nameOffset, starts, names, noop: bytes.subarray(starts[stub], starts[stub + 1]) }
}

function words(...values: number[]) {
  const buf = Buffer.alloc(values.length * 4)
  values.forEach((v, i) => buf.writeUInt32LE(v, i * 4))
  return buf
}

// Quality 11 is expensive. Keep only the latest encoded core and verify it
// against the exact current bytes, independent of compiler and build flags.
export function compressCore(raw: Buffer, dir = engineDir()) {
  const path = join(dir, 'axis-core.br')
  try {
    const cached = readFileSync(path)
    if (brotliDecompressSync(cached, { maxOutputLength: raw.length }).equals(raw)) return cached
  } catch {
    // Missing or truncated cache. Regenerate before accepting requests.
  }
  const br = brotliCompressSync(raw, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_LGWIN]: 24,
    },
  })
  const tmp = path + '.' + process.pid + '.tmp'
  writeFileSync(tmp, br)
  renameSync(tmp, path)
  return br
}

export function buildWasmParts({ compact = false } = {}): WasmParts {
  const { bytes, version, payload, spans } = buildNamed()
  const { sizeOffset, codeEnd, nameOffset, starts, names, noop } = inspect(bytes)
  const { owners, keyFor } = packages()
  const trap = Buffer.from([3, 0, 0, 11]) // body size, local count, unreachable, end
  const pieces = new Map<string, Buffer[]>()
  const base: Buffer[] = [bytes.subarray(0, starts[0])]
  let offset = starts[0]
  for (let i = 0; i < names.length; i++) {
    const match = names[i].match(
      /^github\.com_genshinsim_gcsim_internal_((?:characters|artifacts|weapons)_[^.]+)\.(.+)$/,
    )
    const body = bytes.subarray(starts[i], starts[i + 1])
    let replacement: Buffer = body
    if (match && match[1] !== 'weapons_common') {
      const [, pkg, fn] = match
      const key = keyFor(pkg)
      // Go executes every package initializer. Unloaded packages must not
      // register handlers. Any unexpected call to unselected code traps.
      replacement = /^init(?:\.\d+)?$/.test(fn) ? noop : trap
      if (!pieces.has(key)) pieces.set(key, [])
      pieces.get(key).push(words(offset, replacement.length, body.length), body)
    }
    base.push(replacement)
    offset += replacement.length
  }
  for (const key of owners.values()) if (!pieces.has(key)) throw Error('空分片 ' + key)
  const size = offset - sizeOffset - 5
  const { table, count } = functionTable(bytes, codeEnd)
  const tableAt = offset + table - codeEnd
  const core = Buffer.concat([words(sizeOffset, size, tableAt, count), ...base, bytes.subarray(codeEnd, nameOffset)])
  const module = core.subarray(16)
  writeSectionSize(module, sizeOffset, size)
  transformFunctionTable(module, tableAt, count, false)
  // Reuse the same patches for data, leaving zeroes at the original
  // addresses. Only function replacements can change the code section size.
  const start = module.indexOf(payload, offset)
  if (start < 0 || module.indexOf(payload, start + 1) >= 0) throw Error('无法定位静态数据')
  const records = new Set<string>()
  for (const { Owner, Start, End } of spans) {
    const key = Owner.includes('/') ? keyFor(Owner.replaceAll('/', '_')) : Owner
    if (!pieces.has(key)) throw Error('未识别的数据分片 ' + key)
    records.add(Owner)
    const data = payload.subarray(Start, End)
    pieces.get(key).push(words(start + Start, data.length, data.length), data)
    module.fill(0, start + Start, start + End)
  }
  for (const key of owners.values()) {
    if (!key.startsWith('set-') && !records.has(key)) throw Error('缺少静态数据 ' + key)
  }
  const parts: WasmParts['parts'] = new Map()
  const hash = createHash('sha256')
  function add(key: string, raw: Buffer) {
    hash.update(key).update('\0').update(createHash('sha256').update(raw).digest())
    const br =
      compact && key === 'core'
        ? compressCore(raw)
        : brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } })
    parts.set(key, { raw, br })
  }
  for (const [key, buffers] of pieces) {
    const [kind, id] = key.split('-')
    const data = kind === 'char' ? formulaData.characters[id] : kind === 'weapon' ? formulaData.weapons[id] : null
    const formula = data ? Buffer.from(JSON.stringify([kind, id, data])) : Buffer.alloc(0)
    add(key, Buffer.concat([words(formula.length), formula, ...buffers]))
  }
  const restored = assemble(
    core,
    [...parts.values()].map((p) => p.raw),
  )
  if (!bytes.subarray(0, nameOffset).equals(restored)) throw Error('分片还原结果与原始模块不一致')
  add('core', core)
  return { buildId: hash.digest('hex'), version, parts }
}
