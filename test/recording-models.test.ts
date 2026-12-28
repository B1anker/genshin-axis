import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ALL_MODEL_KEYS,
  checkCombatModels,
  ensureCombatModels,
  type FetchLike,
  MODEL_MANIFEST,
  type ModelKey,
  type ModelManifest,
  modelsDir,
  modelUrl,
  requiredModelsForCombat,
  resolveHfEndpoint,
  sha256Buffer,
} from '../scripts/recording/models.ts'

const tempDirs: string[] = []
function makeTempDir() {
  const d = mkdtempSync(join(tmpdir(), 'axis-models-test-'))
  tempDirs.push(d)
  return d
}

afterEach(() => {
  while (tempDirs.length) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

function makeMockManifest(): { manifest: ModelManifest; blobs: Map<string, Uint8Array> } {
  const blobs = new Map<string, Uint8Array>()
  const files = {} as ModelManifest['files']
  for (const key of ALL_MODEL_KEYS) {
    const filename = `${key}.bin`
    const data = new TextEncoder().encode(`mock-payload-for-${key}`)
    blobs.set(filename, data)
    files[key] = { filename, size: data.byteLength, sha256: sha256Buffer(data) }
  }
  return {
    manifest: { repo: 'seavey/genshin-combat-vision', revision: 'deadbeef'.repeat(5), files },
    blobs,
  }
}

describe('recording-models manifest and helpers', () => {
  test('pinned manifest contains valid repo, revision, sizes, and SHA-256 digests', () => {
    expect(MODEL_MANIFEST.repo).toBe('seavey/genshin-combat-vision')
    expect(MODEL_MANIFEST.revision).toMatch(/^[0-9a-f]{40}$/)
    for (const key of ALL_MODEL_KEYS) {
      const spec = MODEL_MANIFEST.files[key]
      expect(spec.filename.length).toBeGreaterThan(4)
      expect(spec.size).toBeGreaterThan(0)
      expect(spec.sha256).toMatch(/^[0-9a-f]{64}$/)
    }
  })

  test('resolveHfEndpoint and modelUrl normalize trailing slashes and support mirrors', () => {
    expect(resolveHfEndpoint('https://hf-mirror.com///')).toBe('https://hf-mirror.com')
    expect(modelUrl('hud_encoder_v3.onnx', { endpoint: 'https://hf-mirror.com/' })).toBe(
      `https://hf-mirror.com/${MODEL_MANIFEST.repo}/resolve/${MODEL_MANIFEST.revision}/hud_encoder_v3.onnx`,
    )
  })

  test('modelsDir respects explicit env override and falls back to <engineDir>/models', () => {
    expect(modelsDir('/tmp/project/.engine', '')).toBe(join('/tmp/project/.engine', 'models'))
    expect(modelsDir(undefined, '')).toEndWith(join('.engine', 'models'))
    expect(modelsDir('/tmp/project/.engine', '/tmp/custom-models')).toBe('/tmp/custom-models')
  })

  test('requiredModelsForCombat skips HUD models in rules mode and respects explicit overrides', () => {
    expect(requiredModelsForCombat({ hudMode: 'auto' })).toEqual([
      'yolo',
      'ocr',
      'hudEncoder',
      'hudTemporal',
      'hudMeta',
    ])
    expect(requiredModelsForCombat({ hudMode: 'rules' })).toEqual(['yolo', 'ocr'])
    expect(requiredModelsForCombat({ hudMode: 'nn', yolo: '/custom/y.onnx', hudTemporal: '/custom/t.onnx' })).toEqual([
      'ocr',
      'hudEncoder',
    ])
  })
})

describe('recording-models download and SHA-256 verification', () => {
  test('ensureCombatModels downloads missing files, caches valid ones, and repairs corrupted files', async () => {
    const dir = makeTempDir()
    const { manifest, blobs } = makeMockManifest()
    const requestedUrls: string[] = []
    const mockFetch: FetchLike = async (url) => {
      requestedUrls.push(url)
      const name = url.split('/').at(-1)!
      const data = blobs.get(name)
      if (!data) return new Response('not found', { status: 404 })
      return new Response(Buffer.from(data), { status: 200 })
    }

    const before = checkCombatModels({ dir, manifest })
    expect(before.ok).toBe(false)
    expect(before.missing).toEqual([...ALL_MODEL_KEYS])

    // First run downloads all 5 files.
    const first = await ensureCombatModels({
      dir,
      manifest,
      endpoint: 'https://hf-mirror.com',
      fetchImpl: mockFetch,
      log: () => {},
    })
    expect(first.downloaded).toEqual([...ALL_MODEL_KEYS])
    expect(requestedUrls).toHaveLength(5)
    expect(requestedUrls[0]).toStartWith('https://hf-mirror.com/seavey/genshin-combat-vision/resolve/')
    expect(readdirSync(dir).filter((f) => f.includes('.tmp.'))).toEqual([])
    expect(checkCombatModels({ dir, manifest }).ok).toBe(true)

    // Second run hits cache completely without any network calls.
    const second = await ensureCombatModels({ dir, manifest, fetchImpl: mockFetch, log: () => {} })
    expect(second.downloaded).toEqual([])
    expect(requestedUrls).toHaveLength(5)

    // Corrupt one cached file -> check flags mismatch and ensureCombatModels repairs only that file.
    writeFileSync(first.paths.hudEncoder, 'corrupted-bytes')
    const broken = checkCombatModels({ dir, manifest })
    expect(broken.ok).toBe(false)
    expect(broken.mismatched).toEqual(['hudEncoder'])

    const repaired = await ensureCombatModels({ dir, manifest, fetchImpl: mockFetch, log: () => {} })
    expect(repaired.downloaded).toEqual(['hudEncoder'])
    expect(readFileSync(first.paths.hudEncoder)).toEqual(Buffer.from(blobs.get('hudEncoder.bin')!))
  })

  test('ensureCombatModels rejects SHA-256 mismatch and leaves no partial file behind', async () => {
    const dir = makeTempDir()
    const { manifest } = makeMockManifest()
    const badFetch: FetchLike = async () => new Response('tampered-content', { status: 200 })

    await expect(
      ensureCombatModels({ dir, keys: ['yolo'], manifest, fetchImpl: badFetch, log: () => {} }),
    ).rejects.toThrow('SHA-256 校验失败')
    expect(existsSync(join(dir, manifest.files.yolo.filename))).toBe(false)
    expect(readdirSync(dir)).toEqual([])
  })

  test('ensureCombatModels includes mirror hint when HTTP request fails', async () => {
    const dir = makeTempDir()
    const { manifest } = makeMockManifest()
    const failFetch: FetchLike = async () => new Response('Server Error', { status: 503, statusText: 'Unavailable' })

    const keys: ModelKey[] = ['ocr']
    await expect(ensureCombatModels({ dir, keys, manifest, fetchImpl: failFetch, log: () => {} })).rejects.toThrow(
      'HF_ENDPOINT=https://hf-mirror.com',
    )
  })
})
