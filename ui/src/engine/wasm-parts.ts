import type { WasmRuntime } from '@lib/simulation/runtime.ts'
import type formulaData from '@lib/formula-data.ts'
import { getLocale, translate } from '../lib/i18n/core'
import '../lib/locales/audit'

// Only registration IDs affect the module. Levels, rolls, counts and slot
// order are still inputs to the same Go instance.
export function teamParts(input: any): string[] {
  const parts = new Set<string>()
  for (const { id, weapon, sets } of input.team) {
    parts.add('char-' + id)
    parts.add('weapon-' + weapon)
    for (const set of sets) if (set) parts.add('set-' + set)
    const traveler = /^(?:aether|lumine)(anemo|geo|electro|dendro|hydro|pyro|cryo)$/.exec(id)
    if (traveler) {
      parts.add('shared-traveler')
      parts.add('shared-' + traveler[1])
    }
  }
  return [...parts].sort()
}

// Code section size uses the same fixed-width unsigned LEB128 as Go's linker.
export function writeSectionSize(bytes: Uint8Array, offset: number, size: number) {
  for (let i = 0; i < 4; i++, size >>>= 7) bytes[offset + i] = 128 | (size & 127)
  bytes[offset + 4] = size
}

// Go's function table consists of (PC, record offset) pairs. Each record
// starts with (PC, name offset). Their small successive differences compress
// much better than absolute positions. Restore them before compilation.
export function transformFunctionTable(bytes: Uint8Array, table: number, count: number, decode: boolean) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  function step(at: number, prev: number) {
    const value = view.getUint32(at, true)
    const next = (decode ? value + prev : value - prev) >>> 0
    view.setUint32(at, next, true)
    return decode ? next : value
  }
  let pc = 0,
    offset = 0,
    entry = 0,
    name = 0
  let nextRow = table + count * 8 + 4
  for (let i = 0; i < count; i++) {
    const at = table + 8 * i
    pc = step(at, pc)
    offset = step(at + 4, offset)
    const row = table + offset
    if (row < nextRow || row + 8 > bytes.length) throw Error(translate(getLocale(), 'engine.wasmParts.funcRecordOob'))
    entry = step(row, entry)
    if (entry !== pc) throw Error(translate(getLocale(), 'engine.wasmParts.funcEntryMismatch'))
    name = step(row + 4, name)
    nextRow = row + 8
  }
}

// The four words before the module specify its code size field, initial
// size, function table and row count. Each piece has a length-prefixed explanation
// record followed by patches for function bodies and fixed-length data slots.
export function assemble(core: Uint8Array, parts: Uint8Array[], formulas?: typeof formulaData) {
  const header = new DataView(core.buffer, core.byteOffset, core.byteLength)
  const base = core.subarray(16)
  const patches: { at: number; remove: number; code: Uint8Array }[] = []
  let delta = 0
  for (const part of parts) {
    const data = new DataView(part.buffer, part.byteOffset, part.byteLength)
    const start = 4 + data.getUint32(0, true)
    if (start >= part.length) throw Error(translate(getLocale(), 'engine.wasmParts.partHeaderError'))
    if (formulas && start > 4) {
      const [kind, id, value] = JSON.parse(new TextDecoder().decode(part.subarray(4, start)))
      if (kind === 'char') formulas.characters[id] = value
      else if (kind === 'weapon') formulas.weapons[id] = value
      else throw Error(translate(getLocale(), 'engine.wasmParts.unknownFormulaData'))
    }
    for (let p = start; p < part.length; ) {
      const at = data.getUint32(p, true)
      const remove = data.getUint32(p + 4, true)
      const length = data.getUint32(p + 8, true)
      p += 12
      if (p + length > part.length || at + remove > base.length)
        throw Error(translate(getLocale(), 'engine.wasmParts.partLengthError'))
      patches.push({ at, remove, code: part.subarray(p, p + length) })
      delta += length - remove
      p += length
    }
  }
  const result = new Uint8Array(base.length + delta)
  let src = 0,
    dest = 0
  for (const { at, remove, code } of patches.sort((a, b) => a.at - b.at)) {
    if (at < src) throw Error(translate(getLocale(), 'engine.wasmParts.partOverlap'))
    result.set(base.subarray(src, at), dest)
    dest += at - src
    result.set(code, dest)
    dest += code.length
    src = at + remove
  }
  result.set(base.subarray(src), dest)
  writeSectionSize(result, header.getUint32(0, true), header.getUint32(4, true) + delta)
  transformFunctionTable(result, header.getUint32(8, true) + delta, header.getUint32(12, true), true)
  return result
}

export async function compileTeam(runtime: WasmRuntime, input: any, formulas: typeof formulaData) {
  const [core, ...pieces] = await Promise.all(
    ['core', ...teamParts(input)].map(async (key) => {
      if (!/^[a-z0-9-]+$/.test(key)) throw Error(translate(getLocale(), 'engine.wasmParts.invalidPartName'))
      const res = await fetch('/axis-parts/' + runtime.buildId + '/' + key + '.bin')
      if (!res.ok) throw Error(translate(getLocale(), 'engine.wasmParts.loadPartFailed', { key }))
      return new Uint8Array(await res.arrayBuffer())
    }),
  )
  return WebAssembly.compile(assemble(core, pieces, formulas))
}
