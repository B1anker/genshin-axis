import { useId } from 'react'

// Identical translucent stops for the SVG portrait and the Pixi time interval.
export const frostIce = [
  { offset: 0, color: '#dcffffd6' },
  { offset: 0.18, color: '#79d4ff52' },
  { offset: 0.55, color: '#7acfff29' },
  { offset: 0.78, color: '#65c9ff5c' },
  { offset: 1, color: '#c9ffffeb' },
]
export const frostGlint = [
  { offset: 0, color: '#ffffffe8' },
  { offset: 0.52, color: '#d2f8ff54' },
  { offset: 1, color: '#ffffff94' },
]

// A full-lane backdrop. The portrait has its own frost rim so the facets never obscure the face.
export function FrostSealFrame({ label }: { label: string }) {
  const id = useId()
  const outline = 'M5 32 31 4H209L235 32 209 60H31Z'
  return (
    <svg className="rotation-frost-frame" viewBox="0 0 240 64" preserveAspectRatio="none" role="img" aria-label={label}>
      <defs>
        <linearGradient id={id + 'ice'} x2="0" y2="1">
          {frostIce.map((s) => (
            <stop key={s.offset} offset={s.offset} stopColor={s.color} />
          ))}
        </linearGradient>
        <linearGradient id={id + 'glint'} x2=".3" y2="1">
          {frostGlint.map((s) => (
            <stop key={s.offset} offset={s.offset} stopColor={s.color} />
          ))}
        </linearGradient>
        <path id={id + 'star'} d="M0 -8 1.7 -1.9 7 0 1.7 1.9 0 8 -1.7 1.9 -7 0 -1.7 -1.9Z" />
      </defs>
      <path d={outline} fill={`url(#${id}ice)`} stroke="#65bce8" strokeWidth="4.5" strokeOpacity=".65" />
      <path fill="#66b9ee" opacity=".32" d="M6 32 31 5 22 34 45 60H31ZM155 5H209L187 19 207 59Z" />
      <path
        fill={`url(#${id}glint)`}
        d="M5 32 31 4H55L29 13 36 44 20 22ZM14 41 44 53 70 43 61 56 112 60H31ZM128 4H164L148 13 174 58 141 35ZM210 6 234 32 209 60H171L211 50 223 33Z"
      />
      {/* The front bevel follows the edge of the portrait as the label narrows. */}
      <g className="rotation-frost-reflection">
        <path fill="#66b9ee" opacity=".32" d="M53 5H85L66 16 86 58 64 46Z" />
        <path fill={`url(#${id}glint)`} d="M46 4H68L59 12 79 56 51 25Z" />
        <path fill="none" stroke="#f5ffff" opacity=".87" d="M49 5 54 26 75 51" />
        <use href={'#' + id + 'star'} fill="white" transform="translate(66 51) scale(.6)" />
      </g>
      <path
        fill="#ebffff"
        opacity=".76"
        d="M31 5 27 17 32 25 24 17ZM20 46 43 55 31 54ZM54 52 72 45 64 51ZM142 5 156 12 149 15ZM179 59 203 56 216 46 207 59Z"
      />
      <path fill="#67c1f4" opacity=".34" d="M114 60 153 46 137 58ZM179 4H208L214 20ZM216 17 224 34 209 55 234 32Z" />
      <path
        d="M8 32 19 31 24 15M29 13 35 41M140 10 173 57M209 6 216 30 230 36M24 51 36 57 59 53"
        fill="none"
        stroke="#f5ffff"
        opacity=".87"
      />
      <path d={outline} fill="none" stroke="#f4ffff" strokeWidth="1.9" />
      <g fill="white">
        <use href={'#' + id + 'star'} transform="translate(29 7) scale(.85)" />
        <use href={'#' + id + 'star'} transform="translate(216 49) scale(.85)" />
        <use href={'#' + id + 'star'} transform="translate(213 12) scale(.55)" />
        <circle cx="26" cy="36" r="1.1" />
        <circle cx="185" cy="44" r="1.2" />
        <circle cx="160" cy="52" r=".9" />
        <circle cx="217" cy="39" r="1.3" />
      </g>
    </svg>
  )
}
