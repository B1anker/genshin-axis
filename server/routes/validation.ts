import { readFile } from 'node:fs/promises'
import { attachment, createRoutes, fail, sendFile } from '../http.ts'

const directory = new URL('../../examples/validation/', import.meta.url)
const read = (file: string) => readFile(new URL(file, directory))

// Published reports, with the command that regenerates a missing one.
const reports = {
  '/video-policy.json': { file: 'policy.json', missing: '请运行 bun run validate:policy 生成动态轴对照。' },
  '/video-audit.json': { file: 'audit.json', missing: '请运行 bun run validate:hits 生成原片逐击核验。' },
  '/video-energy.json': { file: 'energy.json', missing: '请运行 bun run validate:energy 生成充能对照。' },
  '/video-results.json': { file: 'results.json', missing: '请运行 bun run validate:video 生成实机对照。' },
}

const scripts = ['ice', 'danica', 'swirl']
const recordingFile =
  'recording-(?:team\\.txt|calibrated\\.txt|revised\\.txt|frames\\.tsv|equipment\\.md|checks\\.json|(?:reactions|clock|combat-log|element-log|pulse|unseal-comparison|unseal-tail)\\.jpg)'

/** Evidence behind the video and recording pages. */
export function validationRoutes() {
  const app = createRoutes()

  app.get(`/:name{${recordingFile}}`, async (c) => {
    const file = c.req.param('name').slice('recording-'.length)
    let bytes: Buffer
    try {
      bytes = await read('recording/' + file)
    } catch {
      return fail(c, 404, '未找到录像核验文件。')
    }
    if (file.endsWith('.jpg')) return sendFile(c, bytes, 'image/jpeg')
    if (file === 'checks.json') return sendFile(c, bytes)
    attachment(c, file)
    return sendFile(c, bytes, 'text/plain')
  })

  for (const [path, { file, missing }] of Object.entries(reports)) {
    app.get(path, async (c) => {
      let bytes: Buffer
      try {
        bytes = await read(file)
      } catch {
        return fail(c, 404, missing)
      }
      return sendFile(c, bytes)
    })
  }

  app.get('/video-ice-adaptive.txt', async (c) => {
    let script: string
    try {
      script = JSON.parse((await read('policy.json')).toString('utf8')).adaptive.config
    } catch {
      return fail(c, 404, reports['/video-policy.json'].missing)
    }
    attachment(c, 'video-ice-adaptive.txt')
    return sendFile(c, Buffer.from(script), 'text/plain')
  })

  for (const id of scripts) {
    const name = 'video-' + id + '.txt'
    app.get('/' + name, async (c) => {
      const { cases } = await import('../../scripts/validation/' + id + '.ts')
      attachment(c, name)
      return sendFile(c, Buffer.from(cases[0].config), 'text/plain')
    })
  }

  return app
}
