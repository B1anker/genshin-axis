import React, { useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Copy } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/input'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { damageFormula, number } from '@public/hit-formula.ts'
import { getLocale, translate, useT } from '@/lib/i18n'
import '@/lib/locales/analysis'

const shortFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const coeffFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4 })
const amount = (n) => (Number.isFinite(n) ? shortFmt.format(n) : '—')
const display = (n) => (Number.isFinite(n) ? number(n) : '—')
const pct = (n) => number(n * 100) + '%'
const signed = (n, isPercent) => (n > 0 ? '+' : '') + (isPercent ? pct(n) : number(n))
const factorText = ({ op, operand }) => op + (op === '×' ? coeffFmt : shortFmt).format(operand.value)

function sourceMath(f) {
  if (!f) return ''
  const locale = getLocale()
  const count =
    f.stacks == null
      ? ''
      : (f.unit === '精炼'
          ? translate(locale, 'formula.stack.refine', { n: number(f.stacks) })
          : translate(locale, 'formula.stack.fightingSpirit', { n: number(f.stacks) })) + ' × '
  const rate = pct(f.rate)
  if (f.stat) return `${number(f.value)} ${translate(locale, `formula.attr.${f.stat}`)} × ${count}${rate}`
  const sum = count + rate + (f.extra ? ' + ' + pct(f.extra) : '')
  return f.factor === 1 ? sum : `(${sum}) × ${number(f.factor)}`
}

export function FormulaPreviewLine({ hit, names, onDetail }: { hit: any; names: any; onDetail?: () => void }) {
  const t = useT()
  const r: any = useMemo(() => damageFormula(hit, names), [hit, names])
  const compact = r.stages
    .reduce((v, s) => (s.op === '+' ? '(' + v + ' ' + factorText(s) + ')' : v + ' ' + factorText(s)), '')
    .trim()
  const math = r.expression ? compact + ' ≈ ' + amount(r.value) : r.limits.join(' ')
  return (
    <div className="my-1.5 flex items-baseline gap-2.5 text-xs leading-relaxed text-[#21465c]">
      {onDetail ? (
        <button
          type="button"
          onClick={onDetail}
          className="shrink-0 cursor-pointer font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
        >
          {t('formula.previewBtn')}
        </button>
      ) : (
        <b className="shrink-0 font-semibold text-primary">{t('formula.previewHint')}</b>
      )}
      <span className="min-w-0 break-all">{math}</span>
    </div>
  )
}

function InlineExpr({ term, stageIndex, activeRef, onHoverRef, onLeaveRef }) {
  if (term.parts) {
    return (
      <>
        {term.op === '+' && '('}
        {term.parts.map((p, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && ` ${term.op} `}
            <InlineExpr
              term={p}
              stageIndex={stageIndex}
              activeRef={activeRef}
              onHoverRef={onHoverRef}
              onLeaveRef={onLeaveRef}
            />
          </React.Fragment>
        ))}
        {term.op === '+' && ')'}
      </>
    )
  }
  if (term.label === '1') return '1'
  const refKey = `${stageIndex}-${term.label}`
  const linked = activeRef === refKey
  return (
    <span
      title={term.label}
      onMouseEnter={() => onHoverRef(stageIndex, refKey)}
      onMouseLeave={onLeaveRef}
      className={cn(
        'rounded px-0.5 transition-colors',
        linked && 'bg-[#ffedba] text-[#763b00] shadow-[inset_0_-0.125rem_#d48d33]',
      )}
    >
      {term.text}
    </span>
  )
}

