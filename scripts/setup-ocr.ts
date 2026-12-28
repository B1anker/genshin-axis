// One-command setup for the recording OCR/ONNX Python environment (`.engine/ocr`)
// and Hugging Face ONNX vision models (`.engine/models`).
// Prefers `uv` (which automatically provisions Python 3.12 even when system python3 is 3.14+
// or absent), and falls back to probing compatible Python 3.9–3.13 runtimes + `venv` + `pip`.
//   bun run setup:ocr [--python <path|version>] [--no-uv] [--no-models] [--force] [--check]

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { ALL_MODEL_KEYS, MODEL_MANIFEST, checkCombatModels, ensureCombatModels } from './recording/models.ts'
import {
  PREFERRED_PYTHON_VERSION,
  REQUIRED_OCR_MODULES,
  SUPPORTED_PYTHON_MAX,
  SUPPORTED_PYTHON_MIN,
  formatPythonVersion,
  formatUnsupportedPythonError,
  isSupportedPythonVersion,
  ocrPythonPath,
  ocrVenvDir,
  parsePythonVersion,
  pythonCandidates,
  type PythonCandidate,
} from './recording/python.ts'

const requirementsPath = fileURLToPath(new URL('./recording/requirements.txt', import.meta.url))

function probeCommand(cmd: string, args: string[]): { ok: boolean; stdout: string; stderr: string } {
  const res = spawnSync(cmd, args, { encoding: 'utf8' })
  return {
    ok: !res.error && res.status === 0,
    stdout: (res.stdout ?? '').trim(),
    stderr: (res.stderr ?? '').trim(),
  }
}

function probePython(cmd: string, prefixArgs: string[] = []): [number, number, number] | null {
  const r = probeCommand(cmd, [...prefixArgs, '--version'])
  if (!r.ok) return null
  return parsePythonVersion(`${r.stdout}\n${r.stderr}`)
}

function probeOcrImports(pythonExe: string): { ok: boolean; detail: string } {
  const code = `import ${REQUIRED_OCR_MODULES.join(', ')}; print(onnxruntime.__version__)`
  const r = probeCommand(pythonExe, ['-c', code])
  return { ok: r.ok, detail: r.ok ? r.stdout : r.stderr || r.stdout }
}

function runInherit(cmd: string, args: string[]) {
  console.log(`$ ${cmd} ${args.join(' ')}`)
  const res = spawnSync(cmd, args, { stdio: 'inherit' })
  if (res.error) throw Error(`无法执行 ${cmd}：${res.error.message}`)
  if (res.status !== 0) throw Error(`命令执行失败（退出码 ${res.status ?? '?'}）：${cmd} ${args.join(' ')}`)
}

function hasUv(): boolean {
  return probeCommand('uv', ['--version']).ok
}

function looksLikeVersionSpec(spec: string): boolean {
  return /^3\.\d+(?:\.\d+)?$/.test(spec.trim())
}

function findCompatiblePython(explicit?: string): { candidate: PythonCandidate; version: [number, number, number] } {
  const seen: { label: string; version: string }[] = []
  const list: PythonCandidate[] = explicit ? [{ cmd: explicit, prefixArgs: [], label: explicit }] : pythonCandidates()

  for (const cand of list) {
    const ver = probePython(cand.cmd, cand.prefixArgs)
    if (!ver) continue
    if (isSupportedPythonVersion(ver)) {
      return { candidate: cand, version: ver }
    }
    seen.push({ label: cand.label, version: formatPythonVersion(ver) })
  }
  throw Error(formatUnsupportedPythonError(seen))
}

