import {readFileSync} from 'node:fs'

// Applied after the GCSL conditions in kqm.mjs. Keep the timing fix separable
// from the ordinary Cryo hits of Doom I for paired DPS experiments.
export function patchSeal(overlay,readKqm,{doom=true,oneTriumph=true}={}) {
  const path=name=>'internal/characters/anastasya/'+name+'.go'
  const change=(name,edits)=>overlay(path(name),edits)
  const burst=readKqm(path('burst'))
  function section(from,to) {
    const a=burst.indexOf(from), b=burst.indexOf(to,a)
    if(a<0||b<=a)throw Error('无法定位封存机制 '+from)
    return burst.slice(a,b)
  }
  const methods=readFileSync(new URL('seal.go',import.meta.url),'utf8').split('package anastasya\n')[1]
  // Check the person being switched IN. The upstream predicate checks only
  // the active character and allows a sealed target to enter early.
  overlay('pkg/core/player/exec.go',[
    ['if h.SwapCD > 0 || char.Sealed {','if h.SwapCD > 0 || h.chars[h.charPos[k]].Sealed {']
  ])
  // A requested swap still means an actual swap in GCSL. If the slot has
  // an unspent Doom, the first input casts it, the next input switches.
  overlay('pkg/simulation/run.go',[
    ['// check if the next queue item is valid',`if q.Action == action.ActionSwap && s.C.Player.ActiveChar().Base.Key.String() == "anastasya" {
        if ch, ok := s.C.Player.ByKey(q.Char); ok && ch.StatusDuration("anastasya-doom-ready") > 0 {
            cast := &action.Eval{Char:s.C.Player.ActiveChar().Base.Key, Action:action.ActionSkill, Param:map[string]int{"unseal":ch.Index()+1}}
            s.queue = append([]*action.Eval{cast},s.queue...)
            return actionReadyCheckPhase,nil
        }
    }
    // check if the next queue item is valid`]
  ])

  change('anastasya',[
    ['burstSrc        int','burstSrc        int\n\tsealMode blessingState'],
    ['ch.Sealed && c.unsealReady[ch.Index()]','c.doomReady(ch.Index())'],
    ['return c.unsealReady[unseal-1], action.NoFailure','return c.doomReady(unseal-1), action.NoFailure'],
    ['if c.c6HonorReady {','if p["hold"] == 0 && (c.nextDoom() > 0 || c.StatusIsActive(c6HonorReadyKey)) {'],
    ['\tc6HonorReady    bool\n','']
  ])
  change('skill',[
    ['if c.c6HonorReady {',`if slot := c.nextDoom(); p["hold"] == 0 && slot > 0 {
        return c.skillDoom(slot)
    }
    if p["hold"] == 0 && c.StatusIsActive(c6HonorReadyKey) {`],
    ['c.AddStatus(skillTapKey, 20*60, true)',`c.clearDoom()
    c.DeleteStatus(skillHoldKey)
    c.DeleteStatus(burstHonorKey)
    c.AddStatus(skillTapKey, 20*60+c.StatusDuration(burstLoveKey), true)`],
    ['c.AddStatus(skillHoldKey, 15*60, true)',`c.clearDoom()
        c.DeleteStatus(skillTapKey)
        c.DeleteStatus(burstHonorKey)
        c.AddStatus(skillHoldKey, 15*60, true)`]
  ])
  change('burst',[
    [section('c.AddStatus(burstLoveKey,','c.burstLoveToSeal = true'),
      'c.pauseBlessing(skillTapKey, burstLoveKey, loveDuration)\n\t\t'],
    [section('if c.burstLoveToSeal {','}, "anastasya-burst-seal")'),`if c.burstLoveToSeal && c.StatusDuration(burstLoveKey)>0 {
            c.startSeal(love)
        }
        c.burstLoveToSeal = false
        c.clearDoom()
    `],
    [section('func (c *char) burstUnsealTicker(', 'func (c *char) skillTriumph()'),methods],
    [section('c.AddStatus(burstHonorKey,','}, burstHonorSeal)'),`c.burstLoveToSeal = false
        c.pauseBlessing(skillHoldKey, burstHonorKey, honorDuration)
        c.startSeal(honor)
    `],
    ['if !char.Sealed {','if !c.doomReady(unseal) {'],
    ['if char.Sealed {','if c.unsealReady[char.Index()] {'],
    [section('c.unsealReady[unseal] = false','return action.Info{'),`c.unsealReady[unseal] = false
    char.DeleteStatus(doomReadyKey)
    if counter == 2 {
        src := c.burstSrc
        c.Core.Tasks.Add(func() {
            if src == c.burstSrc { c.resumeHonor() }
        },skillDoomHitmarks[2][0])
    }
    `],
    // Level-10 Q lists a 48.1% x 5 Skill sequence before the Stellar hit.
    // No DEF bypass for these five. Use standard 3-hit ICD (TapTap above).
    ...(doom ? [['IgnoreDefPercent: 1,\n\t\t\tElement:          attributes.Cryo,\n\t\t\tMult:             burstHonorSkill1',
      'ICDTag: attacks.ICDTagElementalArt,\n\t\t\tICDGroup: attacks.ICDGroupDefault,\n\t\t\tElement: attributes.Cryo,\n\t\t\tMult: burstHonorSkill1']] : [])
  ])

  // C6 grants ONE extra Triumph on the next swap out, not every subsequent
  // swap. The equivalent third shot does not spend a teammate's unseal.
  change('cons',[
    ...(oneTriumph ? [['if !c.c6LoveReady {\n\t\t\treturn\n\t\t}',`if !c.c6LoveReady || args[0].(int) != c.Index() || !c.StatusIsActive(c6LoveKey) {
            return
        }
        c.c6LoveReady = false`]] : []),
    ['if c.getBlessing() == honor {\n\t\treturn 0.2, 0\n\t}\n\treturn 0.1, 0.1',
      'if c.StatusIsActive(c6HonorKey) { return 0.2,0 }\n\tif c.StatusIsActive(c6LoveKey) { return 0.1,0.1 }\n\treturn 0,0'],
    ['c.c6LoveReady = true\n\tc.c6HonorReady = false',`c.c6LoveReady = true
    c.DeleteStatus(c6HonorReadyKey)
    c.DeleteStatus(c6HonorKey)
    c.AddStatus(c6LoveKey, 30*60, true)`],
    ['c.c6HonorReady = true',`c.DeleteStatus(c6LoveKey)
    c.AddStatus(c6HonorReadyKey, 30*60, true)
    c.AddStatus(c6HonorKey, 30*60, true)`],
    ['c.c6HonorReady = false\n}', 'c.DeleteStatus(c6HonorReadyKey)\n}'],
    ['c.c6HonorReady = false\n\treturn action.Info{', 'c.DeleteStatus(c6HonorReadyKey)\n\treturn action.Info{']
  ])
}
