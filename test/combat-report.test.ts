import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CombatTimeline } from '../ui/src/components/combat/CombatTimeline.tsx'
import '../ui/src/lib/locales/combat.ts'
import {
  computeDpsBuckets,
  computeGearStats,
  computeRatioHistogram,
  isCombatReportData,
  parseCombatFolderFiles,
} from '../lib/recording/combat-report.ts'
import { startAppServer } from '../server/app.ts'

const tempDirs: string[] = []
function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'axis-combat-report-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

const SAMPLE_FIELD_TSV = `seconds\tend\tduration\tid\tslot\thits\tdamage\tframe\tpts
0.00\t2.00\t2.00\tnicole\t1\t1.00\t5000\t60\t1.00
2.00\t6.00\t4.00\tarlecchino\t2\t3.00,4.50\t200000\t180\t3.00
`

const SAMPLE_CASTS_TSV = `seconds\tid\taction\thits\tdamage\ticon\tcooldown\tstatus\treason\tframe\tpts
0.50\tnicole\tE\t1.00\t5000\t1\t15.0\tobserved\tcooldown\t90\t1.50
2.20\tarlecchino\tE\t3.00\t100000\t1\t30.0\tobserved\tcooldown\t192\t3.20
`

const SAMPLE_ATTACKS_TSV = `seconds\tid\tname\thits\tdamage
4.20\tarlecchino\tNormal 1\t4.50\t100000
`

const SAMPLE_SKILLS_TSV = `seconds\tid\telement\tdamage\tskill\taction\tpressed\ttier\tstatus\tratio
1.00\tnicole\tpyro\t5000\tE Hit\tE\t0.50\tcrit\tmatched\t1.000
3.00\tarlecchino\tpyro\t100000\tAll is Ash\tE\t2.20\tcrit\tmatched\t1.040
4.50\tarlecchino\tpyro\t100000\tNormal 1\t\t\t\tdamage\t1.350
5.20\tarlecchino\tpyro\t12000\t\t\t\t\tunmatched\t
`

const SAMPLE_FLOATS_TSV = `first_frame\tpeak_frame\tseconds\tdamage\telement_est\tconfidence\ttrack_len
120\t126\t1.000\t5000\tpyro\t0.920\t12
240\t246\t3.000\t100000\tpyro\t0.950\t15
330\t334\t4.500\t100000\tpyro\t0.880\t10
372\t378\t5.200\t12000\tpyro\t0.770\t8
`

const SAMPLE_REPORT_MD = `# 无战报实战 → Rust 引擎核验报告（demo）

- **战斗窗口**：\`1.00s ~ 7.00s\`（时长 \`6.00s\`）
- **识别队伍**：尼可 / 阿蕾奇诺
- **HUD 动作**（模式 \`obs\`）：站场 \`2\` 段，观测 E/Q \`2\` 次，Rust 反推普攻/重击 \`1\` 次
- **飘字逐击核验（共 4 击，二次跨角色补齐 1 击）**：
`

test('combat reports keep frame seeking without simulation playback or missing avatar requests', () => {
  const report = parseCombatFolderFiles('demo', {
    fieldTsv: SAMPLE_FIELD_TSV,
    skillsTsv: SAMPLE_SKILLS_TSV,
    reportMd: SAMPLE_REPORT_MD,
  })
  const html = renderToStaticMarkup(
    createElement(CombatTimeline, {
      report,
      actorFilter: null,
      selectedHitIndex: null,
      catalogById: new Map(),
      onSelectActor() {},
      onSelectHit() {},
      onSeekTime() {},
    }),
  )
  expect(html).toContain('跳转至指定秒数或帧号')
  expect(html).not.toContain('hud-play')
  expect(html).not.toContain('播放速度')
  expect(html).not.toContain('/icons/characters/undefined.png')
})

