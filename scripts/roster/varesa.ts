// 1. data/characters/varesa.json (闪烈降临！ - 极限驱动):
//    In Apex Drive state, Varesa ignores Elemental Burst cooldown and spends
//    less Energy (30) to cast "Guardian Vent: Volcano Kablam", preserving the
//    ongoing 18s normal Burst cooldown.
// 2. pkg/core/attributes/stats.go:
//    Format modifier stats to up to 6 decimal places (matching gcsim v2.52.1)
//    instead of truncating to 2 decimals in stats-check / pre_damage_mods logs.
export function patchVaresaAndStatLogs(overlay: (path: string, changes: [string, string][]) => void) {
  overlay('internal/characters/varesa/varesa.go', [
    [
      `\t\tif !c.Core.Flags.IgnoreBurstEnergy && c.Energy < kablamCost {
\t\t\treturn false, action.InsufficientEnergy
\t\t}
\t\tif c.AvailableCDCharge[a] <= 0 {
\t\t\treturn false, action.BurstCD
\t\t}
\t\treturn true, action.NoFailure`,
      `\t\tif !c.Core.Flags.IgnoreBurstEnergy && c.Energy < kablamCost {
\t\t\treturn false, action.InsufficientEnergy
\t\t}
\t\treturn true, action.NoFailure`
    ]
  ])

  overlay('internal/characters/varesa/burst.go', [
    [
      `\tc.ConsumeEnergyPartial(0, kablamCost)
\tc.SetCD(action.ActionBurst, 1*60)
\tc.usedShortBurst = true`,
      `\tc.ConsumeEnergyPartial(0, kablamCost)
\tc.usedShortBurst = true`
    ]
  ])

  overlay('pkg/core/attributes/stats.go', [
    [
      'func PrettyPrintStats(stats []float64) string {',
      `func formatStat(v float64) string {
\ts := strconv.FormatFloat(v, 'f', 6, 64)
\treturn strings.TrimRight(strings.TrimRight(s, "0"), ".")
}

func PrettyPrintStats(stats []float64) string {`
    ],
    [
      `\t\t\tsb.WriteString(strconv.FormatFloat(v, 'f', 2, 32))\n\t\t\tsb.WriteString(" ")`,
      `\t\t\tsb.WriteString(formatStat(v))\n\t\t\tsb.WriteString(" ")`
    ],
    [
      `\t\tsb.WriteString(strconv.FormatFloat(v, 'f', 2, 32))\n\t\tr = append(r, sb.String())`,
      `\t\tsb.WriteString(formatStat(v))\n\t\tr = append(r, sb.String())`
    ]
  ])
}
