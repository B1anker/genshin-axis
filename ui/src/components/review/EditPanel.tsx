import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { localizeElement, useT } from '@/lib/i18n'
import {
  castEdit,
  castKey,
  hitEdit,
  hitKeys,
  skipEdit,
  type Edit,
  type Hidden,
  type HitValue,
  type Log,
} from '@lib/recording/review.ts'
import { elements, members, reactionName, type Pick } from './rows'

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <Label className="flex min-w-0 flex-col items-stretch gap-1 text-xs text-muted-foreground">
    {label}
    {children}
  </Label>
)
const toTime = (text: string) => {
  const n = text.trim() === '' ? NaN : Number(text.trim())
  return n >= 0 && n < 1000 ? Math.round(n * 100) / 100 : null
}
const toDamage = (text: string) => {
  const n = text.trim() === '' ? NaN : Number(text.replace(/[,，\s]/g, ''))
  return Number.isInteger(n) && n >= 0 && n < 1e9 ? n : null
}

function Choice({ value, options, onChange, label }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(([key, text]) => (
          <SelectItem key={key} value={key}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Start on the main button, so Enter confirms and the arrow keys stay free. */
function useFocus<T extends HTMLElement = HTMLButtonElement>() {
  const ref = useRef<T>(null)
  useEffect(() => ref.current?.focus({ preventScroll: true }), [])
  return ref
}

function HitForm({
  log,
  from,
  others = [],
  read,
  label,
  onSave,
  children,
}: {
  log: Log
  from: { time: number | null; name: string | null; damage: number | null; element: string | null }
  others?: number[]
  read?: { time: number | null; name: string | null; damage: number | null; element: string | null } // what confirming keeps
  label: string
  onSave: (value: HitValue) => void
  children?: ReactNode
}) {
  const t = useT()
  const list = members(log)
  const [time, setTime] = useState(from.time?.toFixed(2) ?? '')
  const [name, setName] = useState(from.name ?? list[0]?.name ?? '')
  const [damage, setDamage] = useState(from.damage === null ? '' : String(from.damage))
  const [element, setElement] = useState(from.element ?? list.find((m) => m.name === name)?.element ?? '')
  // Without a damage there is nothing to confirm yet.
  const main = useFocus()
  const missing = useFocus<HTMLInputElement>()
  const value: HitValue = {
    time: toTime(time),
    name,
    id: list.find((m) => m.name === name)?.id ?? null,
    damage: toDamage(damage),
    element,
  }
  const ready = value.time !== null && value.damage !== null && name && element
  const same =
    read &&
    read.time === value.time &&
    read.name === value.name &&
    read.damage === value.damage &&
    read.element === value.element
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) onSave(value)
      }}
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Field label={t('review.time')}>
          <Input inputMode="decimal" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <Field label={t('review.member')}>
          <Choice
            label={t('review.member')}
            value={name}
            onChange={(next) => {
              setName(next)
              if (!element) setElement(list.find((m) => m.name === next)?.element ?? '')
            }}
            options={list.map((m) => [m.name, m.name === reactionName ? t('review.reaction') : m.name])}
          />
        </Field>
        <Field label={t('review.element')}>
          <Choice
            label={t('review.element')}
            value={element || null}
            onChange={setElement}
            options={elements.map((e) => [e, localizeElement(e)])}
          />
        </Field>
        <Field label={t('review.damage')}>
          <Input
            ref={from.damage === null ? missing : undefined}
            inputMode="numeric"
            value={damage}
            onChange={(e) => setDamage(e.target.value)}
          />
        </Field>
      </div>
      {others.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          {t('review.otherReads')}
          {others.map((n) => (
            <Button key={n} type="button" size="xs" variant="outline" onClick={() => setDamage(String(n))}>
              {n}
            </Button>
          ))}
        </div>
      )}
      {!ready && <p className="text-xs text-muted-foreground">{t('review.needNumbers')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button ref={from.damage === null ? undefined : main} type="submit" disabled={!ready}>
          {same ? t('review.hit.correct') : label}
        </Button>
        {children}
      </div>
    </form>
  )
}

function CastForm({ log, from, fixed, label, onSave, children }) {
  const t = useT()
  const [time, setTime] = useState(from.time.toFixed(2))
  const [slot, setSlot] = useState(String(from.slot))
  const [action, setAction] = useState(from.action)
  const main = useFocus()
  const at = toTime(time)
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (at !== null) onSave({ time: at, slot: Number(slot), action })
      }}
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Field label={t('review.time')}>
          <Input inputMode="decimal" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        {!fixed && (
          <>
            <Field label={t('review.member')}>
              <Choice
                label={t('review.member')}
                value={slot}
                onChange={setSlot}
                options={log.field.party.map((name, i) => [String(i + 1), name ?? String(i + 1)])}
              />
            </Field>
            <Field label={t('review.action')}>
              <Choice
                label={t('review.action')}
                value={action}
                onChange={setAction}
                options={['E', 'Q'].map((a) => [a, a])}
              />
            </Field>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button ref={main} type="submit" disabled={at === null}>
          {label}
        </Button>
        {children}
      </div>
    </form>
  )
}

