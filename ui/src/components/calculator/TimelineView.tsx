import React, { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronLeft, ChevronRight, Crosshair, Diamond, Minus, MousePointer, Plus, Sparkle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { compactName } from '@/components/common/GenshinMedia'
import { FormulaPreviewLine } from '@/components/common/FormulaPanel'
import { FrameHitsDialog } from './FrameHitsDialog'
import { ElementIcon, Portrait } from './PartyArt'
import { EnergyPanelView } from './EnergyPanels'
import { AuraLogView } from './AuraLogView'
import { abilityName } from '@public/ability-names.ts'
import { auraText } from '@public/aura-log.ts'
import { bonusHtml, hitKind, hitLabel, reactionRows } from '@public/bonuses.ts'
import { energyTracks } from '@public/energy.ts'
import {
  actionTitle,
  atFrame,
  collapseActions,
  effectRows,
  hitLevels,
  mechanicBreakdown,
  resistanceNotes,
  turnLabel,
  turns,
} from '@public/timeline.ts'
import { dec, elementNames, fmt, reactions } from '@public/ui.ts'

const typesMap = { skill: '技能', set: '圣遗物', weapon: '武器', team: '队伍' }
const elementSlot = {
  pyro: 12,
  hydro: 13,
  cryo: 14,
  electro: 15,
  anemo: 16,
  geo: 17,
  dendro: 18,
  physical: 19,
}
const resistanceKeys = ['def', 'pyro', 'hydro', 'dendro', 'electro', 'cryo', 'anemo', 'geo', 'physical']
const clock = f => (f / 60).toFixed(2) + 's'
const pct = v => (v * 100).toFixed(1) + '%'
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const isVisible = (e, start, end) => e.start < end && e.end > start
const defaultWindow = 20 * 60
const secondsText = frame => Number((frame / 60).toFixed(2))

// Open the first window on a substantial reaction, ignoring low-damage setup hits.
function openingHit(hits) {
  const first = hits.filter(h => h.frame < defaultWindow && h.damage > 0)
  const peak = first.reduce((max, h) => Math.max(max, h.damage), 0)
  return first.find(h => h.reaction && h.damage >= peak / 3) ?? first[0]
}

function TimelineZoom({ start, end, steps, index, onZoom }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    setHost(document.getElementById('timeline-zoom'))
  }, [])
  const controls = (
    <div className="rotation-zoom">
      <button type="button" aria-label="缩小时间轴" disabled={index === steps.length - 1} onClick={() => onZoom(steps[index + 1])}>
        <Minus />
      </button>
      <span>{secondsText(start)} – {secondsText(end)} s</span>
      <button type="button" aria-label="放大时间轴" disabled={index === 0} onClick={() => onZoom(steps[index - 1])}>
        <Plus />
      </button>
    </div>
  )
  return host ? createPortal(controls, host) : controls
}

const qLabels = {
  normal: '普通 Q',
  spirit: '战意 Q',
  subtlety: '伤害 Q',
  flash: '强化 Q',
  symphony: '特殊 Q',
  apex: '特殊 Q',
}
const qIndependent = mode => mode === 'symphony' || mode === 'apex'
const qResource = id => (id === 'mavuika' ? '战意' : id === 'skirk' ? '蛇之狡谋' : '元素能量')
const qShortfall = q => (q.value < q.need ? '缺 ' + Math.ceil((q.need - q.value) * 100) / 100 : '')

function qCurrent(v) {
  const rounded = dec(v.value)
  return v.value < v.need && rounded >= v.need ? '<' + v.need : rounded
}

function auraTracks(sample, chars, total) {
  const tracks = []
  for (const [id, series] of Object.entries<any[]>(sample.trace.auras ?? {})) {
    const open = new Map()
    for (const { frame, data } of series) {
      const active = new Set((data ?? []).map(x => x.split(':')[0]))
      for (const [key, span] of open) {
        if (!active.has(key)) {
          span.end = frame
          open.delete(key)
        }
      }
      for (const key of active) {
        if (!open.has(key)) {
          const name = auraText([key + ': 25']).split(' ')[0]
          const span = {
            kind: 'aura',
            key,
            source: null,
            target: +id,
            label: `目标 ${id} · ${name}底`,
            start: frame,
            end: total,
            detail: '帧末附着',
          }
          open.set(key, span)
          tracks.push(span)
        }
      }
    }
  }
  for (const h of sample.hits) {
    for (const key of h.aura?.triggers ?? []) {
      const mult = h.calc?.react_mult && key === h.reaction ? ' ×' + h.calc.react_mult : ''
      tracks.push({
        kind: 'aura',
        key,
        source: h.index,
        target: h.target,
        label: `${chars[h.index].name} · ${reactions[key] ?? key}`,
        start: h.frame,
        end: h.frame + 1,
        detail: `${auraText(h.aura.before)} → ${auraText(h.aura.after)}${mult}`,
      })
    }
  }
  return tracks.sort((a, b) => a.start - b.start)
}

const decisionsLabel = {
  favonius: '西风可触发，补 A',
  finish: '接近满能，补 A',
  swap: '提前切人接球',
  pickup: '开 Q 前等球',
  cd: '能量已满，等 Q 冷却',
}

