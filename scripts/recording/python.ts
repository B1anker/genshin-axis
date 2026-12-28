// Helpers for locating and validating the Python runtime used by
// `bun run read:log` and `bun run read:combat`.

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { engineDir } from '../../lib/node/axis.ts'

// rapidocr-onnxruntime==1.2.3 & onnxruntime ship prebuilt wheels for Python 3.9–3.13;
// newer runtimes (e.g. Python 3.14 / 3.15) fail pip resolution.
export const SUPPORTED_PYTHON_MIN = [3, 9] as const
export const SUPPORTED_PYTHON_MAX = [3, 13] as const
export const PREFERRED_PYTHON_VERSION = '3.12'
export const REQUIRED_OCR_MODULES = ['rapidocr_onnxruntime', 'onnxruntime', 'cv2', 'numpy', 'av'] as const

export interface PythonCandidate {
  cmd: string
  prefixArgs: string[]
  label: string
}

export const ocrVenvDir = (root?: string) => join(engineDir(root), 'ocr')

export const ocrPythonPath = (venvDir = ocrVenvDir(), platform: NodeJS.Platform = process.platform) =>
  platform === 'win32' ? join(venvDir, 'Scripts', 'python.exe') : join(venvDir, 'bin', 'python')

/**
 * Pick the Python binary for recording scripts:
 * 1. Explicit `PYTHON` environment override
 * 2. Local `.engine/ocr` venv (supporting both POSIX `bin/python` and Windows `Scripts/python.exe`)
 * 3. System fallback (`python` on Windows, `python3` elsewhere)
 */
export function resolveRecordingPython(opts?: {
  envPython?: string
  venvDir?: string
  platform?: NodeJS.Platform
  exists?: (path: string) => boolean
}): string {
  const envPython = opts?.envPython ?? process.env.PYTHON
  if (envPython?.trim()) return envPython.trim()
  const platform = opts?.platform ?? process.platform
  const venvDir = opts?.venvDir ?? ocrVenvDir()
  const exists = opts?.exists ?? existsSync
  const local = ocrPythonPath(venvDir, platform)
  if (exists(local)) return local
  return platform === 'win32' ? 'python' : 'python3'
}

/** Parse `Python 3.12.16` or `3.12.16` into `[major, minor, patch]`. */
export function parsePythonVersion(text: string): [number, number, number] | null {
  const m = /\b(\d+)\.(\d+)(?:\.(\d+))?\b/.exec(text)
  if (!m) return null
  return [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)]
}

/** Check whether a parsed Python version falls within the supported 3.9–3.13 range. */
export function isSupportedPythonVersion(version: readonly [number, number, ...number[]]): boolean {
  const [major, minor] = version
  if (major !== SUPPORTED_PYTHON_MIN[0]) return false
  return minor >= SUPPORTED_PYTHON_MIN[1] && minor <= SUPPORTED_PYTHON_MAX[1]
}

export function formatPythonVersion(version: readonly [number, number, number]): string {
  return `${version[0]}.${version[1]}.${version[2]}`
}

/**
 * Ordered list of Python interpreters to try when `uv` is unavailable.
 * Includes standard PATH commands plus common Homebrew / mise / pyenv install locations
 * so users whose default `python3` is 3.14+ can still pick up an installed 3.12 automatically.
 */
export function pythonCandidates(
  platform: NodeJS.Platform = process.platform,
  home = homedir(),
  exists: (path: string) => boolean = existsSync,
): PythonCandidate[] {
  const minors = ['3.12', '3.11', '3.10', '3.13', '3.9']
  const out: PythonCandidate[] = []
  const seen = new Set<string>()
  const push = (cmd: string, prefixArgs: string[] = []) => {
    const label = prefixArgs.length ? `${cmd} ${prefixArgs.join(' ')}` : cmd
    if (seen.has(label)) return
    seen.add(label)
    out.push({ cmd, prefixArgs, label })
  }

  if (platform === 'win32') {
    for (const v of minors) push('py', [`-${v}`])
    for (const v of minors) push(`python${v}`)
    push('python')
    push('python3')
    return out
  }

  for (const v of minors) push(`python${v}`)

  // Non-shim version-manager installs (mise, Homebrew keg-only, pyenv).
  const extraPaths = [
    ...minors.map((v) => join(home, '.local', 'share', 'mise', 'installs', 'python', v, 'bin', 'python3')),
    ...minors.map((v) => `/opt/homebrew/opt/python@${v}/bin/python${v}`),
    ...minors.map((v) => `/usr/local/opt/python@${v}/bin/python${v}`),
  ]
  for (const p of extraPaths) {
    if (exists(p)) push(p)
  }

  push('python3')
  push('python')
  return out
}

export function formatUnsupportedPythonError(seen: { label: string; version: string }[]): string {
  const min = `${SUPPORTED_PYTHON_MIN[0]}.${SUPPORTED_PYTHON_MIN[1]}`
  const max = `${SUPPORTED_PYTHON_MAX[0]}.${SUPPORTED_PYTHON_MAX[1]}`
  const found = seen.length
    ? `当前检测到：${seen.map((s) => `${s.label} (${s.version})`).join('、')}。`
    : '当前 PATH 下未检测到可用的 Python 解释器。'
  return [
    `未找到兼容的 Python（录像识别依赖 rapidocr-onnxruntime / onnxruntime 需要 Python ${min}–${max}，推荐 ${PREFERRED_PYTHON_VERSION}）。`,
    found,
    '解决方式任选其一：',
    '  1. 安装 uv（https://docs.astral.sh/uv/）后重跑 `bun run setup:ocr`，uv 会自动下载独立的 Python 3.12；',
    `  2. 安装 Python ${PREFERRED_PYTHON_VERSION} 后重跑 \`bun run setup:ocr\`，或直接指定解释器：\`bun run setup:ocr --python /path/to/python${PREFERRED_PYTHON_VERSION}\`。`,
  ].join('\n')
}
