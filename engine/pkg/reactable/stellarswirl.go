package reactable

import (
	"fmt"
	"slices"

	"github.com/genshinsim/gcsim/pkg/core/attacks"
	"github.com/genshinsim/gcsim/pkg/core/attributes"
	"github.com/genshinsim/gcsim/pkg/core/combat"
	"github.com/genshinsim/gcsim/pkg/core/event"
	"github.com/genshinsim/gcsim/pkg/core/glog"
	"github.com/genshinsim/gcsim/pkg/core/info"
)

var sswContributorMult = []float64{0.6, 0.3, 0.05, 0.05}

const (
	SswKey                   = "stellar-swirl"
	sswMaxStacks             = 6
	StellarSwirlBonusDurKey  = SswKey + "-bonus-dur"
	StellarSwirlBonusMultKey = SswKey + "-bonus-mult"
)

type sswContribution = struct {
	dmg     float64
	isCrit  bool
	charInd int
	ae      info.AttackEvent
}

func (r *Reactable) queueStellarSwirl(charIndex int, mod info.ReactionModKey, attack int) {
	bonusDur := int(r.core.Flags.Custom[StellarSwirlBonusDurKey])
	for _, char := range r.core.Player.Chars() {
		if char.StatusDuration(SswKey) < 8*60+bonusDur {
			char.AddStatus(SswKey, 8*60+bonusDur, false)
		}
	}

	// stellar swirl triggers an aoe attack
	ai := info.AttackInfo{
		ActorIndex:       charIndex,
		DamageSrc:        r.self.Key(),
		Abil:             "Stellar Swirl",
		AttackTag:        attacks.AttackTagReactionStellarSwirl,
		ICDTag:           attacks.ICDTagNone,
		ICDGroup:         attacks.ICDGroupDefault,
		StrikeType:       attacks.StrikeTypeDefault,
		Element:          attributes.Anemo,
		IgnoreDefPercent: 1,
	}
	ap := combat.NewCircleHitOnTarget(r.self, nil, 5)

	var contribMap [info.MaxChars]bool

	contribMap[charIndex] = true
	for charInd, dur := range r.Durability[mod] {
		if dur <= info.ZeroDur {
			continue
		}
		contribMap[charInd] = true
	}

	bonusMult := r.core.Flags.Custom[StellarSwirlBonusMultKey]
	for _, e := range r.core.Combat.Enemies() {
		if willHit, _ := e.AttackWillLand(ap); !willHit {
			continue
		}
		r.core.Tasks.Add(func() {
			ai, snap := r.calcStellarSwirlDmg(e, ai, ap, contribMap, 0.75*(1+bonusMult), charIndex)
			ai.ActorIndex = charIndex
			r.core.QueueAttackWithSnap(ai, snap, combat.NewSingleTargetHit(e.Key()), 0)
		}, 3)
	}

	r.feedVortex(attack, charIndex, contribMap)
}

func (r *Reactable) calcStellarSwirlDmg(target info.Target, ai info.AttackInfo, ap info.AttackPattern, contribMap [info.MaxChars]bool, mult float64, owner int) (info.AttackInfo, info.Snapshot) {
	var terms [info.MaxChars]info.TraceContribution
	contributions := []sswContribution{}
	for charInd, char := range r.core.Player.Chars() {
		if !contribMap[charInd] {
			continue
		}

		ai.ActorIndex = charInd
		snap := char.Snapshot(&ai)

		ae := info.AttackEvent{
			Info:        ai,
			Pattern:     ap,
			SourceFrame: r.core.F,
			Snapshot:    snap,
		}

		// Emit event so PreDamageMods can be applied to the individual contributions
		r.core.Events.Emit(event.OnSpecialReactionAttack, target, &ae, owner)

		if char.Tracing() {
			terms[charInd].Sources = make(map[string]float64)
		}
		em := ae.Snapshot.Stats[attributes.EM]
		cr := ae.Snapshot.Stats[attributes.CR]
		cd := ae.Snapshot.Stats[attributes.CD]

		flatdmg := mult * combat.CalcSpecialReactionDmg(&terms[charInd], char.Base.Level, char.TraceReactBonus(ae.Info, terms[charInd].Sources), ae.Info, em)
		isCrit := false

		if r.core.Rand.Float64() <= cr {
			flatdmg *= (1 + cd)
			isCrit = true
		}

		contributions = append(contributions, sswContribution{flatdmg, isCrit, charInd, ae})
	}

	if len(contributions) == 0 {
		return ai, info.Snapshot{}
	}

	slices.SortStableFunc(contributions, func(i, j sswContribution) int {
		diff := j.dmg - i.dmg
		switch {
		case diff < 0:
			return -1
		case diff > 0:
			return 1
		default:
			return 0
		}
	})

	for i := range contributions {
		contr := &contributions[i]
		if r.core.Combat.Debug {
			r.core.Combat.Log.NewEvent(fmt.Sprint("stellar swirl contributor ", (i+1)), glog.LogElementEvent, contr.charInd).
				Write("target", target.Key()).
				Write("damage", contr.dmg).
				Write("crit", contr.isCrit).
				Write("reaction_mods", terms[contr.charInd].Sources).
				Write("base_damage_mods", terms[contr.charInd].BaseMods).
				Write("base_damage_inputs", terms[contr.charInd].BaseInputs).
				Write("char_lvl", terms[contr.charInd].Level).
				Write("reaction_base", terms[contr.charInd].Base).
				Write("reaction_coefficient", terms[contr.charInd].Coefficient).
				Write("em_bonus", terms[contr.charInd].EMBonus).
				Write("special_multiplier", mult).
				Write("mult", sswContributorMult[i]).
				Write("contrib_map", contribMap).
				Write("cr", contr.ae.Snapshot.Stats[attributes.CR]).
				Write("cd", contr.ae.Snapshot.Stats[attributes.CD]).
				Write("em", contr.ae.Snapshot.Stats[attributes.EM]).
				Write("base_damage_bonus", contr.ae.Info.BaseDmgBonus).
				Write("react_bonus", terms[contr.charInd].ReactBonus).
				Write("flat_dmg", contr.ae.Info.FlatDmg).
				Write("elevation", contr.ae.Info.Elevation)
		}

		ai.FlatDmg += contr.dmg * sswContributorMult[i]
	}

	snap := info.Snapshot{}
	if contributions[0].isCrit {
		snap.Stats[attributes.CR] = 1.0
	}

	return ai, snap
}

func (r *Reactable) TryStellarSwirlCryo(a *info.AttackEvent) bool {
	return r.tryStellarSwirl(a, info.ReactionModKeyCryo)
}

func (r *Reactable) TryStellarSwirlFrozen(a *info.AttackEvent) bool {
	return r.tryStellarSwirl(a, info.ReactionModKeyFrozen)
}

func (r *Reactable) tryStellarSwirl(a *info.AttackEvent, mod info.ReactionModKey) bool {
	if a.Info.Durability < info.ZeroDur {
		return false
	}
	if r.GetAuraDurability(mod) < info.ZeroDur {
		return false
	}

	a.Reacted = true

	r.core.Events.Emit(event.OnStellarSwirl, r.self, a)

	r.queueStellarSwirl(a.Info.ActorIndex, mod, a.AttackSequence)

	rd := r.reduce(mod.Element(), a.Info.Durability, 0.5)
	a.Info.Durability -= rd

	return true
}
