import { readFile } from 'node:fs/promises'
import type { Route } from '../http.ts'

const directory = new URL('../../examples/validation/', import.meta.url)
const read = (file: string) => readFile(new URL(file, directory))

// Published reports, with the command that regenerates a missing one.
const reports: Record<string, { file: string; missing: string }> = {
  '/video-policy.json': { file: 'policy.json', missing: '请运行 bun run validate:policy 生成动态轴对照。' },
  '/video-audit.json': { file: 'audit.json', missing: '请运行 bun run validate:hits 生成原片逐击核验。' },
  '/video-energy.json': { file: 'energy.json', missing: '请运行 bun run validate:energy 生成充能对照。' },
  '/video-results.json': { file: 'results.json', missing: '请运行 bun run validate:video 生成实机对照。' },
}

const report: Route = async ({ path, respond }) => {
  if (!Object.hasOwn(reports, path)) return false
  const { file, missing } = reports[path]
  try {
    respond(200, await read(file))
  } catch {
    respond(404, { error: missing })
  }
}

const adaptiveScript: Route = async ({ path, respond, attachment }) => {
  if (path !== '/video-ice-adaptive.txt') return false
  try {
    const { adaptive } = JSON.parse((await read('policy.json')).toString('utf8'))
    attachment('video-ice-adaptive.txt')
    respond(200, Buffer.from(adaptive.config), 'text/plain')
  } catch {
    respond(404, { error: reports['/video-policy.json'].missing })
  }
}

const videoScript: Route = async ({ path, respond, attachment }) => {
  const id = path.match(/^\/video-(ice|danica|swirl)\.txt$/)?.[1]
  if (!id) return false
  const { cases } = await import('../../scripts/validation/' + id + '.ts')
  attachment('video-' + id + '.txt')
  respond(200, Buffer.from(cases[0].config), 'text/plain')
}

const recordingFile: Route = async ({ path, respond, attachment }) => {
  const file = path.match(
    /^\/recording-(team\.txt|calibrated\.txt|revised\.txt|frames\.tsv|equipment\.md|checks\.json|(?:reactions|clock|combat-log|element-log|pulse|unseal-comparison|unseal-tail)\.jpg)$/,
  )?.[1]
  if (!file) return false
  try {
    const data = await read('recording/' + file)
    if (file.endsWith('.jpg')) return respond(200, data, 'image/jpeg')
    if (file === 'checks.json') return respond(200, data)
    attachment(file)
    respond(200, data, 'text/plain')
  } catch {
    respond(404, { error: '未找到录像核验文件。' })
  }
}

/** Evidence behind the video and recording pages. */
export const validationRoutes: Route[] = [recordingFile, report, adaptiveScript, videoScript]
