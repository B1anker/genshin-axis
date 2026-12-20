import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import catalog from '../public/catalog.json' with { type: 'json' }
import { ENGINE_CAPABILITIES, type EngineId } from '../public/mechanics.ts'
import { usesExtension } from '../public/roster.ts'
import {
  GCSIM_VERSION,
  KQM_REVISION,
  cachedSha256File,
  expectedKqmPatchesHash,
  expectedKqmStampKey,
  expectedStandardPatchesHash,
  expectedStandardStampKey,
  getEngineCacheRoot,
} from '../scripts/build-sources.ts'

export type EngineMode = 'legacy' | 'unified'
export type { EngineId }

export const GCSIM_SOURCE_VERSION = GCSIM_VERSION
export const KQM_SOURCE_REVISION = KQM_REVISION

const suffix = process.platform === 'win32' ? '.exe' : ''

export interface EngineCapabilitiesSummary {
  extendedRoster: boolean
  hexerei: string[]
  revelation: string[]
}

export interface EngineRuntime {
  mode: EngineMode
  engineId: EngineId
  engine: string
  version: string
  sourceVersion: string
  patchKey: string
  buildId: string
  runner: string
  observer: string | null
  capabilities: EngineCapabilitiesSummary
}

export interface RuntimeOptions {
  mode?: EngineMode
  engineRoot?: string
  catalog?: any
}

interface EngineCheckResult {
  ok: boolean
  runtime?: EngineRuntime
  kind?: 'missing' | 'outdated'
  detail?: string
}

export function getEngineMode(override?: EngineMode): EngineMode {
  const raw = (override ?? process.env.SIM_ENGINE_MODE ?? 'legacy').trim()
  if (raw === 'legacy' || raw === 'unified') return raw
  throw Error(`无效的 SIM_ENGINE_MODE="${raw}"，仅支持 "legacy" 或 "unified"。`)
}

function summarizeCapabilities(engineId: EngineId): EngineCapabilitiesSummary {
  const cap = ENGINE_CAPABILITIES[engineId]
  return {
    extendedRoster: engineId === 'kqm',
    hexerei: [...cap.hexerei],
    revelation: [...cap.revelation],
  }
}