function TokenNodes({ term, stageIndex, activeRef, onSelectRef, onHoverRef, onLeaveRef }) {
  if (term.parts) {
    return (
      <>
        {term.op === '+' && <i className="mt-3 mx-0.5 not-italic text-[0.9375rem] font-medium text-[#546d7d]">(</i>}
        {term.parts.map((p, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <i className="mt-3 mx-0.5 not-italic text-[0.9375rem] font-medium text-[#546d7d]">{term.op}</i>}
            <TokenNodes
              term={p}
              stageIndex={stageIndex}
              activeRef={activeRef}
              onSelectRef={onSelectRef}
              onHoverRef={onHoverRef}
              onLeaveRef={onLeaveRef}
            />
          </React.Fragment>
        ))}
        {term.op === '+' && <i className="mt-3 mx-0.5 not-italic text-[0.9375rem] font-medium text-[#546d7d]">)</i>}
      </>
    )
  }
  if (term.label === '1') {
    return <i className="mt-3 mx-0.5 not-italic text-[0.9375rem] font-medium text-[#546d7d]">1</i>
  }
  const value = term.percentage
    ? shortFmt.format(100 * term.value) + '%'
    : (Math.abs(term.value) < 10 ? coeffFmt : shortFmt).format(term.value)
  const refKey = `${stageIndex}-${term.label}`
  const linked = activeRef === refKey
  return (
    <button
      type="button"
      title={`${term.label} ${term.text}`}
      onClick={() => onSelectRef(stageIndex, refKey)}
      onMouseEnter={() => onHoverRef(stageIndex, refKey)}
      onMouseLeave={onLeaveRef}
      onFocus={() => onHoverRef(stageIndex, refKey)}
      onBlur={onLeaveRef}
      className={cn(
        'cursor-pointer rounded-md px-1.5 py-0.5 text-left leading-snug transition-colors',
        'hover:bg-[#ffedba] hover:text-[#763b00] hover:shadow-[inset_0_-0.125rem_#d48d33]',
        'focus-visible:outline-none focus-visible:bg-[#ffedba] focus-visible:text-[#763b00]',
        linked ? 'bg-[#ffedba] text-[#763b00] shadow-[inset_0_-0.125rem_#d48d33]' : 'text-[#1b3e54]',
      )}
    >
      <span className={cn('block text-[0.6875rem] font-medium', linked ? 'text-inherit' : 'text-[#507082]')}>
        {term.label}
      </span>
      <b className="text-[0.8125rem] font-semibold">{term.value < 0 ? `(${value})` : value}</b>
    </button>
  )
}

