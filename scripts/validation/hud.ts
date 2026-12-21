// Left HUD of the 30 fps source. F0 is the first video frame. Icon and
// stat text can update on different frames. At 1004 and 1482 the icon
// did not change, so those two are samples, not measured transition times.
const readings = [
  [170, 1, 185],
  [289, 7, null],
  [408, 10, 432],
  [528, 8, 541],
  [647, 11, 653],
  [765, 6, 779],
  [884, 8, 896],
  [1004, 8, null],
  [1123, 9, 1140],
  [1243, 12, 1254],
  [1362, 7, 1366],
  [1482, 7, null],
  [1601, 9, 1615],
  [1721, 8, 1740],
  [1842, 12, 1856],
  [1961, 7, 1965],
  [2080, 8, null],
  [2200, 11, 2208],
  [2318, 8, 2327],
  [2439, 11, 2451],
  [2557, 8, 2564],
  [2676, 7, null],
  [2796, 10, 2807],
  [2915, 8, 2920],
  [3035, 11, 3050],
  [3154, 6, 3157],
  [3273, 7, null],
  [3392, 11, null],
  [3512, 8, 3520],
]
export function fields(trace) {
  const pulses = trace.logs.filter((a) => a.msg === 'Updating polestar field buff stacks')
  return readings.map(([videoFrame, observed, statFrame], i) => ({
    videoFrame,
    observed,
    statFrame,
    transition: ![1004, 1482].includes(videoFrame),
    frame: pulses[i]?.frame ?? null,
    simulated: pulses[i]?.logs.new_stacks ?? null,
  }))
}
// Clock, evidence frame, displayed attack, icon, elemental bonus %, shield
// strength %. At the third Q do not substitute a later stat for this reading.
export const hud = [
  [16.5, 495, 3672.03, 10, 38, 30],
  [37.44, 1123, 3487.8, 9, 36, 0],
  [57.27, 1721, 3871.62, 8, 37, 30],
  [76.62, 2298, 3871.62, 11, 39, 30],
  [96.36, 2891, 3687.39, 10, 38, 0],
  [115.08, 3452, 3871.62, 11, 39, 30],
]
