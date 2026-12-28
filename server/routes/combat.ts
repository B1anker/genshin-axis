import { existsSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { engineDir } from '../../lib/node/axis.ts'
import {
  type CombatReportData,
  type CombatReportListItem,
  isCombatReportData,
  parseCombatFolderFiles,
} from '../../lib/recording/combat-report.ts'
import { createRoutes, fail } from '../http.ts'
import type { ServerOptions } from '../options.ts'

/** Combat verification reports created by `bun run read:combat`. */
export function combatRoutes(options: ServerOptions) {
  const root = join(engineDir(options.engineRoot), 'recordings')

  const isCombatDir = (dir: string) =>
    existsSync(join(dir, 'combat.json')) ||
    (existsSync(join(dir, 'floating-hits.tsv')) &&
      (existsSync(join(dir, 'report.md')) || existsSync(join(dir, 'skills.tsv'))))

  async function names() {
    const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
    return entries.filter((e) => e.isDirectory() && isCombatDir(join(root, e.name))).map((e) => e.name)
  }

  const folder = async (name: string | undefined) =>
    name && (await names()).includes(name) ? join(root, name) : undefined
  const readText = (file: string) => readFile(file, 'utf8').catch(() => undefined)

  async function loadReport(dir: string, name: string): Promise<{ report: CombatReportData; modified: number }> {
    const jsonFile = join(dir, 'combat.json')
    if (existsSync(jsonFile)) {
      const parsed = JSON.parse(await readFile(jsonFile, 'utf8'))
      if (isCombatReportData(parsed)) {
        return { report: parsed, modified: (await stat(jsonFile)).mtimeMs }
      }
    }
    const [fieldTsv, castsTsv, attacksTsv, skillsTsv, floatingHitsTsv, obsKeysTsv, reconstructedTxt, reportMd] =
      await Promise.all([
        readText(join(dir, 'field.tsv')),
        readText(join(dir, 'casts.tsv')),
        readText(join(dir, 'attacks.tsv')),
        readText(join(dir, 'skills.tsv')),
        readText(join(dir, 'floating-hits.tsv')),
        readText(join(dir, 'obs_keys.tsv')),
        readText(join(dir, 'reconstructed.txt')),
        readText(join(dir, 'report.md')),
      ])
    let visionMeta: Record<string, unknown> | null = null
    const visionText = await readText(join(dir, 'vision.json'))
    if (visionText) {
      try {
        const parsed = JSON.parse(visionText)
        if (parsed && typeof parsed.meta === 'object') visionMeta = parsed.meta
      } catch {
        // Ignore truncated vision.json when TSVs are already present.
      }
    }
    const clipStem = name.replace(/-combat$/, '')
    const report = parseCombatFolderFiles(clipStem, {
      fieldTsv,
      castsTsv,
      attacksTsv,
      skillsTsv,
      floatingHitsTsv,
      obsKeysTsv,
      reconstructedTxt,
      reportMd,
      visionMeta,
    })
    const mtimeTarget = existsSync(join(dir, 'report.md')) ? join(dir, 'report.md') : join(dir, 'floating-hits.tsv')
    const modified = (await stat(mtimeTarget)).mtimeMs
    return { report, modified }
  }

  const app = createRoutes()

  app.get('/combat-reports.json', async (c) => {
    const found = await Promise.all(
      (await names()).map(async (name): Promise<CombatReportListItem | null> => {
        const dir = join(root, name)
        try {
          const { report, modified } = await loadReport(dir, name)
          return {
            name,
            clipStem: report.clipStem,
            modified,
            duration: report.meta.duration,
            hudMode: report.meta.hudMode,
            party: report.party,
            totalHits: report.summary.totalHits,
            matched: report.summary.matched,
            damageMismatch: report.summary.damageMismatch,
            unmatched: report.summary.unmatched,
            totalDamage: report.summary.totalDamage,
          }
        } catch {
          return null
        }
      }),
    )
    return c.json(found.filter((r): r is CombatReportListItem => r !== null).sort((a, b) => b.modified - a.modified))
  })

  app.get('/combat-reports/report.json', async (c) => {
    const name = c.req.query('name')
    const dir = await folder(name)
    if (!dir || !name) return fail(c, 404, '没有找到这份实战核验报告。')
    try {
      const { report } = await loadReport(dir, name)
      const relPath = relative(process.cwd(), dir)
      return c.json({ name, path: relPath, report })
    } catch {
      return fail(c, 500, '实战报告读取失败，请重新运行 bun run read:combat。')
    }
  })

  return app
}