describe('combat report parsing and aggregation', () => {
  test('parses legacy TSV + report.md folder into structured CombatReportData', () => {
    const data = parseCombatFolderFiles('demo', {
      fieldTsv: SAMPLE_FIELD_TSV,
      castsTsv: SAMPLE_CASTS_TSV,
      attacksTsv: SAMPLE_ATTACKS_TSV,
      skillsTsv: SAMPLE_SKILLS_TSV,
      floatingHitsTsv: SAMPLE_FLOATS_TSV,
      reconstructedTxt: 'nicole skill;',
      reportMd: SAMPLE_REPORT_MD,
    })

    expect(isCombatReportData(data)).toBe(true)
    expect(data.meta.start).toBe(1)
    expect(data.meta.end).toBe(7)
    expect(data.meta.duration).toBe(6)
    expect(data.meta.hudMode).toBe('obs')
    expect(data.meta.rescued).toBe(1)
    expect(data.party).toEqual([
      { slot: 1, id: 'nicole', name: '尼可' },
      { slot: 2, id: 'arlecchino', name: '阿蕾奇诺' },
    ])
    expect(data.summary.totalHits).toBe(4)
    expect(data.summary.matched).toBe(2)
    expect(data.summary.damageMismatch).toBe(1)
    expect(data.summary.unmatched).toBe(1)
    expect(data.summary.totalDamage).toBe(217000)
    expect(data.hits[0].firstFrame).toBe(120)
    expect(data.hits[1].simDamage).toBe(Math.round(100000 / 1.04))

    const gear = computeGearStats(data.hits, ['nicole', 'arlecchino'])
    expect(gear.find((g) => g.id === 'nicole')?.ratio).toBe(1)
    expect(gear.find((g) => g.id === 'arlecchino')?.ratio).toBeCloseTo((1.04 + 1.35) / 2, 5)

    const hist = computeRatioHistogram(data.hits)
    expect(hist.find((b) => b.id === '95_105')?.count).toBe(2)
    expect(hist.find((b) => b.id === 'gt130')?.count).toBe(1)

    const buckets = computeDpsBuckets(data.hits, 6, 2)
    expect(buckets.length).toBe(3)
    expect(buckets[0].matched).toBe(5000)
    expect(buckets[1].matched).toBe(100000)
    expect(buckets[2].damageMismatch).toBe(100000)
    expect(buckets[2].unmatched).toBe(12000)
  })
})

describe('combat report server routes', () => {
  test('serves both legacy TSV folders and combat.json folders safely', async () => {
    const engineRoot = makeTempDir()
    const legacyDir = join(engineRoot, 'recordings', 'demo-legacy-combat')
    const jsonDir = join(engineRoot, 'recordings', 'demo-json-combat')
    mkdirSync(legacyDir, { recursive: true })
    mkdirSync(jsonDir, { recursive: true })

    writeFileSync(join(legacyDir, 'field.tsv'), SAMPLE_FIELD_TSV)
    writeFileSync(join(legacyDir, 'casts.tsv'), SAMPLE_CASTS_TSV)
    writeFileSync(join(legacyDir, 'attacks.tsv'), SAMPLE_ATTACKS_TSV)
    writeFileSync(join(legacyDir, 'skills.tsv'), SAMPLE_SKILLS_TSV)
    writeFileSync(join(legacyDir, 'floating-hits.tsv'), SAMPLE_FLOATS_TSV)
    writeFileSync(join(legacyDir, 'report.md'), SAMPLE_REPORT_MD)

    const parsed = parseCombatFolderFiles('demo-json', {
      fieldTsv: SAMPLE_FIELD_TSV,
      castsTsv: SAMPLE_CASTS_TSV,
      attacksTsv: SAMPLE_ATTACKS_TSV,
      skillsTsv: SAMPLE_SKILLS_TSV,
      floatingHitsTsv: SAMPLE_FLOATS_TSV,
      reportMd: SAMPLE_REPORT_MD,
    })
    writeFileSync(join(jsonDir, 'combat.json'), JSON.stringify(parsed))

    const server = startAppServer({ engineRoot, wasmOnly: true }, 0)
    try {
      const base = `http://127.0.0.1:${server.port}`

      const listRes = await fetch(`${base}/combat-reports.json`)
      expect(listRes.status).toBe(200)
      const list = (await listRes.json()) as { name: string; totalHits: number; matched: number }[]
      expect(list.map((r) => r.name).sort()).toEqual(['demo-json-combat', 'demo-legacy-combat'])

      const legacyRes = await fetch(`${base}/combat-reports/report.json?name=demo-legacy-combat`)
      expect(legacyRes.status).toBe(200)
      const legacyBody = (await legacyRes.json()) as { name: string; report: { summary: { totalHits: number } } }
      expect(legacyBody.name).toBe('demo-legacy-combat')
      expect(legacyBody.report.summary.totalHits).toBe(4)

      const jsonRes = await fetch(`${base}/combat-reports/report.json?name=demo-json-combat`)
      expect(jsonRes.status).toBe(200)
      const jsonBody = (await jsonRes.json()) as { name: string; report: { clipStem: string } }
      expect(jsonBody.report.clipStem).toBe('demo-json')

      const badRes = await fetch(`${base}/combat-reports/report.json?name=../etc/passwd`)
      expect(badRes.status).toBe(404)
    } finally {
      server.stop(true)
    }
  })
})
