import {readFileSync} from 'node:fs'
import {join} from 'node:path'

export function observeHitSources(overlay,fork,root,replace){
  const read=path=>readFileSync(replace[join(root,path)]??join(root,path),'utf8')
  overlay('pkg/core/info/combat.go',[
    ['type AttackInfo struct {','type AttackInfo struct {\n\tTraceFlat []TraceSource `json:"-"`'],
    ['type Snapshot struct {','type Snapshot struct {\n\tTraceBonuses []TraceSource `json:"-"`']
  ])

  // StatMod and AttackMod are evaluated exactly once. Do not call Stats or
  // Amount again to populate the trace: a weapon proc may consume a stack.
  const stats='func (c *CharWrapper) Stats() ([attributes.EndStatType]float64, []any) {'
  overlay('pkg/core/player/character/stats.go',[
    ['import (','import (\n\t"github.com/genshinsim/gcsim/pkg/core/info"'],
    [stats,stats+'\n\treturn c.TraceSnapshot(nil)\n}\n\n'+stats.replace('Stats()', 'TraceSnapshot(trace *info.Snapshot)')],
    ['copy(stats[:], c.BaseStats[:attributes.EndStatType])',
     'copy(stats[:], c.BaseStats[:attributes.EndStatType])\n\ttrace.TraceStats("base-stats", "base", stats[:], nil)'],
    ['reject := amt == nil','trace.TraceStats(m.Key(), "snapshot", amt, m.TraceOwner)\n\t\treject := amt == nil']
  ])
  overlay('internal/template/character/character.go',[
    ['s.Stats, debug = c.Stats()', 's.Stats, debug = c.TraceSnapshot(&s)']
  ])
  overlay('pkg/core/player/character/mods.go',[
    ['StatMod struct {','StatMod struct {\n\t\tTraceOwner *int `json:"-"`'],
    ['amt := m.Amount(a, t)','before := a.TraceBefore()\n\t\tamt := m.Amount(a, t)\n\t\ta.TraceAttackMod(before, m.Key(), amt)']
  ])
  // Multiple teammates can wear Scroll. Preserve the owner on each of its
  // independently refreshed stat modifiers rather than guessing by set ID.
  overlay('internal/artifacts/scrolloftheheroofcindercity/scrolloftheheroofcindercity.go',[
    ['hasNightsoul := s.char.StatusIsActive', 'owner := s.char.Index()\n\t\thasNightsoul := s.char.StatusIsActive'],
    ...['scroll-4pc-%v','scroll-4pc-nightsoul-%v'].map(key=>{
      const base='Base:         modifier.NewBaseWithHitlag(fmt.Sprintf("'+key+'", ele)'
      return [base,'TraceOwner: &owner,\n\t\t\t\t\t'+base]
    })
  ])

  // A few character skills write a private snapshot directly (e.g. Xiao's
  // burst). Record the actual RHS before the hit is queued or copied.
  for(const file of ['shenhe/skill','wriothesley/asc','wriothesley/cons','xiao/xiao','kinich/skill',
    'klee/charge','jean/cons','navia/skill',...(fork?['yanfei/charge']:[])]){
    const path='internal/characters/'+file+'.go',src=read(path)
    const next=src.replace(/((snap|ds)\.Stats\[(attributes\.\w+P)\] \+= )([^\n]+)/g,
      (_,lhs,snap,stat,value)=>lhs+`${snap}.TraceSkillBonus(c.Index(), ${stat}, ${value})`)
    if(src===next)throw Error('无法定位技能快照 '+path)
    overlay(path,[[src,()=>next]])
  }
  overlay('pkg/core/combat/attack.go',[
    ['h.Events.Emit(event.OnApplyAttack, a)','a.Info.TraceInitialFlat()\n\th.Events.Emit(event.OnApplyAttack, a)']
  ])
  const call=fork?'v.f(args...)':'v.f(buf...)'
  overlay('pkg/core/event/event.go',[
    ['package event','package event\n\nimport "github.com/genshinsim/gcsim/pkg/core/info"'],
    ['func (h *Handler) Emit(e Event, args ...any) {',`func (h *Handler) Emit(e Event, args ...any) {
    var hit *info.AttackEvent
    if e == OnApplyAttack && len(args)>0 { hit, _ = args[0].(*info.AttackEvent) }
    if e == OnEnemyHit && len(args)>1 { hit, _ = args[1].(*info.AttackEvent) }`],
    [call,`before := hit.TraceBefore()
      ${call}
      hit.TraceAfter(before, v.key, "event")`]
  ])
  overlay('pkg/enemy/damage.go',[
    ['if sources != nil { calc.Write("reaction_mods", sources) }',
     'if sources != nil { calc.Write("reaction_mods", sources) }\n\t\tatk.TraceLogSources(calc, st)'],
    ['Write("base_damage_inputs", atk.Info.TraceBaseInputs).',
     'Write("base_damage_inputs", atk.Info.TraceBaseInputs).Write("flat_sources", atk.Info.TraceFlat).']
  ])

  // Move the flat expression just after its composite literal so the
  // producing functions can attach their inputs to this very attack. Only
  // constant hitlag fields can follow the expression in these literals.
  function flatField(path,id,expr,replacement,count=1){
    const src=read(path)
    let found=0
    const next=src.replace(/\n\t+FlatDmg:\s+([^\n]+),\n((?:\t+HitlagFactor:\s+0\.01,\n)?(\t+)\})/g,
      (text,value,end,indent)=>{
        if(value!==expr)return text
        found++
        return `\n${end}\n${indent}${id}.FlatDmg = ${replacement}`
      })
    if(found!==count)throw Error('无法定位攻击附加伤害 '+path+' '+expr)
    overlay(path,[[src,()=>next]])
  }
  flatField('internal/artifacts/oceanhuedclam/oceanhuedclam.go','atk','s.bubbleHealStacks * .9',
    'atk.TraceScale("ohc-4pc", "skill", char.Index(), "heal", s.bubbleHealStacks, .9)')
  const bike='internal/characters/mavuika/'
  flatField(bike+'burst.go','ai','c.burstBuffSunfell() + c.c2BikeQ()', 'c.burstBuffSunfell(&ai) + c.c2BikeQ(&ai)')
  flatField(bike+'charge.go','ai','c.burstBuffCA() + c.c2BikeCA()', 'c.burstBuffCA(&ai) + c.c2BikeCA(&ai)',2)
  overlay(bike+'attack.go',[['c.burstBuffNA() + c.c2BikeNA()','c.burstBuffNA(&ai) + c.c2BikeNA(&ai)']])
  for(const [kind,rate] of [['Q','1.2'],['CA','0.9'],['NA','0.6']]){
    const fs='burstBuff'+(kind==='Q'?'Sunfell':kind)
    const talent=`burst${kind}Bonus[c.TalentLvlBurst()]`
    overlay(bike+'burst.go',[
      [fs+'() float64', fs+'(ai *info.AttackInfo) float64'],
      ['return c.burstStacks * '+talent+' * c.TotalAtk()',
       `return ai.TraceScale("mavuika-burst-fs-${kind.toLowerCase()}", "skill", c.Index(), "atk", c.TotalAtk(), ${talent}, c.burstStacks)`]
    ])
    overlay(bike+'cons.go',[
      ['c2Bike'+kind+'() float64','c2Bike'+kind+'(ai *info.AttackInfo) float64'],
      ['return '+rate+' * c.TotalAtk()',
       `return ai.TraceScale("mavuika-c2-${kind.toLowerCase()}", "skill", c.Index(), "atk", c.TotalAtk(), ${rate})`]
    ])
  }
  overlay(bike+'asc.go',[
    ['func(_ *info.AttackEvent, _ info.Target)', 'func(hit *info.AttackEvent, _ info.Target)'],
    ['dmg := c.burstStacks*0.002 + c.c4BonusVal()', 'extra := c.c4BonusVal()\n\t\t\t\tdmg := c.burstStacks*0.002 + extra'],
    ['c.a4buff[attributes.DmgP] = dmg',`slot := c.Index()
      hit.Snapshot.TraceBonus(attributes.DmgP, info.TraceSource{Key:a4BufKey, Stage:"attack", Source:&slot,
        Amount:dmg, Stacks:c.burstStacks, Rate:0.002, Extra:extra, Factor:float64(c.a4stacks)/20})
      c.a4buff[attributes.DmgP] = dmg`]
  ])

  const citlali='internal/characters/citlali/'
  flatField(citlali+'burst.go','aiIceStorm','c.a4Dmg(iceStormAbil)', 'c.a4Dmg(iceStormAbil, &aiIceStorm)')
  flatField(citlali+'skill.go','ai','c.a4Dmg(frostFallAbil)', 'c.a4Dmg(frostFallAbil, &ai)')
  flatField(citlali+'cons.go','aiSpiritVesselSkull','18 * c.Stat(attributes.EM)',
    'aiSpiritVesselSkull.TraceScale("citlali-c4", "skill", c.Index(), "em", c.Stat(attributes.EM), 18)')
  overlay(citlali+'asc.go',[
    ['a4Dmg(abil string)', 'a4Dmg(abil string, ai *info.AttackInfo)'],
    ...['12','0.9'].map(rate=>['return '+rate+' * em',`return ai.TraceScale("citlali-a4", "skill", c.Index(), "em", em, ${rate})`])
  ])
  overlay(citlali+'cons.go',[['amt := em * 2','amt := atk.Info.TraceScale("citlali-c1", "event", c.Index(), "em", em, 2)']])
  overlay('internal/characters/xilonen/cons.go',[
    ['amt := 0.65 * c.TotalDef(false)','amt := atk.Info.TraceScale("xilonen-c4", "event", c.Index(), "def", c.TotalDef(false), 0.65)'],
    ['amt := c.TotalDef(false) * 3.0','amt := atk.Info.TraceScale("xilonen-c6", "attack", c.Index(), "def", c.TotalDef(false), 3.0)']
  ])
  overlay('internal/weapons/catalyst/starcallerswatch/starcallerswatch.go',[
    ['return bonus\n',`slot := char.Index()
      atk.Snapshot.TraceBonus(attributes.DmgP, info.TraceSource{Key:buffKey, Stage:"attack", Source:&slot,
        Amount:bonus[attributes.DmgP], Stacks:r, Rate:0.07, Extra:0.21, Factor:1})
      return bonus
`]
  ])
}
