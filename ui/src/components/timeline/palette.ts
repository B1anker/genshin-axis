export interface ElementPalette {
  barFill: number
  bar: number
  tone: number
}

export const LIGHT_ELEMENTS: Record<string, ElementPalette> = {
  cryo: { barFill: 0xaff2f9, bar: 0x61d9f4, tone: 0x007e9a },
  electro: { barFill: 0xe0bfff, bar: 0xc388f6, tone: 0x8b36cf },
  hydro: { barFill: 0xd5eafa, bar: 0x509fd9, tone: 0x2b76ad },
  pyro: { barFill: 0xfbe1d5, bar: 0xee8666, tone: 0xcd4435 },
  dendro: { barFill: 0xe3f0c7, bar: 0x8abb49, tone: 0x548320 },
  geo: { barFill: 0xf7e9c7, bar: 0xf0c14b, tone: 0x956820 },
  anemo: { barFill: 0xd2f0e8, bar: 0x4dba9a, tone: 0x07855d },
  physical: { barFill: 0xe6ecf0, bar: 0x8a9ba8, tone: 0x4a5b68 },
}

export const DARK_ELEMENTS: Record<string, ElementPalette> = {
  cryo: { barFill: 0x1c5260, bar: 0x61d9f4, tone: 0xa4ebf7 },
  electro: { barFill: 0x543a77, bar: 0xc388f6, tone: 0xdfbeff },
  hydro: { barFill: 0x1b3c59, bar: 0x54a4df, tone: 0x8ccbff },
  pyro: { barFill: 0x4c2720, bar: 0xeb7f5f, tone: 0xffb39c },
  dendro: { barFill: 0x2b421d, bar: 0x8bc448, tone: 0xb5e878 },
  geo: { barFill: 0x47361b, bar: 0xf2c65a, tone: 0xf2cb7e },
  anemo: { barFill: 0x194239, bar: 0x49be9d, tone: 0x7ce6c7 },
  physical: { barFill: 0x2c3b4d, bar: 0x8fa3b8, tone: 0xd0dce8 },
}

export const FX_COLORS_LIGHT: Record<string, number> = {
  skill: 0x6c57ad,
  set: 0x087e79,
  weapon: 0xac6618,
  team: 0x3574b8,
}

export const FX_COLORS_DARK: Record<string, number> = {
  skill: 0xa996eb,
  set: 0x38c7bd,
  weapon: 0xe69b45,
  team: 0x6ab0f3,
}

export function mixColor(a: number, b: number, t: number): number {
  const ch = (shift: number) => Math.round(((a >> shift) & 0xff) * (1 - t) + ((b >> shift) & 0xff) * t)
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}

export function paletteOf(element: string, dark: boolean): ElementPalette {
  const table = dark ? DARK_ELEMENTS : LIGHT_ELEMENTS
  return table[element] ?? table.physical
}

export function fxColorOf(kind: string, tone: string, dark: boolean): number {
  if (tone && LIGHT_ELEMENTS[tone]) {
    return dark ? paletteOf(tone, dark).bar : paletteOf(tone, dark).tone
  }
  if (!tone && kind === 'team') return dark ? 0x7ca6cc : 0x4d7396
  const map = dark ? FX_COLORS_DARK : FX_COLORS_LIGHT
  return map[kind] ?? (dark ? 0x7ca6cc : 0x4d7396)
}

export function hexColor(num: number): string {
  return '#' + num.toString(16).padStart(6, '0')
}

export const SANS_FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'
