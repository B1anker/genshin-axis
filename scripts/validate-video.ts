// Paired replay helpers for recorded gameplay verification.
// Clip annotations never enter the damage engine.
import { parseSample } from '../lib/sample.ts'
import { talentLevels } from '../shared/team/talents.ts'
import { replayTrace, type Observer } from './validation/probe.ts'

const maxOffset = 2
const errorPct = (value: number, reference: number) => (reference > 0 ? (value / reference - 1) * 100 : null)
const byId = (ids: string[], fn: (id: string, i: number) => any): Record<string, any> =>
  Object.fromEntries(ids.map((id, i) => [id, fn(id, i)]))

function compareHit(observed: any, hits: any[], ids: string[], start: number) {
  const { id, ability, ordinal, crit } = observed
  const candidates = hits.filter((x) => ids[x.index] === id && x.ability === ability)
  const isolated = candidates.filter((x) => Math.abs((x.frame - start) / 60 - observed.t) <= maxOffset)
  const h = observed.byTime ? (isolated.length === 1 ? isolated[0] : null) : candidates[ordinal - 1]
  if (!h) return { ...observed, status: 'missing' }
  const simulatedTime = (h.frame - start) / 60
  const offset = simulatedTime - observed.t
  const result = {
    ...observed,
    frame: h.frame,
    simulatedTime,
    offset,
    raw: h.damage,
    simulatedCrit: h.crit,
    shared: !!h.shared,
    contributors: h.contributors?.map((p: any) => ({ ...p, id: ids[p.index] })),
    element: h.element,
    reaction: h.reaction,
    calc: h.calc,
  }
  // Never compare an attack from a different rotation. A once-per-round
  // Q can still match by time if an earlier Q was skipped.
  if (Math.abs(offset) > maxOffset) return { ...result, status: 'timing-mismatch' }
  let compared = h.damage
  if (crit !== undefined && !h.shared) {
    if (typeof h.crit !== 'boolean') return { ...result, status: 'unknown-crit' }
    if (crit !== h.crit) {
      const cd = h.calc?.cd
      if (!Number.isFinite(cd) || cd < 0) return { ...result, status: 'unknown-crit' }
      compared = (h.damage * (crit ? 1 + cd : 1)) / (h.crit ? 1 + cd : 1)
    }
  }
  return { ...result, status: 'matched', compared, errorPct: errorPct(compared, observed.damage) }
}

// TraceStats has folded percentage bonuses into HP, ATK and DEF. ER/crit/DMG are fractions.
function panel({ stats: s, energy, hp }: { stats: number[]; energy: number; hp: number }) {
  if (s.length !== 26 || !s.every(Number.isFinite)) throw Error('无法解析面板属性')
  return {
    hp: s[3],
    currentHp: hp,
    atk: s[5],
    def: s[2],
    er: s[7],
    em: s[8],
    cr: s[9],
    cd: s[10],
    energy,
    pyro: s[12],
    hydro: s[13],
    cryo: s[14],
    electro: s[15],
    anemo: s[16],
    geo: s[17],
    dendro: s[18],
    physical: s[19],
    dmg: s[21],
  }
}

export function traceVideo(c: any, binary: Observer, marks?: Record<string, boolean>) {
  const trace = replayTrace(binary, c.config, c.seed, marks)
  const start = c.warmupFrames ?? 0
  if ((trace.frames - start) / 60 < c.duration) throw Error('记录器未覆盖视频窗口 ' + c.id)
  return trace
}

export function observeVideo(c: any, binary: Observer) {
  return summarizeTrace(c, traceVideo(c, binary))
}

export function summarizeTrace(c: any, trace: any) {
  const start = c.warmupFrames ?? 0
  const ids = trace.players.map((_: any, i: number) =>
    trace.logs
      .find((e: any) => e.frame === 0 && e.char_index === i && e.msg?.startsWith('stat calc done for '))
      ?.msg.slice('stat calc done for '.length),
  )
  if (
    ids.some((id: string | undefined) => !id) ||
    new Set(ids).size !== ids.length ||
    [...Object.keys(c.actual), ...c.hits.map((h: any) => h.id)].some((id) => !ids.includes(id))
  )
    throw Error('视频角色与引擎编号不一致 ' + c.id + ' ' + ids)
  const visible = ({ frame }: { frame: number }) => frame >= start && (frame - start) / 60 < c.duration
  const sample = parseSample(trace)
  const hits = sample.hits.filter(visible)
  const actions = sample.actions
    .filter(visible)
    .map(({ frame, index, action }: any) => ({ frame, t: (frame - start) / 60, id: ids[index], action }))
  const panels = (f: number) => byId(ids, (_, i) => panel(trace.players[i].findLast((x: any) => x.frame <= f).data))
  const compared = c.hits.map((h: any) => {
    const result = compareHit(h, hits, ids, start)
    if (h.byTime && result.status === 'missing') {
      const failures = trace.decisions.filter(
        (d: any) =>
          d.cast === false &&
          !d.ready &&
          ids[d.index] === h.id &&
          visible(d) &&
          (d.frame - start) / 60 >= h.t - 3 &&
          (d.frame - start) / 60 < h.t,
      )
      if (failures.length) result.failedChecks = failures.map((d: any) => ({ ...d, t: (d.frame - start) / 60 }))
    }
    return result
  })
  return {
    seed: c.seed,
    initial: panels(0),
    windowStart: start ? panels(start) : undefined,
    dps: hits.reduce((sum: number, h: any) => sum + h.damage, 0) / c.duration,
    actions,
    hits: compared,
  }
}

// Read just the fixed layout of our three fixtures. No user scripts are
// accepted here and the display values are never fed back into the engine.
export function fixtureBuilds(config: string): Record<string, any> {
  const builds: any[] = []
  for (const [, id, level, cons, base] of config.matchAll(/^(\w+) char lvl=(\d+)\/\d+ cons=(\d+) talent=([\d,]+)/gm)) {
    const lines = config
      .split('\n')
      .filter((line) => line.startsWith(id + ' add '))
      .join('\n')
    const [, weapon, refine, weaponLevel] = lines.match(/weapon="(\w+)" refine=(\d+) lvl=(\d+)/) ?? []
    const [, set] = lines.match(/set="(\w+)" count=4/) ?? []
    if (!set || !weapon) throw Error('缺少录像配装 ' + id)
    builds.push({
      id,
      level: +level,
      cons: +cons,
      talents: base.split(',').map(Number),
      weapon,
      refine: +refine,
      weaponLevel: +weaponLevel,
      set,
    })
  }
  if (builds.length !== 4) throw Error('请核对录像队伍')
  return Object.fromEntries(builds.map((b, i) => [b.id, { ...b, effective: talentLevels(builds, i) }]))
}
