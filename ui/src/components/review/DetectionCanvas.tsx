import { useState, type PointerEvent } from 'react'
import { useT } from '@/lib/i18n'
import { validBox, type Box, type Clip, type Proposal } from '@lib/recording/annotation.ts'
import { framePath, framePoint } from './AnnotationFrame'

export const boxColor = { damage: '#ffda45', reject: '#59e9fc' }
type Drag = { x: number; y: number; index: number; move: boolean; box?: Box }
type Tool = Proposal['kind'] | 'select'

export function DetectionCanvas({
  clip,
  frame,
  boxes,
  selected,
  tool,
  disabled,
  onSelect,
  onEdit,
  onReady,
}: {
  clip: Clip
  frame: number
  boxes: Proposal[]
  selected: number
  tool: Tool
  disabled: boolean
  onSelect: (index: number) => void
  onEdit: (index: number, box: Box) => void
  onReady: () => void
}) {
  const { width, height } = clip
  const t = useT()
  const [failed, setFailed] = useState(false)
  const [drag, setDrag] = useState<Drag>()
  function start(e: PointerEvent<SVGSVGElement>) {
    if (disabled || e.button !== 0 || !e.isPrimary) return
    const [x, y] = framePoint(e, clip)
    const target = e.target as SVGElement
    const index = tool === 'select' ? Number(target.closest('[data-index]')?.getAttribute('data-index')) : -1
    e.currentTarget.setPointerCapture(e.pointerId)
    if (index >= 0 && boxes[index]) {
      onSelect(index)
      const corner = target.getAttribute('data-corner')
      if (corner) {
        const [left, top, right, bottom] = boxes[index].box
        setDrag({ index, move: false, x: corner.includes('l') ? right : left, y: corner.includes('t') ? bottom : top })
      } else setDrag({ index, move: true, x, y })
    } else setDrag({ index: boxes.length, move: false, x, y })
  }
  function getBox(e: PointerEvent<SVGSVGElement>, { index, move, x, y }: Drag): Box {
    const [r, b] = framePoint(e, clip)
    if (!move) return [Math.min(x, r), Math.min(y, b), Math.max(x, r), Math.max(y, b)]
    const [left, top, right, bottom] = boxes[index].box
    const dx = Math.min(width - right, Math.max(-left, r - x))
    const dy = Math.min(height - bottom, Math.max(-top, b - y))
    return [left + dx, top + dy, right + dx, bottom + dy]
  }
  const active = drag?.index ?? selected
  const shown = boxes.slice()
  if (drag?.box)
    shown[active] = { box: drag.box, kind: boxes[active]?.kind ?? (tool === 'reject' ? 'reject' : 'damage') }
  // Paint the active handles last so overlapping boxes can be adjusted from the list.
  const order = shown.map((_, i) => i).filter((i) => i !== active)
  if (shown[active]) order.push(active)
  return (
    <div
      className="relative mx-auto overflow-hidden rounded-xl bg-black lg:max-w-[min(100%,78vh)]"
      style={{ aspectRatio: width / height }}
    >
      <img
        src={framePath(clip, frame)}
        draggable={false}
        className="w-full"
        alt={t('label.frame')}
        onLoad={onReady}
        onError={() => setFailed(true)}
      />
      {failed && (
        <p className="absolute inset-4 text-white" role="alert">
          {t('label.frameError')}
        </p>
      )}
      <svg
        role="img"
        aria-label={t('label.boxHelp')}
        className="absolute inset-0 h-full w-full touch-none cursor-crosshair select-none"
        viewBox={'0 0 ' + width + ' ' + height}
        onPointerDown={start}
        onPointerMove={(e) => {
          if (drag && e.isPrimary) setDrag({ ...drag, box: getBox(e, drag) })
        }}
        onLostPointerCapture={() => setDrag(undefined)}
        onPointerUp={(e) => {
          if (!drag || !e.isPrimary) return
          if (!disabled && drag.box) {
            const box = getBox(e, drag)
            if (validBox(box, clip) && box.join() !== boxes[drag.index]?.box.join()) onEdit(drag.index, box)
          }
          setDrag(undefined)
        }}
      >
        {order.map((i) => {
          const {
            box: [x, y, r, b],
            kind,
          } = shown[i]
          const color = boxColor[kind]
          const current = i === active
          const tx = x > 35 ? x - 35 : x,
            ty = x > 35 ? y : Math.max(0, y - 29)
          return (
            <g
              key={i}
              data-index={i}
              style={{ filter: 'drop-shadow(0 1px 2px #111)', cursor: tool === 'select' ? 'move' : 'crosshair' }}
            >
              <rect
                x={x}
                y={y}
                width={r - x}
                height={b - y}
                stroke={color}
                strokeWidth={current ? 3 : 2}
                vectorEffect="non-scaling-stroke"
                fill="transparent"
              />
              <rect x={tx} y={ty} width={33} height={27} rx={4} fill={color} />
              <text x={tx + 16.5} y={ty + 21} textAnchor="middle" fill="#172338" fontWeight="bold" fontSize={21}>
                {i + 1}
              </text>
              {current &&
                tool === 'select' &&
                ['lt', 'rt', 'lb', 'rb'].map((c) => (
                  <rect
                    key={c}
                    data-corner={c}
                    x={(c[0] === 'l' ? x : r) - 6}
                    y={(c[1] === 't' ? y : b) - 6}
                    width={12}
                    height={12}
                    fill="white"
                    stroke="#182536"
                    strokeWidth="1.5"
                    style={{ cursor: c === 'lt' || c === 'rb' ? 'nwse-resize' : 'nesw-resize' }}
                  />
                ))}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
