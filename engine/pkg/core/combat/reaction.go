package combat

import (
	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

type reactionBonusSrc interface {
	Tracing() bool
	TraceReactBonus(atk info.AttackInfo, sources map[string]float64) float64
}

func CalcReactionBaseDmg(lvl int) float64 {
	idx := lvl - 1
	idx = min(idx, 99)
	idx = max(idx, 0)
	return reactionLvlBase[idx]
}

func CalcSpecialReactionDmg(trace *info.TraceContribution, lvl int, reactBonus float64, atk info.AttackInfo, em float64) float64 {
	var reactionMultiplier float64
	specialMultiplier := atk.Mult
	switch atk.AttackTag {
	case attacks.AttackTagReactionStellarSwirl:
		// Both the Anemo hit and the Cryo detonation scale the level term
		// before adding flat bonuses such as Vodyanitsa's Lead Vocal.
		reactionMultiplier = atk.Mult
		specialMultiplier = 1
	case attacks.AttackTagReactionLunarCharge:
		reactionMultiplier = 3
	case attacks.AttackTagReactionLunarCrystallize:
		reactionMultiplier = 1.6
	}

	base := CalcReactionBaseDmg(lvl)
	emBonus := (6 * em) / (2000 + em)
	if trace != nil {
		trace.Level = lvl
		trace.Base = base
		trace.Coefficient = reactionMultiplier
		trace.Multiplier = specialMultiplier
		trace.EMBonus = emBonus
		trace.ReactBonus = reactBonus
		trace.BaseBonus = atk.BaseDmgBonus
		trace.Elevation = atk.Elevation
		trace.Flat = atk.FlatDmg
		trace.BaseMods = atk.TraceBaseMods
		trace.BaseInputs = atk.TraceBaseInputs
	}
	return (reactionMultiplier*(1+emBonus+reactBonus)*base*(1+atk.BaseDmgBonus) + atk.FlatDmg) * (1 + atk.Elevation) * specialMultiplier
}

func CalcReactionDmg(lvl int, src reactionBonusSrc, atk info.AttackInfo, em float64) (float64, info.Snapshot, map[string]any) {
	snap := info.Snapshot{CharLvl: lvl}
	snap.Stats[attributes.EM] = em
	dmg, terms := reactionDmg("transform", lvl, src, atk, em, 16*em/(2000+em))
	return dmg, snap, terms
}

func CalcCatalyzeDmg(lvl int, src reactionBonusSrc, atk info.AttackInfo, em float64) (float64, map[string]any) {
	return reactionDmg("catalyze", lvl, src, atk, em, 5*em/(1200+em))
}

func reactionDmg(kind string, lvl int, src reactionBonusSrc, atk info.AttackInfo, em, emBonus float64) (float64, map[string]any) {
	var mods map[string]float64
	if src.Tracing() {
		mods = make(map[string]float64)
	}
	bonus := src.TraceReactBonus(atk, mods)
	base := CalcReactionBaseDmg(lvl)
	damage := (1 + emBonus + bonus) * base
	if mods == nil {
		return damage, nil
	}
	return damage, map[string]any{
		"reaction_kind": kind, "reaction_level": lvl, "reaction_base": base,
		"reaction_em": em, "reaction_em_bonus": emBonus,
		"reaction_bonus": bonus, "reaction_flat_mods": mods,
	}
}
