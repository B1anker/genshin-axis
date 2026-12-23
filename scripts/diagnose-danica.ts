// Optional slower intervention, outside CI. Instrument a disposable source
// copy only. Never build a probe into the distributed CLI, WASM or a fixture.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { verifiedRust } from './rust-build.ts'
import { align, nativeReleases, recordings } from './validation/danica-triggers.ts'
import { fieldControls } from './validation/field-controls.ts'
import { outputDir } from './validation/output.ts'

function buildProbe(dir: string) {
  const root = join(import.meta.dir, '..')
  const rust = join(dir, 'rust')
  cpSync(join(root, 'rust'), rust, { recursive: true, filter: (p) => !['target', 'dist'].includes(basename(p)) })
  const capabilities = 'engine/cmd/axis/capabilities.json'
  mkdirSync(join(dir, 'engine/cmd/axis'), { recursive: true })
  cpSync(join(root, capabilities), join(dir, capabilities))
  const file = join(rust, 'axis-kits/src/danica.rs')
  const source = readFileSync(file, 'utf8')
  const gate = 'sim.add_status(idx, SKILL_ICD_KEY, 15 + 90, true);'
  assert.equal(source.split(gate).length, 2, '达妮卡实现已改变，请重新核对诊断点')
  writeFileSync(
    file,
    source.replace(
      gate,
      `
            if std::env::var("AXIS_PROBE_SKIP").ok().and_then(|s|s.parse().ok()) == Some(sim.f) {return;}
            let gate = std::env::var("AXIS_PROBE_GATE").expect("probe gate").parse().unwrap();
            sim.add_status(idx, SKILL_ICD_KEY, gate, true);`,
    ),
  )
  const target = join(dir, 'target')
  execFileSync('cargo', ['build', '--locked', '--offline', '-p', 'axis-cli', '--target-dir', target], {
    cwd: rust,
    stdio: 'inherit',
  })
  return join(target, 'debug', process.platform === 'win32' ? 'axis-rust.exe' : 'axis-rust')
}

function run(dir: string, out: string) {
  const build = verifiedRust()
  const cases = recordings()
  const probe = buildProbe(dir)
  delete process.env.AXIS_PROBE_SKIP
  process.env.AXIS_PROBE_GATE = '105'
  const original = cases.map((c) => nativeReleases(c, build.path))
  const base = cases.map((c, i) => {
    assert.deepEqual(nativeReleases(c, probe), original[i], c.id + ' 临时构建未复现基准')
    return align(c.rows, original[i])
  })
  const a = cases.findIndex((c) => c.id === 'A')
  const first = base[a].incidents[0]
  assert.ok(first && 'trigger' in first, '第一处偏差已改变，请重新定位')
  process.env.AXIS_PROBE_SKIP = String(first.trigger + cases[a].offset)
  const after = nativeReleases(cases[a], probe)
  delete process.env.AXIS_PROBE_SKIP
  const save = (name: string, x: unknown) => writeFileSync(join(out, name + '.json'), JSON.stringify(x, null, 2) + '\n')
  save('first-divergence', { source: build.source, skipped: first.trigger, before: original[a], after })
  const rows = [
    [
      'gate',
      ...cases.flatMap((c) => [c.id + '_matched', c.id + '_extra']),
      'fit_matched',
      'check_matched',
      'matched',
      'extra',
      'lost',
      'old_2364',
      'A_1305',
    ].join(','),
  ]
  const controls = {}
  for (let frames = 90; frames <= 120; frames++) {
    process.env.AXIS_PROBE_GATE = String(frames)
    const results = cases.map((c, i) => {
      const r = align(c.rows, nativeReleases(c, probe))
      const lost = base[i].matches.filter((m, j) => m.actual && !r.matches[j].actual).length
      return { ...r, id: c.id, split: c.split, lost }
    })
    const matched = (split: string) => results.reduce((n, r) => n + (r.split === split ? r.matched : 0), 0)
    const found = (id: string, t: number) =>
      +results.find((r) => r.id === id).matches.some((m) => m.observed === t && m.actual)
    const row = [
      frames,
      ...results.flatMap((r) => [r.matched, r.extras.length]),
      matched('fit'),
      matched('check'),
      matched('fit') + matched('check'),
      results.flatMap((r) => r.extras).length,
      results.reduce((n, r) => n + r.lost, 0),
      found('old', 2364),
      found('A', 1305),
    ]
    rows.push(row.join(','))
    console.log(rows.at(-1))
    if ([90, 100, 105, 113].includes(frames))
      controls[frames] = fieldControls(probe).map(({ id, metrics, details }) => ({ id, metrics, details }))
  }
  writeFileSync(join(out, 'gate-scan.csv'), rows.join('\n') + '\n')
  save('gate-controls', controls)
}

if (import.meta.main) {
  const dir = mkdtempSync(join(tmpdir(), 'axis-danica-'))
  try {
    run(dir, outputDir())
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