function HiddenPanel({ log, left, skipped, onAdd, onSkip, undo }) {
  const t = useT()
  const main = useFocus()
  const [adding, setAdding] = useState(false)
  if (adding)
    return (
      <HitForm
        log={log}
        from={{ time: left.to, name: left.name, damage: null, element: null }}
        label={t('review.hidden.add')}
        onSave={onAdd}
      />
    )
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!skipped && (
        <Button ref={main} onClick={onSkip}>
          {t('review.hidden.skip')}
        </Button>
      )}
      <Button variant="outline" onClick={() => setAdding(true)}>
        {t('review.addHit')}
      </Button>
      {undo}
    </div>
  )
}

/** The form for the selected row. Mount it anew for each row. */
export function EditPanel({
  pick,
  log,
  edits,
  left,
  onPut,
  onDrop,
}: {
  pick: Pick
  log: Log
  edits: Edit[]
  left: Hidden[]
  onPut: (edit: Edit, old?: Edit) => void
  onDrop: (edit: Edit) => void
}) {
  const t = useT()
  const note = (text: string) => <p className="text-sm text-muted-foreground">{text}</p>
  const undo = (edit: Edit | undefined, key = 'review.undo') =>
    edit && (
      <Button type="button" variant="ghost" onClick={() => onDrop(edit)}>
        {t(key)}
      </Button>
    )

  if (pick.kind === 'hit') {
    const hit = log.hits[pick.index]
    const key = hitKeys(log.hits)[pick.index]
    const edit = hitEdit(edits, key)
    const fix = log.totals?.fixes.find((f) => f.time === hit.time && f.name === hit.name && f.to === hit.damage)
    const read = [
      hit.time === null ? '?' : t('review.seconds', { n: hit.time.toFixed(2) }),
      hit.name ?? '?',
      hit.damage ?? '?',
    ].join(' ')
    return (
      <div className="space-y-3">
        {note(fix ? t('review.fixedFrom', { from: fix.from, to: fix.to }) : t('review.wasRead', { value: read }))}
        <HitForm
          log={log}
          from={edit?.to ?? hit}
          read={hit}
          others={[...new Set(hit.others ?? [])].filter((n) => n !== hit.damage).slice(0, 5)}
          label={t('review.hit.save')}
          onSave={(to) => onPut({ kind: 'hit', key, to })}
        >
          {(!edit || edit.to) && (
            <Button type="button" variant="outline" onClick={() => onPut({ kind: 'hit', key, to: null })}>
              {t('review.hit.remove')}
            </Button>
          )}
          {undo(edit)}
        </HitForm>
      </div>
    )
  }
  if (pick.kind === 'cast') {
    const cast = log.field.casts[pick.index]
    const key = castKey(cast)
    const edit = castEdit(edits, key)
    return (
      <div className="space-y-3">
        <p className="text-sm font-medium">
          {t('review.cast.question', { name: cast.name ?? cast.slot, action: cast.action })}
        </p>
        {cast.status === 'unsure' && note(t('review.cast.hint'))}
        <CastForm
          log={log}
          fixed
          from={{ ...cast, time: edit?.to?.time ?? cast.pts - log.start }}
          label={t('review.cast.yes')}
          onSave={({ time }) => onPut({ kind: 'cast', key, to: { time } })}
        >
          {(!edit || edit.to) && (
            <Button type="button" variant="outline" onClick={() => onPut({ kind: 'cast', key, to: null })}>
              {t('review.cast.no')}
            </Button>
          )}
          {undo(edit)}
        </CastForm>
      </div>
    )
  }
  if (pick.kind === 'hidden') {
    const hidden = log.totals.hidden[pick.index]
    const now = left.find((h) => h.name === hidden.name && h.from === hidden.from)
    const skipped = skipEdit(edits, hidden)
    if (!now) return note(t('review.totals.ok'))
    return (
      <div className="space-y-3">
        {note(
          t('review.hidden.text', {
            name: hidden.name,
            from: hidden.from.toFixed(2),
            to: hidden.to.toFixed(2),
            damage: now.damage.toLocaleString('en-US'),
          }),
        )}
        <HiddenPanel
          log={log}
          left={now}
          skipped={!!skipped}
          onAdd={(to) => onPut({ kind: 'new-hit', to })}
          onSkip={() => onPut({ kind: 'skip', key: { name: hidden.name, from: hidden.from } })}
          undo={undo(skipped)}
        />
      </div>
    )
  }
  const old = pick.kind === 'added' ? pick.edit : undefined
  const isHit = pick.kind === 'added' ? pick.edit.kind === 'new-hit' : pick.action === 'hit'
  const time = pick.kind === 'added' ? pick.edit.to.time : pick.time
  if (isHit)
    return (
      <HitForm
        log={log}
        from={old?.kind === 'new-hit' ? old.to : { time, name: null, damage: null, element: null }}
        label={t(old ? 'review.hit.save' : 'review.add')}
        onSave={(to) => onPut({ kind: 'new-hit', to }, old)}
      >
        {undo(old, 'review.hit.remove')}
      </HitForm>
    )
  return (
    <CastForm
      log={log}
      fixed={false}
      from={old?.kind === 'new-cast' ? old.to : { time, slot: 1, action: 'E' }}
      label={t(old ? 'review.hit.save' : 'review.add')}
      onSave={(to) => onPut({ kind: 'new-cast', to }, old)}
    >
      {undo(old, 'review.cast.no')}
    </CastForm>
  )
}
