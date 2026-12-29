import { z } from 'zod'

export const elements = ['pyro', 'hydro', 'cryo', 'electro', 'anemo', 'geo', 'dendro', 'physical'] as const
export const styles = ['normal', 'lunar', 'stellar'] as const
const pixel = z.number().int().nonnegative()
const rectangle = z.tuple([pixel, pixel, pixel, pixel])
export type Box = z.infer<typeof rectangle>
export type ElementId = (typeof elements)[number]
export type Sample = { frame: number; box: Box; text: string; element: ElementId }
export type Candidate = {
  id: string
  text: string
  element: ElementId
  style: (typeof styles)[number]
  peak: number
  score: number
  samples: Sample[]
  votes: Partial<Record<ElementId, number>>
  flags: ('conflict' | 'weak' | 'unmatched')[]
}
export type Clip = {
  id: string
  name: string
  stride: number
  width: number
  height: number
  times: number[]
  tracks: Candidate[]
  report: boolean
  detections?: Proposal[][]
}
const id = z.string().regex(/^(?:[1-9]\d{0,8}|m-[a-f0-9-]{36})$/)
const mark = z.object({
  id,
  frame: pixel,
  box: rectangle,
  kind: z.enum(['damage', 'reject', 'skip']),
  text: z.string().regex(/^\d{0,8}$/),
  element: z.enum(elements),
  style: z.enum(styles),
})
export type Mark = z.infer<typeof mark>
const detection = z.object({ kind: z.enum(['damage', 'reject']), box: rectangle })
export type Detection = z.infer<typeof detection>
export type Proposal = Detection & { score?: number }
const review = z.object({ frame: pixel, boxes: z.array(detection).max(500) })
export const labelsSchema = z.object({
  revision: pixel,
  split: z.enum(['train', 'val']),
  marks: z.array(mark).max(20000),
  frames: z.array(review).max(20000),
})
export type Labels = z.infer<typeof labelsSchema>
// Read old checkbox confirmations as independent snapshots. Only migrate on the next user save.
export const storedLabelsSchema = z.union([
  labelsSchema,
  labelsSchema
    .omit({ frames: true })
    .extend({ complete: z.array(pixel) })
    .strict()
    .transform(({ complete, ...labels }) => ({
      ...labels,
      frames: complete.map((frame) => ({
        frame,
        boxes: labels.marks.flatMap(({ frame: f, kind, box }) =>
          f === frame && kind !== 'skip' ? [{ kind, box }] : [],
        ),
      })),
    })),
])
export type ClipInfo = Pick<Clip, 'id' | 'name' | 'report'> & {
  sampled: number
  total: number
  reviewed: number
  confirmed: number
  frames: number
  split: Labels['split']
}
export type ExportCounts = { train: number; val: number; damage: number; reject: number; frames: number }
export const validText = (value: string) => /^[1-9]\d{1,7}$/.test(value)
export const validBox = ([x, y, r, b]: Box, clip: Clip) =>
  x >= 0 && y >= 0 && r <= clip.width && b <= clip.height && r - x >= 8 && b - y >= 8
export const validFrame = (frame: number, clip: Clip) =>
  Number.isInteger(frame) && frame >= 0 && frame % clip.stride === 0 && frame / clip.stride < clip.times.length

export function validLabels(labels: Labels, clip: Clip) {
  const tracks = new Set(clip.tracks.map((t) => t.id))
  const ids = new Set<string>()
  const boxes = new Set<string>()
  const frames = new Set<number>()
  for (const m of labels.marks) {
    if (ids.has(m.id) || !(tracks.has(m.id) || m.id.startsWith('m-'))) return false
    ids.add(m.id)
    if (!validFrame(m.frame, clip) || !validBox(m.box, clip)) return false
    if (m.kind === 'skip') continue
    if (m.kind === 'damage' && !validText(m.text)) return false
    const key = [m.frame, ...m.box].join('/')
    if (boxes.has(key)) return false
    boxes.add(key)
  }
  for (const review of labels.frames) {
    if (!validFrame(review.frame, clip) || frames.has(review.frame)) return false
    frames.add(review.frame)
    if (!validDetections(review.boxes, clip)) return false
  }
  return true
}

export function validDetections(boxes: Detection[], clip: Clip) {
  return boxes.every((b) => validBox(b.box, clip)) && new Set(boxes.map((b) => b.box.join('/'))).size === boxes.length
}

export function describeClip(clip: Clip, labels: Labels): ClipInfo {
  return {
    id: clip.id,
    name: clip.name,
    report: clip.report,
    sampled: clip.times.length,
    total: clip.tracks.length,
    reviewed: labels.marks.filter((m) => !m.id.startsWith('m-')).length,
    confirmed: labels.marks.filter((m) => m.kind !== 'skip').length,
    frames: labels.frames.length,
    split: labels.split,
  }
}

export function editMark(labels: Labels, key: string, mark?: Mark): Labels {
  const marks = labels.marks.filter((m) => m.id !== key)
  if (mark) marks.push(mark)
  return { ...labels, marks }
}

// An explicit empty list confirms a background image. Omitting it revokes the review.
export function reviewFrame(labels: Labels, frame: number, boxes?: Detection[]): Labels {
  const frames = labels.frames.filter((f) => f.frame !== frame)
  if (boxes) frames.push({ frame, boxes: boxes.map(({ kind, box }) => ({ kind, box })) })
  return { ...labels, frames }
}
