import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, CircleCheck, Plus, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n'
import { reviewFrame, validDetections, type Clip, type Labels, type Proposal } from '@lib/recording/annotation.ts'
import { Crop, FrameSlider } from './AnnotationFrame'
import { boxColor, DetectionCanvas } from './DetectionCanvas'

const kinds = ['damage', 'reject'] as const
const kindKey = { damage: 'label.damageBox', reject: 'label.rejectBox' }
const field = 'min-w-0 rounded-lg border border-input bg-card px-2 py-2 text-sm text-foreground'
const filters = ['allFrames', 'pendingFrames', 'damageFrames', 'doneFrames'] as const
type Filter = (typeof filters)[number]
type Kind = Proposal['kind']

function Badge({ kind, n }: { kind: Kind; n: number }) {
  return (
    <span
      className="inline-flex min-w-5 items-center justify-center rounded px-1 text-xs font-bold tabular-nums text-slate-900"
      style={{ backgroundColor: boxColor[kind] }}
    >
      {n}
    </span>
  )
}

export function FrameWorkspace({
  clip,
  labels,
  save,
  busy,
  startFrame,
  onDirty,
}: {
  clip: Clip
  labels: Labels
  save: (labels: Labels) => Promise<boolean>
  busy: string
  startFrame: number
  onDirty: (value: boolean) => void
}) {
  const t = useT()
  const { times, stride, detections } = clip
  const [frame, setFrame] = useState(startFrame)
  const [filter, setFilter] = useState<Filter>('allFrames')
  const [search, setSearch] = useState('')
  const [ready, setReady] = useState(false)
  const [selected, setSelected] = useState(0)
  const [tool, setTool] = useState<Kind | 'select'>('select')
  const [history, setHistory] = useState<Proposal[][]>([])
  const active = useRef<HTMLButtonElement>(null)
  const reviewed = useMemo(() => new Map(labels.frames.map((f) => [f.frame, f.boxes])), [labels.frames])
  const queue = useMemo(
    () =>
      times.map((time, i) => {
        const f = i * stride
        const boxes = reviewed.get(f) ?? detections?.[i] ?? []
        const damage = boxes.filter((b) => b.kind === 'damage').length
        return { f, time, damage, reject: boxes.length - damage, done: reviewed.has(f) }
      }),
    [times, stride, reviewed, detections],
  )
  const matches = (view: Filter, query: string) =>
    queue.filter(
      ({ f, done, damage }) =>
        (!query || String(f).includes(query)) &&
        (view === 'allFrames' || (view === 'doneFrames' ? done : !done && (view === 'pendingFrames' || damage > 0))),
    )
  const rows = matches(filter, search)
  const predictions = detections?.[frame / stride]
  const saved = reviewed.get(frame)
  const original = saved?.map((b) => predictions?.find((p) => p.kind === b.kind && p.box.join() === b.box.join()) ?? b)
  const boxes: Proposal[] = history.at(-1) ?? original ?? predictions ?? []
  const chosen = boxes[selected]
  const valid = validDetections(boxes, clip)
  const dirty = history.length > 0
  const damage = boxes.filter((b) => b.kind === 'damage').length
  function reset() {
    setHistory([])
    onDirty(false)
    setSelected(0)
    setTool('select')
  }
  function choose(f: number, force = false) {
    if (f === frame) return true
    if (!force && dirty && !window.confirm(t('label.discard'))) return false
    reset()
    setReady(false)
    setFrame(f)
    return true
  }
  function filterRows(view: Filter, query: string) {
    const next = matches(view, query)
    if (next.length && !next.some((row) => row.f === frame) && !choose(next[0].f)) return
    setFilter(view)
    setSearch(query)
  }
  function edit(next: Proposal[], index: number) {
    setHistory([...history, next])
    onDirty(true)
    setTool('select')
    setSelected(Math.max(0, Math.min(index, next.length - 1)))
  }
  function undo() {
    const prev = history.slice(0, -1)
    setHistory(prev)
    onDirty(!!prev.length)
    setSelected(0)
    setTool('select')
  }
  async function confirm() {
    if (!ready || busy || !valid || !predictions) return
    if (!boxes.length && !window.confirm(t('label.emptyConfirm'))) return
    if (!(await save(reviewFrame(labels, frame, boxes)))) return
    reset()
    const pending = rows.filter((row) => !row.done && row.f !== frame)
    const next = pending.find((row) => row.f > frame) ?? pending[0]
    if (next) choose(next.f, true)
  }
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [frame, filter, search])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  if (!predictions)
    return (
      <p role="alert" className="rounded-lg border border-border bg-card p-4">
        {t('label.noDetections')}
      </p>
    )
  return (
    <div className="grid min-w-0 grid-cols-1 items-start gap-3 md:grid-cols-[minmax(0,1fr)_17rem] lg:gap-4 lg:grid-cols-[13.5rem_minmax(0,1fr)_17rem] xl:grid-cols-[15rem_minmax(0,1fr)_19rem]">
      <aside className="col-span-full min-w-0 overflow-hidden lg:col-span-1 rounded-xl border border-border bg-card">
        <div className="grid grid-cols-2 items-center gap-2 p-2 sm:grid-cols-[auto_1fr_13rem_12rem] lg:block lg:space-y-2.5 lg:p-3">
          <div className="flex justify-between gap-3 text-sm font-semibold">
            <h2>{t('label.frameQueue')}</h2>
            <span className="tabular-nums text-muted-foreground">
              {reviewed.size} / {times.length}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary" style={{ width: (100 * reviewed.size) / times.length + '%' }} />
          </div>
          <select
            className={field + ' w-full'}
            aria-label={t('label.frameQueue')}
            value={filter}
            onChange={(e) => filterRows(e.target.value as Filter, search)}
          >
            {filters.map((f) => (
              <option key={f} value={f}>
                {t('label.' + f)} ({matches(f, '').length})
              </option>
            ))}
          </select>
          <input
            className={field + ' w-full'}
            value={search}
            type="search"
            inputMode="numeric"
            placeholder={t('label.findFrame')}
            aria-label={t('label.findFrame')}
            onChange={(e) => filterRows(filter, e.target.value.replace(/\D/g, ''))}
          />
        </div>
        <div className="flex overflow-auto overscroll-contain border-t border-border lg:block lg:max-h-[calc(100vh-22rem)]">
          {!rows.length && <p className="p-4 text-sm text-muted-foreground">{t('label.noMatches')}</p>}
          {rows.map(({ f, time, done, damage, reject }) => (
            <button
              type="button"
              key={f}
              ref={frame === f ? active : undefined}
              aria-pressed={frame === f}
              onClick={() => choose(f)}
              className="flex shrink-0 items-center gap-1.5 border-r border-border px-3 py-3 lg:w-full lg:border-r-0 lg:border-b text-xs tabular-nums last:border-0 hover:bg-muted aria-pressed:bg-accent aria-pressed:shadow-[inset_3px_0_var(--primary)]"
            >
              <b>F{f}</b>
              <span className="text-muted-foreground">{time.toFixed(2)}s</span>
              <span className="ml-auto">{done && <CircleCheck className="size-3.5 text-primary" />}</span>
              <Badge kind="damage" n={damage} />
              <Badge kind="reject" n={reject} />
            </button>
          ))}
        </div>
      </aside>
      <section className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <b className="mr-auto text-sm tabular-nums">
            {times[frame / stride].toFixed(2)}s <span className="font-normal text-muted-foreground">F{frame}</span>
          </b>
          {kinds.map((kind) => (
            <Button
              key={kind}
              variant={tool === kind ? 'default' : 'outline'}
              size="sm"
              aria-pressed={tool === kind}
              onClick={() => setTool(tool === kind ? 'select' : kind)}
            >
              <Plus className="size-3.5" />
              {t(kindKey[kind])}
            </Button>
          ))}
        </div>
        <DetectionCanvas
          key={frame}
          clip={clip}
          frame={frame}
          boxes={boxes}
          selected={selected}
          onSelect={setSelected}
          tool={tool}
          disabled={!!busy || !ready}
          onReady={() => setReady(true)}
          onEdit={(index, box) => {
            const next = boxes.slice()
            next[index] = { box, kind: boxes[index]?.kind ?? (tool === 'reject' ? 'reject' : 'damage') }
            edit(next, index)
          }}
        />
        <FrameSlider clip={clip} frame={frame} onFrame={(f) => choose(f)} />
        <p className="text-xs leading-5 text-muted-foreground">
          {t(tool === 'select' ? 'label.boxHelp' : 'label.drawBox')}
        </p>
      </section>
      <section className="space-y-2.5 rounded-xl border border-border bg-card p-3 text-sm">
        <div className="flex items-center justify-between gap-1">
          <h2 className="font-semibold">{t('label.detected', { n: predictions.length })}</h2>
          <select
            className="rounded border border-border bg-card px-1.5 py-1 text-xs"
            aria-label={t('label.split')}
            value={labels.split}
            onChange={(e) => save({ ...labels, split: e.target.value as Labels['split'] })}
          >
            <option value="train">{t('label.train')}</option>
            <option value="val">{t('label.val')}</option>
          </select>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <Badge kind="damage" n={damage} />
          {t(kindKey.damage)}
          <Badge kind="reject" n={boxes.length - damage} />
          {t(kindKey.reject)}
          <span role="status" className="ml-auto font-medium text-primary">
            {t(dirty ? 'label.unsaved' : saved ? 'label.doneFrames' : 'label.pendingFrames')}
          </span>
        </div>
        <div className="flex h-20 items-center justify-center overflow-hidden rounded-lg bg-black/90 text-xs text-white">
          {chosen ? <Crop clip={clip} frame={frame} box={chosen.box} /> : t('label.noBoxes')}
        </div>
        <div className="max-h-[min(26vh,18rem)] overflow-y-auto overscroll-contain rounded-lg border border-border">
          {boxes.map(({ kind, score }, i) => (
            <button
              type="button"
              key={i}
              aria-pressed={selected === i}
              className="flex w-full items-center gap-2 border-b border-border px-2.5 py-1.5 text-xs last:border-0 hover:bg-muted aria-pressed:bg-accent aria-pressed:font-bold aria-pressed:shadow-[inset_3px_0_var(--primary)]"
              onClick={() => {
                setSelected(i)
                setTool('select')
              }}
            >
              <Badge kind={kind} n={i + 1} />
              {t(kindKey[kind])}
              <span className="ml-auto tabular-nums text-muted-foreground">
                {score === undefined
                  ? t(
                      saved?.some((b) => b.kind === kind && b.box === boxes[i].box)
                        ? 'label.doneFrames'
                        : 'label.manualBox',
                    )
                  : Math.round(score * 100) + '%'}
              </span>
            </button>
          ))}
        </div>
        {chosen && (
          <div className="flex gap-2">
            {kinds.map((kind) => (
              <Button
                key={kind}
                className="flex-1"
                size="sm"
                variant={kind === chosen.kind ? 'secondary' : 'outline'}
                aria-pressed={chosen.kind === kind}
                onClick={() => {
                  if (kind !== chosen.kind)
                    edit(
                      boxes.map((b, i) => (i === selected ? { box: b.box, kind } : b)),
                      selected,
                    )
                }}
              >
                {chosen.kind === kind && <Check className="size-3.5" />}
                {t(kindKey[kind])}
              </Button>
            ))}
            <Button
              size="icon-sm"
              variant="outline"
              aria-label={t('label.removeBox')}
              title={t('label.removeBox')}
              onClick={() =>
                edit(
                  boxes.filter((_, i) => i !== selected),
                  selected,
                )
              }
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        )}
        <div className="flex flex-wrap justify-between">
          <Button size="xs" variant="ghost" disabled={!dirty} onClick={undo}>
            <Undo2 className="size-3.5" />
            {t('common.undo')}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            disabled={!dirty && !saved}
            onClick={() => (saved ? edit(predictions, 0) : reset())}
          >
            <RotateCcw className="size-3.5" />
            {t('label.modelBoxes')}
          </Button>
        </div>
        {saved && !dirty && saved.length !== predictions.length && (
          <p className="rounded-md bg-muted p-2 text-xs leading-5">{t('label.savedBoxes', { n: saved.length })}</p>
        )}
        {!valid && (
          <p role="alert" className="text-xs text-destructive">
            {t('label.invalid')}
          </p>
        )}
        <Button className="w-full" size="lg" disabled={!ready || !valid} onClick={confirm}>
          <Check className="size-4" />
          {t(busy === 'saving' ? 'label.saving' : boxes.length ? 'label.confirmFrame' : 'label.background')}
        </Button>
        {saved && (
          <Button
            className="w-full"
            variant="outline"
            size="sm"
            onClick={async () => {
              if (window.confirm(t('label.revokeConfirm')) && (await save(reviewFrame(labels, frame)))) reset()
            }}
          >
            {t('label.revoke')}
          </Button>
        )}
        <p className="text-xs leading-5 text-muted-foreground">{t('label.frameHelp')}</p>
      </section>
    </div>
  )
}
