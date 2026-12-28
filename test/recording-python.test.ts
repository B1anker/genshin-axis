import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import {
  formatPythonVersion,
  formatUnsupportedPythonError,
  isSupportedPythonVersion,
  ocrPythonPath,
  parsePythonVersion,
  pythonCandidates,
  resolveRecordingPython,
} from '../scripts/recording/python.ts'

describe('recording python helper', () => {
  test('parsePythonVersion and isSupportedPythonVersion accept 3.9–3.13 and reject 3.8 / 3.14+', () => {
    expect(parsePythonVersion('Python 3.12.16')).toEqual([3, 12, 16])
    expect(parsePythonVersion('3.15.3')).toEqual([3, 15, 3])
    expect(parsePythonVersion('Python 3.10')).toEqual([3, 10, 0])
    expect(parsePythonVersion('not a version')).toBeNull()

    expect(isSupportedPythonVersion([3, 8, 18])).toBe(false)
    expect(isSupportedPythonVersion([3, 9, 6])).toBe(true)
    expect(isSupportedPythonVersion([3, 12, 16])).toBe(true)
    expect(isSupportedPythonVersion([3, 13, 2])).toBe(true)
    expect(isSupportedPythonVersion([3, 14, 0])).toBe(false)
    expect(isSupportedPythonVersion([3, 15, 3])).toBe(false)
    expect(isSupportedPythonVersion([2, 7, 18])).toBe(false)
    expect(formatPythonVersion([3, 12, 16])).toBe('3.12.16')
  })

  test('ocrPythonPath and resolveRecordingPython support POSIX, Windows, and PYTHON override', () => {
    expect(ocrPythonPath('/repo/.engine/ocr', 'darwin')).toBe(join('/repo/.engine/ocr', 'bin', 'python'))
    expect(ocrPythonPath('/repo/.engine/ocr', 'win32')).toBe(join('/repo/.engine/ocr', 'Scripts', 'python.exe'))

    expect(
      resolveRecordingPython({
        envPython: '/custom/py312',
        venvDir: '/repo/.engine/ocr',
        platform: 'darwin',
        exists: () => true,
      }),
    ).toBe('/custom/py312')

    expect(
      resolveRecordingPython({
        envPython: '',
        venvDir: '/repo/.engine/ocr',
        platform: 'win32',
        exists: (p) => p === join('/repo/.engine/ocr', 'Scripts', 'python.exe'),
      }),
    ).toBe(join('/repo/.engine/ocr', 'Scripts', 'python.exe'))

    expect(
      resolveRecordingPython({
        envPython: '',
        venvDir: '/repo/.engine/ocr',
        platform: 'win32',
        exists: () => false,
      }),
    ).toBe('python')

    expect(
      resolveRecordingPython({
        envPython: '',
        venvDir: '/repo/.engine/ocr',
        platform: 'linux',
        exists: () => false,
      }),
    ).toBe('python3')
  })

  test('pythonCandidates prioritizes 3.12 and includes existing mise/Homebrew installs on POSIX', () => {
    const misePy = '/home/u/.local/share/mise/installs/python/3.12/bin/python3'
    const cands = pythonCandidates('darwin', '/home/u', (p) => p === misePy)
    expect(cands[0]).toEqual({ cmd: 'python3.12', prefixArgs: [], label: 'python3.12' })
    expect(cands.some((c) => c.cmd === misePy)).toBe(true)
    expect(cands.at(-2)?.cmd).toBe('python3')

    const winCands = pythonCandidates('win32', 'C:\\Users\\u', () => false)
    expect(winCands[0]).toEqual({ cmd: 'py', prefixArgs: ['-3.12'], label: 'py -3.12' })
    expect(winCands.some((c) => c.cmd === 'python')).toBe(true)
  })

  test('formatUnsupportedPythonError clearly lists detected runtimes and fixes', () => {
    const msg = formatUnsupportedPythonError([{ label: 'python3', version: '3.15.3' }])
    expect(msg).toContain('3.9–3.13')
    expect(msg).toContain('python3 (3.15.3)')
    expect(msg).toContain('bun run setup:ocr')
  })
})
