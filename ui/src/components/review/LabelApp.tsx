import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ScanText,
  Scan,
  Check,
  CircleCheck,
  Download,
  FileCode,
  RefreshCw,
  Search,
  Undo2,
  X,
} from 'lucide-react'
import { AuditHeader } from '@/components/common/AuditHeader'
import { Button } from '@/components/ui/button'
import { useAnnotations } from '@/hooks/useAnnotations'
import { localizeElement, useDocumentTitle, useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import {
  describeClip,
  editMark,
  elements,
  styles,
  validBox,
  validFrame,
  validText,
  type Candidate,
  type Clip,
  type Labels,
  type Mark,
  type ElementId,
} from '@lib/recording/annotation.ts'
import { FrameWorkspace } from './FrameWorkspace'
import { AnnotationFrame, Crop } from './AnnotationFrame'

const colors: Record<ElementId, string> = {
  pyro: '#ec6c3f',
  hydro: '#409bee',
  anemo: '#20b896',
  cryo: '#74c7d5',
  electro: '#a77ae3',
  geo: '#dda133',
  dendro: '#88ae38',
  physical: '#9aa1ae',
}
const field = 'min-w-0 rounded-lg border border-input bg-card px-2.5 py-2 text-sm text-foreground'
const filters = ['pending', 'conflict', 'weak', 'unmatched', 'done', 'all'] as const
type Filter = (typeof filters)[number]

export function LabelApp() {
  const t = useT()
  useDocumentTitle('label.title')
  const [link] = useState(() => new URLSearchParams(window.location.search))
  const [linkedFrame, setLinkedFrame] = useState(() => (link.has('frame') ? Number(link.get('frame')) : undefined))
  const { list, session, generation, busy, error, result, open, save, pack } = useAnnotations(
    link.get('clip') ?? undefined,
  )
  const total = list.reduce((s, c) => s + c.confirmed, 0)
  const frameCount = list.reduce((s, c) => s + c.frames, 0)
  const [full, setFull] = useState(linkedFrame !== undefined)
  const [dirty, setDirty] = useState(false)
  const canLeave = () => !dirty || window.confirm(t('label.discard'))
  const load = async (id?: string) => {
    if (canLeave() && (await open(id))) {
      setDirty(false)
      if (id !== session?.clip.id) setLinkedFrame(undefined)
    }
  }
  const [show, setShow] = useState(false)
  return (
    <>
      <AuditHeader>
        <span className="mr-2 hidden text-sm text-muted-foreground sm:inline">
          {t('label.total', { n: total, frames: frameCount })}
        </span>
        <Button variant="outline" size="sm" onClick={() => setShow((s) => !s)}>
          <Archive className="size-4" />
          {t('label.export')}
        </Button>
      </AuditHeader>
      <main className="mx-auto w-[min(90rem,96%)] space-y-3 py-3">
        {show && (
          <section className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card p-4 text-sm">
            <div className="min-w-60 flex-1">
              <h2 className="font-semibold">{t('label.exportTitle', { n: total, frames: frameCount })}</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{t('label.exportHelp')}</p>
              {result && <p className="mt-2 font-medium text-primary">{t('label.exported', { ...result })}</p>}
            </div>
            <Button asChild variant="outline">
              <a href="/annotations/colab_train_v4.ipynb" download>
                <FileCode className="size-4" />
                Colab
              </a>
            </Button>
            {result ? (
              <Button asChild>
                <a href="/annotations/dataset_v4.zip" download>
                  <Download className="size-4" />
                  dataset_v4.zip
                </a>
              </Button>
            ) : (
              <Button disabled={!!busy || (!total && !frameCount)} onClick={pack}>
                {t(busy === 'packing' ? 'label.packing' : 'label.pack')}
              </Button>
            )}
          </section>
        )}
        {error && (
          <div
            role="alert"
            className="flex items-center justify-between rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
          >
            {t('label.' + error)}
            <Button variant="outline" onClick={() => load(session?.clip.id)}>
              {t('common.retry')}
            </Button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="mr-auto text-xl font-bold">{t('label.title')}</h1>
          <div className="flex gap-1 rounded-xl border border-border bg-muted p-1">
            {[false, true].map((mode) => {
              const Icon = mode ? Scan : ScanText
              return (
                <Button
                  key={String(mode)}
                  disabled={!!busy}
                  size="sm"
                  variant={mode === full ? 'default' : 'ghost'}
                  aria-pressed={mode === full}
                  onClick={() => {
                    if (mode !== full && canLeave()) {
                      setLinkedFrame(undefined)
                      setFull(mode)
                      setDirty(false)
                    }
                  }}
                >
                  <Icon className="size-4" />
                  {t(mode ? 'label.full' : 'label.quick')}
                </Button>
              )
            })}
          </div>
          {session && (
            <>
              <span className="text-sm text-muted-foreground">{t('label.clips', { n: list.length })}</span>
              <select
                disabled={!!busy}
                className={field + ' max-w-full'}
                aria-label={t('label.clip')}
                value={session.clip.id}
                onChange={(e) => load(e.target.value)}
              >
                {list.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}　{full ? c.frames : c.reviewed}/{full ? c.sampled : c.total} · {t('label.' + c.split)}
                  </option>
                ))}
              </select>
            </>
          )}
          <Button
            variant="outline"
            disabled={!!busy}
            size="icon"
            aria-label={t('label.reload')}
            onClick={() => load(session?.clip.id)}
          >
            <RefreshCw className={cn('size-4', busy === 'loading' && 'animate-spin')} />
          </Button>
        </div>
        {session ? (
          <fieldset disabled={!!busy} className="min-w-0">
            <Workspace
              key={generation}
              {...session}
              save={save}
              busy={busy}
              full={full}
              linkedFrame={session.clip.id === link.get('clip') ? linkedFrame : undefined}
              onDirty={setDirty}
            />
          </fieldset>
        ) : (
          <p className="py-12 text-center text-muted-foreground">{t(busy ? 'label.loading' : 'label.empty')}</p>
        )}
      </main>
    </>
  )
}

