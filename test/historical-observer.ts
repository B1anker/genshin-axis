import { observerBinary } from '../scripts/impact/run.ts'

// The historical switches are available solely in the offline build.
export const historicalObserver = () => observerBinary('video')