function StepBlock({ step, stageIndex, activeRef, onHoverRef, onLeaveRef }) {
  const refKey = `${stageIndex}-${step.ref}`
  const linked = activeRef === refKey
  const [open, setOpen] = useState(false)

  const header = (
    <div className="flex flex-wrap items-baseline justify-between gap-2 text-[0.8125rem]">
      <b className="font-semibold text-foreground">{step.label}</b>
      <b className={cn('font-semibold text-primary', linked && 'rounded bg-[#ffedba] px-1 text-[#7e4105]')}>
        {step.result}
      </b>
    </div>
  )

  const body = (
    <>
      {step.items ? (
        <ul className="mt-1 list-none space-y-1 p-0 text-xs">
          {step.items.map((item, idx) => (
            <li
              key={idx}
              className="group flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border-t border-dashed border-[#dce6eb] first:border-t-0 py-1 text-[#385367]"
            >
              <span className="flex-1 min-w-[10rem]">
                {item.who}
                {item.formula && (
                  <small className="mt-0.5 block text-[0.6875rem] text-[#526d7e]">{sourceMath(item.formula)}</small>
                )}
              </span>
              <b className="ml-auto rounded px-1 transition-colors group-hover:bg-[#ffedba] group-hover:text-[#763b00]">
                {signed(item.value, step.percentage)}
              </b>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-1 text-xs leading-relaxed text-[#526d7e]">{step.math}</div>
      )}
      {step.lines.map((line, i) => (
        <div key={i} className="mt-1 text-xs leading-relaxed text-[#526d7e]">
          {line}
        </div>
      ))}
    </>
  )

  if (step.details) {
    return (
      <Collapsible
        open={open}
        onOpenChange={setOpen}
        onMouseEnter={() => onHoverRef(stageIndex, refKey)}
        onMouseLeave={onLeaveRef}
        className={cn(
          'border-t border-[#e3ebee] px-3 py-2 text-xs transition-colors',
          linked && 'bg-[#fffaec] shadow-[inset_0.1875rem_0_#de982d]',
        )}
      >
        <CollapsibleTrigger className="flex w-full cursor-pointer items-center gap-1.5 text-left">
          <ChevronDown
            className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
          />
          <div className="flex-1">{header}</div>
        </CollapsibleTrigger>
        <div className="pl-5">{body}</div>
        <CollapsibleContent className="mt-2 pl-3">
          {step.details.map((d, i) => (
            <StepBlock
              key={i}
              step={{ ...d, ref: step.ref }}
              stageIndex={stageIndex}
              activeRef={activeRef}
              onHoverRef={onHoverRef}
              onLeaveRef={onLeaveRef}
            />
          ))}
        </CollapsibleContent>
      </Collapsible>
    )
  }

  return (
    <div
      tabIndex={0}
      onMouseEnter={() => onHoverRef(stageIndex, refKey)}
      onMouseLeave={onLeaveRef}
      onFocus={() => onHoverRef(stageIndex, refKey)}
      onBlur={onLeaveRef}
      className={cn(
        'border-t border-[#e3ebee] px-3 py-2 text-xs transition-colors focus-visible:outline-none',
        linked && 'bg-[#fffaec] shadow-[inset_0.1875rem_0_#de982d]',
      )}
    >
      {header}
      {body}
    </div>
  )
}

export function FormulaPanel({ hit, names }: { hit: any; names: any }) {
  const t = useT()
  const r: any = useMemo(() => damageFormula(hit, names), [hit, names])
  const defaultStage = useMemo(
    () =>
      Math.max(
        0,
        r.stages.findIndex((s) => s.steps.some((t) => t.items || t.lines.length > 1 || t.details)),
      ),
    [r],
  )
  const [selectedStage, setSelectedStage] = useState(defaultStage)
  const [activeRef, setActiveRef] = useState(null)
  const [copyState, setCopyState] = useState('idle')
  const [rawOpen, setRawOpen] = useState(false)
  const textareaRef = useRef(null)

  const peak = Math.max(...r.stages.map((s) => Math.abs(s.after))) || 1
  const added = r.stages.findIndex((s) => s.op === '+')
  const equal = r.status === 'match' || r.status === 'partial'
  const delta = equal && Math.abs(r.delta) < 1e-7 ? 0 : r.delta
  const issue = r.status === 'partial' || r.status === 'missing' || r.status === 'mismatch'

  const handleSelectRef = (stageIdx, refKey) => {
    setSelectedStage(stageIdx)
    setActiveRef(refKey)
  }
  const handleHoverRef = (stageIdx, refKey) => {
    setSelectedStage(stageIdx)
    setActiveRef(refKey)
  }
  const handleLeaveRef = () => setActiveRef(null)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(r.raw)
      setCopyState('copied')
      setTimeout(() => setCopyState('idle'), 1500)
    } catch {
      setRawOpen(true)
      setCopyState('manual')
      setTimeout(() => {
        textareaRef.current?.focus()
        textareaRef.current?.select()
      }, 60)
    }
  }

  const stage = r.stages[selectedStage] ?? r.stages[0]

  return (
    <section
      className={cn(
        'rounded-xl border border-border/80 bg-white p-4 text-[0.8125rem] leading-relaxed text-[#213a4e]',
        issue && 'border-[#f0cfb5]',
      )}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <b className="text-[0.9375rem] font-semibold">{t('formula.title', { title: r.title })}</b>
        <Badge variant={issue ? 'warning' : 'default'}>{t(`formula.state.${r.status}`)}</Badge>
        {r.raw && (
          <Button variant="outline" size="xs" onClick={handleCopy} className="ml-auto text-primary">
            {copyState === 'copied' ? (
              <>
                <Check className="size-3.5" />
                {t('formula.copied')}
              </>
            ) : (
              <>
                <Copy className="size-3.5" />
                {copyState === 'manual' ? t('formula.copyManual') : t('formula.copy')}
              </>
            )}
          </Button>
        )}
      </div>

      <div className="mt-1 mb-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-[#5a7180]">
        <b
          title={t('formula.recalcTitle', { val: display(r.value) })}
          className={cn('text-2xl font-bold tracking-tight', issue ? 'text-[#a54d16]' : 'text-primary')}
        >
          {amount(r.value)}
        </b>
        <span>{t('formula.recorded', { recorded: display(r.recorded), delta: display(delta) })}</span>
        {r.raw && <span className="sm:ml-auto">{t('formula.interactHint')}</span>}
      </div>

      {r.differences.map((d, i) => (
        <div key={i} className="my-1.5 text-xs text-[#a54d16]">
          {t('formula.diff', { label: d.label, val: display(d.value), logged: display(d.logged) })}
        </div>
      ))}
      {r.limits.map((l, i) => (
        <div key={i} className="my-1.5 text-xs text-[#a54d16]">
          {l}
        </div>
      ))}

      {r.expression && stage && (
        <>
          <div className="flex flex-wrap items-center gap-y-1.5 rounded-xl bg-[#f3f7f8] p-2.5">
            {r.stages.map(({ op, operand }, i) => {
              const current = i === selectedStage
              return (
                <div
                  key={i}
                  onMouseEnter={() => setSelectedStage(i)}
                  className={cn(
                    'flex max-w-full flex-wrap items-center gap-0.5 rounded-lg px-1 py-0.5 transition-colors',
                    current && 'bg-[#dceeea]',
                  )}
                >
                  {i === 0 && added > 0 && (
                    <i className="mt-3 mx-0.5 not-italic text-[0.9375rem] font-medium text-[#546d7d]">(</i>
                  )}
                  {op && <i className="mt-3 mx-0.5 not-italic text-[0.9375rem] font-medium text-[#546d7d]">{op}</i>}
                  <TokenNodes
                    term={operand}
                    stageIndex={i}
                    activeRef={activeRef}
                    onSelectRef={handleSelectRef}
                    onHoverRef={handleHoverRef}
                    onLeaveRef={handleLeaveRef}
                  />
                  {i === added && (
                    <i className="mt-3 mx-0.5 not-italic text-[0.9375rem] font-medium text-[#546d7d]">)</i>
                  )}
                </div>
              )
            })}
          </div>

          <div className="my-3.5 grid grid-cols-1 gap-4 md:grid-cols-[minmax(15.625rem,37%)_minmax(0,1fr)] items-start">
            <div className="space-y-1">
              <div className="flex justify-between px-2.5 pb-1 text-xs text-[#536d7b]">
                <span>{t('formula.col.step')}</span>
                <span>{t('formula.col.after')}</span>
              </div>
              {r.stages.map(({ label, op, operand, after }, i) => {
                const selected = i === selectedStage
                const width = (Math.abs(after) / peak) * 100
                const isLast = i === r.stages.length - 1
                return (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedStage(i)}
                    onMouseEnter={() => setSelectedStage(i)}
                    className={cn(
                      'grid w-full cursor-pointer grid-cols-[1fr_auto_auto] items-baseline gap-x-2 gap-y-1 rounded-lg border px-2.5 py-2 text-left text-xs transition-all',
                      selected
                        ? 'border-[#81bdb4] bg-[#edf9f6] text-[#086e67]'
                        : 'border-transparent bg-transparent text-[#29465a] hover:bg-muted/70',
                    )}
                  >
                    <span className="font-medium">{label}</span>
                    <span className="font-medium text-[#4f697a]">{op ? factorText({ op, operand }) : ''}</span>
                    <b title={number(after)} className="text-[0.8125rem] font-semibold">
                      {amount(after)}
                    </b>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'col-span-full h-1.5 w-full overflow-hidden rounded-full',
                        selected ? 'bg-[#d6ece8]' : 'bg-[#eaf0f2]',
                      )}
                    >
                      <span
                        className={cn(
                          'block h-full rounded-full transition-all',
                          isLast || selected ? 'bg-[#11847c]' : 'bg-[#7c9eb1]',
                        )}
                        style={{ width: `${width}%` }}
                      />
                    </span>
                  </button>
                )
              })}
            </div>

            <div className="overflow-hidden rounded-xl border border-[#dbe6e9]">
              <div className="flex flex-wrap items-baseline justify-between gap-2 bg-[#ecf7f5] px-3 py-2.5 text-[#116e67]">
                <b className="font-semibold">{stage.label}</b>
                <span className="text-xs font-medium text-[#25475b]">
                  {stage.op ? `${number(r.stages[selectedStage - 1].after)} ${stage.op} ` : ''}
                  <InlineExpr
                    term={stage.operand}
                    stageIndex={selectedStage}
                    activeRef={activeRef}
                    onHoverRef={handleHoverRef}
                    onLeaveRef={handleLeaveRef}
                  />
                  {(stage.op || stage.operand.parts) && ` = ${number(stage.after)}`}
                </span>
              </div>
              {stage.steps.length ? (
                stage.steps.map((s, idx) => (
                  <StepBlock
                    key={idx}
                    step={s}
                    stageIndex={selectedStage}
                    activeRef={activeRef}
                    onHoverRef={handleHoverRef}
                    onLeaveRef={handleLeaveRef}
                  />
                ))
              ) : (
                <div className="px-3 py-2.5 text-xs text-[#526d7e]">
                  {stage.operand.label}　{stage.operand.text}
                </div>
              )}
            </div>
          </div>

          <Collapsible open={rawOpen} onOpenChange={setRawOpen} className="mt-2">
            <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-primary hover:underline">
              <ChevronDown className={cn('size-3.5 transition-transform', rawOpen && 'rotate-180')} />
              {t('formula.rawToggle')}
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-2 text-xs text-[#506a7c]">
              <div className="font-medium text-foreground/90">{r.symbolic}</div>
              <div className="leading-relaxed">
                {r.stages.map(({ op, operand }, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && (op === '+' ? ' + ' : ' × ')}
                    {op === '+' && i === 1 && '('}
                    <InlineExpr
                      term={operand}
                      stageIndex={i}
                      activeRef={activeRef}
                      onHoverRef={handleHoverRef}
                      onLeaveRef={handleLeaveRef}
                    />
                  </React.Fragment>
                ))}
                {' = '}
                {display(r.value)}
              </div>
              <Textarea
                ref={textareaRef}
                aria-label={t('formula.rawAria')}
                rows={3}
                readOnly
                spellCheck={false}
                value={r.raw}
                onClick={(e) => e.currentTarget.select()}
              />
              <div>{t('formula.rawNote')}</div>
            </CollapsibleContent>
          </Collapsible>
        </>
      )}
    </section>
  )
}
