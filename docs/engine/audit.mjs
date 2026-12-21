// bun docs/engine/audit.mjs <axis|observe> [1..160] [sample] > seeds.tsv
import { mkdtempSync, rmSync, readFileSync, copyFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, basename } from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { details, detailFields } from './details.mjs'

const sha = data => createHash('sha256').update(data).digest('hex')
const hash = obj => sha(JSON.stringify(obj))
const fields = (o, keys) => keys.map(k => o[k])
const hit = 'target abil ele attack-tag damage crit reacted amp cata'.split(' ')
// Unlike its observer, the old sample command never emitted "reacted".
// Preserve the column position and compare amp, cata and the actual damage.
const receiptsOnly = process.env.AXIS_AUDIT_RECEIPTS === '1'
const term = 'target abil damage cr cd pre_crit_dmg is_crit em total_scaling flat_dmg'.split(' ')
const extra = 'source_frame src_frame triggers aura_before aura_apply_before aura_after attempted_dur applied_dur'.split(' ')
const stable = x => Array.isArray(x) ? x.map(stable) : x && typeof x === 'object'
  ? Object.keys(x).sort().map(k => [k,stable(x[k])]) : x

export function summary(t) {
  const hits = [], calc = [], actions = [], energy = [], aura = []
  let total = 0, q = 0
  for (const {event,frame,char_index,msg,logs = {}} of t.logs) {
    const who = [frame,char_index]
    if (event === 'damage' && logs.target > 0 && 'damage' in logs && !('damage_pre_shield' in logs)) {
      const values = fields(logs,hit)
      if (receiptsOnly) values[hit.indexOf('reacted')] = null
      hits.push([...who,...values])
      total += logs.damage
      aura.push([...who,...fields(logs,extra)])
    }
    if (event === 'calc' && logs.target > 0 && 'damage' in logs) calc.push([...who,...fields(logs,term)])
    if (event === 'action' && logs.action) {
      actions.push([...who,logs.action,msg])
      if (logs.action === 'burst') q++
    }
    if (event === 'energy') {
      // The archived non-recording runner only had receipts and drains.
      // Keep separate full audits for the queue and its production frame.
      if (receiptsOnly) {
        if (msg === 'particle queued') continue
        const {produced: _produced, ...receipt} = logs
        energy.push([...who,msg,stable(receipt)])
      } else energy.push([...who,msg,stable(logs)])
    }
  }
  assert(hits.length && calc.length && actions.length && energy.length)
  const base = [hits.length,total/60,q,energy.length,...[hits,calc,actions,energy].map(hash)]
  if (!t.bursts) return base
  assert(t.decisions.length && t.players.length && t.frames)
  // Buff intervals form a set. Preserve multiplicity, stats and both endpoints.
  const buffs = t.statMods.toSorted((a,b) => a.start-b.start || a.index-b.index || a.key.localeCompare(b.key))
  return [...base,...[aura,t.decisions,t.bursts,t.players,t.auras,t.enemies,t.active,stable(buffs)].map(hash)]
}

if (import.meta.main) {
  const [exe, count = '160', mode = 'replay'] = process.argv.slice(2)
  const bin = resolve(exe)
  const legacy = basename(bin).startsWith('observe')
  const detailPath = process.env.AXIS_AUDIT_DETAILS
  const extraRows = []
  if (detailPath) assert(!legacy && mode === 'replay', 'AXIS_AUDIT_DETAILS requires Axis replay')
  if (receiptsOnly) assert.equal(mode,'sample')
  assert(+count >= 1 && +count <= 160 && Number.isInteger(+count))
  const jobs = []
  for (const line of readFileSync(join(import.meta.dir,'results.tsv'),'utf8').trim().split('\n').slice(1)) {
    const [id,digest] = line.split('\t')
    const path = join(import.meta.dir,'inputs',id+'.txt')
    assert.equal(sha(readFileSync(path)),digest)
    for (let seed = 1; seed <= +count; seed++) jobs.push({id,path,seed:String(seed)})
  }
  assert.equal(jobs.length,22*Number(count))
  if (process.env.AXIS_AUDIT_STANDARD) {
    const keys = readFileSync(join(import.meta.dir,'teams.tsv'),'utf8').trim().split('\n')
      .map(line => line.split('\t')).filter(row => row[2] === '标准').map(row => row[0])
    assert.equal(keys.length,17)
    jobs.splice(0,jobs.length,...jobs.filter(job => keys.includes(job.id)))
  }
  if (process.env.AXIS_AUDIT_TEAM) {
    const selected = jobs.filter(x => x.id === process.env.AXIS_AUDIT_TEAM)
    assert.equal(selected.length, +count)
    jobs.splice(0,jobs.length,...selected)
  }
  const rows = []
  async function worker() {
    const cwd = mkdtempSync(join(tmpdir(),'axis-audit-'))
    try {
      let job
      while ((job = jobs.shift())) {
        const {id,path,seed} = job
        copyFileSync(path,join(cwd,'team.txt'))
        const proc = Bun.spawn([bin,...(legacy ? [] : [mode]),seed], {cwd,stdout:'ignore',stderr:'inherit'})
        assert.equal(await proc.exited,0,id+' seed '+seed)
        const result = await Bun.file(join(cwd,mode === 'sample' ? 'out.json' : 'trace.json')).json()
        if (!legacy) assert.equal(result.seed,seed)
        const row = summary(result)
        assert.equal(row.length,mode === 'sample' ? 8 : 16)
        if (detailPath) extraRows.push([id,Number(seed),...details(result,row)])
        rows.push([id,Number(seed),...row])
      }
    } finally { rmSync(cwd,{recursive:true,force:true}) }
  }
  await Promise.all(Array.from({length:6},worker))
  const order = (a,b) => a[0].localeCompare(b[0]) || a[1]-b[1]
  if (detailPath) writeFileSync(detailPath, [detailFields,...extraRows.sort(order)].map(x => x.join('\t')).join('\n')+'\n')
  console.log('team seed hits dps Q energyEvents damage terms actions energy aura decisions bursts players auras enemies active buffs'.split(' ').slice(0,rows[0].length).join('\t'))
  for (const row of rows.sort(order)) console.log(row.join('\t'))
}
