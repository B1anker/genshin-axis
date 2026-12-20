import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const GCSIM_VERSION = 'v2.52.1'
export const GCSIM_ARCHIVE_SHA256 = 'a564423a15398f2a3336ecc8a9f6470ff49aa9b7b3c82210ccd40e7490b659a7'
export const KQM_REVISION = '9ce7ab83049dbabffbb456e9a29ada595f8e96c2'
export const KQM_ARCHIVE_SHA256 = '50b010ca031f2f4beb3fb3f681285f7386044b804b0976f5ae83a60983af6d72'

export const TRACE_GO_FILES = {
  'pkg/core/info/trace_hit_sources.go': 'info/hit-sources.go',
  'pkg/core/info/trace_reactions.go': 'info/reactions.go',
  'pkg/core/player/character/trace_stats.go': 'character/stats.go',
  'pkg/enemy/trace_resists.go': 'enemy/resists.go',
  'pkg/simulation/trace_observe.go': 'simulation/frame.go',
  'cmd/observe/main.go': 'main.go',
} as const

const scriptsDir = fileURLToPath(new URL('.', import.meta.url))
const rosterDir = join(scriptsDir, 'roster')
const traceDir = join(scriptsDir, 'trace')
const defaultRoot = fileURLToPath(new URL('../.engine', import.meta.url))

export function canonicalizePath(rawPath: string): string {
  const target = resolve(rawPath)
  if (existsSync(target)) return realpathSync(target)
  const parent = dirname(target)
  if (existsSync(parent)) return join(realpathSync(parent), basename(target))
  return target
}

export function getEngineCacheRoot(override?: string): string {
  return canonicalizePath(override ?? process.env.TEYVAT_ENGINE_DIR ?? defaultRoot)
}

export function getKqmCacheDir(override?: string): string {
  return canonicalizePath(join(getEngineCacheRoot(override), 'kqm'))
}

export function getKqmSourceRoot(override?: string): string {
  return canonicalizePath(join(getKqmCacheDir(override), 'kqmsim-' + KQM_REVISION))
}

export function getTraceCacheDir(override?: string): string {
  return canonicalizePath(join(getEngineCacheRoot(override), 'trace'))
}

export function getTraceSourceRoot(override?: string): string {
  return canonicalizePath(join(getTraceCacheDir(override), 'gcsim-' + GCSIM_VERSION.slice(1)))
}

const hashCache = new Map<string, { mtimeMs: number; size: number; sha256: string }>()

export function cachedSha256File(path: string): string | null {
  const resolved = resolve(path)
  try {
    const st = statSync(resolved)
    if (!st.isFile()) return null
    const prev = hashCache.get(resolved)
    if (prev && prev.mtimeMs === st.mtimeMs && prev.size === st.size) return prev.sha256
    const sha256 = createHash('sha256').update(readFileSync(resolved)).digest('hex')
    hashCache.set(resolved, { mtimeMs: st.mtimeMs, size: st.size, sha256 })
    return sha256
  } catch {
    hashCache.delete(resolved)
    return null
  }
}

