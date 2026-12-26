// Read a dummy-stage recording: hits.tsv from the damage log, field.tsv and
// casts.tsv from the party list and skill icons.
// With --team, also attacks.tsv and skills.tsv from an engine replay.
//   bun run read:log <video> [--total N] [--actor-total 名字=N] [--team file] [--out dir]
// Corrections from the review page (review.json) are applied before the tables are
// written. To redo the tables: bun run read:log <output folder>
// Setup and limits: docs/recording-log.md
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import catalog from '../public/catalog.json' with { type: 'json' }
import { engineDir } from '../lib/node/axis.ts'
import { agrees, applyReview, parseReview, recount } from '../lib/recording/review.ts'
import { checkTotal, hitsTsv, reactionName, readLog, type Hit, type RawFrame, type Run } from './recording/log.ts'
import { readSums, reconcile } from './recording/totals.ts'
import { castsTsv, fieldTsv, readHud, type Cast, type HudFrame } from './recording/hud.ts'
import { attacksTsv, explain, fit, gearCheck, skillsTsv } from './recording/fit.ts'
import { engine } from './recording/replay.ts'

export function knownNames(aliases: string[] = []) {
  const names = new Map<string, string>([[reactionName, 'reaction']])
  const ids = new Set(catalog.characters.map((c) => c.id))
  for (const c of catalog.characters) names.set(c.name, c.id)
  for (const alias of aliases) {
    const [name, id] = pair(alias, '--name')
    if (!ids.has(id)) throw Error('--name 的角色标识不存在 ' + id)
    names.set(name, id)
  }
  return names
}
function pair(text: string, option: string) {
  const at = text.lastIndexOf('=')
  if (at < 1 || at === text.length - 1) throw Error(option + ' 的格式是 名字=值，收到 ' + text)
  return [text.slice(0, at), text.slice(at + 1)]
}
function amount(text: string, option: string) {
  const n = Number(text.replaceAll(',', ''))
  if (!Number.isFinite(n) || n <= 0) throw Error(option + ' 需要正数，收到 ' + text)
  return n
}

export function parseFrames(jsonl: string) {
  const lines = jsonl
    .trimEnd()
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
  const frames = lines.filter((l) => l.type === 'frame')
  return {
    meta: lines.find((l) => l.type === 'meta'),
    frames: frames.filter((f) => f.rows) as RawFrame[],
    hud: frames.filter((f) => f.hud) as HudFrame[],
  }
}

async function recognize(video: string, raw: string, args: string[]) {
  const local = join(engineDir(), 'ocr', 'bin', 'python')
  const python = process.env.PYTHON || (existsSync(local) ? local : 'python3')
  const script = fileURLToPath(new URL('./recording/ocr.py', import.meta.url))
  const out = openSync(raw, 'w')
  const child = Bun.spawn([python, script, video, ...args], {
    stdout: out,
    stderr: 'inherit',
  })
  const code = await child.exited
  closeSync(out)
  if (code) throw Error('画面识别失败。依赖安装方法见 docs/recording-log.md')
}

const reasons = {
  'few-reads': '可靠读数少于 3 帧',
  contested: '各帧读数分歧大',
  'no-time': '没读到时间',
  'no-damage': '没读到伤害',
  'time-order': '时间早于前一击',
  'unknown-name': '不认识的名字，可用 --name 名字=角色标识 指定',
  'after-gap': '之前可能有整屏命中漏读',
}
const unsure: Partial<Record<Cast['reason'], string>> = {
  'icon-locked': '战技图标变暗，但没进冷却也没换图标，可能只是暂时不能用',
  'icon-swapped': '战技图标换了一个，但没看到施放时的红圈',
  'hud-hidden': '界面消失过，但之后没读到爆发冷却',
  'no-cutscene': '爆发进入冷却，但没有特写，时间为首次读到冷却的时刻',
}
const describe = (h: Hit) => `${h.time?.toFixed(2) ?? '?'}秒 ${h.name ?? '?'} ${h.damage ?? '?'}`

