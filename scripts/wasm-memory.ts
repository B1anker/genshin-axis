import { writeSectionSize } from '../ui/src/engine/wasm-parts.ts'

// Go 1.20+ pcHeader, little endian, one-byte instruction quantum, 64-bit
// pointers. Reject ambiguous or unfamiliar layouts before transforming data.
export function functionTable(bytes: Buffer, dataStart: number) {
  const magic = Buffer.from('f1ffffff00000108', 'hex')
  const header = bytes.indexOf(magic, dataStart)
  if (header < 0 || bytes.indexOf(magic, header + 1) !== -1) throw Error('无法定位 Go 函数表')
  const count = Number(bytes.readBigUInt64LE(header + 8))
  const table = header + Number(bytes.readBigUInt64LE(header + 64))
  if (!count || table < header + 72 || table + count * 8 + 4 > bytes.length) throw Error('无效的 Go 函数表')
  return { table, count }
}

// Go omits short runs of zeros, emitting up to 100,000 active segments.
// A single contiguous image compresses better and keeps static arrays intact.
export function compactMemory(bytes: Buffer): Buffer {
  if (bytes.subarray(0, 8).toString('hex') !== '0061736d01000000') throw Error('无效的 WASM 文件')
  let p = 8,
    end = bytes.length
  function read(signed = false) {
    let value = 0
    for (let shift = 0; shift <= 28 && p < end; shift += 7) {
      const b = bytes[p++]
      if (shift === 28 && b > 7) break
      value |= (b & 127) << shift
      if (!(b & 128)) {
        if (signed && b & 64) break
        return value
      }
    }
    throw Error('无效的 WASM 长度或内存地址')
  }

  let memory = 0,
    start = 0,
    tail = 0
  const segments: { addr: number; src: number; size: number }[] = []
  while (p < bytes.length) {
    const at = p,
      id = bytes[p++]
    end = bytes.length
    const length = read()
    end = p + length
    if (end > bytes.length) throw Error('WASM 段越界')
    if (id === 2) {
      // Gaps are only guaranteed zero in a fresh, module-defined memory.
      for (let n = read(); n; n--) {
        for (let i = 0; i < 2; i++) {
          const size = read()
          p += size
        }
        if (read() !== 0) throw Error('仅支持 Go 函数导入')
        read()
      }
    } else if (id === 5) {
      if (memory || read() !== 1 || read() !== 0) throw Error('未知的 Go 内存布局')
      memory = read() * 65536
    } else if (id === 12) {
      throw Error('不支持带有 DataCount 的 WASM')
    } else if (id === 11) {
      if (start || !memory) throw Error('无效的 Go 数据段')
      start = at
      tail = end
      for (let n = read(); n; n--) {
        if (read() !== 0 || bytes[p++] !== 0x41) throw Error('未知的 WASM 数据段模式')
        const addr = read(true)
        if (bytes[p++] !== 0x0b) throw Error('未知的 WASM 数据段地址')
        const size = read()
        if (!size || p + size > end || addr + size > memory) throw Error('WASM 数据段越界')
        segments.push({ addr, src: p, size })
        p += size
      }
    } else {
      p = end
    }
    if (p !== end) throw Error('WASM 段长度错误')
  }
  if (!segments.length) throw Error('缺少 Go 内存数据')
  segments.sort((a, b) => a.addr - b.addr)
  const base = segments[0].addr,
    last = segments.at(-1)!
  const size = last.addr + last.size - base
  // Bound allocation if a future linker uses very sparse memory layouts.
  if (size > Math.max(bytes.length, 65536)) throw Error('Go 初始内存过于稀疏')

  // One active segment at i32.const base, with Go-style fixed-width LEBs.
  const image = start + 20
  const out = Buffer.alloc(image + size + bytes.length - tail)
  bytes.copy(out, 0, 0, start)
  out[start] = 11
  writeSectionSize(out, start + 1, size + 14)
  out.set([1, 0, 0x41], start + 6)
  writeSectionSize(out, start + 9, base)
  out[start + 14] = 0x0b
  writeSectionSize(out, start + 15, size)
  let next = base
  for (const { addr, src, size } of segments) {
    if (addr < next) throw Error('WASM 数据段重叠')
    bytes.copy(out, image + addr - base, src, src + size)
    next = addr + size
  }
  bytes.copy(out, image + size, tail)
  return out
}
