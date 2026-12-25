// Compact display numbers: whole damage values and one-decimal stats.
export const fmt = (v) => Math.round(v).toLocaleString('en-US')
export const dec = (v) => Number((v ?? 0).toFixed(1))
