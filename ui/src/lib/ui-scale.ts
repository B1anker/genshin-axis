/** Root font size in CSS pixels: 16px up to 1920px wide, then scaling gently up to 20px on large displays. */
export function rootFontPx() {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return 16
  const value = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
  return Number.isFinite(value) && value > 0 ? value : 16
}

/** Factor for fixed pixel metrics that live outside CSS, such as canvas text and ruler heights. */
export function uiScale() {
  return rootFontPx() / 16
}

/** Converts a design pixel value (at a 16px root) into current CSS pixels. */
export function uiPx(value: number) {
  return value * uiScale()
}
