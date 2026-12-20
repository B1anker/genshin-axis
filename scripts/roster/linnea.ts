export interface LinneaTimingOptions {
  cancelFrames?: boolean
  burstResummon?: boolean
  firstHit?: boolean
  cycle?: boolean
  secondHitGap?: boolean
}

// Always apply data-backed mechanical fixes for Illuga and Linnea:
// 1. data/characters/illuga.json: Tap/Hold E scale with EM + DEF; KQM mutated a
//    stack local after QueueAttack copied AttackInfo by value, dealing 0 base DMG.
// 2. data/characters/linnea.json:
//    - C2 grants +40% CRIT DMG to all Hydro/Geo party members (not aborting on the
//      first non-Hydro/Geo slot).
//    - C6 grants 18 Field Catalog stacks on E cast instead of 6.
//    - Q continuous heal targets only the active character, not the whole party.
//
// Linnea E/Q frame-timing switches are opt-in for isolated ablation experiments
// only and remain disabled in production builds until verified in-game footage
// resolves the upstream timing discrepancy.
export function patchIllugaAndLinnea(
  overlay: (path: string, changes: [string, string][]) => void,
  timing?: boolean | LinneaTimingOptions
) {
  overlay('internal/characters/illuga/skill.go', [
    [
      `\tai := info.AttackInfo{
\t\tActorIndex: c.Index(),
\t\tAbil:       "Dawnbearing Songbird (Tap)",
\t\tAttackTag:  attacks.AttackTagElementalArt,
\t\tICDTag:     attacks.ICDTagNone,
\t\tICDGroup:   attacks.ICDGroupDefault,
\t\tStrikeType: attacks.StrikeTypeBlunt,
\t\tPoiseDMG:   75,
\t\tElement:    attributes.Geo,
\t\tDurability: 25,
\t}
\tc.Core.Tasks.Add(func() {
\t\tai.FlatDmg += skillTapEM[c.TalentLvlSkill()] * c.Stat(attributes.EM)
\t\tai.FlatDmg += skillTapDef[c.TalentLvlSkill()] * c.TotalDef(false)
\t}, skillTapHitmark)

\tap := combat.NewBoxHitOnTarget(c.Core.Combat.PrimaryTarget(), info.Point{Y: -0.3}, 2, 12) // measured in science lab, miliastra stage

\tc.Core.QueueAttack(
\t\tai,
\t\tap,
\t\tskillTapHitmark,
\t\tskillTapHitmark,
\t\tc.particleCB,
\t)`,
      `\tc.QueueCharTask(func() {
\t\tai := info.AttackInfo{
\t\t\tActorIndex: c.Index(),
\t\t\tAbil:       "Dawnbearing Songbird (Tap)",
\t\t\tAttackTag:  attacks.AttackTagElementalArt,
\t\t\tICDTag:     attacks.ICDTagNone,
\t\t\tICDGroup:   attacks.ICDGroupDefault,
\t\t\tStrikeType: attacks.StrikeTypeBlunt,
\t\t\tPoiseDMG:   75,
\t\t\tElement:    attributes.Geo,
\t\t\tDurability: 25,
\t\t}
\t\tsnap := c.Snapshot(&ai)
\t\tai.FlatDmg = skillTapEM[c.TalentLvlSkill()]*snap.Stats[attributes.EM] + skillTapDef[c.TalentLvlSkill()]*snap.Stats.TotalDEF()
\t\tap := combat.NewBoxHitOnTarget(c.Core.Combat.PrimaryTarget(), info.Point{Y: -0.3}, 2, 12)
\t\tc.Core.QueueAttackWithSnap(ai, snap, ap, 0, c.particleCB)
\t}, skillTapHitmark)`
    ],
    [
      `\tai := info.AttackInfo{
\t\tActorIndex: c.Index(),
\t\tAbil:       "Dawnbearing Songbird (Hold)",
\t\tAttackTag:  attacks.AttackTagElementalArt,
\t\tICDTag:     attacks.ICDTagNone,
\t\tICDGroup:   attacks.ICDGroupDefault,
\t\tStrikeType: attacks.StrikeTypeBlunt,
\t\tPoiseDMG:   100,
\t\tElement:    attributes.Geo,
\t\tDurability: 25,
\t}
\tc.Core.Tasks.Add(func() {
\t\tai.FlatDmg += skillHoldEM[c.TalentLvlSkill()] * c.Stat(attributes.EM)
\t\tai.FlatDmg += skillHoldDef[c.TalentLvlSkill()] * c.TotalDef(false)
\t}, skillHoldHitmark)

\tap := combat.NewBoxHitOnTarget(c.Core.Combat.PrimaryTarget(), info.Point{Y: -0.3}, 2, 35) // measured in science lab, miliastra stage

\tc.Core.QueueAttack(
\t\tai,
\t\tap,
\t\tskillHoldHitmark,
\t\tskillHoldHitmark,
\t\tc.particleCB,
\t)`,
      `\tc.Core.Tasks.Add(func() {
\t\tai := info.AttackInfo{
\t\t\tActorIndex: c.Index(),
\t\t\tAbil:       "Dawnbearing Songbird (Hold)",
\t\t\tAttackTag:  attacks.AttackTagElementalArt,
\t\t\tICDTag:     attacks.ICDTagNone,
\t\t\tICDGroup:   attacks.ICDGroupDefault,
\t\t\tStrikeType: attacks.StrikeTypeBlunt,
\t\t\tPoiseDMG:   100,
\t\t\tElement:    attributes.Geo,
\t\t\tDurability: 25,
\t\t}
\t\tsnap := c.Snapshot(&ai)
\t\tai.FlatDmg = skillHoldEM[c.TalentLvlSkill()]*snap.Stats[attributes.EM] + skillHoldDef[c.TalentLvlSkill()]*snap.Stats.TotalDEF()
\t\tap := combat.NewBoxHitOnTarget(c.Core.Combat.PrimaryTarget(), info.Point{Y: -0.3}, 2, 35)
\t\tc.Core.QueueAttackWithSnap(ai, snap, ap, 0, c.particleCB)
\t}, skillHoldHitmark)`
    ]
  ])

  overlay('internal/characters/linnea/linnea.go', [
    ['\tc.NormalCon = 3', '\tc.SkillCon = 3']
  ])

  overlay('pkg/reactable/lunarcrystallize.go', [
    [
      'r.core.Events.Emit(event.OnMoondriftHarmony, r.self, &a)',
      'r.core.Events.Emit(event.OnMoondriftHarmony, r.self, a)'
    ]
  ])

  overlay('internal/characters/linnea/cons.go', [
    ['\tc.c1Stacks = min(c.c1Stacks+6, 18)', '\tc.c1Stacks = min(c.c1Stacks+c.c6C1Stacks(), 18)'],
    [
      `\t\t\tswitch char.Base.Element {
\t\t\tcase attributes.Geo:
\t\t\tcase attributes.Hydro:
\t\t\tdefault:
\t\t\t\treturn
\t\t\t}`,
      `\t\t\tswitch char.Base.Element {
\t\t\tcase attributes.Geo:
\t\t\tcase attributes.Hydro:
\t\t\tdefault:
\t\t\t\tcontinue
\t\t\t}`
    ]
  ])

  overlay('internal/characters/linnea/burst.go', [
    [
      `\tfor i := range 5 {
\t\tc.QueueCharTask(func() {
\t\t\theal := burstTickFlat[c.TalentLvlBurst()] + burstTickDef[c.TalentLvlBurst()]*c.TotalDef(false)
\t\t\tc.Core.Player.Heal(info.HealInfo{
\t\t\t\tCaller:  c.Index(),
\t\t\t\tTarget:  -1,`,
      `\tfor i := range 5 {
\t\tc.QueueCharTask(func() {
\t\t\theal := burstTickFlat[c.TalentLvlBurst()] + burstTickDef[c.TalentLvlBurst()]*c.TotalDef(false)
\t\t\tc.Core.Player.Heal(info.HealInfo{
\t\t\t\tCaller:  c.Index(),
\t\t\t\tTarget:  c.Core.Player.Active(),`
    ]
  ])

  if (!timing) return
  const opts: LinneaTimingOptions =
    timing === true
      ? { cancelFrames: true, burstResummon: true, firstHit: true, cycle: true, secondHitGap: true }
      : timing

  const skillEdits: [string, string][] = []
  const burstEdits: [string, string][] = []

  if (opts.cancelFrames) {
    skillEdits.push([
      `\tskillFrames = frames.InitAbilSlice(33) // E -> D
\tskillFrames[action.ActionAttack] = 20  // E -> recast
\tskillFrames[action.ActionAim] = 20
\tskillFrames[action.ActionSkill] = 20 // E -> recast
\tskillFrames[action.ActionBurst] = 20
\tskillFrames[action.ActionJump] = 20
\tskillFrames[action.ActionWalk] = 33
\tskillFrames[action.ActionSwap] = 20`,
      `\tskillFrames = frames.InitAbilSlice(44)
\tskillFrames[action.ActionAttack] = 33
\tskillFrames[action.ActionAim] = 44
\tskillFrames[action.ActionSkill] = 16
\tskillFrames[action.ActionBurst] = 15
\tskillFrames[action.ActionJump] = 14
\tskillFrames[action.ActionWalk] = 32
\tskillFrames[action.ActionDash] = 14
\tskillFrames[action.ActionSwap] = 13`
    ])
    burstEdits.push(
      [
        `\tburstFrames = frames.InitAbilSlice(110)
\tburstFrames[action.ActionSkill] = 109
\tburstFrames[action.ActionSwap] = 108`,
        `\tburstFrames = frames.InitAbilSlice(151)
\tburstFrames[action.ActionAttack] = 147
\tburstFrames[action.ActionAim] = 151
\tburstFrames[action.ActionSkill] = 95
\tburstFrames[action.ActionDash] = 98
\tburstFrames[action.ActionJump] = 99
\tburstFrames[action.ActionWalk] = 119
\tburstFrames[action.ActionSwap] = 97`
      ],
      ['CanQueueAfter:   burstFrames[action.ActionSwap], // earliest cancel', 'CanQueueAfter:   burstFrames[action.ActionSkill], // earliest cancel']
    )
  }

  if (opts.firstHit) {
    skillEdits.push(
      ['skillRecastDur      = 0.6 * 60', 'skillRecastDur      = 0.8 * 60'],
      ['skillSuperStart     = 114 - skillRecastDur // 114 since E cast, but 78f after recast expiry', 'skillSuperStart     = 122']
    )
  }

  if (opts.cycle) {
    skillEdits.push(
      ['skillSuperInterval = []int{111, 63, 144}', 'skillSuperInterval = []int{90, 62, 122}'],
      [
        `\tdelay := skillSuperInterval[c.skillHitNum]
\tif c.StatusIsActive(skillStandardPower) {
\t\tdelay = skillStandardInterval
\t} else {
\t\tc.advanceSkillIndex()
\t}`,
        `\tdelay := skillSuperInterval[c.skillHitNum]
\tif c.StatusIsActive(skillStandardPower) {
\t\tdelay = skillStandardInterval
\t} else if c.Core.Constructs.CountByType(construct.GeoConstructLunarCrystallize) == 0 {
\t\tdelay = 122
\t\tc.skillHitNum = 0
\t} else {
\t\tc.advanceSkillIndex()
\t}`
      ]
    )
  }

  if (opts.secondHitGap) {
    skillEdits.push(['skillSecondHitDelay = 12', 'skillSecondHitDelay = 21'])
  }

  if (opts.burstResummon) {
    burstEdits.push(
      [
        '\t"github.com/genshinsim/gcsim/pkg/core/attributes"\n',
        '\t"github.com/genshinsim/gcsim/pkg/core/attributes"\n\t"github.com/genshinsim/gcsim/pkg/core/construct"\n'
      ],
      [
        `\tc.QueueCharTask(func() {
\t\tswitch {
\t\tcase c.StatusIsActive(skillStandardPower):
\t\t\tc.AddStatus(skillStandardPower, skillDur, false)
\t\tcase c.StatusIsActive(skillSuperPower):
\t\t\tc.AddStatus(skillSuperPower, skillDur, false)
\t\tdefault:
\t\t\tsrc := c.Core.F
\t\t\tc.AddStatus(skillSuperPower, skillDur, false)
\t\t\tc.skillSrc = src
\t\t\tc.a1OnLumi(src)
\t\t\tc.Core.Tasks.Add(func() { c.lumiAttack(src) }, skillSuperStart)
\t\t}
\t}, hitmark)`,
        `\tsrc := c.Core.F
\tc.skillSrc = src
\tc.skillRecastSrc = src
\twasStandard := c.StatusIsActive(skillStandardPower)
\tc.Core.Tasks.Add(func() {
\t\tif wasStandard {
\t\t\tc.DeleteStatus(skillSuperPower)
\t\t\tc.AddStatus(skillStandardPower, skillDur, false)
\t\t\tc.skillHitNum = 0
\t\t\tc.skillSrc = src
\t\t\tc.a1OnLumi(src)
\t\t\tc.Core.Tasks.Add(func() { c.lumiAttack(src) }, skillStandardStart)
\t\t} else {
\t\t\tc.DeleteStatus(skillStandardPower)
\t\t\tif c.Core.Constructs.CountByType(construct.GeoConstructLunarCrystallize) > 0 {
\t\t\t\tc.skillHitNum = 1
\t\t\t} else {
\t\t\t\tc.skillHitNum = 0
\t\t\t}
\t\t\tc.AddStatus(skillSuperPower, skillDur, false)
\t\t\tc.skillSrc = src
\t\t\tc.a1OnLumi(src)
\t\t\tc.Core.Tasks.Add(func() { c.lumiAttack(src) }, skillSuperStart)
\t\t}
\t}, hitmark)`
      ]
    )
  }

  if (skillEdits.length) overlay('internal/characters/linnea/skill.go', skillEdits)
  if (burstEdits.length) overlay('internal/characters/linnea/burst.go', burstEdits)
}