function inspectEngineBinaryInfo(engineId: EngineId, mode: EngineMode, engineRoot?: string): EngineCheckResult {
  const resolvedRoot = getEngineCacheRoot(engineRoot)
  const isKqm = engineId === 'kqm'
  const dir = join(resolvedRoot, isKqm ? 'kqm' : 'trace')
  const stampPath = join(dir, 'build.json')
  const runner = join(dir, 'run' + suffix)
  const observerPath = join(dir, 'observe' + suffix)
  if (!existsSync(stampPath)) {
    return { ok: false, kind: 'missing', detail: '缺少构建记录 build.json' }
  }
  let stamp: any
  try {
    stamp = JSON.parse(readFileSync(stampPath, 'utf8'))
  } catch {
    return { ok: false, kind: 'missing', detail: '构建记录 build.json 损坏' }
  }
  if (!stamp || typeof stamp !== 'object') {
    return { ok: false, kind: 'missing', detail: '构建记录 build.json 无效' }
  }

  const runnerHash = cachedSha256File(runner)
  if (!runnerHash) {
    return { ok: false, kind: 'missing', detail: '缺少可执行文件 run' }
  }

  const keyParts = typeof stamp.key === 'string' ? stamp.key.split('/') : []
  const stampPlatform = stamp.platform ?? (isKqm ? keyParts[2] : keyParts[1])
  const stampArch = stamp.arch ?? (isKqm ? keyParts[3] : keyParts[2])
  if (stampPlatform !== process.platform || stampArch !== process.arch) {
    return {
      ok: false,
      kind: 'outdated',
      detail: `平台架构不匹配（缓存 ${stampPlatform ?? 'unknown'}/${stampArch ?? 'unknown'}，当前 ${process.platform}/${process.arch}）`,
    }
  }

  if (isKqm) {
    const stampKqmRev = stamp.sourceRevision ?? keyParts[1]
    const stampGcsimVer = stamp.gcsimSourceVersion ?? keyParts[0]
    if (stampKqmRev !== KQM_SOURCE_REVISION || stampGcsimVer !== GCSIM_SOURCE_VERSION) {
      return { ok: false, kind: 'outdated', detail: '源码版本已更新' }
    }
  } else {
    const stampGcsimVer = stamp.sourceVersion ?? keyParts[0]
    if (stampGcsimVer !== GCSIM_SOURCE_VERSION) {
      return { ok: false, kind: 'outdated', detail: '源码版本已更新' }
    }
  }

  const expectedKey = isKqm ? expectedKqmStampKey() : expectedStandardStampKey()
  const expectedPatches = isKqm ? expectedKqmPatchesHash() : expectedStandardPatchesHash()
  if (
    typeof stamp.key !== 'string' ||
    stamp.key !== expectedKey ||
    (stamp.patchesHash !== undefined && stamp.patchesHash !== expectedPatches)
  ) {
    return { ok: false, kind: 'outdated', detail: '补丁指纹已变更' }
  }

  if (typeof stamp.runner !== 'string' || stamp.runner !== runnerHash) {
    return { ok: false, kind: 'outdated', detail: 'run 二进制哈希与构建记录不一致' }
  }

  const observerHash = cachedSha256File(observerPath)
  const observer =
    observerHash && typeof stamp.observer === 'string' && stamp.observer === observerHash
      ? observerPath
      : null

  const patchKey = expectedPatches
  const buildId = createHash('sha256')
    .update(`${engineId}:${expectedKey}:${runnerHash}:${observer ? observerHash : 'no-observer'}`)
    .digest('hex')
    .slice(0, 16)

  const sourceVersion = isKqm ? KQM_SOURCE_REVISION : GCSIM_SOURCE_VERSION
  const engine = isKqm
    ? `KQMSim ${KQM_SOURCE_REVISION.slice(0, 7)} · ${mode === 'unified' ? '统一引擎' : '本地扩展'}`
    : `gcsim ${GCSIM_SOURCE_VERSION} · 本地充能修正`

  return {
    ok: true,
    runtime: {
      mode,
      engineId,
      engine,
      version: sourceVersion,
      sourceVersion,
      patchKey,
      buildId,
      runner,
      observer,
      capabilities: summarizeCapabilities(engineId),
    },
  }
}

export function loadEngineBinaryInfo(engineId: EngineId, mode: EngineMode, engineRoot?: string): EngineRuntime | null {
  const checked = inspectEngineBinaryInfo(engineId, mode, engineRoot)
  return checked.ok && checked.runtime ? checked.runtime : null
}

export function configNeedsExtension(config: string, db: any = catalog): boolean {
  const team = new Map<string, { id: string; weapon?: string; sets: string[] }>()
  for (const [, id, kind, gear] of config.matchAll(/^([a-z0-9]+) (?:char |add (weapon|set)="([a-z0-9]+)")/gm)) {
    if (!kind) team.set(id, { id, sets: [] })
    else if (team.has(id)) {
      const entry = team.get(id)!
      if (kind === 'weapon') entry.weapon = gear
      else entry.sets.push(gear)
    }
  }
  return usesExtension([...team.values()], db)
}

export function resolveEngineIdForTeam(team: any[], opts: RuntimeOptions = {}): EngineId {
  const mode = getEngineMode(opts.mode)
  if (mode === 'unified') return 'kqm'
  return usesExtension(team, opts.catalog ?? catalog) ? 'kqm' : 'standard'
}

