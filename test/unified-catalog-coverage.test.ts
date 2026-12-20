import { test } from 'bun:test'
import assert from 'node:assert/strict'
import catalog from '../public/catalog.json' with { type: 'json' }
import { build } from '../public/builds.ts'
import { initial } from '../public/settings.ts'
import { prepare } from '../lib/config.ts'
import { simulate } from '../lib/engine.ts'
import { selectRuntimeForTeam } from '../lib/engine-runtime.ts'

// Carriers covering all 5 weapon classes with distinct characters so 4 weapons
// can be tested in parallel per simulation run.
const carriersByType: Record<string, string[]> = {
  sword: ['xingqiu', 'bennett', 'kaeya', 'keqing'],
  claymore: ['diluc', 'beidou', 'chongyun', 'noelle'],
  polearm: ['xiangling', 'raidenshogun', 'zhongli', 'rosaria'],
  bow: ['fischl', 'venti', 'amber', 'diona'],
  catalyst: ['yaemiko', 'mona', 'sucrose', 'lisa'],
}

async function runPool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>) {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (queue.length) {
        const next = queue.shift()!
        await fn(next)
      }
    })
  )
}

test('all 255 catalog weapons and 57 artifact sets execute cleanly in unified KQMSim combat simulations', async () => {
  assert.equal(catalog.weapons.length, 255)
  assert.equal(catalog.sets.length, 57)

  const baseTemplate = { ...initial(catalog, '雷神国家队'), duration: 20, iterations: 8 }
  const rt = selectRuntimeForTeam(baseTemplate.team, { mode: 'unified' })

  // 1. Batch all 255 weapons grouped by weaponType (up to 4 per team)
  const weaponTasks: { label: string; state: any }[] = []
  for (const [wType, carrierIds] of Object.entries(carriersByType)) {
    const weaponsOfType = catalog.weapons.filter(w => w.weaponType === wType)
    for (let i = 0; i < weaponsOfType.length; i += 4) {
      const slice = weaponsOfType.slice(i, i + 4)
      const team = carrierIds.map((cid, slot) => {
        const charMeta = catalog.characters.find(c => c.id === cid)!
        const b = build(charMeta, catalog)
        const w = slice[slot % slice.length]
        b.weapon = w.id
        b.weaponLevel = w.rarity <= 2 ? 70 : 90
        b.refine = w.rarity <= 2 ? 1 : 5
        return b
      })
      weaponTasks.push({
        label: slice.map(w => w.id).join(','),
        state: { ...baseTemplate, team },
      })
    }
  }

  // 2. Batch all 57 artifact sets (4 sets per 4-member team, testing 4-piece bonus)
  const setHolders = ['raidenshogun', 'xingqiu', 'xiangling', 'bennett'].map(id =>
    catalog.characters.find(c => c.id === id)!
  )
  const setTasks: { label: string; state: any }[] = []
  for (let i = 0; i < catalog.sets.length; i += 4) {
    const slice = catalog.sets.slice(i, i + 4)
    const team = setHolders.map((charMeta, slot) => {
      const b = build(charMeta, catalog)
      const s = slice[slot % slice.length]
      b.sets = [s.id, s.id]
      return b
    })
    setTasks.push({
      label: slice.map(s => s.id).join(','),
      state: { ...baseTemplate, team },
    })
  }

  const allTasks = [...weaponTasks, ...setTasks]
  await runPool(allTasks, 6, async ({ label, state }) => {
    const { team, base } = prepare(state, 'kqm')
    const script =
      `active ${team[0].id};\n` +
      `${team[0].id} skill, attack:2;\n` +
      `${team[1].id} skill, attack;\n` +
      `while 1 { ${team[0].id} attack; }\n`
    const out = await simulate(base + script, false, undefined, false, 1, rt)
    assert.ok(
      Number.isFinite(out?.statistics?.dps?.mean) && out.statistics.dps.mean > 0,
      `Unified KQMSim failed or produced 0 DPS on gear batch [${label}]`
    )
  })
}, 60000)
