// Additional counters for the fixed 60 s Axis replays. Keep the historical
// digest columns unchanged so they remain comparable with the M2 archive.
import assert from 'node:assert/strict'

export const detailFields = 'team seed dps bursts produced caught receivers reactions shared contributors'.split(' ')

const add = (counts, key, value = 1) => {
  assert(Number.isFinite(value))
  counts[key] = (counts[key] ?? 0) + value
}

export function details(t, row) {
  assert.equal(t.frames,3600)
  const names = t.character_details.map(c => c.name)
  const actor = i => {
    assert(names[i], 'missing actor '+i)
    return names[i]
  }
  const bursts = Object.fromEntries(names.map(name => [name,0]))
  const produced = {}, caught = {}, receivers = {}, reactions = {}, shared = {}, contributors = {}
  const parts = new Map()
  const coreSpawns = new Map(), bloomKinds = new Set()
  for (const {event,frame,char_index:i,msg,logs:l = {}} of t.logs) {
    if (event === 'action' && l.action === 'burst') add(bursts,actor(i))
    if (event === 'energy') {
      if (msg === 'particle queued') add(produced,l.source,l.count)
      // Each party member logs a receipt, including inactive members. Only
      // count the on-field record once, regardless of the recipient's ER.
      if (msg === 'particle' && l.is_active) {
        add(caught,l.source,l.count)
        add(receivers,l.source+'|'+actor(i),l.count)
      }
    }
    if (event === 'element' && l.contrib_map) {
      const list = parts.get(l.attack_sequence) ?? []
      assert(l.contrib_map[i] && !list.some(part => part.i === i))
      list.push({i, logs:l})
      parts.set(l.attack_sequence,list)
    }
    if (event === 'element') {
      // Reactions on dendro cores do not pass through enemy.HandleAttack.
      if (msg === 'hyperbloom triggered') add(reactions,'hyperbloom|'+actor(i))
      if (msg === 'burgeon triggered') add(reactions,'burgeon|'+actor(i))
      if (msg === 'dendro core spawned') {
        const key = frame+'|'+actor(i)
        coreSpawns.set(key,(coreSpawns.get(key) ?? 0)+1)
      }
    }
    if (event !== 'damage' || !(l.target > 0) || !('damage' in l) || 'damage_pre_shield' in l) continue
    for (const kind of l.triggers ?? []) {
      add(reactions,kind+'|'+actor(i))
      if (kind === 'bloom' || kind === 'lunarbloom') {
        bloomKinds.add(kind)
        // A bloom spawns one core after dendrocore.Delay (30 frames).
        const key = (frame+30)+'|'+actor(i)
        coreSpawns.set(key,(coreSpawns.get(key) ?? 0)-1)
      }
    }
    if (!('credit' in l)) continue
    assert.equal(l.credit,i)
    const list = parts.get(l.attack_sequence)
    assert(list?.length, 'missing contributors for '+l.attack_sequence)
    for (const part of list) {
      const p = part.logs
      assert.equal(p.trigger,l.trigger)
      assert.equal(p.credit,l.credit)
      assert.equal(p.target,l.target)
      assert.equal(p.contrib_map.filter(Boolean).length,list.length)
      add(contributors,l.abil+'|'+actor(part.i))
    }
    add(shared,[l.abil,actor(l.trigger),actor(l.credit)].join('|'))
    parts.delete(l.attack_sequence)
  }
  // tryQuickenBloom can run at frame end after the original hit log closed.
  // Count only excess core spawns, keeping same-frame multiplicity.
  for (const [key,n] of coreSpawns) {
    if (n <= 0) continue
    assert.equal(bloomKinds.size,1,'ambiguous dendro core type')
    add(reactions,[...bloomKinds][0]+'|'+key.split('|')[1],n)
  }
  assert.equal(parts.size,0,'unmatched shared contributions')
  assert.equal(Object.values(bursts).reduce((a,b) => a+b,0),row[2])
  return [row[1], ...[bursts,produced,caught,receivers,reactions,shared,contributors].map(x => JSON.stringify(x))]
}