export function sha256File(path: string): string {
  const cached = cachedSha256File(path)
  if (cached) return cached
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

export function expectedKqmPatchesHash(): string {
  const rosterFiles = readdirSync(rosterDir)
    .sort()
    .map(p => sha256File(join(rosterDir, p)))
  const traceFiles = [
    sha256File(join(scriptsDir, 'build-sources.ts')),
    sha256File(join(scriptsDir, 'trace.ts')),
    sha256File(join(traceDir, 'reaction-terms.ts')),
    sha256File(join(traceDir, 'hit-sources.ts')),
    ...Object.values(TRACE_GO_FILES).map(p => sha256File(join(traceDir, p))),
  ]
  return createHash('sha256')
    .update([sha256File(join(scriptsDir, 'kqm.ts')), ...traceFiles, ...rosterFiles].join('/'))
    .digest('hex')
}

export function expectedKqmStampKey(): string {
  return [GCSIM_VERSION, KQM_REVISION, process.platform, process.arch, expectedKqmPatchesHash()].join('/')
}

export function expectedStandardPatchesHash(): string {
  const parts = [
    sha256File(join(scriptsDir, 'build-sources.ts')),
    sha256File(join(scriptsDir, 'trace.ts')),
    sha256File(join(rosterDir, 'run.go')),
    sha256File(join(rosterDir, 'application.ts')),
    sha256File(join(rosterDir, 'field-clock.ts')),
    sha256File(join(rosterDir, 'calibration.ts')),
    sha256File(join(rosterDir, 'energy.ts')),
    sha256File(join(traceDir, 'reaction-terms.ts')),
    sha256File(join(traceDir, 'hit-sources.ts')),
    ...Object.values(TRACE_GO_FILES).map(p => sha256File(join(traceDir, p))),
  ]
  return createHash('sha256').update(parts.join('/')).digest('hex')
}

export function expectedStandardStampKey(): string {
  return [
    GCSIM_VERSION,
    process.platform,
    process.arch,
    sha256File(join(scriptsDir, 'build-sources.ts')),
    sha256File(join(scriptsDir, 'trace.ts')),
    sha256File(join(rosterDir, 'run.go')),
    sha256File(join(rosterDir, 'application.ts')),
    sha256File(join(rosterDir, 'field-clock.ts')),
    sha256File(join(rosterDir, 'calibration.ts')),
    sha256File(join(rosterDir, 'energy.ts')),
    sha256File(join(traceDir, 'reaction-terms.ts')),
    sha256File(join(traceDir, 'hit-sources.ts')),
    ...Object.values(TRACE_GO_FILES).map(p => sha256File(join(traceDir, p))),
  ].join('/')
}

export function verifyArchiveFile(path: string, expectedSha256: string): boolean {
  return existsSync(path) && sha256File(path) === expectedSha256
}

export function readGoVersion(): string {
  try {
    return execFileSync('go', ['version'], { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

export function resolveGoBuildEnv(engineRoot = getEngineCacheRoot(), preferredSubdir: 'kqm' | 'trace' = 'kqm') {
  const legacyCache = join(engineRoot, 'trace', 'cache')
  const legacyModules = join(engineRoot, 'trace', 'modules')
  const GOCACHE =
    process.env.GOCACHE ||
    (existsSync(legacyCache) ? legacyCache : join(engineRoot, preferredSubdir, 'cache'))
  const GOMODCACHE =
    process.env.GOMODCACHE ||
    (existsSync(legacyModules) ? legacyModules : join(engineRoot, preferredSubdir, 'modules'))
  return { ...process.env, GOCACHE, GOMODCACHE, GOWORK: 'off' }
}

// Ensures the pinned gcsim v2.52.1 source archive is verified and extracted
// (including LICENSE and localization names) without downloading any gcsim
// release binary or compiling standard trace binaries.
export function ensureGcsimSource(
  engineRoot = getEngineCacheRoot(),
  { preferTraceDir = false }: { preferTraceDir?: boolean } = {}
): { archive: string; sourceDir: string } {
  const folderName = 'gcsim-' + GCSIM_VERSION.slice(1)
  const legacyTraceDir = join(engineRoot, 'trace')
  const legacyArchive = join(legacyTraceDir, GCSIM_VERSION + '.tar.gz')
  const legacyExtracted = join(legacyTraceDir, folderName)

  const targetParent =
    preferTraceDir || existsSync(legacyExtracted) ? legacyTraceDir : join(engineRoot, 'sources')
  mkdirSync(targetParent, { recursive: true })

  const archive = verifyArchiveFile(legacyArchive, GCSIM_ARCHIVE_SHA256)
    ? legacyArchive
    : join(targetParent, GCSIM_VERSION + '.tar.gz')

  if (!verifyArchiveFile(archive, GCSIM_ARCHIVE_SHA256)) {
    const fallbackRepoArchive = join(defaultRoot, 'trace', GCSIM_VERSION + '.tar.gz')
    const fallbackSourcesArchive = join(defaultRoot, 'sources', GCSIM_VERSION + '.tar.gz')
    if (archive !== fallbackRepoArchive && verifyArchiveFile(fallbackRepoArchive, GCSIM_ARCHIVE_SHA256)) {
      copyFileSync(fallbackRepoArchive, archive)
    } else if (archive !== fallbackSourcesArchive && verifyArchiveFile(fallbackSourcesArchive, GCSIM_ARCHIVE_SHA256)) {
      copyFileSync(fallbackSourcesArchive, archive)
    } else {
      execFileSync(
        'curl',
        [
          '--fail',
          '--location',
          '--retry',
          '3',
          '--retry-all-errors',
          '--proto',
          '=https',
          '-o',
          archive,
          'https://codeload.github.com/genshinsim/gcsim/tar.gz/refs/tags/' + GCSIM_VERSION,
        ],
        { stdio: 'inherit' }
      )
    }
    if (!verifyArchiveFile(archive, GCSIM_ARCHIVE_SHA256)) {
      throw Error('gcsim 源码校验失败')
    }
  }

  const sourceDir = join(targetParent, folderName)
  const requiredEntries = [
    'go.mod',
    'go.sum',
    'LICENSE',
    'internal',
    'pkg',
    'ui/packages/localization/src/locales/names.dm.json',
  ]
  if (!requiredEntries.every(rel => existsSync(join(sourceDir, rel)))) {
    execFileSync('tar', [
      '-xzf',
      archive,
      '-C',
      targetParent,
      ...requiredEntries.map(p => `${folderName}/${p}`),
    ])
  }
  return { archive, sourceDir: canonicalizePath(sourceDir) }
}

// Ensures the pinned KQMSim 9ce7ab8 source archive is verified and extracted
// (including LICENSE and localization names).
export function ensureKqmSource(engineRoot = getEngineCacheRoot()): { archive: string; sourceDir: string } {
  const kqmDir = join(engineRoot, 'kqm')
  mkdirSync(kqmDir, { recursive: true })
  const archive = join(kqmDir, 'source.tar.gz')
  if (!verifyArchiveFile(archive, KQM_ARCHIVE_SHA256)) {
    const fallbackRepoArchive = join(defaultRoot, 'kqm', 'source.tar.gz')
    if (archive !== fallbackRepoArchive && verifyArchiveFile(fallbackRepoArchive, KQM_ARCHIVE_SHA256)) {
      copyFileSync(fallbackRepoArchive, archive)
    } else {
      execFileSync(
        'curl',
        [
          '--fail',
          '--location',
          '--retry',
          '3',
          '--retry-all-errors',
          '--proto',
          '=https',
          '-o',
          archive,
          'https://codeload.github.com/KQM-git/kqmsim/tar.gz/' + KQM_REVISION,
        ],
        { stdio: 'inherit' }
      )
    }
    if (!verifyArchiveFile(archive, KQM_ARCHIVE_SHA256)) {
      throw Error('KQMSim 源码校验失败')
    }
  }

  const folderName = 'kqmsim-' + KQM_REVISION
  const sourceDir = join(kqmDir, folderName)
  const requiredEntries = [
    'go.mod',
    'go.sum',
    'LICENSE',
    'internal',
    'pkg',
    'ui/packages/localization/src/locales/names.dm.json',
  ]
  if (!requiredEntries.every(rel => existsSync(join(sourceDir, rel)))) {
    execFileSync('tar', [
      '-xzf',
      archive,
      '-C',
      kqmDir,
      ...requiredEntries.map(p => `${folderName}/${p}`),
    ])
  }
  return { archive, sourceDir: canonicalizePath(sourceDir) }
}
