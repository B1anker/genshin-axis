// data/weapons.json (kagurasverity):
// Using an Elemental Skill grants Kagura Dance for 24s (1440f), max 3 stacks:
// +12%..24% Elemental Skill DMG and Stellar-Conduct Reaction DMG per stack;
// at 3 stacks, +12%..24% All Elemental DMG Bonus (7 elements, not Physical).
export function patchKagura(overlay: (path: string, changes: [string, string][]) => void) {
  overlay('internal/weapons/catalyst/kagura/kagura.go', [
    ['stackDuration := 960 // 16s * 60', 'stackDuration := 1440 // 24s * 60'],
    ['\t\t\tval[attributes.PhyP] = dmg\n', ''],
    ['\t\t\tval[attributes.PhyP] = 0\n', ''],
    [
      `\t\t\t\treturn val
\t\t\t},
\t\t})`,
      `\t\t\t\treturn val
\t\t\t},
\t\t})
\t\tchar.AddReactBonusMod(character.ReactBonusMod{
\t\t\tBase: modifier.NewBaseWithHitlag("kaguras-verity-stellar", stackDuration),
\t\t\tAmount: func(ai info.AttackInfo) float64 {
\t\t\t\tif ai.AttackTag == attacks.AttackTagDirectStellarConduct {
\t\t\t\t\treturn dmg * float64(stacks)
\t\t\t\t}
\t\t\t\treturn 0
\t\t\t},
\t\t})`
    ]
  ])
}