function printField({ party, stretches, casts }: ReturnType<typeof readHud>, start: number) {
  const doubtful = casts.filter((c) => c.status === 'unsure')
  const more = doubtful.length ? `，另有 ${doubtful.length} 次待核对` : ''
  console.log(`\n站场 ${stretches.length} 段，施放 ${casts.length - doubtful.length} 次${more}`)
  party.forEach((name, i) => {
    const own = stretches.filter((s) => s.slot === i + 1)
    const seconds = own.reduce((n, s) => n + s.end - s.pts, 0)
    const count = (action: string) =>
      casts.filter((c) => c.slot === i + 1 && c.action === action && c.status === 'observed').length
    console.log(
      `${i + 1} ${name ?? '没认出名字'}：站场 ${seconds.toFixed(2)} 秒，${own.length} 次，E ${count('E')}，Q ${count('Q')}`,
    )
  })
  for (const c of doubtful)
    console.log(
      `待核对 ${(c.pts - start).toFixed(2)}秒 ${c.name ?? c.slot} ${c.action}，录像帧 ${c.frame}：${unsure[c.reason]}`,
    )
}

const complete = (run: Run) =>
  run.hits.flatMap((h) =>
    h.time !== null && h.damage !== null && h.id
      ? { time: h.time, id: h.id, element: h.element, damage: h.damage }
      : [],
  )

async function printFit(
  run: Run,
  field: ReturnType<typeof readHud>,
  known: Map<string, string>,
  replay: ReturnType<typeof engine>,
  dir: string,
) {
  const party = field.party.flatMap((name, i) => {
    const id = known.get(name) ?? field.stretches.find((s) => s.slot === i + 1)?.id
    return id ? [{ id, name: name ?? id }] : []
  })
  const { simulate, notes } = replay(party)
  for (const note of notes) console.log('配装 ' + note)
  const log = complete(run)
  console.log('\n正在用引擎回放，找出普攻和每击的来源…')
  const result = await fit(
    log,
    field.stretches,
    field.casts,
    run.start,
    log.at(-1).time,
    simulate,
    undefined,
    field.taps,
  )
  const { hits, attacks, entries, presses } = explain(log, result)
  const landed = field.casts.map((_, i) => log.filter((_, j) => hits[j].source?.cast === i))
  const row = (action: 'E' | 'Switch-in') => (e: { frame: number; id: string; hits: number[] }) => ({
    seconds: e.frame / 60,
    id: e.id,
    action,
    hits: e.hits.map((i) => log[i]),
  })
  const inferred = [
    ...entries.map(row('Switch-in')),
    ...presses.filter((p) => p.cast === undefined && p.hits.length).map(row('E')),
  ]
  const settled = new Set(presses.filter((p) => p.hits.length).map((p) => p.cast))
  const casts = field.casts.map((c, i): Cast => (settled.has(i) ? { ...c, status: 'inferred' } : c))
  writeFileSync(join(dir, 'casts.tsv'), castsTsv(casts, run.start, landed, inferred))
  writeFileSync(join(dir, 'attacks.tsv'), attacksTsv(log, attacks))
  writeFileSync(join(dir, 'skills.tsv'), skillsTsv(log, hits))
  const name = (id: string) => run.hits.find((h) => h.id === id)?.name ?? id
  const count = (status: string) => hits.filter((h) => h.status === status).length
  console.log(
    `普攻 ${attacks.length} 次，${log.length} 击中有 ${log.length - count('unmatched')} 击找到来源，其中 ${count('damage')} 击伤害偏差超过两成`,
  )
  const lost = count('unmatched') / log.length
  if (lost > 0.2)
    console.log(
      `有 ${(lost * 100).toFixed(0)}% 的命中没找到来源，attacks.tsv 和 skills.tsv 只能参考。引擎对这支队伍的机制可能不全，或施放没认对`,
    )
  hits.forEach((h, i) => {
    if (h.status === 'unmatched')
      console.log(`没找到来源 ${log[i].time.toFixed(2)}秒 ${name(log[i].id)} ${log[i].damage}`)
  })
  for (const s of result.dropped)
    console.log(`回放中没放出 ${(s.frame / 60).toFixed(2)}秒 ${name(s.id)} ${s.kind}，附近的来源不可靠`)
  for (const g of gearCheck(log, hits))
    if (Math.abs(g.ratio - 1) > 0.05)
      console.log(
        `配装可能不符 ${name(g.id)}：录像伤害是回放的 ${(g.ratio * 100).toFixed(0)}%（${g.count} 击的中位数）`,
      )
}

