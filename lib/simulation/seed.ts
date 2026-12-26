const seedElements = ['pyro', 'hydro', 'electro', 'cryo', 'dendro', 'anemo', 'geo', 'physical'] as const

export const RETEST_TOP_K = 5

export function randomSeed() {
  const words = new Uint32Array(1)
  let seed = 0
  while (!seed) seed = crypto.getRandomValues(words)[0] & 0x7fffffff
  return seed
}

/** Axis seeds count up as uint64, one per trial. */
export const seedAfter = (firstSeed: number | string, offset: number) =>
  BigInt.asUintN(64, BigInt(firstSeed) + BigInt(offset)).toString()

/**
 * Pure-JS 64-bit FNV-1a with SplitMix64 finalizer (zero Node dependencies),
 * ensuring native Bun and browser WASM derive the exact same seed in [1, 2^31-1].
 */
function hashStringToSeed(text: string): number {
  let h = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    h ^= BigInt(code & 0xff)
    h = BigInt.asUintN(64, h * prime)
    if (code > 0xff) {
      h ^= BigInt((code >> 8) & 0xff)
      h = BigInt.asUintN(64, h * prime)
    }
  }
  h ^= h >> 30n
  h = BigInt.asUintN(64, h * 0xbf58476d1ce4e5b9n)
  h ^= h >> 27n
  h = BigInt.asUintN(64, h * 0x94d049bb133111ebn)
  h ^= h >> 31n
  const seed = Number(h & 0x7fffffffn)
  return seed === 0 ? 1 : seed
}

/**
 * Derives a deterministic default seed from roster + combat conditions only
 * (Common Random Numbers). Deliberately excludes artifacts, sets, weapons,
 * refines, character levels, constellations, talents, start HP, and unlocks so
 * build A/B tweaks on the same team share the same random stream.
 */
export function deriveSearchSeed(input: any): number {
  const team = Array.isArray(input?.team) ? input.team : []
  const byId = new Map<string, any>()
  for (const c of team) {
    if (c?.id) byId.set(c.id, c)
  }
  const sortedIds = [...byId.keys()].sort()
  const enemy = input?.enemy ?? {}
  const count = Number(enemy.count ?? 1)
  const payload = {
    v: 1,
    ids: sortedIds,
    duration: Number(input?.duration ?? 60),
    iterations: Number(input?.iterations ?? 48),
    delay: Number(input?.delay ?? 12),
    particleDelay: Number(input?.particleDelay ?? 100),
    polestarMs: Number(input?.polestarMs ?? 4000),
    enemy: {
      level: Number(enemy.level ?? 100),
      count,
      spacing: count > 1 ? Number(enemy.spacing ?? 1.5) : null,
      particles: Number(enemy.particles ?? 0),
      immune: Boolean(enemy.immune),
      res: seedElements.map((el) => Number(enemy.res?.[el] ?? 0)),
    },
    emptyById: sortedIds.map((id) => Boolean(input?.emptyById?.[id] ?? input?.empty ?? false)),
    driver: input?.driver || '',
    deep: Boolean(input?.deep),
    techniques: sortedIds.map((id) => byId.get(id)?.technique ?? 'standard'),
  }
  return hashStringToSeed(JSON.stringify(payload))
}

/** Independent Top-K retest trial count: doubled up to 160 to compress SE by sqrt(2). */
export function retestIterationsFor(iterations: number): number {
  return Math.min(160, Math.max(iterations, iterations * 2))
}

/** Whether [startA, startA + countA) and [startB, startB + countB) overlap mod 2^64. */
export function seedRangesOverlap(
  startA: number | string,
  countA: number,
  startB: number | string,
  countB: number,
): boolean {
  if (countA <= 0 || countB <= 0) return false
  const a = BigInt.asUintN(64, BigInt(startA))
  const b = BigInt.asUintN(64, BigInt(startB))
  const distAB = BigInt.asUintN(64, b - a)
  const distBA = BigInt.asUintN(64, a - b)
  return distAB < BigInt(countA) || distBA < BigInt(countB)
}

/** Picks a fresh non-zero seed whose [seed, seed + count) avoids all reserved intervals. */
export function freshSeedAvoiding(count: number, avoid: { start: number | string; count: number }[]): number {
  for (let attempt = 0; attempt < 64; attempt++) {
    const candidate = randomSeed()
    if (!avoid.some((r) => seedRangesOverlap(candidate, count, r.start, r.count))) return candidate
  }
  return randomSeed()
}