export function TimelineView({
  sample,
  chars,
  seconds,
  extended = false,
  embedLedgers = true,
  jumpRequest = null,
  onOpenLedgerTab = null,
  shares = {} as Record<string, number>,
}) {
  const { trace, actions } = sample
  const total = seconds * 60
  const limit = Math.max(0, total - 1)
  const available = !trace.warning && trace.frames === total

  const firstHit = useMemo(() => openingHit(sample.hits), [sample.hits])
  const [f, setF] = useState(firstHit?.frame ?? 0)
  const [span, setSpan] = useState(() => Math.min(defaultWindow, total))
  const [viewStart, setViewStart] = useState(0)
  const [hoverFollow, setHoverFollow] = useState(false)
  const [scrubbing, setScrubbing] = useState(false)
  const [jumpInput, setJumpInput] = useState('')
  const [filter, setFilter] = useState(
    available && chars.some(c => c.id === 'mavuika') ? 'aura' : 'all'
  )
  const [chosenHit, setChosenHit] = useState(firstHit)
  const [focusedRowKey, setFocusedRowKey] = useState(null)
  const [frameDialogOpen, setFrameDialogOpen] = useState(false)
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [moreStatsOpen, setMoreStatsOpen] = useState(false)
  const [moveNotice, setMoveNotice] = useState({})
  const [moveCounters, setMoveCounters] = useState({})

  const lanesRef = useRef(null)
  const effectsRef = useRef(null)
  const damageTrackRef = useRef(null)
  const energySectionRef = useRef(null)
  const auraSectionRef = useRef(null)

  const groups = useMemo(() => turns(actions, total), [actions, total])
  const effects = useMemo(() => [...sample.effects].sort((a, b) => a.start - b.start), [sample.effects])
  const hitFrames = useMemo(() => {
    const arr = []
    for (const hit of sample.hits) {
      if (!(hit.damage > 0)) continue
      if (arr.at(-1)?.frame !== hit.frame) arr.push({ frame: hit.frame, data: [] })
      arr.at(-1).data.push(hit)
    }
    return arr
  }, [sample.hits])
  const peakHit = useMemo(
    () =>
      sample.hits.reduce(
        (best, h) => (h.damage > (best?.damage ?? 0) ? h : best),
        null
      ),
    [sample.hits]
  )
  const firstSkippedQ = useMemo(() => {
    const skips = (sample.energy?.players ?? []).flatMap(p => p.skips ?? [])
    skips.sort((a, b) => a.frame - b.frame)
    return skips[0] ?? null
  }, [sample.energy])
  const names = useMemo(() => chars.map(c => c.name), [chars])
  const summary = useMemo(
    () => (available ? mechanicBreakdown(sample, chars, seconds) : []),
    [available, sample, chars, seconds]
  )
  const ledgers = useMemo(
    () => ({
      energy: available ? energyTracks(sample.energy, chars) : [],
      aura: available ? auraTracks(sample, chars, total) : [],
    }),
    [available, sample, chars, total]
  )
  const recoveryRows = useMemo(
    () =>
      (sample.recovery ?? [])
        .filter(e => Number.isInteger(e.frame) && e.frame >= 0 && e.frame < total && chars[e.index] && Object.hasOwn(decisionsLabel, e.kind))
        .sort((a, b) => a.frame - b.frame),
    [sample.recovery, total, chars]
  )

  useEffect(() => {
    setF(firstHit?.frame ?? 0)
    setViewStart(0)
    setSpan(Math.min(defaultWindow, total))
    setChosenHit(firstHit)
    setFilter(available && chars.some(c => c.id === 'mavuika') ? 'aura' : 'all')
  }, [sample])

  const effectiveSpan = Math.min(span, total)
  const maxStart = Math.max(0, total - effectiveSpan)
  const start = clamp(viewStart, 0, maxStart)
  const end = Math.min(start + effectiveSpan, total)
  const pageLength = Math.max(1, end - start)
  const leftPct = n => clamp(((n - start) * 100) / pageLength, 0, 100)
  const needlePct = (100 * clamp(f - start, 0, pageLength)) / pageLength + '%'
  const zoomSteps = [300, 600, defaultWindow].filter(step => step < total).concat(total)
  const zoomIndex = zoomSteps.indexOf(effectiveSpan)
  function zoomTo(nextSpan: number) {
    setSpan(nextSpan)
    setViewStart(clamp(Math.round(f - nextSpan / 2), 0, Math.max(0, total - nextSpan)))
  }

  function pan(direction: number) {
    const offset = direction * Math.round(effectiveSpan / 2)
    const nextStart = clamp(start + offset, 0, maxStart)
    setViewStart(nextStart)
    setF(clamp(f, nextStart, nextStart + effectiveSpan - 1))
  }

  // Respond to external cross-tab jump requests (from Energy, Aura, Hits, or DPS chart)
  useEffect(() => {
    if (!jumpRequest) return
    const target = clamp(Math.round(jumpRequest.frame), 0, limit)
    if (jumpRequest.filter && (jumpRequest.filter === 'all' || available)) {
      setFilter(jumpRequest.filter)
    }
    setF(target)
    setHoverFollow(false)
    setViewStart(clamp(Math.round(target - effectiveSpan / 2), 0, maxStart))
    lanesRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [jumpRequest?.nonce])

  const pageGroups = useMemo(
    () => groups.filter(g => isVisible(g, start, end)),
    [groups, start, end]
  )
  const liveRows = useMemo(() => effectRows(effects, start, end), [effects, start, end])
  const activeTracks = useMemo(() => ledgers[filter] ?? effects, [ledgers, filter, effects])
  const rows = useMemo(
    () =>
      ledgers[filter]
        ? effectRows(activeTracks, start, end)
        : liveRows.filter(r => filter === 'all' || r.kind === filter),
    [ledgers, filter, activeTracks, start, end, liveRows]
  )
  const choices = useMemo(() => {
    const list = Object.entries({ all: '全部', ...typesMap }).filter(
      ([k]) => k === 'all' || k === filter || liveRows.some(r => r.kind === k)
    )
    if (available) list.push(['energy', '能量'], ['aura', '元素底'])
    return list
  }, [filter, liveRows, available])

  const pageHits = useMemo(
    () => hitFrames.filter(h => h.frame >= start && h.frame < end),
    [hitFrames, start, end]
  )
  const latestHits = useMemo(() => atFrame(hitFrames, f), [hitFrames, f])

  const selectedHit = Math.max(0, latestHits?.indexOf(chosenHit) ?? 0)

  // Smart label positioning and hit track vertical stacking
  const [hitStackLayout, setHitStackLayout] = useState({ height: 27, tops: [], heights: [] })

  const relayout = () => {
    const track = damageTrackRef.current
    if (track && track.clientWidth) {
      const xs = pageHits.map(h => (leftPct(h.frame) * track.clientWidth) / 100)
      const firstMark = track.querySelector('.hit-mark')
      const { depth, levels } = hitLevels(xs, (firstMark?.offsetWidth ?? 5) + 1)
      const h = clamp(depth * 15, 27, 120)
      setHitStackLayout({
        height: h,
        tops: levels.map(lv => (100 * lv) / depth + '%'),
        heights: levels.map(() => 100 / depth + '%'),
      })
    }

    const container = lanesRef.current
    if (!container) return
    for (const row of container.querySelectorAll('.tl-track')) {
      const labels = row.querySelectorAll('.tl-action .turn-caption')
      if (!labels.length) continue
      const width = row.clientWidth
      let right = 0
      for (const [i, label] of labels.entries()) {
        const bar = label.parentElement
        const x = bar.offsetLeft
        const space = bar.offsetWidth
        const next = labels[i + 1]?.parentElement.offsetLeft ?? width
        const startTime = label.querySelector('time')
        const endTime = bar.querySelector('.turn-end')
        if (startTime) {
          startTime.hidden = false
          startTime.hidden = label.scrollWidth > space
        }
        // Keep the shield and the subsequent manual E readable together,
        // including very short turns at the right edge of the window.
        const guard = label.hasAttribute('data-guard')
        const maxWidth = guard
          ? Math.max(0, next - right)
          : Math.min(next - x, Math.max(space, Math.min(85, width - right)))
        label.style.maxWidth = maxWidth + 'px'
        const w = label.offsetWidth
        const lastLeft = (guard ? next : width) - w
        const pos = clamp(x + (space - w) / 2, Math.min(right, lastLeft), lastLeft)
        label.style.left = pos - x + 'px'
        label.classList.toggle('outside', w > space)
        right = pos + w + 3
        if (endTime) {
          endTime.hidden = false
          endTime.hidden = w > space || x + space + endTime.offsetWidth + 8 > next
          if (!endTime.hidden) right = x + space + endTime.offsetWidth + 8
        }
      }
    }
  }

  useLayoutEffect(() => {
    relayout()
    const ro = new ResizeObserver(relayout)
    // The ruler changes width with the tracks but is unaffected by hit stacking.
    ro.observe(lanesRef.current.querySelector('.tl-scale'))
    return () => ro.disconnect()
  }, [start, end, pageHits, pageGroups])

  const wheelZoom = useEffectEvent((e: WheelEvent) => {
    if (!e.shiftKey) return
    e.preventDefault()
    zoomTo(zoomSteps[clamp(zoomIndex + (e.deltaY > 0 ? 1 : -1), 0, zoomSteps.length - 1)])
  })

  useEffect(() => {
    const tracks = [lanesRef.current, effectsRef.current]
    for (const el of tracks) el.addEventListener('wheel', wheelZoom, { passive: false })
    return () => {
      for (const el of tracks) el.removeEventListener('wheel', wheelZoom)
    }
  }, [])

  function inspectFrame(next, focusKey = null, centerView = false) {
    const clamped = clamp(Math.round(next), 0, limit)
    setF(clamped)
    setFocusedRowKey(focusKey)
    if (centerView || clamped < start || clamped >= end) {
      setViewStart(clamp(Math.round(clamped - effectiveSpan / 2), 0, maxStart))
    }
  }

  function jumpWithFilter(which, frame) {
    setFilter(which)
    setHoverFollow(false)
    inspectFrame(frame, null, true)
    lanesRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  function openFrameModal() {
    if (!latestHits) return
    setHoverFollow(false)
    inspectFrame(latestHits[0].frame)
    setFrameDialogOpen(true)
  }

  function handleJumpSubmit(e) {
    e.preventDefault()
    const raw = jumpInput.trim().toLowerCase()
    if (!raw) return
    let target = null
    if (raw.startsWith('f')) {
      const n = Number(raw.slice(1))
      if (Number.isFinite(n)) target = n
    } else {
      const n = Number(raw.replace(/s$/, ''))
      if (Number.isFinite(n)) target = Math.round(n * 60)
    }
    if (target != null) {
      setHoverFollow(false)
      inspectFrame(target, null, true)
      setJumpInput('')
    }
  }

  function positionFromPointer(e) {
    const mark = e.target.closest('.hit-mark')
    if (mark) return Number(mark.dataset.jump)
    const bounds = e.target.closest('.tl-track, .tl-scale')?.getBoundingClientRect()
    if (!bounds) return null
    const x = e.clientX - bounds.left
    if (x < 0 || x > bounds.width) return null
    const instant = e.target.closest('.instant')
    if (instant) return Number(instant.dataset.jump)
    const frame = start + pageLength * (x / bounds.width)
    if (pageHits.length && e.target.closest('.tl-damage')) {
      return pageHits.reduce((a, b) =>
        Math.abs(b.frame - frame) < Math.abs(a.frame - frame) ? b : a
      ).frame
    }
    return Math.min(end - 1, Math.floor(frame))
  }

  const currentAction = useMemo(() => actions.findLast(a => a.frame <= f), [actions, f])
  const activeIndex = available ? atFrame(trace.active, f) : currentAction?.index
  const activeEffects = useMemo(
    () => activeTracks.filter(e => e.start <= f && f < e.end),
    [activeTracks, f]
  )

  const groupedActiveEffects = useMemo(() => {
    const grouped = new Map()
    const priority = e => (focusedRowKey && [e.kind, e.source, e.label].join('/') === focusedRowKey ? 1 : 0)
    const sorted = [...activeEffects].sort((a, b) => priority(b) - priority(a) || b.start - a.start)
    for (const e of sorted) {
      const k = [e.key, e.label, e.detail, e.source, e.start, e.end].join('/')
      if (!grouped.has(k)) grouped.set(k, [])
      grouped.get(k).push(e)
    }
    return [...grouped.values()]
  }, [activeEffects, focusedRowKey])

  // Live stats table data
  const reactionBonusRows = useMemo(() => (available ? reactionRows(sample) : []), [available, sample])
  const liveStatMeta = useMemo(() => {
    if (!available) return { main: [], more: [] }
    const fields = reactionBonusRows.some(([, k]) => k === 'stellar-conduct')
      ? [['极星辉域', 'stellar-conduct-coefficient', false, 'stellar']]
      : []
    const main = [
      ['攻击力', 5],
      ['元素精通', 8],
      ['暴击率', 9, true],
      ['暴击伤害', 10, true],
      ['普通元素增伤', 'own', true],
      ['通用增伤', 21, true],
      ...fields,
      ...reactionBonusRows,
      ['充能效率', 7, true],
      ['当前生命', 'hp'],
    ]
    const more = [
      ['生命上限', 3],
      ['防御力', 2],
      ['治疗加成', 11, true],
      ['攻速加成', 20, true],
      ...Object.entries(elementSlot).map(([e, i]) => [elementNames[e] + '伤加成', i, true]),
    ]
    return { main, more }
  }, [available, reactionBonusRows])

  const initialPlayers = useMemo(
    () => (available ? trace.players.map(s => s[0].data) : []),
    [available, trace]
  )
  const currentPlayers = useMemo(
    () => (available ? trace.players.map(s => atFrame(s, f)) : []),
    [available, trace, f]
  )

  const selectedHitObj = latestHits?.[selectedHit]
  const selectedHitMarkup = useMemo(
    () => (selectedHitObj ? bonusHtml(selectedHitObj, names) : ''),
    [selectedHitObj, names]
  )

  const prevHitFrame = useMemo(() => hitFrames.findLast(h => h.frame < f), [hitFrames, f])
  const nextHitFrame = useMemo(() => hitFrames.find(h => h.frame > f), [hitFrames, f])

  const seals = useMemo(
    () => (sample.effects ?? []).filter(e => e.key === 'anastasya-sealed'),
    [sample.effects]
  )

  function scrub(e: React.PointerEvent) {
    const target = e.target as HTMLElement
    if (target.closest('.fx-tabs, #hitFocus')) return
    const pos = positionFromPointer(e)
    if (pos == null) return
    const row = target.closest<HTMLElement>('.fx-row')
    inspectFrame(pos, row?.dataset.rowkey ?? null)
    const segment = target.closest<HTMLElement>('[data-segment]')
    if (segment) setChosenHit(atFrame(hitFrames, pos)?.[Number(segment.dataset.segment)])
    return true
  }

  const trackInteraction: React.HTMLAttributes<HTMLDivElement> = {
    tabIndex: 0,
    style: { '--needle': needlePct } as React.CSSProperties,
    onPointerDown(e) {
      if (e.button === 0 && scrub(e)) setScrubbing(true)
    },
    onPointerUp: () => setScrubbing(false),
    onPointerCancel: () => setScrubbing(false),
    onPointerLeave: () => setScrubbing(false),
    onPointerMove(e) {
      if (scrubbing || (hoverFollow && e.pointerType !== 'touch')) scrub(e)
    },
    onKeyDown(e) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const step = e.shiftKey ? 15 : 1
        inspectFrame(f + (e.key === 'ArrowLeft' ? -step : step))
      } else if (e.key === '[' && prevHitFrame) {
        e.preventDefault()
        inspectFrame(prevHitFrame.frame)
      } else if (e.key === ']' && nextHitFrame) {
        e.preventDefault()
        inspectFrame(nextHitFrame.frame)
      } else if (e.key === ' ' && e.target === e.currentTarget) {
        e.preventDefault()
        setHoverFollow(v => !v)
      }
    },
    onClick(e) {
      const target = e.target as HTMLElement
      const jump = target.closest<HTMLElement>('[data-jump]')
      if (!jump || (e.detail && !jump.matches('.fx-name, .instant, [data-segment]'))) return
      const frame = Number(jump.dataset.jump)
      inspectFrame(frame, target.closest<HTMLElement>('.fx-row')?.dataset.rowkey ?? null)
      if (jump.dataset.segment != null) setChosenHit(atFrame(hitFrames, frame)?.[Number(jump.dataset.segment)])
    },
  }

  const hitElement = selectedHitObj?.element
  const stellar = selectedHitObj && hitKind(selectedHitObj) === 'stellar'
  return (
    <div className="rotation-view">
      <TimelineZoom start={start} end={end} steps={zoomSteps} index={zoomIndex} onZoom={zoomTo} />
      <div
        ref={lanesRef}
        {...trackInteraction}
        aria-label="角色动作与增益时间轴"
        className="tl-lanes rotation-tracks focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="tl-row">
          <b className="sr-only">角色动作</b>
          <div className="tl-scale">
            {Array.from({ length: 41 }, (_, i) => (
              <span
                key={i}
                className={cn('scale-tick', i % 4 === 0 && 'major', i % 8 === 0 && 'primary', i === 40 && 'last-tick')}
                style={{ left: i * 2.5 + '%' }}
              >
                {i % 4 === 0 && <time>{secondsText(start + pageLength * i / 40)}s</time>}
              </span>
            ))}
            <span className="rotation-position">
              <time>{(f / 60).toFixed(2)} s</time>
            </span>
            <Diamond className="rotation-point" fill="currentColor" />
            <span className="tl-line" />
          </div>
        </div>

        {chars.map((c, i) => (
          <div key={c.id} className={cn('tl-row rotation-member', c.element)}>
            <div className="rotation-member-label" title={c.name}>
              <Portrait char={c} className="rotation-face" />
              <div className="min-w-0">
                <strong className="block truncate">{compactName(c.name)}</strong>
                <span className="rotation-share">
                  <ElementIcon element={c.element} className="rotation-element" />
                  {shares[c.id] != null && `${shares[c.id].toFixed(1)}%`}
                </span>
              </div>
            </div>
            <div className="tl-track">
              {pageGroups.filter(g => g.index === i).map(g => {
                const label = turnLabel(g, start, end)
                const title = `${clock(g.start)} – ${clock(g.end)} · ${c.name} ${label}`
                const actStart = Math.max(start, g.start)
                const actSpan = Math.max(1, Math.min(end, g.end) - actStart)
                return (
                  <button
                    key={g.start}
                    type="button"
                    title={title}
                    aria-label={title}
                    data-jump={Math.min(end - 1, Math.max(g.actions[0]?.frame ?? g.start, start))}
                    style={{
                      left: leftPct(g.start) + '%',
                      width: leftPct(g.end) - leftPct(g.start) + '%',
                    }}
                    className={cn('tl-action', g.start <= f && f < g.end && 'lit')}
                  >
                    {g.actions.filter(a => a.frame >= start && a.frame < end).map((a, ai) => (
                      <i key={ai} style={{ left: (100 * (a.frame - actStart)) / actSpan + '%' }} />
                    ))}
                    <span
                      className="turn-caption"
                      data-guard={g.actions.some(a => a.variant === 'danica_entry' || a.variant === 'danica_guard') || undefined}
                    >
                      {g.start >= start && <time>{clock(g.start)}</time>}
                      <em>{label}</em>
                    </span>
                    {g.end <= end && <time className="turn-end">{clock(g.end)}</time>}
                  </button>
                )
              })}
              <span className="tl-line" />
            </div>
          </div>
        ))}

        {hitFrames.length > 0 && (
          <div className="tl-row tl-damage">
            <b className="sr-only">逐击增益</b>
            <div ref={damageTrackRef} className="tl-track" style={{ height: hitStackLayout.height + 'px' }}>
              {pageHits.map(({ frame, data }, idx) => {
                const isCurrent = latestHits?.[0]?.frame === frame
                return (
                  <div
                    key={frame}
                    data-jump={frame}
                    className={cn('hit-mark', isCurrent && 'current')}
                    style={{
                      left: leftPct(frame) + '%',
                      top: hitStackLayout.tops[idx] ?? '0%',
                      height: hitStackLayout.heights[idx] ?? '100%',
                    }}
                  >
                    {data.map((h, hi) => (
                      <button
                        key={hi}
                        type="button"
                        className={cn(hitKind(h), chars[h.index]?.element)}
                        data-segment={hi}
                        data-jump={frame}
                        aria-pressed={isCurrent && selectedHit === hi ? 'true' : undefined}
                        aria-label={`${clock(frame)} ${names[h.index]} ${hitLabel(h)} ${fmt(h.damage)}`}
                        onFocus={e => {
                          if (e.target.matches(':focus-visible')) {
                            inspectFrame(frame)
                            setChosenHit(h)
                          }
                        }}
                      />
                    ))}
                  </div>
                )
              })}
              <span className="tl-line" />
            </div>
          </div>
        )}
      </div>

      {hitFrames.length > 0 && (
        <div className="rotation-readout">
          <img src="/lab-star.webp" alt="" />
          <button
            type="button"
            aria-label="上一命中帧"
            disabled={!prevHitFrame}
            className="rotation-step"
            onClick={() => inspectFrame(prevHitFrame.frame)}
          >
            <ChevronLeft />
          </button>
          {selectedHitObj ? (
            <button
              type="button"
              title="查看本击完整计算"
              onClick={openFrameModal}
              className={cn('rotation-selected', hitElement, stellar && 'stellar')}
            >
              <time>{(selectedHitObj.frame / 60).toFixed(2)} s</time>
              <span>{selectedHitObj.shared ? '多人共算' : names[selectedHitObj.index]}</span>
              <span className="rotation-reaction">
                {stellar
                  ? <Sparkle aria-hidden="true" className="rotation-element" fill="currentColor" />
                  : <ElementIcon element={hitElement} className="rotation-element" />}
                {hitLabel(selectedHitObj)}
              </span>
              <b>{fmt(selectedHitObj.damage)}</b>
            </button>
          ) : (
            <button type="button" onClick={() => inspectFrame(hitFrames[0].frame)}>
              首击 {clock(hitFrames[0].frame)}
            </button>
          )}
          <button
            type="button"
            aria-label="下一命中帧"
            disabled={!nextHitFrame}
            className="rotation-step"
            onClick={() => inspectFrame(nextHitFrame.frame)}
          >
            <ChevronRight />
          </button>
          <img src="/lab-star.webp" alt="" />
        </div>
      )}

      <div className="rotation-details space-y-4">
        {recoveryRows.length > 0 && (
          <Collapsible open={recoveryOpen} onOpenChange={setRecoveryOpen} className="pb-1">
            <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-primary hover:underline">
              <ChevronDown
                className={cn('size-4 transition-transform duration-150', recoveryOpen && 'rotate-180')}
              />
              本场动态调整 · {recoveryRows.length} 次
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-2">
              <div className="text-xs text-muted-foreground">
                点击记录锁定决策帧。能量为该角色出招前的数值，在途按前台接球预估，尚未到账。
                {recoveryRows.some(r => r.kind === 'favonius') && '队友缺能也可能触发西风补 A。'}
              </div>
              <div className="max-h-60 space-y-1 overflow-y-auto rounded-xl border border-border p-1.5 thin-scrollbar">
                {recoveryRows.map(({ frame, kind, index, energy, max, incoming }, idx) => {
                  const now = energy < max && Number(energy.toFixed(2)) >= max ? '<' + max : Number(energy.toFixed(2))
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => jumpWithFilter(available ? 'energy' : 'all', frame)}
                      className="grid w-full cursor-pointer grid-cols-[90px_1fr] sm:grid-cols-[123px_1.3fr_1fr] items-center gap-x-3 gap-y-0.5 rounded-lg px-2.5 py-1.5 text-left text-xs odd:bg-muted/70 hover:bg-[#e4f5f2] transition-colors"
                    >
                      <span className="font-medium text-primary">
                        {clock(frame)} <small className="font-normal text-muted-foreground">{frame} 帧</small>
                      </span>
                      <span className="flex flex-wrap gap-x-2">
                        <b className={cn(chars[index].element, 'text-[var(--tone)] min-w-[78px]')}>
                          {compactName(chars[index].name)}
                        </b>
                        <span>{decisionsLabel[kind]}</span>
                      </span>
                      <span className="col-span-2 sm:col-span-1 flex gap-3 text-muted-foreground">
                        {max > 0 ? (
                          <>
                            <span>能量 {now} / {max}</span>
                            <span>在途 {Number(incoming.toFixed(2))}</span>
                          </>
                        ) : (
                          '不使用元素能量'
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
            </CollapsibleContent>
          </Collapsible>
        )}

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.32fr)_minmax(370px,1fr)]">
          {/* Left Main Timeline */}
          <div className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-24">
                <Select
                  value={String(effectiveSpan)}
                  onValueChange={v => zoomTo(Number(v))}
                >
                  <SelectTrigger size="sm" aria-label="时间轴缩放" className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {zoomSteps.map(step => (
                      <SelectItem key={step} value={String(step)}>
                        {step === total ? `全场 (${seconds}s)` : `${step / 60} 秒`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                variant={hoverFollow ? 'secondary' : 'outline'}
                size="xs"
                aria-pressed={hoverFollow}
                title="开启后鼠标移动自动跟随帧；关闭时需点击或拖动时间轴，避免移向右侧面板时跳帧"
                onClick={() => setHoverFollow(v => !v)}
                className="h-8 text-xs"
              >
                <MousePointer className="size-3.5" />
                {hoverFollow ? '悬停跟随：开' : '点击/拖动定位'}
              </Button>
              {peakHit && (
                <Button
                  variant="ghost"
                  size="xs"
                  title={`跳至本场最高单次伤害 (${fmt(peakHit.damage)})`}
                  onClick={() => jumpWithFilter('all', peakHit.frame)}
                  className="h-8 text-xs text-primary"
                >
                  <Crosshair className="size-3.5" />
                  最高伤 {clock(peakHit.frame)}
                </Button>
              )}
              {firstSkippedQ && (
                <Button
                  variant="ghost"
                  size="xs"
                  title={`跳至首次 Q 未就绪 (${chars[firstSkippedQ.index]?.name})`}
                  onClick={() => jumpWithFilter(available ? 'energy' : 'all', firstSkippedQ.frame)}
                  className="h-8 text-xs text-[#a65618]"
                >
                  首次漏Q {clock(firstSkippedQ.frame)}
                </Button>
              )}
              <div className="ml-auto flex items-center gap-1 whitespace-nowrap text-[13px]">
                <Button
                  variant="outline"
                  size="icon-xs"
                  aria-label="向左平移视口"
                  title="向左平移半屏"
                  disabled={start === 0}
                  onClick={() => pan(-1)}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <b className="min-w-20 text-center text-xs font-semibold">
                  {Number((start / 60).toFixed(1))} – {Number((end / 60).toFixed(1))} s
                </b>
                <Button
                  variant="outline"
                  size="icon-xs"
                  aria-label="向右平移视口"
                  title="向右平移半屏"
                  disabled={end >= total}
                  onClick={() => pan(1)}
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>

            {summary.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span>本轮样本 · 点击定位首次触发</span>
                {summary.map((r, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => jumpWithFilter('all', r.frame)}
                    className="cursor-pointer rounded-md bg-[#eef7f5] px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-[#d9efeb] hover:underline"
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            )}

            <div
              ref={effectsRef}
              {...trackInteraction}
              aria-label="增益效果时间轴"
              className="tl-lanes rounded-2xl bg-[#f5f8f9] p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {hitFrames.length > 0 && (
                <div
                  id="hitFocus"
                  className="rounded-xl border border-border bg-white px-3 py-2 text-xs"
                >
                  {!latestHits ? (
                    <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                      <span>悬停命中刻线查看各段增益，点击锁定。</span>
                      <button
                        type="button"
                        onClick={() => inspectFrame(hitFrames[0].frame)}
                        className="cursor-pointer font-semibold text-primary hover:underline"
                      >
                        首击 {clock(hitFrames[0].frame)} ›
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          title="查看代入公式与复算差值"
                          onClick={openFrameModal}
                          className="shrink-0 cursor-pointer font-semibold text-primary hover:underline"
                        >
                          {clock(latestHits[0].frame)} · {latestHits[0].frame} 帧 ›
                        </button>
                        <div className="flex flex-1 gap-1.5 overflow-x-auto pb-0.5 thin-scrollbar">
                          {latestHits.map((h, hi) => {
                            const active = hi === selectedHit
                            return (
                              <button
                                key={hi}
                                type="button"
                                aria-pressed={active}
                                aria-label={`${names[h.index]} · ${hitLabel(h)} · 目标 ${h.target} · ${fmt(h.damage)}`}
                                onClick={() => {
                                  setChosenHit(h)
                                  inspectFrame(latestHits[0].frame)
                                }}
                                className={cn(
                                  'cursor-pointer whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium transition-colors',
                                  active
                                    ? 'bg-primary text-white'
                                    : 'bg-[#e8f5f3] text-[#087b73] hover:bg-[#d7ede9]'
                                )}
                              >
                                {latestHits.length > 1 ? `${hi + 1} · ` : ''}
                                {hitLabel(h)} {fmt(h.damage)}
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      {selectedHitObj && (
                        <div className="mt-1.5 max-h-[260px] overflow-y-auto pr-1 thin-scrollbar">
                          <div className="font-semibold text-foreground">
                            {[
                              selectedHitObj.shared ? '多人共算' : names[selectedHitObj.index],
                              reactions[selectedHitObj.ability] ||
                                abilityName(
                                  chars[selectedHitObj.index].id,
                                  selectedHitObj.ability,
                                  selectedHitObj.tag,
                                  extended
                                ),
                              '目标 ' + selectedHitObj.target,
                              selectedHitObj.crit ? '暴击' : '',
                              fmt(selectedHitObj.damage) + ' 伤害',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                          <FormulaPreviewLine
                            hit={selectedHitObj}
                            names={names}
                            onDetail={openFrameModal}
                          />
                          <div dangerouslySetInnerHTML={{ __html: selectedHitMarkup }} />
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
              {/* Effect Filter Tabs */}
              <div className="fx-tabs mt-2.5 flex flex-wrap gap-1 border-t border-border pt-2.5">
                {choices.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={filter === k}
                    onClick={() => setFilter(k)}
                    className={cn(
                      'cursor-pointer rounded-md px-2.5 py-1 text-xs transition-colors',
                      filter === k
                        ? 'bg-[#d9efeb] font-semibold text-[#076960]'
                        : 'text-muted-foreground hover:bg-white/70 hover:text-foreground'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Effect Rows */}
              <div className="mt-1.5 max-h-[340px] overflow-y-auto overflow-x-hidden pr-1 thin-scrollbar">
                {rows.length ? (
                  rows.map((row, ri) => {
                    const rowKey = [row.kind, row.source, row.label].join('/')
                    const owner =
                      row.source == null || row.label.startsWith(chars[row.source].name + ' · ')
                        ? ''
                        : chars[row.source].name + ' · '
                    const title = owner + row.label
                    const repeated = rows.some(r => r !== row && r.label === row.label)
                    const label = (repeated ? owner : '') + row.label.replace(/ · ([24])件套/, ' $1件')
                    const tone =
                      row.kind === 'aura' && elementSlot[row.key]
                        ? row.key
                        : row.source != null
                          ? chars[row.source].element
                          : ''
                    const isLit = row.items.some(e => e.start <= f && f < e.end)
                    return (
                      <div
                        key={`${rowKey}-${ri}`}
                        data-rowkey={rowKey}
                        className={cn('tl-row fx-row', `fx-${row.kind}`, tone, isLit && 'lit')}
                      >
                        <button
                          type="button"
                          title={title}
                          data-jump={row.start}
                          className={cn(
                            'fx-name flex cursor-pointer items-center gap-1.5 py-0.5 pr-2 text-left text-[11.5px] leading-5 transition-colors hover:text-[var(--fx)]',
                            isLit ? 'font-semibold text-[var(--fx)]' : 'text-[#506274]'
                          )}
                        >
                          <i className="size-1.5 shrink-0 rounded-[2px] bg-[var(--fx)]" />
                          <span className="truncate">{label}</span>
                        </button>
                        <div className="tl-track">
                          {row.spans.map((g, gi) => {
                            const tip =
                              title +
                              ' · ' +
                              clock(g.start) +
                              (g.instant ? '' : ' – ' + clock(g.end))
                            return (
                              <button
                                key={gi}
                                type="button"
                                aria-label={tip}
                                title={tip}
                                data-jump={Math.max(start, g.start)}
                                className={cn('fx-span cursor-pointer', g.instant && 'instant')}
                                style={{
                                  left: leftPct(g.start) + '%',
                                  width: leftPct(g.end) - leftPct(g.start) + '%',
                                }}
                              />
                            )
                          })}
                          <span className="tl-line" />
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="py-3 text-xs text-muted-foreground">这段时间没有相应的效果记录。</div>
                )}
              </div>
            </div>

            <div className="text-xs leading-relaxed text-muted-foreground">
              {filter === 'energy'
                ? 'Q 色条表示资源与冷却就绪，微粒色条表示飞行时间。菱形标记施放、接球或直接回能。'
                : filter === 'aura'
                  ? '色条表示每个目标帧末的元素底，菱形标出触发反应的人和时刻。点击菱形查看该帧。'
                  : '快捷键：←/→ 逐帧、Shift+←/→ 步进 15 帧、[/] 上下命中帧、Shift+滚轮缩放。'}
            </div>

            {available && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="xs"
                  className="bg-[#edf6f5] text-[#11736c] hover:bg-[#ddf1ee]"
                  onClick={() => {
                    if (onOpenLedgerTab) onOpenLedgerTab('energy')
                    else energySectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
                  }}
                >
                  能量与爆发 {onOpenLedgerTab ? '→' : '↓'}
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  className="bg-[#edf6f5] text-[#11736c] hover:bg-[#ddf1ee]"
                  onClick={() => {
                    if (onOpenLedgerTab) onOpenLedgerTab('aura')
                    else auraSectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
                  }}
                >
                  元素底与反应 {onOpenLedgerTab ? '→' : '↓'}
                </Button>
              </div>
            )}
          </div>

          {/* Right Sticky Frame Inspector */}
          <aside className="min-w-0 rounded-2xl border border-border bg-white p-3.5 text-xs space-y-2.5 lg:sticky lg:top-4">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-[15px] font-semibold">实时面板</strong>
              <b className="text-primary">{clock(f)} · {f} 帧</b>
              <form onSubmit={handleJumpSubmit} className="ml-auto flex items-center gap-1">
                <Input
                  value={jumpInput}
                  onChange={e => setJumpInput(e.target.value)}
                  placeholder="跳至秒/F帧"
                  aria-label="跳转至指定秒数或帧号"
                  className="h-7 w-22 px-2 text-xs"
                />
                <Button type="submit" variant="outline" size="xs" className="h-7 px-2">
                  跳转
                </Button>
              </form>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="icon-xs"
                aria-label="上一帧"
                disabled={f === 0}
                onClick={() => inspectFrame(f - 1)}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Slider
                aria-label="选中帧"
                min={0}
                max={limit}
                step={1}
                value={[f]}
                onValueChange={([val]) => inspectFrame(val)}
                className="flex-1"
              />
              <Button
                variant="outline"
                size="icon-xs"
                aria-label="下一帧"
                disabled={f === limit}
                onClick={() => inspectFrame(f + 1)}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>

            <div className="flex min-h-5 items-center gap-2 text-[#43566a]">
              <span>
                {chars[activeIndex]?.name ?? ''}　
                {currentAction
                  ? `${clock(currentAction.frame)}　${actionTitle(currentAction)}`
                  : '开场'}
              </span>
              {latestHits && (
                <button
                  type="button"
                  onClick={openFrameModal}
                  className="ml-auto cursor-pointer whitespace-nowrap font-medium text-primary hover:underline"
                >
                  {latestHits[0].frame === f ? '本帧' : '上次 ' + clock(latestHits[0].frame)} ·{' '}
                  {latestHits.length} 次命中 ›
                </button>
              )}
            </div>

            {available ? (
              <>
                <div className="space-y-0.5">
                  <div className="grid grid-cols-[6.3em_repeat(4,minmax(0,1fr))] items-center rounded-md bg-muted px-1 py-1 text-center font-semibold">
                    <span className="text-left text-muted-foreground font-medium">角色</span>
                    {chars.map((c, i) => (
                      <span
                        key={c.id}
                        className={cn(
                          c.element,
                          'truncate rounded px-0.5 py-0.5 leading-tight',
                          i === activeIndex ? 'bg-[var(--tone)] text-white' : 'text-[var(--tone)]'
                        )}
                      >
                        {compactName(c.name)}
                      </span>
                    ))}
                  </div>

                  {liveStatMeta.main.map(([label, k, rate, group], idx) => (
                    <LiveStatRow
                      key={idx}
                      label={label}
                      k={k}
                      rate={rate}
                      group={group}
                      chars={chars}
                      initialPlayers={initialPlayers}
                      currentPlayers={currentPlayers}
                    />
                  ))}

                  {/* Live Burst status */}
                  {sample.energy && (
                    <div className="border-t border-[#edf1f3] pt-0.5">
                      {['Q 资源', 'Q 冷却', 'Q 状态'].map((rowLabel, rowKind) => (
                        <div
                          key={rowLabel}
                          className="grid min-h-6 grid-cols-[6.3em_repeat(4,minmax(0,1fr))] items-center border-b border-[#edf1f3] px-1 text-right"
                        >
                          <span className="text-left text-muted-foreground">{rowLabel}</span>
                          {chars.map((c, i) => {
                            const q = atFrame(trace.bursts[i], f)
                            const inCast = sample.energy.players[i].pending.some(
                              ([a, b]) => f >= a && f < b
                            )
                            const small = qIndependent(q.mode)
                            const seal = seals.find(
                              e => e.recipient === i && e.start <= f && f < e.end
                            )
                            if (rowKind === 0) {
                              return (
                                <span
                                  key={c.id}
                                  title={`${qResource(c.id)} ${Number(q.value.toFixed(2))} / ${q.max}，${qLabels[q.mode]} 需要 ${q.need}`}
                                  className="font-medium whitespace-nowrap"
                                >
                                  {qCurrent(q)}/{q.max}
                                </span>
                              )
                            }
                            if (rowKind === 1) {
                              return (
                                <span
                                  key={c.id}
                                  title={`普通 Q 冷却。${small ? '当前特殊 Q 独立结算。' : ''}${q.until > f ? `按当前冷却将于 ${clock(q.until)} 结束。` : ''}`}
                                  className="font-medium whitespace-nowrap"
                                >
                                  {inCast ? '待起算' : q.until > f ? clock(q.until - f) : '0s'}
                                </span>
                              )
                            }
                            let statusText = inCast
                              ? '施放中'
                              : q.ready
                                ? q.mode === 'flash'
                                  ? '强化就绪'
                                  : small
                                    ? '小Q就绪'
                                    : '就绪'
                                : q.charges < 1 && !small
                                  ? '冷却中'
                                  : qShortfall(q) || '未就绪'
                            let statusCls =
                              !inCast && q.ready
                                ? 'text-[#08765d]'
                                : !inCast && q.value < q.need
                                  ? 'text-[#a65618]'
                                  : ''
                            if (seal) {
                              const meter = atFrame(trace.seal ?? [], f)
                              statusText = meter ? `封存 ${meter.progress}/${meter.total}` : '封存中'
                              statusCls = 'text-[#a65618]'
                            }
                            return (
                              <span key={c.id} className={cn('font-medium whitespace-nowrap', statusCls)}>
                                {statusText}
                              </span>
                            )
                          })}
                        </div>
                      ))}
                    </div>
                  )}

                  <Collapsible open={moreStatsOpen} onOpenChange={setMoreStatsOpen} className="pt-1.5">
                    <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline">
                      <ChevronDown
                        className={cn('size-3.5 transition-transform', moreStatsOpen && 'rotate-180')}
                      />
                      全部元素伤害、生命上限与防御
                    </CollapsibleTrigger>
                    <CollapsibleContent className="pt-1">
                      {liveStatMeta.more.map(([label, k, rate, group], idx) => (
                        <LiveStatRow
                          key={idx}
                          label={label}
                          k={k}
                          rate={rate}
                          group={group}
                          chars={chars}
                          initialPlayers={initialPlayers}
                          currentPlayers={currentPlayers}
                        />
                      ))}
                    </CollapsibleContent>
                  </Collapsible>

                  <div className="pt-1 text-[11px] leading-relaxed text-muted-foreground">
                    <i className="not-italic font-semibold text-[#007b55]">绿色</i>、
                    <em className="not-italic font-semibold text-[#bf510f]">橙色</em>
                    表示较开场提高、降低。星、月反应增伤单列，不含精通、独立倍率与特定招式加成。—
                    表示本轮未涉及或缺少记录。
                  </div>
                </div>

                {/* Enemy status */}
                <div className="space-y-1 rounded-lg bg-muted px-2.5 py-2 text-[#576878]">
                  {Object.entries(trace.enemies).map(([id, row]) => {
                    const cur = atFrame(row, f)
                    const base = row[0].data
                    const changed = resistanceKeys.flatMap((e, i) => {
                      const label = i === 0 ? '防御修正' : elementNames[e] + '抗'
                      if (Math.abs(cur[i] - base[i]) < 1e-7) return []
                      return [`${label} ${dec(base[i] * 100)}% → ${dec(cur[i] * 100)}%`]
                    })
                    const full = resistanceKeys
                      .map((e, i) => (i === 0 ? '防御修正' : elementNames[e] + '抗') + ' ' + pct(cur[i]))
                      .join('　')
                    const bottom = trace.auras?.[id]
                      ? auraText(atFrame(trace.auras[id], f))
                      : '未记录'
                    return (
                      <div key={id} title={full}>
                        目标 {id}　<b className="font-semibold text-[#08736e]">元素底 {bottom}</b>　
                        {changed.length ? (
                          <b className="font-semibold text-[#08736e]">{changed.join('　')}</b>
                        ) : (
                          '抗性与防御无变化'
                        )}
                      </div>
                    )
                  })}
                  {resistanceNotes(trace, f, latestHits) && (
                    <div className="text-[#9d5316]">{resistanceNotes(trace, f, latestHits)}</div>
                  )}
                </div>
              </>
            ) : (
              <div className="rounded-lg bg-[#fff7e7] px-3 py-2 text-xs text-[#815c2b]">
                {trace.warning ?? '本次回放缺少完整面板。'}
              </div>
            )}

            {/* Now Effects */}
            <div className="pt-1">
              <div className="mb-1 text-[13px] font-semibold">
                当前效果
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  {groupedActiveEffects.length ? `· ${groupedActiveEffects.length}` : ''}
                </span>
              </div>
              <div className="max-h-40 divide-y divide-[#edf1f3] overflow-y-auto thin-scrollbar">
                {groupedActiveEffects.length ? (
                  groupedActiveEffects.map((list, i) => {
                    const e = list[0]
                    const effectNames = new Set(
                      list
                        .map(item => {
                          const by = item.source == null ? '' : chars[item.source]?.name
                          const dst =
                            item.recipient != null && item.recipient !== item.source
                              ? chars[item.recipient]?.name
                              : ''
                          return [by, dst, item.target != null ? '目标 ' + item.target : '']
                            .filter(Boolean)
                            .join(' → ')
                        })
                        .filter(Boolean)
                    )
                    const who =
                      e.target == null &&
                      list.length >= 4 &&
                      new Set(list.map(x => x.recipient)).size === 4
                        ? (e.source != null ? chars[e.source].name + ' → ' : '') + '全队'
                        : [...effectNames].join('、')
                    const timeStr =
                      e.end - e.start === 1 ? '瞬时' : `${clock(e.start)} – ${clock(e.end)}`
                    return (
                      <div
                        key={i}
                        className={cn(`fx-${e.kind}`, 'flex items-baseline gap-2 py-1.5 leading-snug')}
                      >
                        <i className="w-10 shrink-0 rounded bg-[color-mix(in_srgb,var(--fx)_12%,white)] py-0.5 text-center text-[11px] font-semibold not-italic text-[var(--fx)]">
                          {typesMap[e.kind] ?? (e.kind === 'energy' ? '能量' : '附着')}
                        </i>
                        <div className="min-w-0 break-words">
                          <strong>{e.label}</strong> {e.detail}
                          <div className="text-[11px] text-muted-foreground">
                            {who}　{timeStr}
                          </div>
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="py-1 text-muted-foreground">此帧没有记录到额外效果。</div>
                )}
              </div>
            </div>
          </aside>
        </div>

        <div className="text-xs leading-relaxed text-muted-foreground">
          面板取单轮样本每帧结束时的数值，每秒 60
          帧。图中仅列出可识别的效果。点击「查看公式」核对命中时的快照、增益和实际伤害。
        </div>

        {available && embedLedgers && (
          <>
            <div ref={energySectionRef}>
              <EnergyPanelView
                sample={sample}
                chars={chars}
                onJump={frame => jumpWithFilter('energy', frame)}
              />
            </div>

            <div ref={auraSectionRef} className="mt-5 border-t border-border pt-5 space-y-3">
              <h3 className="text-base font-semibold">元素底与反应</h3>
              <AuraLogView
                hits={sample.hits}
                chars={chars}
                totalFrames={total}
                onJump={frame => jumpWithFilter('aura', frame)}
                actions={actions}
                extended={extended}
              />
            </div>
          </>
        )}

        {/* Action Sequence Breakdown */}
        <div className="pt-2 space-y-2">
          <h3 className="text-[15px] font-semibold">动作明细</h3>
          <div className="divide-y divide-[#edf1f3]">
            {pageGroups.map((g, gi) => {
              const c = chars[g.index]
              const moves = collapseActions(g.actions.filter(x => x.frame >= start && x.frame < end))
              return (
                <div
                  key={gi}
                  className={cn(
                    c.element,
                    'grid grid-cols-[56px_72px_1fr] sm:grid-cols-[78px_100px_1fr] items-center gap-y-1 py-2 text-[13px]'
                  )}
                >
                  <time className="text-muted-foreground">
                    {g.start < start ? '延续' : clock(g.start)}
                  </time>
                  <strong className="text-[var(--tone)]">{c.name}</strong>
                  <div className="flex flex-wrap items-center gap-1.5 text-[#8497a6]">
                    {moves.length
                      ? moves.map((a, mi) => {
                          const label =
                            actionTitle(a) +
                            (a.frames.length > 1 ? ' ×' + a.frames.length : '')
                          return (
                            <React.Fragment key={mi}>
                              {mi > 0 && <span>›</span>}
                              <button
                                type="button"
                                title={a.frames.map(clock).join('、')}
                                onClick={() => {
                                  const moveId = `${gi}-${mi}`
                                  const idx = (moveCounters[moveId] ?? 0) % a.frames.length
                                  setMoveCounters(m => ({ ...m, [moveId]: idx + 1 }))
                                  setMoveNotice(n => ({
                                    ...n,
                                    [gi]: `${label}　${a.frames
                                      .map((v, k) => (k === idx ? '[' + clock(v) + ']' : clock(v)))
                                      .join('、')}`,
                                  }))
                                  inspectFrame(a.frames[idx], null, true)
                                  lanesRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                                }}
                                className={cn(
                                  'cursor-pointer rounded-md px-2 py-1 text-xs transition-all active:scale-95',
                                  a.action === 'burst'
                                    ? 'bg-[var(--tone)] text-white hover:brightness-110'
                                    : a.action === 'skill'
                                      ? 'bg-[var(--pastel)] text-[var(--tone)] hover:brightness-95'
                                      : 'bg-[#f2f5f7] text-[#43566a] hover:bg-[#e5ecf0]'
                                )}
                              >
                                {label}
                              </button>
                            </React.Fragment>
                          )
                        })
                      : '等待下一动作'}
                  </div>
                  {moveNotice[gi] && (
                    <div className="col-start-3 text-xs text-muted-foreground">{moveNotice[gi]}</div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <FrameHitsDialog
        open={frameDialogOpen}
        onOpenChange={setFrameDialogOpen}
        frame={latestHits?.[0]?.frame ?? f}
        hits={latestHits}
        selectedHit={selectedHit}
        names={names}
        chars={chars}
        note={latestHits ? resistanceNotes(trace, latestHits[0].frame, latestHits) : ''}
        extended={extended}
      />
    </div>
  )
}

function LiveStatRow({ label, k, rate, group, chars, initialPlayers, currentPlayers }) {
  const getVal = (p, i) =>
    group
      ? p.reactions?.[k]
      : k === 'own'
        ? p.stats[elementSlot[chars[i].element]]
        : typeof k === 'number'
          ? p.stats[k]
          : p[k]
  const formatVal = v => (rate ? pct(v) : k === 'energy' ? dec(v).toString() : fmt(v))

  const title = group === 'stellar' ? '星反应增伤' : '月反应增伤'
  const category = k && group && k !== 'stellar-conduct-coefficient'
  return (
    <div
      className={cn(
        'grid min-h-6 grid-cols-[6.3em_repeat(4,minmax(0,1fr))] items-center border-b border-[#edf1f3] px-1 text-right',
        group && 'bg-[color-mix(in_srgb,var(--bonus,#087b73)_4%,white)]'
      )}
    >
      <span
        className={cn(
          'text-left leading-tight',
          group ? 'py-1 text-[#087b73]' : 'text-muted-foreground'
        )}
      >
        {category && <small className="block text-[10px] font-semibold">{title}</small>}
        {label}
      </span>
      {chars.map((c, i) => {
        const cur = currentPlayers[i]
        const baseP = initialPlayers[i]
        if (!cur || !baseP) return <b key={c.id}>—</b>
        const v = getVal(cur, i)
        const base = getVal(baseP, i)
        if (!Number.isFinite(v)) {
          return (
            <b key={c.id} title="本轮未涉及或缺少记录" className="font-medium">
              —
            </b>
          )
        }
        if (k === 'stellar-conduct-coefficient') {
          const stacks = cur.reactions.stacks
          return (
            <b key={c.id} title={`${c.name} · 星超导独立倍率，不与增伤相加`} className="font-medium">
              {(stacks == null ? '' : stacks + '层 ') + '×' + Number(v.toFixed(2))}
            </b>
          )
        }
        const delta = v - base
        const displayed = formatVal(v)
        const changed = Number.isFinite(base) && displayed !== formatVal(base)
        const cls = changed ? (delta > 0 ? 'text-[#007b55] font-semibold' : 'text-[#bf510f] font-semibold') : 'font-medium'
        const tip =
          `${c.name} · ${label} ${displayed}` +
          (Number.isFinite(base) ? `，开场 ${formatVal(base)}` : '') +
          (changed ? `，变化 ${delta > 0 ? '+' : '−'}${formatVal(Math.abs(delta))}` : '')
        return (
          <b key={c.id} title={tip} className={cn('whitespace-nowrap', cls)}>
            {k === 'own' ? `${elementNames[c.element]} ${displayed}` : displayed}
          </b>
        )
      })}
    </div>
  )
}
