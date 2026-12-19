import {readFileSync} from 'node:fs'

// KQM 9ce7ab8: keep the shared talent tables, animation data and effects.
// This patch is applied identically to the ranking and observation builds.
export function patchDanica(overlay) {
  const source = readFileSync(new URL('./danica.go', import.meta.url), 'utf8')
  const split = source.indexOf('type extraState struct')
  if (split < 0) throw Error('达妮卡技能扩展文件不完整')
  const change = (name, edits) => overlay('internal/characters/danica/'+name+'.go', edits)
  change('danica', [
    ['package danica\n', source.slice(0,split)],
    ['*tmpl.Character\n', '*tmpl.Character\n\textraState\n'],
    ['c.a4Init()', 'c.a4Init()\n\tc.willInit()'],
    ['func NewChar(', source.slice(split)+'\nfunc NewChar(']
  ])
  change('burst', [
    ['c.toStellar(&ai, burst1SSC[c.TalentLvlBurst()])', `mult := burst1SSC[c.TalentLvlBurst()]
                if i == 4 { mult = burst5SSC[c.TalentLvlBurst()] }
                c.toStellar(&ai, mult)`],
    ['c.AddStatus(burstKey, 20*60, true)', `c.AddStatus(burstKey, 20*60, true)
            if c.getMaid() == maidCombat { c.will = willMax }`],
    ['if !c.StatusIsActive(burstKey) {', 'if !c.StatusIsActive(burstKey) || c.getMaid() != maidDefend {']
  ])
  // C4 starts its shield partway through the original anchor's lifetime.
  change('shield', [
    ['c.Core.F + shieldDur', 'c.Core.F + min(shieldDur, c.StatusDuration(skillKey))']
  ])
  change('skill', [
    ['if c.doEntrySkill {\n\t\treturn c.entrySKill()\n\t}', `if c.doEntrySkill || c.c2Opening() {
        return c.entrySKill()
    }
    if c.canPurge() { return c.purge(false) }`],
    ['c.skillSrc = c.Core.F', 'c.summonAnchor(false)'],
    ['c.AddStatus(skillKey, 25*60, true)\n\n\t\tc.a1OnSkill()', ''],
    ['c.AddStatus(skillKey, 25*60, true)', `c.summonAnchor(true)
    if c.c2Opening() {
        c.c2Entered = true
        c.AddStatus(c2OrderKey, 6*60, true)
    }`],
    ['if !c.StatusIsActive(skillExciteICDKey) {', 'if c.getMaid() != maidCombat && !c.StatusIsActive(skillExciteICDKey) {'],
    ['if c.will < willMax {\n\t\t\treturn\n\t\t}\n\n\t\tif !c.StatusIsActive(skillKey) {',
      'if !c.c2Opening() && (c.will < willMax || !c.StatusIsActive(skillKey)) {']
  ])
  change('attack', [
    ['if c.StatusIsActive(skillKey) {\n\t\treturn action.Info{}, fmt.Errorf("danica attack during skill not implemented")\n\t}', `anchor := c.StatusIsActive(skillKey)
    if c.getMaid() == maidCombat { c.NormalCounter = max(c.NormalCounter, min(3, c.purges)) }`],
    ['counter := c.NormalCounter', `counter := c.NormalCounter
    if anchor {
        ai.Abil = fmt.Sprintf("Storm Anchor Normal %v", counter+1)
        ai.Element = attributes.Electro
        ai.IgnoreInfusion = true
        ai.Mult = skillAttack[counter][c.TalentLvlSkill()]
    }
    // Use the existing four-hit animation profile for Storm Anchor.
    impact := frames.AtkSpdAdjust(attackHitmarks[counter], c.Stat(attributes.AtkSpd))`],
    ['c.Core.QueueAttack(ai, ap, 0, 0)\n\t}, attackHitmarks[c.NormalCounter])', `if anchor {
            c.Core.QueueAttack(ai, ap, 0, 0, c.anchorWillCB())
        } else {
            c.Core.QueueAttack(ai, ap, 0, 0)
        }
        // Both talent tables specify a double hit on N3. Its individual
        // hit spacing is unknown; resolve both on the same hit frame.
        if counter == 2 { c.Core.QueueAttack(ai, ap, 0, 0) }
    }, impact)`],
    ['CanQueueAfter:   attackHitmarks[c.NormalCounter]', 'CanQueueAfter:   impact']
  ])
}