function fromTrack(c: Candidate): Mark {
  return {
    id: c.id,
    kind: 'damage',
    text: c.text,
    element: c.element,
    style: c.style,
    frame: c.peak,
    box: c.samples.find((s) => s.frame === c.peak).box,
  }
}
function manual(frame: number): Mark {
  return {
    id: 'm-' + crypto.randomUUID(),
    kind: 'damage',
    frame,
    text: '',
    element: 'pyro',
    style: 'normal',
    box: [0, 0, 0, 0],
  }
}
function rank(t: Candidate) {
  return t.flags.includes('conflict') ? 0 : t.flags.includes('unmatched') ? 1 : t.flags.includes('weak') ? 2 : 3
}
function Dot({ element }: { element: ElementId }) {
  return <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ backgroundColor: colors[element] }} />
}

function Workspace({
  clip,
  labels,
  save,
  busy,
  full,
  linkedFrame,
  onDirty,
}: {
  full: boolean
  linkedFrame?: number
  onDirty: (dirty: boolean) => void
  clip: Clip
  labels: Labels
  save: (labels: Labels) => Promise<boolean>
  busy: string
}) {
  const t = useT()
  const info = describeClip(clip, labels)
  const [filter, setFilter] = useState<Filter>(info.reviewed === info.total ? 'all' : 'pending')
  const [query, setQuery] = useState('')
  const [ready, setReady] = useState(-1)
  const [undo, setUndo] = useState<{ labels: Labels; draft: Mark }>()
  const active = useRef<HTMLButtonElement>(null)
  const tracks = useMemo(() => [...clip.tracks].sort((a, b) => rank(a) - rank(b)), [clip])
  const marked = useMemo(() => new Map(labels.marks.map((m) => [m.id, m])), [labels])
  const rows = useMemo(() => {
    const items = tracks.map((track) => ({ track, mark: marked.get(track.id) ?? fromTrack(track) }))
    return [
      ...items,
      ...labels.marks
        .filter((m) => m.id.startsWith('m-'))
        .map((mark) => ({ track: undefined as Candidate | undefined, mark })),
    ]
  }, [labels, marked, tracks])
  const match = (filter: Filter, query: string) =>
    rows.filter(({ track, mark }) => {
      const done = marked.has(mark.id)
      if (query && !mark.text.includes(query) && !track?.text.includes(query)) return false
      if (filter === 'all') return true
      if (filter === 'done') return done
      return !done && (filter === 'pending' || track?.flags.includes(filter))
    })
  const filtered = match(filter, query)
  const [draft, setDraft] = useState<Mark>(() => filtered[0]?.mark ?? manual(0))
  const track = tracks.find((c) => c.id === draft.id)
  const previous = marked.get(draft.id)
  const frame = draft.frame
  const canUse = ready === frame && validBox(draft.box, clip)
  const current = filtered.findIndex((r) => r.mark.id === draft.id)
  const select = (m: Mark) => {
    if (!m) return
    setDraft(m)
  }
  const changeList = (view: Filter, search: string) => {
    setFilter(view)
    setQuery(search)
    const hits = match(view, search)
    if (!hits.some((r) => r.mark.id === draft.id)) select(hits[0]?.mark)
  }
  const changeFrame = (f: number) => {
    const sample = track?.samples.find((s) => s.frame === f)
    const box = previous?.frame === f ? previous.box : sample?.box
    setDraft({ ...draft, frame: f, box: box ?? [0, 0, 0, 0] })
  }
  const store = async (kind: Mark['kind'] | 'clear') => {
    if (busy || (!canUse && kind !== 'clear') || (kind === 'damage' && !validText(draft.text))) return
    const next = editMark(labels, draft.id, kind === 'clear' ? undefined : { ...draft, kind })
    if (!(await save(next))) return
    setUndo({ labels, draft })
    const other = filtered[current + 1] ?? filtered.find((r) => r.mark.id !== draft.id)
    if (!track && !previous && kind !== 'clear') select(manual(frame))
    else if (other) select(other.mark)
    else if (kind === 'clear') select(track ? fromTrack(track) : manual(frame))
    else {
      setDraft({ ...draft, kind })
    }
  }
  const restore = async () => {
    if (undo && (await save({ ...labels, marks: undo.labels.marks }))) {
      setFilter('all')
      setQuery('')
      select(undo.draft)
      setUndo(undefined)
    }
  }
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [draft.id, full])
  useEffect(() => {
    if (full) return
    const key = (e: KeyboardEvent) => {
      if (busy || e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return
      const tag = (e.target as HTMLElement).tagName
      if (
        tag === 'SELECT' ||
        (tag === 'BUTTON' && e.key === 'Enter') ||
        (e.target as HTMLInputElement).type === 'search'
      )
        return
      if (e.key === 'Enter') {
        e.preventDefault()
        void store('damage')
      } else if (tag !== 'INPUT' && e.key === 'ArrowDown') {
        e.preventDefault()
        select(filtered[current + 1]?.mark)
      } else if (tag !== 'INPUT' && e.key === 'ArrowUp') {
        e.preventDefault()
        select(filtered[current - 1]?.mark)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  if (full) {
    const startFrame = linkedFrame !== undefined && validFrame(linkedFrame, clip) ? linkedFrame : frame
    return (
      <FrameWorkspace clip={clip} labels={labels} save={save} busy={busy} startFrame={startFrame} onDirty={onDirty} />
    )
  }
  return (
    <div className="grid min-w-0 grid-cols-1 items-start gap-3 md:grid-cols-[minmax(0,1fr)_17rem] lg:gap-4 lg:grid-cols-[14rem_minmax(0,1fr)_18rem] xl:grid-cols-[16rem_minmax(0,1fr)_20rem]">
      <aside className="col-span-full min-w-0 overflow-hidden lg:col-span-1 rounded-xl border border-border bg-card">
        <div className="grid grid-cols-2 items-center gap-2 p-2 sm:grid-cols-[auto_1fr_13rem_12rem] lg:block lg:space-y-2.5 lg:p-3">
          <div className="flex justify-between gap-3 text-sm font-semibold">
            <h2>{t('label.queue')}</h2>
            <span className="tabular-nums text-muted-foreground">
              {info.reviewed} / {info.total}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full bg-primary"
              style={{ width: (100 * info.reviewed) / Math.max(1, info.total) + '%' }}
            />
          </div>
          <select
            aria-label={t('label.queue')}
            className={field + ' w-full'}
            value={filter}
            onChange={(e) => changeList(e.target.value as Filter, query)}
          >
            {filters.map((f) => (
              <option key={f} value={f}>
                {t('label.' + f)} ({match(f, '').length})
              </option>
            ))}
          </select>
          <div className="relative">
            <Search className="absolute top-2.5 left-2 size-4 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => changeList(filter, e.target.value.trim())}
              type="search"
              inputMode="numeric"
              className={field + ' w-full pl-8'}
              placeholder={t('label.search')}
            />
          </div>
        </div>
        <div className="flex overflow-auto overscroll-contain border-t border-border lg:block lg:max-h-[calc(100vh-23rem)]">
          {filtered.length === 0 && <p className="p-5 text-sm text-muted-foreground">{t('label.noMatches')}</p>}
          {filtered.map(({ mark, track: c }) => (
            <button
              type="button"
              key={mark.id}
              ref={mark.id === draft.id ? active : undefined}
              aria-pressed={mark.id === draft.id}
              onClick={() => select(mark)}
              className="block w-44 shrink-0 border-r border-border px-3.5 py-2 lg:w-full lg:border-r-0 lg:border-b text-left last:border-0 hover:bg-muted aria-pressed:bg-accent aria-pressed:shadow-[inset_3px_0_var(--primary)]"
            >
              <span className="flex items-center gap-2 tabular-nums">
                <Dot element={mark.element} />
                <b>{mark.kind === 'reject' ? 'X' : mark.text}</b>
                {marked.has(mark.id) && <CircleCheck className="size-3.5 text-primary" />}
                <span className="ml-auto text-xs text-muted-foreground">
                  {clip.times[mark.frame / clip.stride].toFixed(2)}s
                </span>
              </span>
              <span className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                {marked.has(mark.id)
                  ? t('label.' + mark.kind)
                  : c?.flags.length
                    ? c.flags.map((f) => (
                        <span
                          key={f}
                          className={f === 'conflict' ? 'font-medium text-amber-700 dark:text-amber-300' : ''}
                        >
                          {t('label.' + f)}
                        </span>
                      ))
                    : localizeElement(mark.element)}
              </span>
            </button>
          ))}
        </div>
      </aside>
      <AnnotationFrame
        clip={clip}
        draft={draft}
        track={track}
        marks={labels.marks}
        onFrame={changeFrame}
        onBox={(box) => {
          setDraft({ ...draft, box })
        }}
        onNew={() => select(manual(frame))}
        onReady={setReady}
      />
      <section className="space-y-2.5 rounded-xl border border-border bg-card p-3 text-sm 2xl:space-y-4 2xl:p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{track ? t('label.crop') : t('label.add')}</h2>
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
        <div className="flex h-20 items-center justify-center overflow-hidden rounded-lg bg-black/90 text-white">
          {validBox(draft.box, clip) ? (
            <Crop clip={clip} frame={frame} box={draft.box} />
          ) : (
            <span className="px-3 text-xs">{t('label.drawFirst')}</span>
          )}
        </div>
        {track && (
          <div className="space-y-1.5 text-xs text-muted-foreground">
            <p>{t('label.model', { text: track.text, score: Math.round(track.score * 100) })}</p>
            <div className="flex flex-wrap items-center gap-2">
              {t('label.votes')}
              {Object.entries(track.votes).map(([el, n]) => (
                <span key={el} className="inline-flex items-center gap-1">
                  <Dot element={el as ElementId} />
                  {localizeElement(el)} {n}
                </span>
              ))}
            </div>
          </div>
        )}
        <label className="block font-medium">
          {t('label.number')}
          <input
            aria-label={t('label.number')}
            className={field + ' mt-1 w-full py-1.5 text-lg font-bold tabular-nums'}
            inputMode="numeric"
            maxLength={8}
            value={draft.text}
            onChange={(e) => setDraft({ ...draft, text: e.target.value.replace(/\D/g, '') })}
          />
        </label>
        <div>
          <h3 className="mb-1.5 font-medium">{t('label.element')}</h3>
          <div className="grid grid-cols-4 gap-1.5">
            {elements.map((el) => (
              <button
                type="button"
                key={el}
                aria-pressed={draft.element === el}
                onClick={() => setDraft({ ...draft, element: el })}
                className="flex flex-wrap items-center justify-center gap-1 rounded-lg border border-border py-2 text-xs hover:bg-muted aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:font-bold"
              >
                <Dot element={el} />
                {localizeElement(el)}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
          {styles.map((style) => (
            <button
              type="button"
              key={style}
              className="rounded-md py-1.5 text-xs aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:shadow-sm"
              aria-pressed={draft.style === style}
              onClick={() => setDraft({ ...draft, style })}
            >
              {t('label.' + style)}
            </button>
          ))}
        </div>
        <p className="text-xs leading-5 text-muted-foreground">{t('label.quickHelp')}</p>
        <div className="space-y-2">
          <Button
            className="w-full"
            size="lg"
            disabled={!canUse || !validText(draft.text)}
            onClick={() => store('damage')}
          >
            <Check className="size-4" />
            {t('label.confirm')}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" disabled={!canUse} onClick={() => store('reject')}>
              <X className="size-4" />
              {t('label.reject')}
            </Button>
            <Button variant="outline" disabled={!canUse || !track} onClick={() => store('skip')}>
              {t('label.skip')}
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
            <span role="status">
              {busy === 'saving'
                ? t('label.saving')
                : previous
                  ? t('label.' + previous.kind)
                  : undo
                    ? t('label.saved')
                    : t('label.local')}
            </span>
            {previous && (
              <Button variant="ghost" size="xs" onClick={() => store('clear')}>
                {t('label.clear')}
              </Button>
            )}
            {undo && (
              <Button variant="ghost" size="xs" onClick={restore}>
                <Undo2 className="size-3.5" />
                {t('common.undo')}
              </Button>
            )}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">{t('label.tip')}</p>
        </div>
      </section>
    </div>
  )
}
