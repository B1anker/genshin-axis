import { axisExecutable } from '../../lib/node/axis.ts'
import { measureTrials, offline, videoProfile, type Probe } from '../validation/probe.ts'

const variants: Record<string, Probe> = {
  axis: {},
  faster: { frameScale: 90 },
  slower: { frameScale: 110 },
  sameFrame: { noGap: true },
  video: videoProfile,
  preEnergy: { ...videoProfile, oldEnergy: true },
}
function profile(name: string) {
  if (!Object.hasOwn(variants, name)) throw Error('unknown audit profile ' + name)
  return variants[name]
}

export const observerBinary = (name: string) => (name === 'axis' ? axisExecutable() : offline(profile(name)))
export const seed = 730001
export function measureConfig(name, config, n, { startFrame = 0, seconds = 0, firstSeed = seed } = {}) {
  return measureTrials(config, n, { firstSeed, startFrame, seconds, probe: profile(name) })
}
