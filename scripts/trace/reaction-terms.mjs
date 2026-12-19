import {readFileSync} from 'node:fs'
import {join} from 'node:path'

// Observe the one live ReactBonus call. EM for catalyze is read at impact,
// and a core, swirl or burning tick can outlive the buffs that created it.
// Keep the terms on the attack, not on the character or a frame-global cache.
export function observeReactionTerms(overlay, fork, engineRoot, replace) {
  overlay('pkg/core/info/combat.go', [['type AttackInfo struct {', `type AttackInfo struct {
    TraceTransform map[string]any \`json:"-"\`
    TraceCatalyze map[string]any \`json:"-"\``]])
  const reaction = 'pkg/core/combat/reaction.go'
  const changes = [['ReactBonus(atk info.AttackInfo) float64',
    'TraceReactBonus(atk info.AttackInfo, sources map[string]float64) float64']]
  for (const [kind, name, emBonus, snapshot] of [
    ['transform', 'CalcReactionDmg', '((16 * em) / (2000 + em))', true],
    ['catalyze', 'CalcCatalyzeDmg', '((5 * em) / (1200 + em))', false]
  ]) {
    const signature = 'func '+name+'(lvl int, src reactionBonusSrc, atk info.AttackInfo, em float64) '
    const result = snapshot ? ', snap' : ''
    changes.push(
      [signature+(snapshot?'(float64, info.Snapshot)':'float64'),
        signature+'(float64'+(snapshot?', info.Snapshot':'')+', map[string]any)'],
      ['return (1 + '+emBonus+' + src.ReactBonus(atk)) * CalcReactionBaseDmg(lvl)'+result,
        `emBonus := ${emBonus}
        mods := make(map[string]float64)
        bonus := src.TraceReactBonus(atk, mods)
        base := CalcReactionBaseDmg(lvl)
        return (1 + emBonus + bonus) * base${result}, map[string]any{
          "reaction_kind": "${kind}", "reaction_level": lvl, "reaction_base": base,
          "reaction_em": em, "reaction_em_bonus": emBonus,
          "reaction_bonus": bonus, "reaction_flat_mods": mods,
        }`]
    )
  }
  overlay(reaction,changes)

  // Capture each coefficient at the actual multiplication site, including
  // named dendro core constants. No division of rounded or zero damage.
  const source = path => readFileSync(replace[join(engineRoot,path)] ?? join(engineRoot,path),'utf8')
  for (const path of [
    ...['overload','superconduct','electrocharged','freeze','swirl','burning'].map(s=>'pkg/reactable/'+s+'.go'),
    'internal/template/dendrocore/dendrocore.go'
  ]) {
    const src = source(path)
    const sites = [...src.matchAll(/(flatdmg, snap := combat\.CalcReactionDmg\([^\n]+\)\s+)(ai|atk)\.FlatDmg = ([\w.]+) \* flatdmg/g)]
    if (sites.length !== (path.includes('dendrocore') ? 3 : 1)) throw Error('无法定位剧变伤害 '+path)
    const edits = sites.map(([line,_,id,coeff])=>[line, line.replace('flatdmg, snap :=','flatdmg, snap, terms :=')+`
      terms["reaction_coefficient"] = ${coeff}
      terms["reaction_flat"] = ${id}.FlatDmg
      ${id}.TraceTransform = terms`])
    // The second Hydro swirl only applies an aura. The earlier self-hit
    // retains the full reaction, so detach this copy without editing the map.
    if (path.endsWith('/swirl.go')) edits.push(['ai.FlatDmg = 0\n','ai.FlatDmg = 0\n        ai.TraceTransform = nil\n'])
    overlay(path,edits)
  }
  const signature = 'func (r *Reactable) calcCatalyzeDmg(atk info.AttackInfo, em float64) '
  overlay('pkg/reactable/reactable.go',[[signature+'float64',signature+'(float64, map[string]any)']])
  const path = 'pkg/reactable/catalyze.go'
  const sites = [...source(path).matchAll(/a\.Info\.FlatDmg \+= ([\d.]+) \* r\.calcCatalyzeDmg\(a\.Info, em\)/g)]
  if (sites.length !== 2) throw Error('无法定位激化伤害 '+path)
  overlay(path,sites.map(([line,coeff])=>[line,`dmg, terms := r.calcCatalyzeDmg(a.Info, em)
    flat := ${coeff} * dmg
    a.Info.FlatDmg += flat
    terms["reaction_coefficient"] = ${coeff}
    terms["reaction_flat"] = flat
    a.Info.TraceCatalyze = terms`]))

  // Electro swirl can itself aggravate. Keep both terms independent of the
  // separate amplifying reaction fields already written by enemy.calc.
  const log = 'if sources != nil { calc.Write("reaction_mods", sources) }'
  overlay('pkg/enemy/damage.go',[[log,log+`
    terms := atk.Info.TraceTransform
    if terms == nil {
      terms = atk.Info.TraceCatalyze
    } else if atk.Info.TraceCatalyze != nil {
      calc.Write("secondary_reaction", atk.Info.TraceCatalyze)
    }
    for k, v := range terms { calc.Write(k, v) }`]])
}
