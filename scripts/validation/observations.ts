import { readFileSync } from 'node:fs'

// BV1c9m2zzESo P1, 720p, 30 fps. videoFrame points to a readable log
// entry and can be later than the hit. t is the dummy's displayed clock.
// Keep simultaneous hits and repeats in their original order. A tier is
// inferred from recurring high/low damage bands, never a confirmed crit.
const ids = { i: 'anastasya', d: 'danica', o: 'odette', a: 'alyosha' }
const file = new URL('./ice-hits.tsv', import.meta.url)
export const observations = readFileSync(file, 'utf8')
  .trimEnd()
  .split(/\r?\n/)
  .map((line, i) => {
    const [frame, time, code, value, ability, flag, source, ...rest] = line.split('\t')
    const videoFrame = Number(frame),
      t = Number(time),
      damage = Number(value)
    if (
      rest.length ||
      !Object.hasOwn(ids, code) ||
      !ability ||
      !Number.isInteger(videoFrame) ||
      videoFrame < 0 ||
      !Number.isFinite(t) ||
      t < 0 ||
      !Number.isInteger(damage) ||
      damage <= 0 ||
      !(source === 'unknown' ? flag === '?' : ['mark', 'tier'].includes(source) && ['c', 'n'].includes(flag))
    )
      throw Error('冰神录像逐击记录格式错误，行号 ' + (i + 1))
    return { videoFrame, t, id: ids[code], damage, ability, crit: flag === '?' ? null : flag === 'c', source }
  })
