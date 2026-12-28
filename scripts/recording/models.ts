// Download and verify ONNX vision models for `bun run read:combat` from Hugging Face.
// Models are cached under `.engine/models/` (gitignored) and validated against pinned SHA-256
// hashes in `models.json`. Respects `HF_ENDPOINT` (e.g. `https://hf-mirror.com`) and
// `GENSHIN_AXIS_MODELS_DIR`.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { engineDir } from '../../lib/node/axis.ts'
import manifest from './models.json' with { type: 'json' }

export interface ModelSpec {
  filename: string
  size: number
  sha256: string
}

export interface ModelManifest {
  repo: string
  revision: string
  files: Record<ModelKey, ModelSpec>
}

export type ModelKey = keyof typeof manifest.files

export const MODEL_MANIFEST: ModelManifest = manifest
export const ALL_MODEL_KEYS: readonly ModelKey[] = ['yolo', 'ocr', 'hudEncoder', 'hudTemporal', 'hudMeta']
export const DEFAULT_HF_ENDPOINT = 'https://huggingface.co'

export function modelsDir(root?: string, envDir?: string): string {
  const override = envDir ?? process.env.GENSHIN_AXIS_MODELS_DIR
  if (override?.trim()) return resolve(override.trim())
  return join(engineDir(root), 'models')
}

export function resolveHfEndpoint(endpoint?: string): string {
  const raw = endpoint ?? process.env.HF_ENDPOINT ?? DEFAULT_HF_ENDPOINT
  return raw.trim().replace(/\/+$/, '') || DEFAULT_HF_ENDPOINT
}

export function modelUrl(filename: string, opts?: { repo?: string; revision?: string; endpoint?: string }): string {
  const base = resolveHfEndpoint(opts?.endpoint)
  const repo = opts?.repo ?? MODEL_MANIFEST.repo
  const rev = opts?.revision ?? MODEL_MANIFEST.revision
  return `${base}/${repo}/resolve/${rev}/${filename}`
}

export function sha256Buffer(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

export function sha256File(path: string): string {
  return sha256Buffer(readFileSync(path))
}

export function isValidCachedModel(path: string, spec: Pick<ModelSpec, 'size' | 'sha256'>): boolean {
  if (!existsSync(path)) return false
  try {
    if (statSync(path).size !== spec.size) return false
    return sha256File(path) === spec.sha256
  } catch {
    return false
  }
}

export interface ModelCheckResult {
  dir: string
  ok: boolean
  valid: ModelKey[]
  missing: ModelKey[]
  mismatched: ModelKey[]
}

export function checkCombatModels(opts?: {
  dir?: string
  keys?: readonly ModelKey[]
  manifest?: ModelManifest
}): ModelCheckResult {
  const dir = opts?.dir ?? modelsDir()
  const keys = opts?.keys ?? ALL_MODEL_KEYS
  const m = opts?.manifest ?? MODEL_MANIFEST
  const valid: ModelKey[] = []
  const missing: ModelKey[] = []
  const mismatched: ModelKey[] = []
  for (const key of keys) {
    const spec = m.files[key]
    const filePath = join(dir, spec.filename)
    if (!existsSync(filePath)) missing.push(key)
    else if (isValidCachedModel(filePath, spec)) valid.push(key)
    else mismatched.push(key)
  }
  return { dir, ok: missing.length === 0 && mismatched.length === 0, valid, missing, mismatched }
}

export function requiredModelsForCombat(opts: {
  hudMode: string
  yolo?: string
  ocr?: string
  hudEncoder?: string
  hudTemporal?: string
}): ModelKey[] {
  const keys: ModelKey[] = []
  if (!opts.yolo) keys.push('yolo')
  if (!opts.ocr) keys.push('ocr')
  if (opts.hudMode !== 'rules') {
    if (!opts.hudEncoder) keys.push('hudEncoder')
    if (!opts.hudTemporal) keys.push('hudTemporal', 'hudMeta')
  }
  return keys
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / 1024).toFixed(1)} KB`
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export async function ensureCombatModels(opts?: {
  dir?: string
  keys?: readonly ModelKey[]
  force?: boolean
  endpoint?: string
  manifest?: ModelManifest
  fetchImpl?: FetchLike
  log?: (msg: string) => void
}): Promise<{ dir: string; paths: Record<ModelKey, string>; downloaded: ModelKey[] }> {
  const dir = opts?.dir ?? modelsDir()
  const keys = opts?.keys ?? ALL_MODEL_KEYS
  const force = opts?.force ?? false
  const m = opts?.manifest ?? MODEL_MANIFEST
  const fetchImpl = opts?.fetchImpl ?? fetch
  const log = opts?.log ?? ((msg: string) => console.log(msg))

  mkdirSync(dir, { recursive: true })

  const paths = {} as Record<ModelKey, string>
  for (const key of ALL_MODEL_KEYS) {
    paths[key] = join(dir, m.files[key].filename)
  }

  const toFetch = keys.filter((key) => force || !isValidCachedModel(paths[key], m.files[key]))
  if (toFetch.length === 0) {
    return { dir, paths, downloaded: [] }
  }

  const endpoint = resolveHfEndpoint(opts?.endpoint)
  const totalBytes = toFetch.reduce((sum, k) => sum + m.files[k].size, 0)
  log(
    `正在从 Hugging Face（${endpoint}/${m.repo}）下载 ${toFetch.length} 个视觉模型文件（共 ${formatSize(totalBytes)}）到 ${dir}…`,
  )

  for (const key of toFetch) {
    const spec = m.files[key]
    const dest = paths[key]
    const url = modelUrl(spec.filename, { repo: m.repo, revision: m.revision, endpoint })
    const tmp = `${dest}.tmp.${process.pid}`
    log(`  下载 ${spec.filename} (${formatSize(spec.size)})…`)
    let res: Response
    try {
      res = await fetchImpl(url, { redirect: 'follow', headers: { 'User-Agent': 'genshin-axis' } })
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e)
      throw Error(
        `下载模型 ${spec.filename} 失败（${detail}）。国内网络可尝试设置 HF_ENDPOINT=https://hf-mirror.com 后重试，或从 https://huggingface.co/${m.repo} 手动下载放到 ${dir}`,
      )
    }
    if (!res.ok) {
      throw Error(
        `下载模型 ${spec.filename} 失败（HTTP ${res.status} ${res.statusText}，URL: ${url}）。国内网络可尝试设置 HF_ENDPOINT=https://hf-mirror.com 后重试`,
      )
    }
    const bytes = new Uint8Array(await res.arrayBuffer())
    const actualSha = sha256Buffer(bytes)
    if (actualSha !== spec.sha256) {
      throw Error(
        `模型 ${spec.filename} SHA-256 校验失败（期望 ${spec.sha256.slice(0, 12)}…，实际 ${actualSha.slice(0, 12)}…），已中止写入`,
      )
    }
    try {
      writeFileSync(tmp, bytes)
      renameSync(tmp, dest)
    } catch (e) {
      rmSync(tmp, { force: true })
      throw e
    }
  }

  log(`视觉模型已就绪并完成 SHA-256 校验：${dir}`)
  return { dir, paths, downloaded: toFetch }
}
