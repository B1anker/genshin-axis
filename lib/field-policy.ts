// Keys come from engine/internal/characters. A StatMod (e.g. Paramita) and
// a finite character status both expose their live duration in frames.
const stance: Record<string, string> = {
  aratakiitto: 'itto-q',
  clorinde: 'clorinde-night-watch',
  cyno: 'cyno-q',
  diluc: 'diluc-q',
  flins: 'manifest-flame',
  hutao: 'paramita',
  kamisatoayato: 'soukaikanka',
  kaveh: 'kaveh-q',
  keqing: 'keqinginfuse',
  lohen: 'lohen-masterstroke',
  navia: 'navia-a1-dmg',
  noelle: 'noelle-burst',
  raidenshogun: 'raidenburst',
  razor: 'razor-q',
  sethos: 'sethos-burst',
  tartaglia: 'tartagliamelee',
  varka: 'sturm-und-drang',
  xiao: 'xiaoburst',
  yoimiya: 'yoimiyaskill',
}

// A permanent status has duration zero even while active (Arlecchino).
// Some characters instead use a weapon infusion, blessing or global status.
const inactive: Record<string, string> = {
  arlecchino: '.arlecchino.bolratio < 0.3',
  kamisatoayaka: '.kamisatoayaka.infusion.ayaka-dash == 0',
  kinich: '.kinich.nightsoul.state == 0',
  mualani: '.mualani.nightsoul.state == 0',
  sangonomiyakokomi: '.status.kokomiburst == 0',
  wanderer: '.wanderer.skydweller-points == 0',
  wriothesley: '.wriothesley.status.wriothesley-e == 0 || .wriothesley.hpratio <= 0.5',
}

// Independent of the stop condition: a burst carry can still use E to
// charge the team before swapping. Avoid spending a driver-only skill or
// entering a form that blocks swaps. Tartaglia's entry can itself prime
// Hydro, so its cooldown cost is left for the simulator to evaluate.
const keepSkill = new Set([
  'alhaitham',
  'chasca',
  'clorinde',
  'flins',
  'hutao',
  'ifa',
  'kamisatoayato',
  'kinich',
  'lohen',
  'mualani',
  'skirk',
  'varka',
  'vesna',
  'wanderer',
  'wriothesley',
  'yoimiya',
  'yumemizukimizuki',
  'zibai',
])

export function canPrecastSkill(id: string): boolean {
  return !keepSkill.has(id)
}

export interface FieldPolicy {
  guard?: boolean
  /** Internally generated condition evaluated at a legal break in a combo. */
  exit?: string
}

export function hasFieldRule(id: string) {
  return Object.hasOwn(stance, id) || Object.hasOwn(inactive, id)
}

export function fieldStop(id: string, policy?: FieldPolicy): string {
  const conditions: string[] = []
  if (policy?.guard && hasFieldRule(id)) {
    conditions.push(inactive[id] ?? `.${id}.status.${stance[id]} == 0`)
  }
  if (policy?.exit) conditions.push(`(${policy.exit})`)
  return conditions.length ? `if ${conditions.join(' || ')} { break; }` : ''
}