function requireEngine(engineId: EngineId, mode: EngineMode, engineRoot?: string): EngineRuntime {
  const checked = inspectEngineBinaryInfo(engineId, mode, engineRoot)
  if (!checked.ok || !checked.runtime) {
    if (mode === 'unified') {
      if (checked.kind === 'outdated') {
        throw Error(`统一战斗引擎（KQMSim）源码或补丁已过期（${checked.detail}），请运行 bun run build:engine 重新构建并重启服务。`)
      }
      throw Error('统一战斗引擎（KQMSim）未安装或版本校验失败，请运行 bun run build:engine 并重启服务。')
    }
    const label = engineId === 'kqm' ? '扩展角色' : '标准'
    if (checked.kind === 'outdated') {
      throw Error(`${label}引擎源码或补丁已过期（${checked.detail}），请运行 bun run setup 重新构建并重启服务。`)
    }
    throw Error(`${label}引擎未安装或版本已变更，请运行 bun run setup 并重启服务。`)
  }
  return checked.runtime
}

export function selectRuntimeForTeam(team: any[], opts: RuntimeOptions = {}): EngineRuntime {
  const mode = getEngineMode(opts.mode)
  const engineId = resolveEngineIdForTeam(team, opts)
  return requireEngine(engineId, mode, opts.engineRoot)
}

export function selectRuntimeForConfig(config: string, opts: RuntimeOptions = {}): EngineRuntime {
  const mode = getEngineMode(opts.mode)
  const engineId: EngineId = mode === 'unified' ? 'kqm' : configNeedsExtension(config, opts.catalog ?? catalog) ? 'kqm' : 'standard'
  return requireEngine(engineId, mode, opts.engineRoot)
}

export function verifyRuntime(opts: RuntimeOptions = {}) {
  const mode = getEngineMode(opts.mode)
  const root = getEngineCacheRoot(opts.engineRoot)
  if (mode === 'unified') {
    const kqm = requireEngine('kqm', mode, root)
    if (!kqm.observer) {
      throw Error('统一战斗引擎逐帧记录器（observe）缺失或哈希校验失败，请运行 bun run build:engine 重新构建。')
    }
    return { mode, kqm }
  }
  const standard = requireEngine('standard', mode, root)
  if (!standard.observer) {
    throw Error('标准引擎逐帧记录器（trace/observe）缺失或哈希校验失败，请运行 bun run setup 重新构建。')
  }
  const kqm = requireEngine('kqm', mode, root)
  if (!kqm.observer) {
    throw Error('扩展角色引擎逐帧记录器（kqm/observe）缺失或哈希校验失败，请运行 bun run setup 重新构建。')
  }
  return { mode, standard, kqm }
}

export function getPublicRuntimeInfo(opts: RuntimeOptions = {}) {
  const mode = getEngineMode(opts.mode)
  const root = getEngineCacheRoot(opts.engineRoot)
  const kqm = loadEngineBinaryInfo('kqm', mode, root)
  const standard = mode === 'legacy' ? loadEngineBinaryInfo('standard', mode, root) : null
  const toPublic = (rt: EngineRuntime | null) =>
    rt
      ? {
          engineId: rt.engineId,
          engine: rt.engine,
          version: rt.version,
          sourceVersion: rt.sourceVersion,
          buildId: rt.buildId,
          hasObserver: Boolean(rt.observer),
          capabilities: rt.capabilities,
        }
      : null
  const compositeBuildId = createHash('sha256')
    .update(`${mode}:${kqm?.buildId ?? 'none'}:${standard?.buildId ?? 'none'}`)
    .digest('hex')
    .slice(0, 16)
  return {
    mode,
    defaultEngineId: mode === 'unified' ? ('kqm' as const) : ('auto' as const),
    buildId: mode === 'unified' ? (kqm?.buildId ?? compositeBuildId) : compositeBuildId,
    engines: {
      kqm: toPublic(kqm),
      ...(mode === 'legacy' ? { standard: toPublic(standard) } : {}),
    },
  }
}
