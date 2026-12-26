import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Plus, TriangleAlert } from 'lucide-react'
import { AuditHeader } from '@/components/common/AuditHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useRecordings, useReview, type ReviewLog } from '@/hooks/useReview'
import { useDocumentTitle, useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { agrees, applyReview, recount, type Edit, type Shown } from '@lib/recording/review.ts'
import { EditPanel } from './EditPanel'
import { FrameView } from './FrameView'
import { buildRows, moments, reactionName, type Pick, type Row, type Tab } from './rows'

/** Paste-ready for a shell. */
const quote = (path: string) =>
  /^[\w./\\:-]+$/.test(path) ? path : /[$`"\\!]/.test(path) ? "'" + path.replaceAll("'", "'\\''") + "'" : `"${path}"`

function Command({ text }: { text: string }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 py-1 pr-1 pl-3">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs">{text}</code>
      <Button
        size="xs"
        variant="ghost"
        onClick={() =>
          navigator.clipboard.writeText(text).then(
            () => setCopied(true),
            () => {},
          )
        }
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        {t(copied ? 'review.copied' : 'review.copy')}
      </Button>
    </div>
  )
}

function Totals({ shown }: { shown: Shown[] }) {
  const t = useT()
  if (!shown.length) return <p className="text-xs text-muted-foreground">{t('review.totals.none')}</p>
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm" data-testid="totals">
      <span className="text-xs text-muted-foreground">{t('review.totals')}</span>
      {shown.map((m) => {
        const diff = m.total - m.sum
        const ok = agrees(m)
        return (
          <span key={m.name} className="inline-flex items-center gap-1.5">
            {m.name}
            <span className={cn('tabular-nums', ok ? 'text-[var(--positive)]' : 'font-semibold text-[var(--danger)]')}>
              {ok
                ? t('review.totals.ok')
                : t(diff > 0 ? 'review.totals.short' : 'review.totals.over', {
                    n: Math.abs(diff).toLocaleString('en-US'),
                  })}
            </span>
          </span>
        )
      })}
    </div>
  )
}

function RowButton({ row, active, onClick }: { row: Row; active: boolean; onClick: () => void }) {
  const t = useT()
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (active) ref.current.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <button
      ref={ref}
      type="button"
      aria-current={active || undefined}
      onClick={onClick}
      className={cn(
        'grid w-full cursor-pointer grid-cols-[3.25rem_1fr_auto] items-baseline gap-x-2 rounded-lg px-2.5 py-1.5 text-left text-sm',
        active ? 'bg-accent text-accent-foreground ring-1 ring-primary/40' : 'hover:bg-muted',
      )}
    >
      <span className="text-right text-xs tabular-nums text-muted-foreground">{row.time.toFixed(2)}</span>
      <span className="truncate">{row.name === reactionName ? t('review.reaction') : (row.name ?? '?')}</span>
      <span className={cn('tabular-nums', row.mark === 'removed' && 'line-through opacity-60')}>{row.value}</span>
      {(row.reasons.length > 0 || row.mark) && (
        <span className="col-span-2 col-start-2 flex items-baseline gap-1.5 text-xs text-muted-foreground">
          {row.mark ? (
            <span className="inline-flex items-center gap-1 text-[var(--positive)]">
              <Check className="size-3" />
              {t('review.mark.' + row.mark)}
            </span>
          ) : (
            <TriangleAlert className="size-3 shrink-0 translate-y-0.5 text-[var(--warning)]" />
          )}
          {!row.mark && <span>{row.reasons.map((r) => t('review.reason.' + r)).join(t('review.listSep'))}</span>}
        </span>
      )}
    </button>
  )
}

/** Everything on the page that follows from the edits. */
function derive(log: ReviewLog, edits: Edit[]) {
  const totals = log.totals && recount(log.totals, log.hits, applyReview(log, edits).hits)
  return { totals, rows: buildRows(log, edits, totals?.hidden ?? []) }
}

function Workspace({
  name,
  log,
  path,
  edits,
  onPut,
  onDrop,
}: {
  name: string
  log: ReviewLog
  path: string
  edits: Edit[]
  onPut: (edit: Edit, old?: Edit) => Edit[]
  onDrop: (edit: Edit) => void
}) {
  const t = useT()
  const { totals, rows } = useMemo(() => derive(log, edits), [log, edits])
  const [tab, setTab] = useState<Tab>(rows.doubts.length ? 'doubts' : 'hits')
  const [pick, setPick] = useState<Pick | null>(() => (rows.doubts.find((r) => !r.done) ?? rows[tab][0])?.pick ?? null)
  // A saved form starts over from what was saved.
  const [round, setRound] = useState(0)

  const samePick = (a: Pick, b: Pick) =>
    a.kind === b.kind && (a.kind === 'added' ? a.edit === (b as any).edit : (a as any).index === (b as any).index)
  const list = rows[tab]
  const at = pick ? list.findIndex((r) => samePick(r.pick, pick)) : -1
  const done = rows.doubts.filter((r) => r.done).length
  const current = [...rows.doubts, ...rows.hits, ...rows.casts].find((r) => pick && samePick(r.pick, pick))

  const choose = (next: Pick) => {
    setPick(next)
    setRound((n) => n + 1)
  }
  function put(edit: Edit, old?: Edit) {
    const now = derive(log, onPut(edit, old)).rows.doubts
    // Damage may still be missing after one hit was added. Stay there until it adds up.
    const next = tab === 'doubts' && now[at]?.done && now.slice(at + 1).find((r) => !r.done)
    if (next) choose(next.pick)
    else if (pick.kind === 'draft' || pick.kind === 'added') choose({ kind: 'added', edit: edit as any })
    else choose(pick)
  }
  function drop(edit: Edit) {
    onDrop(edit)
    if (pick.kind === 'added') setPick(null)
    setRound((n) => n + 1)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
      if ((e.target as HTMLElement).closest('video, [role=listbox], [role=combobox], [role=menu]')) return
      e.preventDefault()
      const next = list[Math.min(list.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))]
      if (next) choose(next.pick)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [list, at])

  const isCast =
    pick?.kind === 'cast' ||
    (pick?.kind === 'draft' && pick.action === 'cast') ||
    (pick?.kind === 'added' && pick.edit.kind === 'new-cast')
  const draft = (action: 'hit' | 'cast') => choose({ kind: 'draft', action, time: current?.time ?? 0 })

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 p-4">
          <Totals shown={totals?.shown ?? []} />
          {edits.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">{t('review.apply')}</p>
              <Command text={'bun run read:log ' + quote(path)} />
            </div>
          )}
        </CardContent>
      </Card>
      <div className="grid items-start gap-4 lg:grid-cols-[21rem_minmax(0,1fr)]">
        <Card>
          <CardContent className="space-y-2 p-3">
            <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
              <TabsList className="w-full">
                <TabsTrigger value="doubts">{t('review.tab.doubts', { done, total: rows.doubts.length })}</TabsTrigger>
                <TabsTrigger value="hits">{t('review.tab.hits')}</TabsTrigger>
                {log.field && <TabsTrigger value="casts">{t('review.tab.casts')}</TabsTrigger>}
              </TabsList>
            </Tabs>
            {tab === 'doubts' && done === rows.doubts.length && (
              <p className="px-2 py-1 text-sm text-[var(--positive)]" role="status">
                {t(done ? 'review.allDone' : 'review.noDoubts')}
              </p>
            )}
            {tab !== 'doubts' && (
              <Button
                size="sm"
                variant="outline"
                className="w-full"
                onClick={() => draft(tab === 'hits' ? 'hit' : 'cast')}
              >
                <Plus className="size-3.5" />
                {t(tab === 'hits' ? 'review.addHit' : 'review.addCast')}
              </Button>
            )}
            <div className="max-h-[70vh] space-y-0.5 overflow-y-auto p-0.5" data-testid="rows">
              {list.map((r) => (
                <RowButton key={r.id} row={r} active={r === list[at]} onClick={() => choose(r.pick)} />
              ))}
            </div>
            <p className="hidden px-2 text-xs text-muted-foreground lg:block">{t('review.keys')}</p>
          </CardContent>
        </Card>
        <div className="min-w-0 space-y-4">
          {pick && (
            <Card>
              <CardContent className="space-y-2 p-4">
                {current && current.reasons.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {current.reasons.map((r) => (
                      <Badge key={r} variant="secondary">
                        {t('review.reason.' + r)}
                      </Badge>
                    ))}
                  </div>
                )}
                <EditPanel
                  key={round}
                  pick={pick}
                  log={log}
                  edits={edits}
                  left={totals?.hidden ?? []}
                  onPut={put}
                  onDrop={drop}
                />
              </CardContent>
            </Card>
          )}
          <FrameView
            name={name}
            log={log}
            kind={isCast ? 'hud' : 'log'}
            focus={pick ? JSON.stringify([pick.kind, (pick as any).index, round]) : ''}
            moments={pick ? moments(pick, log) : []}
          />
        </div>
      </div>
    </div>
  )
}

export function ReviewApp() {
  const t = useT()
  useDocumentTitle('page.title.review')
  const { status, list, reload } = useRecordings()
  const [chosen, setChosen] = useState(() => new URLSearchParams(location.search).get('name'))
  const name = list.find((r) => r.name === chosen)?.name ?? list[0]?.name ?? null
  const review = useReview(name)

  const select = (next: string) => {
    setChosen(next)
    history.replaceState(null, '', '?name=' + encodeURIComponent(next))
  }
  return (
    <>
      <AuditHeader>
        <Button asChild variant="ghost" size="sm">
          <a href="/recording.html">{t('nav.recordingAudit')}</a>
        </Button>
      </AuditHeader>
      <main className="mx-auto w-[min(88rem,95%)] space-y-4 py-6">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">{t('review.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('review.intro')}</p>
        </div>
        {status === 'loading' && (
          <p className="py-12 text-center text-sm text-muted-foreground" role="status">
            {t('review.loading')}
          </p>
        )}
        {(status === 'error' || review.failed) && (
          <Alert variant="warning" className="flex items-center gap-3">
            {t('review.err.load')}
            <Button size="xs" variant="outline" onClick={reload}>
              {t('review.retry')}
            </Button>
          </Alert>
        )}
        {status === 'ready' && !list.length && (
          <Card>
            <CardContent className="space-y-3 p-6">
              <p className="text-sm">{t('review.empty')}</p>
              <Command text="bun run read:log 录像.mp4" />
            </CardContent>
          </Card>
        )}
        {name && (
          <div className="flex flex-wrap items-center gap-3">
            <Select value={name} onValueChange={select}>
              <SelectTrigger className="w-[min(32rem,100%)]" aria-label={t('review.recording')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {list.map((r) => (
                  <SelectItem key={r.name} value={r.name}>
                    {t('review.option', { name: r.name, hits: r.hits, doubts: r.doubts })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground" role="status">
              {review.save.state === 'saving' && t('review.saving')}
              {review.save.state === 'saved' && t('review.saved')}
            </span>
            {review.save.state === 'error' && (
              <Alert variant="destructive" className="flex w-auto items-center gap-3 py-1.5">
                {t('review.err.save', { error: review.save.error })}
                <Button size="xs" variant="outline" onClick={review.retry}>
                  {t('review.retry')}
                </Button>
              </Alert>
            )}
          </div>
        )}
        {review.data && (
          <Workspace
            key={review.data.name}
            name={review.data.name}
            log={review.data.log}
            path={review.data.path}
            edits={review.edits}
            onPut={review.put}
            onDrop={review.drop}
          />
        )}
      </main>
    </>
  )
}