async function main() {
  const { values } = parseArgs({
    options: {
      python: { type: 'string' },
      'no-uv': { type: 'boolean', default: false },
      'no-models': { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      check: { type: 'boolean', default: false },
    },
  })

  const venvDir = ocrVenvDir()
  const venvPython = ocrPythonPath(venvDir)
  const explicitPython = values.python?.trim() || undefined
  const minStr = `${SUPPORTED_PYTHON_MIN[0]}.${SUPPORTED_PYTHON_MIN[1]}`
  const maxStr = `${SUPPORTED_PYTHON_MAX[0]}.${SUPPORTED_PYTHON_MAX[1]}`

  if (values.check) {
    if (!existsSync(venvPython)) {
      console.error(`未找到 ${venvPython}，请先运行 bun run setup:ocr`)
      process.exitCode = 1
      return
    }
    const ver = probePython(venvPython)
    if (!ver || !isSupportedPythonVersion(ver)) {
      console.error(
        `现有 ${venvPython} 版本为 ${ver ? formatPythonVersion(ver) : '未知'}（需要 Python ${minStr}–${maxStr}），请运行 bun run setup:ocr 重建`,
      )
      process.exitCode = 1
      return
    }
    const check = probeOcrImports(venvPython)
    if (!check.ok) {
      console.error(`现有 ${venvPython} 缺少录像识别依赖，请运行 bun run setup:ocr\n${check.detail}`)
      process.exitCode = 1
      return
    }
    console.log(
      `OCR Python 环境已就绪：${venvPython} (Python ${formatPythonVersion(ver)}, onnxruntime ${check.detail})`,
    )
    if (!values['no-models']) {
      const m = checkCombatModels()
      if (!m.ok) {
        const bad = [...m.missing, ...m.mismatched].map((k) => MODEL_MANIFEST.files[k].filename).join('、')
        console.error(`视觉模型未就绪（缺少或校验不通过：${bad}），请运行 bun run setup:ocr 下载`)
        process.exitCode = 1
        return
      }
      console.log(`视觉模型已就绪：${m.dir} (${m.valid.length}/${ALL_MODEL_KEYS.length}，SHA-256 校验通过)`)
    }
    return
  }

  // Validate explicit version or binary upfront so errors are clear before touching `.engine/ocr`.
  if (explicitPython) {
    if (looksLikeVersionSpec(explicitPython)) {
      const parsed = parsePythonVersion(explicitPython)
      if (!parsed || !isSupportedPythonVersion(parsed)) {
        throw Error(
          `--python ${explicitPython} 不在支持范围内（需要 Python ${minStr}–${maxStr}，推荐 ${PREFERRED_PYTHON_VERSION}）`,
        )
      }
    } else {
      const parsed = probePython(explicitPython)
      if (!parsed) throw Error(`无法执行指定的 Python：${explicitPython}`)
      if (!isSupportedPythonVersion(parsed)) {
        throw Error(
          `指定的 Python 版本为 ${formatPythonVersion(parsed)}，不在支持范围内（需要 Python ${minStr}–${maxStr}，推荐 ${PREFERRED_PYTHON_VERSION}）`,
        )
      }
    }
  }

  // Rebuild `.engine/ocr` automatically if `--force`, `--python` differs, or an incompatible
  // Python (e.g. 3.15) was left behind from an earlier manual `python3 -m venv .engine/ocr`.
  let needCreateVenv = !existsSync(venvPython)
  if (!needCreateVenv) {
    const existingVer = probePython(venvPython)
    if (values.force) {
      console.log(`--force：重建 ${venvDir}`)
      rmSync(venvDir, { recursive: true, force: true })
      needCreateVenv = true
    } else if (!existingVer || !isSupportedPythonVersion(existingVer)) {
      console.log(
        `检测到已有 ${venvDir} 使用了不兼容的 Python ${existingVer ? formatPythonVersion(existingVer) : '未知'}（需要 ${minStr}–${maxStr}），自动重建中…`,
      )
      rmSync(venvDir, { recursive: true, force: true })
      needCreateVenv = true
    } else if (explicitPython) {
      console.log(`检测到 --python ${explicitPython}，重建 ${venvDir}…`)
      rmSync(venvDir, { recursive: true, force: true })
      needCreateVenv = true
    } else {
      console.log(`复用已有虚拟环境：${venvPython} (Python ${formatPythonVersion(existingVer)})`)
    }
  }

  mkdirSync(dirname(venvDir), { recursive: true })
  const useUv = !values['no-uv'] && hasUv()

  if (useUv) {
    if (needCreateVenv) {
      const pySpec = explicitPython ?? PREFERRED_PYTHON_VERSION
      runInherit('uv', ['venv', venvDir, '--python', pySpec, '--seed'])
    }
    runInherit('uv', ['pip', 'install', '--python', venvPython, '-r', requirementsPath])
  } else {
    if (explicitPython && looksLikeVersionSpec(explicitPython)) {
      throw Error(
        `未安装 uv，无法按版本号 --python ${explicitPython} 自动下载；请传入 Python 可执行文件路径或先安装 uv`,
      )
    }
    if (needCreateVenv) {
      const { candidate, version } = findCompatiblePython(explicitPython)
      console.log(`使用 ${candidate.label} (Python ${formatPythonVersion(version)}) 创建虚拟环境…`)
      runInherit(candidate.cmd, [...candidate.prefixArgs, '-m', 'venv', venvDir])
    }
    runInherit(venvPython, ['-m', 'pip', 'install', '-r', requirementsPath])
  }

  const finalVer = probePython(venvPython)
  const verify = probeOcrImports(venvPython)
  if (!verify.ok) {
    throw Error(`依赖安装完成但导入验证失败：\n${verify.detail}`)
  }
  console.log(
    `\n录像识别 Python 环境已就绪：${venvPython} (Python ${finalVer ? formatPythonVersion(finalVer) : '?'}, onnxruntime ${verify.detail})`,
  )
  if (!values['no-models']) {
    await ensureCombatModels({ force: values.force })
  }
  console.log('现在可直接运行 bun run read:combat 或 bun run read:log。')
}

if (import.meta.main) {
  await main().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e))
    process.exitCode = 1
  })
}