// Options worth keeping for the next time the tables are made.
const kept = ['team', 'enemy-level', 'run', 'name', 'total', 'actor-total']
function savedOptions(dir: string): Record<string, any> {
  try {
    const { options } = JSON.parse(readFileSync(join(dir, 'log.json'), 'utf8'))
    return Object.fromEntries(kept.flatMap((k) => (options?.[k] ? [[k, options[k]]] : [])))
  } catch {
    return {}
  }
}
function readEdits(file: string, run: number) {
  if (!existsSync(file)) return []
  let review: ReturnType<typeof parseReview> = null
  try {
    review = parseReview(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    /* reported below */
  }
  if (!review) throw Error(file + ' 已损坏。删掉它可以不带更正重新生成')
  if (review.run === run) return review.edits
  console.log(`review.json 是第 ${review.run} 局的更正，这次读第 ${run} 局，没有应用`)
  return []
}

async function main() {
  const { values: given, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      fps: { type: 'string', default: '10' },
      rows: { type: 'string', default: '10' },
      roi: { type: 'string' },
      team: { type: 'string' },
      'enemy-level': { type: 'string' },
      'no-hud': { type: 'boolean', default: false },
      run: { type: 'string' },
      name: { type: 'string', multiple: true },
      total: { type: 'string' },
      'actor-total': { type: 'string', multiple: true },
    },
  })
  const input = positionals[0]
  if (positionals.length !== 1) throw Error('用法：bun run read:log <录像、ocr.jsonl 或已有的结果目录> [--total 总伤]')
  if (!existsSync(input)) throw Error('找不到文件 ' + input)
  const folder = statSync(input).isDirectory()
  if (folder && !existsSync(join(input, 'ocr.jsonl'))) throw Error(input + ' 里没有 ocr.jsonl，请填录像文件')
  // Redoing a folder uses the options it was made with, unless given again.
  const values = { ...(folder && !given['no-hud'] ? savedOptions(input) : {}), ...given }
  if (values.team && values['no-hud']) throw Error('--team 需要站场与施放，不能和 --no-hud 一起用')
  // Read the gear first: recognition takes minutes, and a bad path should not.
  const enemyLevel = values['enemy-level'] && amount(values['enemy-level'], '--enemy-level')
  const replay = values.team ? engine(values.team, enemyLevel || undefined) : null
  const known = knownNames(values.name)
  const total = values.total && amount(values.total, '--total')
  const actorTotals = (values['actor-total'] ?? []).map((t) => {
    const [name, n] = pair(t, '--actor-total')
    return [name, amount(n, '--actor-total')] as const
  })

  const saved = folder || extname(input) === '.jsonl'
  const raw = folder ? join(input, 'ocr.jsonl') : input
  // The frames of an earlier run belong to the folder they are in.
  const home =
    basename(raw) === 'ocr.jsonl' ? dirname(raw) : join(engineDir(), 'recordings', basename(input, extname(input)))
  const dir = resolve(values.out ?? home)
  mkdirSync(dir, { recursive: true })
  if (!saved)
    await recognize(input, join(dir, 'ocr.jsonl'), [
      '--fps',
      values.fps,
      '--rows',
      values.rows,
      ...(values.roi ? ['--roi', values.roi] : []),
      ...(values['no-hud'] ? ['--no-hud'] : []),
    ])

  const { meta, frames, hud } = parseFrames(readFileSync(saved ? raw : join(dir, 'ocr.jsonl'), 'utf8'))
  const runs = readLog(frames, known)
  if (!runs.length) throw Error('没有读到任何命中。检查战报区域，或用 --roi 指定')
  runs.forEach((r, i) => {
    const last = r.hits.findLast((h) => h.time !== null)
    console.log(`第 ${i + 1} 局：${r.hits.length} 击，末击 ${last?.time?.toFixed(2) ?? '?'} 秒`)
  })
  const longest = runs.reduce((best, r, i) => (r.hits.length > runs[best].hits.length ? i : best), 0)
  const pick = values.run ? +values.run - 1 : longest
  const reading = runs[pick]
  if (!reading) throw Error('--run 应为 1 到 ' + runs.length)

  // The panel starts over with every attempt.
  const until = runs[pick + 1]?.hits.find((h) => h.first)?.first.pts
  const readTotals = reconcile(reading, readSums(frames, known), until)
  // Up to the last hit, so idling after the fight does not count as field time.
  const lastHit = reading.hits.findLast((h) => h.time !== null)?.time
  const readField =
    hud.length && !values['no-hud'] && reading.start !== null && lastHit !== undefined
      ? readHud(hud, known, reading.start, reading.start + lastHit)
      : null
  const check = (all: Hit[]) => [
    ...(total ? [{ name: '全队', total, ...checkTotal(all, total) }] : []),
    ...actorTotals.map(([name, n]) => {
      const hits = all.filter((h) => h.name === name || h.id === name)
      return { name, total: n, ...checkTotal(hits, n) }
    }),
  ]
  // log.json keeps the readings as they were. Everything below uses the corrected ones.
  const options = Object.fromEntries(
    kept.flatMap((k) => (values[k] ? [[k, k === 'team' ? resolve(values.team) : values[k]]] : [])),
  )
  writeFileSync(
    join(dir, 'log.json'),
    JSON.stringify(
      {
        meta,
        options,
        run: pick + 1,
        checks: check(reading.hits),
        totals: readTotals,
        ...reading,
        field: readField,
      },
      null,
      1,
    ) + '\n',
  )
  const edits = readEdits(join(dir, 'review.json'), pick + 1)
  const reviewed = applyReview({ ...reading, field: readField }, edits)
  const run = { ...reading, hits: reviewed.hits }
  const field = readField && { ...readField, casts: reviewed.casts }
  const totals = recount(readTotals, reading.hits, run.hits)
  const onScreen = totals.shown.length && {
    total: totals.shown.reduce((n, m) => n + m.total, 0),
    sum: totals.shown.reduce((n, m) => n + m.sum, 0),
  }
  const allAgree = totals.shown.every(agrees)
  const checks = check(run.hits)
  writeFileSync(join(dir, 'hits.tsv'), hitsTsv(run))
  if (field?.stretches.length) {
    writeFileSync(join(dir, 'field.tsv'), fieldTsv(field.stretches, run.start, complete(run)))
    writeFileSync(join(dir, 'casts.tsv'), castsTsv(field.casts, run.start))
  }

  const flagged = run.hits.filter((h) => h.flags.length)
  const missing = run.hits.filter((h) => h.time === null || h.damage === null).length
  console.log(`\n采用第 ${pick + 1} 局。木桩 0 秒约在录像 ${run.start?.toFixed(2) ?? '?'} 秒`)
  if (edits.length) console.log(`已应用复核页的 ${edits.length - reviewed.missed.length} 处更正`)
  for (const e of reviewed.missed)
    console.log(`有一处更正对不上现在的读数，没有应用：${JSON.stringify('key' in e ? e.key : e.to)}`)
  for (const h of flagged)
    console.log(`待核对 ${describe(h)}，录像帧 ${h.first?.frame ?? '?'}：${h.flags.map((f) => reasons[f]).join('、')}`)
  for (const f of totals.fixes) console.log(`按界面累计更正 ${f.time.toFixed(2)}秒 ${f.name} ${f.from} → ${f.to}`)
  if (missing) console.log(`有 ${missing} 击读数不全，没有写入 hits.tsv，见 log.json`)
  for (const c of checks)
    console.log(`${c.name}合计 ${c.sum}，界面 ${c.total}，差 ${c.diff}：${c.ok ? '相符' : '不符，有漏读或错读'}`)
  if (onScreen) {
    const diff = onScreen.total - onScreen.sum
    console.log(`界面累计 ${onScreen.total}，读到 ${onScreen.sum}，差 ${diff}：${allAgree ? '相符' : '不符'}`)
    for (const m of totals.shown)
      if (!agrees(m)) console.log(`  ${m.name} 累计 ${m.total}，读到 ${m.sum}，差 ${m.total - m.sum}`)
    for (const h of totals.hidden)
      console.log(
        `  没读到的伤害：${h.name} 在 ${h.from.toFixed(2)} 到 ${h.to.toFixed(2)} 秒之间约 ${h.damage}，战报没有显示或没有读全`,
      )
  } else if (!checks.length) console.log('未核对总伤。没有读到界面累计，可用 --total 填入木桩显示的总伤')
  if (field?.stretches.length) printField(field, run.start)
  else if (field) console.log('\n没有认出队伍栏，未输出站场与施放。支持的界面见 docs/recording-log.md')
  if (replay) {
    if (field?.stretches.length) await printFit(run, field, known, replay, dir)
    else console.log('\n没有站场与施放，无法回放。未输出普攻和来源')
  }
  console.log('\n已写入 ' + dir)
  const doubtful =
    flagged.length + totals.hidden.length + (field?.casts.filter((c) => c.status === 'unsure').length ?? 0)
  if (doubtful && dirname(dir) === resolve(engineDir(), 'recordings'))
    console.log(`有 ${doubtful} 处待核对。运行 bun run start 后打开 http://127.0.0.1:4371/review.html 可以对着画面更正`)
  if (checks.some((c) => !c.ok) || !allAgree || missing) process.exitCode = 2
}

if (import.meta.main)
  await main().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })
