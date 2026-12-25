export function randomSeed() {
  const words = new Uint32Array(1)
  let seed = 0
  while (!seed) seed = crypto.getRandomValues(words)[0] & 0x7fffffff
  return seed
}

/** Axis seeds count up as uint64, one per trial. */
export const seedAfter = (firstSeed: number | string, offset: number) =>
  BigInt.asUintN(64, BigInt(firstSeed) + BigInt(offset)).toString()
